import type { SupabaseClient } from "@supabase/supabase-js";

import {
  companySettingDefault,
  copyFor,
  ON_MY_WAY_PRESETS,
  onMyWayText,
  onTheWay,
  resolveLocale,
} from "@loonext/shared";
import type { OnTheWay } from "@loonext/shared";

import type { Env } from "../env";
import { ApiError } from "../http/errors";
import { runPreSendGates } from "../messaging/send";
import { unwrap, unwrapOptional } from "../routes/core/http";
import { localDay } from "./booking-alerts";
import type { Promised } from "./move-day";
import { canBeLateFor } from "./planner";
import type { TaskVisit } from "./visits-ahead";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** What "about 6:10" still holds for, so a visit booked for 6:15 breaks no promise. */
const ABOUT = 10 * MINUTE;

/** Longer than anything `onTheWay` still counts. */
const TEXTS_SINCE = 6 * 60 * MINUTE;

/** The visit of today, as the customer knows it (D296). */
export interface OnMyWay {
  /** Whoever told them they are driving there, and when they said they'd arrive. */
  coming: { by: string; there_at: string } | null;
  /** The same, once the visit got a later time that nobody has written to them about. */
  expected: { by: string; there_at: string } | null;
  /** Somebody told them so just now, and it never arrived. */
  failed: boolean;
  /** Somebody pressed Send on the text with the time it has now, and it goes within a minute. They are as good as told. */
  sending: boolean;
  /** This member can bring back that text, for a customer who still expects the old time. */
  tell: boolean;
  /** What this member can tell them now, in the customer's language. Sent as a text in `conversation_id`. */
  choices: { minutes: number; text: string }[];
  /** They go there themselves, so running late they can push it and what comes after it back (D313). */
  late: boolean;
  conversation_id: string;
}

interface Customer {
  contact_phone_e164: string;
  contacts: { locale: string | null } | null;
}

interface SentText {
  direction: string;
  body: string;
  created_at: string;
  sent_by_user_id: string | null;
  status: string | null;
}

/**
 * The same as the line under the customer's name (D245), for the page the crew works from.
 * Null when nobody goes there today, and then nothing is read for it.
 */
export async function loadOnMyWay(env: Env, db: SupabaseClient, ask: {
  companyId: string;
  userId: string;
  /** With the conversation it is in, if it is in one. */
  task: { id: string; conversation_id: string | null };
  /** Where its customer is texted. */
  conversationId: string | null;
  /** They may text this customer. Everybody else only sees who is coming. */
  canText: boolean;
  /** The ones still ahead or under way. */
  visits: readonly TaskVisit[];
  now: Date;
}): Promise<OnMyWay | null> {
  const { companyId, conversationId } = ask;
  const now = ask.now.getTime();
  const near = ask.visits.filter((visit) => Math.abs(Date.parse(visit.starts_at) - now) < DAY);
  if (conversationId === null || near.length === 0) return null;

  const [companyRead, conversationRead, texts] = await Promise.all([
    db.from("companies").select("locale,timezone").eq("id", companyId).maybeSingle(),
    db.from("conversations").select("contact_phone_e164,contacts(locale)").eq("company_id", companyId).eq("id", conversationId).maybeSingle(),
    textsOfToday(db, companyId, conversationId, now),
  ]);
  const company = unwrapOptional<{ locale: string | null; timezone: string | null }>(companyRead, "company clock");
  const customer = unwrapOptional<unknown>(conversationRead, "task customer") as Customer | null;

  const zone = company?.timezone ?? companySettingDefault("timezone");
  const today = near.filter((visit) => localDay(visit.starts_at, zone) === localDay(ask.now.toISOString(), zone));
  if (today.length === 0) return null;

  const said = onTheWay(texts, ask.now.toISOString());
  const upcoming = today.filter((visit) => canBeLateFor(visit, now));
  // Whoever is still driving there hasn't started, whatever the calendar says.
  const ahead = upcoming.length === 0 && said?.driving ? today.slice(-1) : upcoming;
  const isTheirs = ahead.some((visit) => visit.assignee_ids.includes(ask.userId));
  const sayingSo = said && texts.find((text) => text.sent_by_user_id === said.by && onTheWay([text], said.there_at));
  const [isOld, isTold] = sayingSo && ahead.length > 0
    ? await Promise.all([wasPushedBack(db, companyId, ahead[0], said, sayingSo.created_at), isTextOnItsWay(db, companyId, ask.task.id, now)])
    : [false, false];
  const told = said && { by: said.by, there_at: said.there_at };
  if (said && !isOld) {
    if (!said.driving) return null;
    // Somebody stuck on the road presses it here as well.
    return { coming: told, expected: null, failed: false, sending: false, tell: false, choices: [], late: ask.canText && isTheirs, conversation_id: conversationId };
  }
  // Whatever somebody wrote since may have said so.
  const expected = texts.find(({ status }) => status !== "failed") === sayingSo ? told : null;
  const goesNext = ahead.some((visit) => visit.assignee_ids.length === 0 || visit.assignee_ids.includes(ask.userId));
  const reaches = ask.canText && (goesNext || expected !== null) && customer !== null
    && (await canBeTexted(env, companyId, customer.contact_phone_e164));
  const offers = reaches && goesNext;
  const failed = !said && (onTheWay(texts.map((text) => ({ ...text, status: null })), ask.now.toISOString())?.driving ?? false);
  if (!offers && !failed && !expected) return null;

  const words = copyFor(resolveLocale(customer?.contacts?.locale, company?.locale)).onMyWay;
  return {
    coming: null,
    expected,
    failed,
    sending: expected !== null && isTold,
    // Once its new time has come as well, only "On my way" still helps them.
    tell: reaches && expected !== null && !isTold && ask.task.conversation_id !== null && Date.parse(ahead[0].starts_at) > now,
    choices: offers ? ON_MY_WAY_PRESETS.map((minutes) => ({ minutes, text: onMyWayText(minutes, words) })) : [],
    late: offers && isTheirs,
    conversation_id: conversationId,
  };
}

/** When somebody told this customer today that they'd be there, and whether they are still driving. Null when nobody did, or that is long over. */
export async function promisedArrival(db: SupabaseClient, companyId: string, conversationId: string, now: number): Promise<Promised | null> {
  const said = onTheWay(await textsOfToday(db, companyId, conversationId, now), new Date(now).toISOString());
  return said && { at: Date.parse(said.there_at), driving: said.driving };
}

/** Ours to this customer, newest first. */
async function textsOfToday(db: SupabaseClient, companyId: string, conversationId: string, now: number): Promise<SentText[]> {
  return unwrap<SentText[]>(
    await db
      .from("messages")
      .select("direction,body,created_at,sent_by_user_id,status")
      .eq("company_id", companyId)
      .eq("conversation_id", conversationId)
      .eq("direction", "outbound")
      .not("sent_by_user_id", "is", null)
      .gte("created_at", new Date(now - TEXTS_SINCE).toISOString())
      .order("created_at", { ascending: false })
      .limit(100),
    "texts of today",
  );
}

/** Whether the next visit was moved to a later time after somebody said when they'd be there, so nobody arrives then. */
async function wasPushedBack(
  db: SupabaseClient, companyId: string, visit: TaskVisit, said: OnTheWay, saidAt: string,
): Promise<boolean> {
  const moved = unwrapOptional<{ id: string }>(
    await db
      .from("task_schedule_blocks")
      .select("id")
      .eq("company_id", companyId)
      .eq("id", visit.id)
      .gt("booked_at", saidAt)
      .gt("starts_at", new Date(Date.parse(said.there_at) + ABOUT).toISOString())
      .maybeSingle(),
    "a visit that was pushed back",
  );
  return moved !== null;
}

/** Whether somebody pressed Send on a text about this task's visit that hasn't gone yet. */
async function isTextOnItsWay(db: SupabaseClient, companyId: string, taskId: string, now: number): Promise<boolean> {
  const going = unwrap<{ id: string }[]>(
    await db
      .from("scheduled_messages")
      .select("id")
      .eq("company_id", companyId)
      .eq("task_id", taskId)
      .eq("origin", "correction")
      .eq("status", "pending")
      .gt("expires_at", new Date(now).toISOString())
      .limit(1),
    "a text that is about to go",
  );
  return going.length > 0;
}

/** Asks what the send itself will ask, so nothing is offered that would be refused. */
async function canBeTexted(env: Env, companyId: string, phone: string): Promise<boolean> {
  try {
    await runPreSendGates(env, companyId, phone);
    return true;
  } catch (error) {
    if (error instanceof ApiError) return false;
    throw error;
  }
}
