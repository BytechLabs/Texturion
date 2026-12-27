import {
  addressFromAnswer,
  copyFor,
  effectiveEmergencyKeywords,
  estimateSegments,
  FRONT_DESK_CUSTOMERS_A_DAY,
  frontDeskAsksBack,
  frontDeskDefaultText,
  frontDeskProblem,
  frontDeskQuestions,
  frontDeskStops,
  isUsCaDestination,
  mentionsStreet,
  nameFromAnswer,
} from "@loonext/shared";
import type { FrontDeskKind, FrontDeskQuestion, Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { billingRecipientsByLocale } from "../billing/recipients";
import type { PlanId } from "../billing/plans";
import { getDb } from "../db";
import { renderEmailHtml } from "../email/html";
import { sendEmail } from "../email/resend";
import type { Env } from "../env";
import { isKilled } from "../flags/evaluate";
import { ApiError } from "../http/errors";
import { reportHandledFailure } from "../observability/capture";
import { unwrap } from "../routes/core/http";
import { lineNow, maybeSendAwayReply } from "./away-reply";
import type { LineNow } from "./away-reply";
import { applySendMergeFields } from "./merge";
import { dispatchOutbound, runPreSendGates } from "./send";
import type { MessageRow } from "./types";

const CLAIM_LIMIT = 50;
const MINUTE_MS = 60 * 1000;
/** People split one answer over two or three texts. */
const QUIET_MS = MINUTE_MS;
/** In opening hours a person gets this long to answer first. */
const OPEN_HOURS_MS = 10 * MINUTE_MS;
const NEW_FOR_MS = 15 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;

interface HeardText {
  companyId: string;
  conversationId: string;
  messageId: string;
  fromE164: string;
  body: string;
  /** When they sent it, as far as the carrier says. */
  saidAt: string | null;
  emergencyWords?: string[] | null;
  /** Anything that makes this text one for a person: an emergency, a stop, a blocked sender, a picked time. */
  isForAPerson: boolean;
  /** It is new here and may be answered by itself. */
  mayAnswer: boolean;
}

/**
 * A customer's text arrived at a workspace whose front desk is on (D301).
 * True while the front desk is talking with them, so nothing else answers.
 */
export async function frontDeskHears(env: Env, db: SupabaseClient, text: HeardText): Promise<boolean> {
  if (await isKilled(env, "kill:front-desk", text.companyId, db)) return false;
  const saidAt = text.saidAt ? Date.parse(text.saidAt) : Number.NaN;
  return unwrap<boolean>(
    await db.rpc("front_desk_hear", {
      p_company_id: text.companyId,
      p_conversation_id: text.conversationId,
      p_message_id: text.messageId,
      p_phone: text.fromE164,
      p_leave: text.isForAPerson || frontDeskStops(text.body, effectiveEmergencyKeywords(text.emergencyWords)),
      p_asks: frontDeskAsksBack(text.body),
      // Never a short code or a toll-free number: a machine would answer us for ever.
      p_may_start: text.mayAnswer && isUsCaDestination(text.fromE164) && Date.now() - saidAt < NEW_FOR_MS,
    }),
    "front desk hears",
  );
}

interface Run {
  id: string;
  company_id: string;
  conversation_id: string | null;
  phone_e164: string;
  heard_at: string;
  position: number;
  asked: number;
  asked_kind: FrontDeskKind | null;
  asked_at: string | null;
}

interface Said {
  direction: string;
  body: string;
  automation: string | null;
  created_at: string;
  reaction_to_message_id: string | null;
  media_count: number | null;
  message_attachments: { id: string }[];
}

/** What the contact says already. */
interface Known {
  name: string | null;
  address: string | null;
}

interface Desk {
  plan: PlanId | null;
  locale: string | null;
  front_desk_enabled: boolean;
  front_desk_questions: unknown;
}

/** Sends the texts that are due: the next question, or the thank you. */
export async function runFrontDeskJob(env: Env, now: Date = new Date(), db: SupabaseClient = getDb(env)): Promise<number> {
  const runs = unwrap<Run[]>(await db.rpc("api_claim_due_front_desk", { p_limit: CLAIM_LIMIT }), "claim due front desk texts");
  let sent = 0;
  for (const run of runs) {
    try {
      if (await takeTurn(env, db, run, now)) sent += 1;
    } catch (error) {
      void reportHandledFailure(env, "front-desk", error, { ids: { runId: run.id } });
    }
  }
  return sent;
}

async function takeTurn(env: Env, db: SupabaseClient, run: Run, now: Date): Promise<boolean> {
  const conversationId = run.conversation_id;
  if (!conversationId) return end(db, run, "closed");
  const [companies, conversations, messages, line] = await Promise.all([
    db.from("companies").select("plan,locale,front_desk_enabled,front_desk_questions").eq("id", run.company_id).limit(1),
    db.from("conversations").select("contacts(name,address)").eq("company_id", run.company_id).eq("id", conversationId).limit(1),
    db.from("messages")
      .select("direction,body,automation,created_at,reaction_to_message_id,media_count,message_attachments(id)")
      .eq("company_id", run.company_id).eq("conversation_id", conversationId)
      .gt("created_at", new Date(now.getTime() - DAY_MS).toISOString())
      .order("created_at", { ascending: false }).limit(50),
    lineNow(db, { companyId: run.company_id, conversationId, fromE164: run.phone_e164, atUtc: now }),
  ]);
  const [company] = unwrap<Desk[]>(companies, "front desk workspace");
  const contact = unwrap<Record<string, unknown>[]>(conversations, "front desk contact")[0]?.contacts as unknown as Known | null | undefined;
  const texts = unwrap<Said[]>(messages, "front desk texts").toReversed();
  if (!company || !contact || !line) return end(db, run, "closed");

  const said = texts.filter((text) => text.direction === "inbound" && text.reaction_to_message_id === null);
  const isFirst = run.asked === 0;
  const calledFirst = texts.some((text) => text.automation === "missed_call_text");
  const wait = isFirst && !line.isClosed && !calledFirst ? OPEN_HOURS_MS : QUIET_MS;
  const due = new Date(Date.parse(run.heard_at) + wait);
  if (due > now) {
    const { error } = await db.rpc("front_desk_wait", {
      p_company_id: run.company_id, p_run_id: run.id, p_heard_at: run.heard_at, p_until: due.toISOString(),
    });
    if (error) throw new Error(`front desk wait failed: ${error.message}`);
    return false;
  }

  if (!company.front_desk_enabled || await isKilled(env, "kill:front-desk", run.company_id, db)) {
    await end(db, run, "off");
    return leaveToAwayReply(env, db, run, conversationId, said, now);
  }

  const learned = await learn(db, run, contact, said);
  const next = nextQuestion(frontDeskQuestions(company.front_desk_questions), run, { ...contact, ...learned }, said, line.locale);
  if (!next && isFirst) {
    // Everything is known already.
    await end(db, run, "done");
    return leaveToAwayReply(env, db, run, conversationId, said, now);
  }

  const words = next?.text ?? applySendMergeFields(copyFor(line.locale).frontDeskThanks, { businessName: line.businessName });
  // One text instead of two: the away reply, and then the question.
  const opening = isFirst && !texts.some((text) => text.automation === "away_reply" || text.automation === "missed_call_text") ? line.awayReply : null;
  const body = opening ? `${opening}\n\n${words}` : words;
  return say(env, db, { run, conversationId, company, line, said, now, due, position: next?.position ?? run.position, kind: next?.kind ?? null, body });
}

/** What the answer to the last question fills in on the contact, where that was empty. */
async function learn(
  db: SupabaseClient,
  run: Run,
  contact: Known,
  said: Said[],
): Promise<{ name?: string; address?: string }> {
  const field = run.asked_kind;
  if ((field !== "name" && field !== "address") || contact[field] !== null || !run.asked_at) return {};
  const askedAt = Date.parse(run.asked_at);
  const answers = said.filter((text) => Date.parse(text.created_at) > askedAt);
  // Said in one text, or a person reads it.
  if (answers.length !== 1) return {};
  const value = field === "name" ? nameFromAnswer(answers[0].body) : addressFromAnswer(answers[0].body);
  if (value === null) return {};
  const isSaved = unwrap<boolean>(
    await db.rpc("front_desk_learn", { p_company_id: run.company_id, p_run_id: run.id, p_field: field, p_value: value }),
    "front desk saves an answer",
  );
  return isSaved ? { [field]: value } : {};
}

/** The next question whose answer nobody has yet. */
function nextQuestion(
  questions: readonly FrontDeskQuestion[],
  run: Run,
  contact: Known,
  said: Said[],
  locale: Locale,
): { kind: FrontDeskKind; text: string; position: number } | null {
  const isKnown: Record<FrontDeskKind, boolean> = {
    address: contact.address !== null || said.some((text) => mentionsStreet(text.body)),
    name: contact.name !== null,
    photo: said.some((text) => (text.media_count ?? 0) > 0 || text.message_attachments.length > 0),
    other: false,
  };
  for (const [index, { kind, text }] of questions.entries()) {
    const words = text ?? frontDeskDefaultText(kind, locale);
    if (index >= run.position && !isKnown[kind] && words && frontDeskProblem(words) === null) {
      return { kind, text: words, position: index + 1 };
    }
  }
  return null;
}

interface Turn {
  run: Run;
  conversationId: string;
  company: Desk;
  line: LineNow;
  said: Said[];
  now: Date;
  due: Date;
  position: number;
  kind: FrontDeskKind | null;
  body: string;
}

async function say(env: Env, db: SupabaseClient, turn: Turn): Promise<boolean> {
  const { run, line, body } = turn;
  let clearance;
  try {
    clearance = await runPreSendGates(env, run.company_id, line.to);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return end(db, run, "blocked");
  }

  const claim = unwrap<{ message?: MessageRow; skipped?: string; tell?: boolean }>(
    await db.rpc("claim_front_desk_text", {
      p_company_id: run.company_id,
      p_run_id: run.id,
      // As the database wrote it: a date here loses the microseconds.
      p_heard_at: run.heard_at,
      p_was_due: turn.due.toISOString(),
      p_position: turn.position,
      p_kind: turn.kind,
      p_body: body,
      p_segments: Math.max(1, estimateSegments(body).segments),
    }),
    "claim front desk text",
  );
  if (!claim.message) {
    if (claim.skipped === "full" || claim.skipped === "off") {
      await leaveToAwayReply(env, db, run, turn.conversationId, turn.said, turn.now);
    }
    if (claim.tell) await tellFull(env, db, run.company_id, turn.company);
    return false;
  }

  let status: string | null = "failed";
  try {
    ({ status } = await dispatchOutbound(env, db, claim.message, { from: line.from, to: line.to, text: body, mediaUrls: [], clearance }));
  } finally {
    // It stands in the conversation as not sent, and nothing sends it again.
    if (status === "failed") await end(db, run, "failed");
  }
  return status !== "failed";
}

/** When nothing was asked, they get the away reply they would have had without a front desk. */
async function leaveToAwayReply(
  env: Env, db: SupabaseClient, run: Run, conversationId: string, said: Said[], now: Date,
): Promise<false> {
  if (run.asked === 0) {
    await maybeSendAwayReply(env, db, {
      companyId: run.company_id,
      conversationId,
      fromE164: run.phone_e164,
      triggerBody: said.at(-1)?.body ?? "",
      // An emergency ends the questions when it arrives, so this is none.
      emergency: false,
      atUtc: now,
    });
  }
  return false;
}

async function end(db: SupabaseClient, run: Run, because: string): Promise<false> {
  const { error } = await db.rpc("front_desk_end", { p_company_id: run.company_id, p_run_id: run.id, p_because: because });
  if (error) throw new Error(`front desk end failed: ${error.message}`);
  return false;
}

const FULL_COPY: Record<Locale, { subject: string; text: (limit: number) => string }> = {
  en: {
    subject: "New customers aren't being asked questions for now",
    text: (limit) =>
      `We ask up to ${limit} new customers in 24 hours, and stop earlier when it would use up the texts your team needs. ` +
      "It starts again by itself. What customers wrote is in your inbox.",
  },
  "fr-CA": {
    subject: "Les nouveaux clients ne reçoivent plus de questions pour l’instant",
    text: (limit) =>
      `Nous interrogeons jusqu’à ${limit} nouveaux clients en 24 heures, et arrêtons plus tôt pour garder les textos dont votre équipe a besoin. ` +
      "Cela reprendra tout seul. Ce que les clients ont écrit est dans votre boîte de réception.",
  },
};

async function tellFull(env: Env, db: SupabaseClient, companyId: string, company: Desk): Promise<void> {
  const limit = FRONT_DESK_CUSTOMERS_A_DAY[company.plan ?? "starter"];
  for (const [locale, to] of await billingRecipientsByLocale(db, companyId, company.locale, "settings.manage")) {
    const copy = FULL_COPY[locale];
    const text = `${copy.text(limit)}\n\n${env.APP_ORIGIN}/inbox`;
    await sendEmail(env, { to, subject: copy.subject, text, html: renderEmailHtml(text, locale), locale });
  }
}
