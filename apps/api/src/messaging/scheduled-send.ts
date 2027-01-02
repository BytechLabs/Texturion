/**
 * #233 — the job that turns a scheduled intent into a text.
 *
 * Runs every minute alongside the lead-chase ladder, on the same argument: the
 * scan is a partial index over due rows only, so a quiet minute costs one
 * indexed lookup returning nothing, and a coarser cadence would make "8:00am"
 * mean "some time between 8:00 and 8:05".
 *
 * ---------------------------------------------------------------------------
 * THE GATES RUN NOW, NOT WHEN IT WAS SCHEDULED
 *
 * This is the whole reason the feature is not a client-side timer. Between
 * somebody writing a text on Friday night and it going out on Monday morning,
 * the customer can send STOP, the workspace's card can fail, carrier
 * registration can lapse, and the number can be released. So the firing path
 * calls `runPreSendGates` exactly like an immediate send, and hands the
 * resulting clearance to `dispatchOutbound`.
 *
 * That is not a convention this file could forget: #331 made the clearance a
 * value only `runPreSendGates` can mint, and `dispatchOutbound` demands one, so
 * a send path that skipped the gates would not compile. The opt-out guarantee
 * in #233's acceptance criteria is satisfied by construction.
 *
 * ---------------------------------------------------------------------------
 * HELD IS NOT FAILED, AND BOTH ARE DISCLOSED
 *
 * `docs/DECISIONS.md` fixed this before the feature existed, against #325:
 * held not dropped, everything held or cancelled disclosed to the owner when it
 * happens, and time-sensitive work expiring rather than arriving late.
 *
 * The distinction is load-bearing rather than cosmetic. A HOLD means the
 * condition can clear and the message will go — a paused subscription, a
 * pending registration, an incident. A FAILURE means it never will, and saying
 * "we'll keep trying" would be a lie: an opt-out can only be lifted by the
 * customer, and a number we cannot text will not become textable by waiting.
 * `scheduledReasonRecovers` in @loonext/shared owns that classification so the
 * copy and the retry behaviour cannot disagree.
 *
 * ---------------------------------------------------------------------------
 * TALKING OVER SOMEBODY
 *
 * The one hold that is about manners rather than capability. If the customer
 * replied after this was scheduled, "still thinking about that quote?" arrives
 * after they already said yes, which reads as a robot. The row carries the
 * conversation's newest inbound at scheduling time; a newer one here means the
 * thread moved on, so it holds and asks rather than sending.
 *
 * Deliberately a HOLD and not a cancel: the owner may well still want to send
 * it, and deciding that for them is how a message silently disappears.
 */
import { AUTOMATIC_TEXT_KEYS, estimateSegments, formatNanpNumber, mergeFieldsNeeded, resolveAutomaticTextSettings, resolveLocale, SCHEDULED_HOLD_REASON_KEYS, SCHEDULED_HOLD_REASONS, scheduledReasonRecovers } from '@loonext/shared';
import type { AutomaticTextSettings, ScheduledHoldReason } from '@loonext/shared';
import type { PostgrestSingleResponse, SupabaseClient } from "@supabase/supabase-js";

import { listConversationViewers } from "../auth/conversation-audience";
import { CALENDAR_VERIFICATION_MAX_AGE_MS } from "../calendar/liveness";
import { getDb } from "../db";
import type { Env } from "../env";
import { reportHandledFailure } from "../observability/capture";
import { ApiError } from "../http/errors";
import { deliverPush } from "../notifications/deliver";
import { notifyFailedText } from "../notifications/failed-text";
import { nextSendableInstant, resolveDestinationClock, visitClock } from "./destination-clock";
import { MMS_SEGMENTS, signedMediaUrls } from "./media";
import type { ScheduledMediaFile } from "./media";
import { applySendMergeFields, resolveSendMergeFields } from "./merge";
import { SCHEDULED_DISCLOSURE_COPY } from "./scheduled-send-copy";
import { dispatchOutbound, runPreSendGates } from "./send";
import type { MessageRow } from "./types";

/**
 * One run's ceiling. Comfortably above any plausible minute — the per-workspace
 * cap is 200 live rows in total, so this only binds if many workspaces happen
 * to schedule the same minute, and the remainder simply goes on the next tick.
 */
const SCAN_LIMIT = 100;

/**
 * How long a claim is good for.
 *
 * Long enough that the gates and a carrier round trip finish inside it, short
 * enough that a worker killed mid-flight does not leave a customer's message
 * unsent for an hour. Five minutes matches the interrupted-send sweep that
 * owns the window after this one.
 */
const LEASE_SECONDS = 300;
const LATE_SEND_MS = 10 * 60 * 1000;
/** For this long a text is still the answer to what the customer wrote. */
const ANSWER_MS = 60 * 60 * 1000;

interface ScheduledRow {
  id: string;
  company_id: string;
  conversation_id: string;
  body: string;
  /** Files to send with it, already stored. */
  media?: ScheduledMediaFile[];
  send_at: string;
  claimed_at: string;
  /** Who wrote it, for {my_name}. */
  created_by?: string | null;
  inbound_watermark: string | null;
  /** #237: the job this reminds about, or null for a text a person wrote. */
  task_id: string | null;
  origin: string;
  /** D277: it answers what the customer just wrote. */
  is_answer?: boolean;
  reminder_offset_minutes?: number | null;
  /** 'pending' or 'held' as claimed; a held row is retried every minute. */
  status?: string;
  held_reason_key?: string | null;
  /** When somebody pressed Send on a text the product had written. It is theirs from then on. */
  approved_at?: string | null;
}

/** A text somebody meant to send, as opposed to one a setting sends. */
const isTheirOwn = (row: ScheduledRow) => row.origin === "human" || row.approved_at != null;

interface Destination {
  from: string;
  to: string;
  contact: { name: string | null; address: string | null; timezone: string | null; locale: string | null } | null;
  company: { name: string; locale: string | null; timezone: string };
  newestInbound: string | null;
}

type FireScheduledMessageResult =
  | { outcome: "fired"; message: MessageRow }
  | { outcome: "gone" }
  | {
      outcome: "held";
      reason_key: string;
      /** #722: the row was not already held for this reason. */
      entered: boolean;
      scheduled_message?: ScheduledRow;
    }
  | {
      outcome: "failed";
      reason_key: string;
      scheduled_message?: ScheduledRow;
    };

export interface ScheduledSendSummary {
  sent: number;
  held: number;
  failed: number;
  expired: number;
}

function unwrap<T>(
  result: PostgrestSingleResponse<T>,
  what: string,
): T {
  if (result.error) throw new Error(`${what} failed: ${result.error.message}`);
  return result.data;
}

function isScheduledReason(reason: string): reason is ScheduledHoldReason {
  return Object.hasOwn(SCHEDULED_HOLD_REASONS, reason);
}

/**
 * Which gate failure this was, in terms the owner can be told about.
 *
 * `runPreSendGates` throws `ApiError` with a code, and the mapping is
 * exhaustive over the five it can raise. An unrecognised code becomes a
 * SERVICE_UNAVAILABLE hold rather than a failure, deliberately: a gate this
 * file has not been taught about is our ignorance, and holding a message we do
 * not understand is recoverable while discarding it is not.
 */
function reasonFor(cause: unknown): ScheduledHoldReason {
  if (!(cause instanceof ApiError)) return "service_unavailable";
  switch (cause.code) {
    case "recipient_opted_out": {
      return "recipient_opted_out";
    }
    case "subscription_inactive": {
      return "subscription_inactive";
    }
    // #277: held, not failed, and with its own sentence — a paused workspace's
    // scheduled sends go out when they resume, which is the whole point of
    // pausing rather than cancelling.
    case "workspace_paused": {
      return "workspace_paused";
    }
    case "registration_pending": {
      return "registration_pending";
    }
    case "rate_limited": {
      return "rate_limited";
    }
    case "validation_failed": {
      return "invalid_destination";
    }
    default: {
      return "service_unavailable";
    }
  }
}

/** The numbers this send is between, and where the thread actually stands. */
async function resolveDestination(
  db: SupabaseClient,
  row: ScheduledRow,
): Promise<Destination | null> {
  const { data, error } = await db
    .from("conversations")
    // #291: the thread's number, resolved at SEND time. A number
    // stamped when the text was scheduled would go stale if the crew
    // corrected it in between.
    .select("contact_phone_e164,contacts(name,address,timezone,locale),phone_numbers(number_e164,status),companies(name,locale,timezone)")
    .eq("id", row.conversation_id)
    .eq("company_id", row.company_id)
    .maybeSingle();
  if (error) throw new Error(`scheduled destination lookup: ${error.message}`);

  const conversation = data as unknown as {
    contact_phone_e164: string | null;
    contacts: Destination["contact"];
    companies: Destination["company"];
    phone_numbers: { number_e164: string; status: string } | null;
  } | null;

  const to = conversation?.contact_phone_e164;
  const number = conversation?.phone_numbers;
  // A released number cannot be sent from, and the gates would not catch it —
  // they check the workspace, not which of its numbers this thread is on.
  if (!to || !number || number.status === "released") return null;

  const { data: newest, error: newestError } = await db
    .from("messages")
    .select("created_at")
    .eq("company_id", row.company_id)
    .eq("conversation_id", row.conversation_id)
    .eq("direction", "inbound")
    // A thumbs-up on an earlier text answers nothing.
    .is("reaction_to_message_id", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (newestError) {
    throw new Error(`scheduled inbound watermark: ${newestError.message}`);
  }

  return {
    from: number.number_e164,
    to,
    contact: conversation.contacts,
    company: conversation.companies,
    newestInbound: (newest)?.created_at ?? null,
  };
}

/**
 * The workspace setting for whether a reply holds this kind of text. Texts a
 * person wrote, reminders and the rating question each have their own switch.
 */
function holdsOnReply(row: ScheduledRow, settings: AutomaticTextSettings): boolean {
  if (isTheirOwn(row)) return settings.hold_scheduled_on_reply;
  if (row.origin === "reminder") return settings.hold_reminders_on_reply;
  if (row.origin === "rating") return settings.hold_rating_ask_on_reply;
  return settings.hold_scheduled_on_reply;
}

/**
 * Settings for every workspace in this run, in one read. A failed read yields
 * the defaults, which are the holding behaviour: the safe direction for a text
 * that may talk over a customer.
 */
async function loadSettings(
  db: SupabaseClient,
  rows: ScheduledRow[],
): Promise<Map<string, AutomaticTextSettings>> {
  const settings = new Map<string, AutomaticTextSettings>();
  const companyIds = [...new Set(rows.map((row) => row.company_id))];
  if (companyIds.length === 0) return settings;
  const { data, error } = await db
    .from("companies")
    .select(["id", ...AUTOMATIC_TEXT_KEYS].join(","))
    .in("id", companyIds);
  if (error) {
    console.error(`scheduled send: settings read failed, using defaults: ${error.message}`);
    return settings;
  }
  for (const company of (data ?? []) as unknown as ({ id: string } & Record<string, unknown>)[]) {
    settings.set(company.id, resolveAutomaticTextSettings(company as Partial<AutomaticTextSettings>));
  }
  return settings;
}

/**
 * The text as the customer gets it. Names, the visit and its hour fill in when it goes and
 * not when it was written, so a visit that moved meanwhile is right.
 */
async function filledIn(db: SupabaseClient, row: ScheduledRow, destination: Destination, now: Date): Promise<string> {
  if (mergeFieldsNeeded(row.body).size === 0) return row.body;
  const { contact, company, from } = destination;
  return applySendMergeFields(row.body, {
    contactName: contact?.name,
    contactAddress: contact?.address,
    businessName: company.name,
    ourNumber: formatNanpNumber(from),
    ...(await resolveSendMergeFields(db, row.body, {
      companyId: row.company_id,
      conversationId: row.conversation_id,
      jobTaskId: row.task_id ?? undefined,
      userId: row.created_by,
      timeZone: visitClock(contact?.timezone, company.timezone).timezone,
      locale: resolveLocale(contact?.locale, company.locale),
      now,
    })),
  }).trim();
}

/** Did the customer answer after this was written? */
function customerReplied(row: ScheduledRow, destination: Destination): boolean {
  if (!destination.newestInbound) return false;
  // A missing watermark means the thread had no inbound when this was
  // scheduled (the table fills it on insert), so any inbound now is newer.
  if (!row.inbound_watermark) return true;
  return (
    new Date(destination.newestInbound).getTime() >
    new Date(row.inbound_watermark).getTime()
  );
}

/**
 * #237 — is the job this reminder is about still on the books?
 *
 * THE GUARANTEE, AS OPPOSED TO THE OPTIMISATION. Regenerating a job's reminders
 * already removes them when it changes, and that is what keeps the thread strip
 * and the workspace list accurate. But it depends on every write path calling
 * the sync, and "did this edit change whether the job deserves reminders" is
 * exactly the judgement a caller will one day get wrong — silently, and only
 * visibly when a customer is told to expect somebody who is not coming.
 *
 * So the promise lives HERE, at fire time, where #233 already put every other
 * one. A reminder for a job that is done, deleted, or has reminders switched
 * off does not send, whatever the queue says.
 *
 * Completion is the `task_done_at` computed column: the source message's
 * `done_at` (D17), or the task's own when it came from a call (D64).
 *
 * Returns when the appointment starts only for a booked reminder.
 */
async function reminderSchedule(
  db: SupabaseClient,
  row: ScheduledRow,
): Promise<{ stillBooked: boolean; startsAt: string | null }> {
  const noTime = { stillBooked: true, startsAt: null };
  if (row.origin !== "reminder" || !row.task_id) return noTime;

  const { data, error } = await db
    .from("tasks")
    .select("deleted_at,reminders_off,appointment_at:task_appointment_at,appointment_on:task_appointment_on,done_state:task_done_at")
    .eq("id", row.task_id)
    .eq("company_id", row.company_id)
    .maybeSingle();
  // A read that FAILED is not evidence the job is gone. Sending is the
  // recoverable direction here — the job was booked when this was queued, and
  // a transient PostgREST error must not silently cancel somebody's reminder.
  if (error) return noTime;
  if (
    data?.deleted_at !== null ||
    data.reminders_off ||
    (data.appointment_at === null && (!data.appointment_on || (row.reminder_offset_minutes ?? 0) < 1440)) ||
    data.done_state != null
  ) {
    return { stillBooked: false, startsAt: null };
  }
  return { stillBooked: true, startsAt: data.appointment_at };
}

/**
 * Has every calendar this appointment is mirrored to proved a recent provider
 * round trip?
 *
 * No link means the task is not calendar-backed and keeps the pre-#245 path.
 * Once a live link exists, however, uncertainty fails CLOSED: an unreadable,
 * missing, disconnected, revoked, never-verified, or stale connection holds
 * the reminder. That asymmetry with `jobStillBooked` is deliberate. A failed
 * task read is weighed against the booking that originally queued the reminder;
 * a failed calendar read is exactly the silence D137 says must never be treated
 * as proof that the mirrored time is still right.
 */
async function linkedCalendarsVerifiedRecently(
  db: SupabaseClient,
  row: ScheduledRow,
  now: Date,
): Promise<boolean> {
  // What somebody sends themselves is their word, whatever the calendar says.
  if (isTheirOwn(row) || row.origin !== "reminder" || !row.task_id) return true;

  // A recent provider round trip proves only the last agreed snapshot. A live
  // outbox row means a newer local schedule is still being created, patched,
  // or unlinked, so the literal reminder is not yet safe even when the
  // connection itself is fresh. This check must precede the no-link return:
  // initial provider creates intentionally have no mapping until they commit.
  const { data: outboxData, error: outboxError } = await db
    .from("calendar_outbox")
    .select("id")
    .eq("company_id", row.company_id)
    .eq("task_id", row.task_id)
    .in("state", ["queued", "leased"])
    .limit(1);
  if (outboxError || !Array.isArray(outboxData)) return false;
  if (outboxData.length > 0) return false;

  const { data: linkData, error: linkError } = await db
    .from("task_calendar_links")
    .select("connection_id,link_state")
    .eq("company_id", row.company_id)
    .eq("task_id", row.task_id)
    .neq("link_state", "unlinked");
  if (linkError || !Array.isArray(linkData)) return false;

  const connectionIds: string[] = [];
  for (const link of linkData) {
    const value = link as {
      connection_id?: unknown;
      link_state?: unknown;
    };
    const connectionId = value.connection_id;
    // A conflict, removed event, or refused provider shape means the mirrored
    // appointment is not presently authoritative. Even a fresh connection
    // must not turn that uncertainty into a stale customer reminder.
    if (value.link_state !== "active") return false;
    if (typeof connectionId !== "string" || connectionId.length === 0) {
      return false;
    }
    if (!connectionIds.includes(connectionId)) connectionIds.push(connectionId);
  }
  if (connectionIds.length === 0) return true;

  const { data: connectionData, error: connectionError } = await db
    .from("calendar_connections")
    .select(
      "id,status,last_verified_at,revoked_at,sync_due_at,pull_lease_owner",
    )
    .eq("company_id", row.company_id)
    .in("id", connectionIds);
  if (connectionError || !Array.isArray(connectionData)) return false;

  const connections = new Map(
    connectionData.map((connection) => {
      const value = connection;
      return [value.id, value] as const;
    }),
  );
  const oldestSafeVerification =
    now.getTime() - CALENDAR_VERIFICATION_MAX_AGE_MS;

  return connectionIds.every((connectionId) => {
    const connection = connections.get(connectionId);
    if (
      connection?.status !== "active" ||
      connection.revoked_at !== null ||
      connection.pull_lease_owner !== null ||
      !connection.last_verified_at
    ) {
      return false;
    }
    const verifiedAt = Date.parse(connection.last_verified_at);
    const syncDueAt = connection.sync_due_at
      ? Date.parse(connection.sync_due_at)
      : Number.NaN;
    return (
      Number.isFinite(verifiedAt) &&
      verifiedAt >= oldestSafeVerification &&
      Number.isFinite(syncDueAt) &&
      syncDueAt > now.getTime()
    );
  });
}

/**
 * Tell the workspace a scheduled message is not going, or not going yet.
 *
 * Push only, matching the lead-chase ladder: this is news about work somebody
 * queued and is waiting on, and an email arriving tomorrow about a text that
 * should have gone this morning has already lost. Everyone who can see the
 * thread hears it — a scheduled send belongs to the workspace, and the person
 * who wrote it may be on a roof.
 */
async function disclose(
  env: Env,
  db: SupabaseClient,
  row: ScheduledRow,
  reason: ScheduledHoldReason,
): Promise<void> {
  // Keyed on the thread's NUMBER, not the thread: #106 access is per number,
  // and telling somebody a text is held on a line they cannot see would leak
  // the existence of the conversation. Looked up here rather than carried on
  // the row, because the expiry sweep discloses without resolving a
  // destination first.
  const { data: conversation, error } = await db
    .from("conversations")
    .select("phone_number_id")
    .eq("id", row.conversation_id)
    .eq("company_id", row.company_id)
    .maybeSingle();
  if (error) throw new Error(`scheduled disclosure audience: ${error.message}`);

  const viewers = await listConversationViewers(db, {
    companyId: row.company_id,
    phoneNumberId: (conversation)
      ?.phone_number_id,
  });
  if (viewers.length === 0) return;

  // Held or dead, decided once. The language is decided per reader below; this
  // is not a question about the reader, and asking it inside the composition
  // would be asking it again for every language in the audience.
  const recovers = scheduledReasonRecovers(reason);

  // Push failures are logged, not thrown. The state change has already
  // happened and the thread and the scheduled list both show the row with its
  // reason, so a dead device degrades the disclosure rather than defeating it —
  // whereas failing the run here would leave the NEXT workspace's message
  // unsent because this one's phone was unreachable.
  const failures: unknown[] = [];

  await deliverPush(env, db, {
    category: "scheduled_texts",
    companyId: row.company_id,
    failures,
    userIds: viewers.map((viewer) => viewer.user_id),
    // #430: every word of this is ours — the reason copy is written in
    // `scheduled-send-copy.ts` over the shared roster, and carries nothing the
    // customer said.
    content: { written: "us" },
    // One identity per scheduled message: a second disclosure about the SAME
    // message replaces the first rather than stacking. A held message is
    // retried every minute, and without this that is a notification a minute.
    collapseKey: `scheduled:${row.id}`,
    // #228: composed per reader. This is the one sentence about a held message
    // that arrives before anybody opens anything, so it is the last place that
    // should still be English inside an otherwise translated app.
    web: (locale) => {
      const copy = SCHEDULED_DISCLOSURE_COPY[locale];
      return {
        title: recovers ? copy.waitingTitle : copy.notSentTitle,
        body: copy.reason[reason],
        url: `${env.APP_ORIGIN}/inbox/${row.conversation_id}`,
      };
    },
  });

  if (failures.length > 0) {
    console.error(
      `scheduled send: ${failures.length} disclosure push(es) failed for ${row.id}`,
    );
  }
}

/** Hold it, and say so. */
async function hold(
  env: Env,
  db: SupabaseClient,
  row: ScheduledRow,
  reason: ScheduledHoldReason,
  notBefore?: Date,
): Promise<void> {
  const held = unwrap<{ outcome: "held" | "gone"; entered?: boolean }>(
    await db.rpc("api_hold_scheduled_message", {
      p_id: row.id,
      // #228: BOTH. The sentence is what a build that predates the key still
      // renders; the key is what a client translates. See the shared module.
      p_reason: SCHEDULED_HOLD_REASONS[reason],
      p_reason_key: SCHEDULED_HOLD_REASON_KEYS[reason],
      p_claimed_at: row.claimed_at,
      ...(notBefore && { p_not_before: notBefore.toISOString() }),
    }),
    "hold scheduled message",
  );
  // #722: told on ENTRY only. A held row is claimed again every minute, and
  // the hold RPC says whether this pass entered the state (a new hold, or a
  // new reason); telling people on every pass was the 2026-11-10 push flood.
  if (held.entered === true) await disclose(env, db, row, reason);
}

/** Fail it permanently, and say why. */
async function fail(
  env: Env,
  db: SupabaseClient,
  row: ScheduledRow,
  reason: ScheduledHoldReason,
): Promise<void> {
  unwrap(
    await db.rpc("api_fail_scheduled_message", {
      p_id: row.id,
      p_reason: SCHEDULED_HOLD_REASONS[reason],
      p_reason_key: SCHEDULED_HOLD_REASON_KEYS[reason],
      p_claimed_at: row.claimed_at,
    }),
    "fail scheduled message",
  );
  await disclose(env, db, row, reason);
}

/**
 * Everything past its horizon, expired and disclosed.
 *
 * Runs BEFORE the claim, so a message whose window closed while it was held
 * expires this tick instead of being attempted once more and expiring next
 * time — which would send it late, exactly what rule 3 forbids.
 */
async function expireStale(
  env: Env,
  db: SupabaseClient,
  now: Date,
): Promise<number> {
  const expired = unwrap<ScheduledRow[]>(
    await db.rpc("api_expire_scheduled_messages", {
      p_now: now.toISOString(),
      p_limit: SCAN_LIMIT,
    }),
    "expire scheduled messages",
  );

  for (const row of expired) {
    // The row is already expired and will not be returned again, so a failed
    // disclosure is logged rather than thrown: throwing here would abort the
    // claim below and keep every other workspace's due text from going out.
    try {
      await disclose(env, db, row, "expired");
    } catch (error) {
      void reportHandledFailure(env, "scheduled-send-expiry-notification", error, {
        ids: { scheduledMessageId: row.id },
      });
    }
  }
  return expired.length;
}

/**
 * Hold every waiting text whose author left the team or may no longer text from that
 * line, and say so. Holding them here, and not only when each comes due, means the team
 * hears about it the same minute, with time to take the text over.
 */
async function holdTextsWithoutAuthor(env: Env, db: SupabaseClient): Promise<number> {
  const held = unwrap<ScheduledRow[]>(
    await db.rpc("api_hold_scheduled_texts_without_author", { p_limit: SCAN_LIMIT }),
    "hold scheduled texts without their author",
  );
  for (const row of held) {
    // The row is already held and will not come back, so a failed notice must not stop
    // the run.
    try {
      await disclose(env, db, row, "author_lost_access");
    } catch (error) {
      void reportHandledFailure(env, "scheduled-send-author-notification", error, {
        ids: { scheduledMessageId: row.id },
      });
    }
  }
  return held.length;
}

export async function runScheduledSendJob(
  env: Env,
  now: Date = new Date(),
  db: SupabaseClient = getDb(env),
): Promise<ScheduledSendSummary> {
  const summary: ScheduledSendSummary = {
    sent: 0,
    held: await holdTextsWithoutAuthor(env, db),
    failed: 0,
    expired: await expireStale(env, db, now),
  };

  const due = unwrap<ScheduledRow[]>(
    await db.rpc("api_claim_due_scheduled_messages", {
      p_now: now.toISOString(),
      p_limit: SCAN_LIMIT,
      p_lease_seconds: LEASE_SECONDS,
    }),
    "claim due scheduled messages",
  );
  if (due.length === SCAN_LIMIT) {
    console.warn(`scheduled send: reached the claim limit of ${SCAN_LIMIT}`);
  }

  // Collected rather than thrown one at a time, so one workspace's broken
  // send does not stop every other workspace's from going out this minute
  // (#387). Thrown at the end so a broken run is still reported as one.
  const failures: string[] = [];

  const allSettings = await loadSettings(db, due);

  for (const row of due) {
    try {
      const settings =
        allSettings.get(row.company_id) ?? resolveAutomaticTextSettings(null);
      const destination = await resolveDestination(db, row);
      if (!destination) {
        await fail(env, db, row, "invalid_destination");
        summary.failed += 1;
        continue;
      }

      // It goes at any hour, whatever they wrote after it and before a calendar agrees.
      const isAnswer = row.is_answer === true && now.getTime() - Date.parse(row.send_at) < ANSWER_MS;

      if (!isAnswer && holdsOnReply(row, settings) && customerReplied(row, destination)) {
        await hold(env, db, row, "customer_replied");
        summary.held += 1;
        continue;
      }

      // #237: before the gates, because this is not a gate — it is the message
      // no longer being wanted. Running the plan/quota checks on a reminder for
      // a job that finished yesterday would be asking permission to send
      // something nobody should send.
      //
      // FAILED rather than held: a finished job does not un-finish, so there is
      // nothing to resume. `scheduledReasonRecovers` says the same, and the two
      // must agree or the row retries forever against a condition that will
      // never change.
      const reminder = await reminderSchedule(db, row);
      if (!reminder.stillBooked) {
        await fail(env, db, row, "job_no_longer_scheduled");
        summary.failed += 1;
        continue;
      }

      // #245/D137: a reminder contains a literal appointment time. For a task
      // mirrored to a provider, only a recent successful round trip makes that
      // time safe to repeat to the customer. This is a HOLD, not a failure:
      // the five-minute pull loop can verify the connection and the next sweep
      // will retry it without anybody recreating the reminder.
      if (
        !isAnswer && settings.hold_reminders_unverified_calendar &&
        !(await linkedCalendarsVerifiedRecently(db, row, now))
      ) {
        await hold(env, db, row, "calendar_unverified");
        summary.held += 1;
        continue;
      }

      if (!isAnswer && (!isTheirOwn(row) || now.getTime() - Date.parse(row.send_at) > LATE_SEND_MS)) {
        const clock = await resolveDestinationClock(db, {
          companyId: row.company_id,
          phoneE164: destination.to,
          atUtc: now,
          contactTimezone: destination.contact?.timezone ?? null,
        });
        const opensAt = clock.quiet ? nextSendableInstant(clock.timezone, clock.region, now) : null;
        if (opensAt) {
          if (reminder.startsAt && opensAt.getTime() > Date.parse(reminder.startsAt)) {
            await fail(env, db, row, "expired");
            summary.expired += 1;
          } else {
            await hold(env, db, row, "quiet_hours", opensAt);
            summary.held += 1;
          }
          continue;
        }
      }

      let clearance;
      try {
        clearance = await runPreSendGates(env, row.company_id, destination.to);
      } catch (error) {
        const reason = reasonFor(error);
        if (scheduledReasonRecovers(reason)) {
          await hold(env, db, row, reason);
          summary.held += 1;
        } else {
          await fail(env, db, row, reason);
          summary.failed += 1;
        }
        continue;
      }

      const text = await filledIn(db, row, destination, now);
      const files = row.media ?? [];
      // Nothing but the day of a visit that is gone.
      if (!text && files.length === 0) {
        await fail(env, db, row, "job_no_longer_scheduled");
        summary.failed += 1;
        continue;
      }

      // Signed before the text is claimed, so a storage outage leaves it waiting
      // rather than sent without its photos.
      const mediaUrls = await signedMediaUrls(db, files.map((file) => file.storage_path));

      // The intent becomes a real queued message and closes, in one statement.
      // A cancel that landed while the gates were running wins here: the row is
      // no longer claimable and this returns 'gone' without writing a message.
      const fired = unwrap<FireScheduledMessageResult>(
        await db.rpc("api_fire_scheduled_message", {
          p_id: row.id,
          p_segments_estimate: files.length > 0
            ? MMS_SEGMENTS
            : Math.max(1, estimateSegments(text).segments),
          p_claimed_at: row.claimed_at,
          ...(text !== row.body && { p_body: text }),
        }),
        "fire scheduled message",
      );
      // The RPC can hold or fail the text after a concurrent change.
      if (fired.outcome === "held") {
        if (!isScheduledReason(fired.reason_key) || !scheduledReasonRecovers(fired.reason_key)) {
          throw new Error(
            `fire scheduled message returned unsupported hold reason ${fired.reason_key}`,
          );
        }
        if (fired.entered) {
          await disclose(
            env,
            db,
            fired.scheduled_message ?? row,
            fired.reason_key,
          );
        }
        summary.held += 1;
        continue;
      }
      if (fired.outcome === "failed") {
        if (!isScheduledReason(fired.reason_key) || scheduledReasonRecovers(fired.reason_key)) {
          throw new Error(
            `fire scheduled message returned unsupported failure reason ${fired.reason_key}`,
          );
        }
        await disclose(
          env,
          db,
          fired.scheduled_message ?? row,
          fired.reason_key,
        );
        summary.failed += 1;
        continue;
      }
      if (fired.outcome === "gone") continue;
      if (fired.outcome !== "fired" || !fired.message) {
        throw new Error("fire scheduled message returned an invalid result");
      }

      // From here the message row exists as 'queued'. If this throws,
      // job:retry-interrupted-sends owns it — that is why the insert is
      // deliberately not rolled back on a dispatch failure.
      const message = await dispatchOutbound(env, db, fired.message, {
        from: destination.from,
        to: destination.to,
        text,
        mediaUrls,
        clearance,
      });
      if (message.status === "failed") {
        await notifyFailedText(env, db, message);
        summary.failed += 1;
      } else {
        summary.sent += 1;
      }
    } catch (error) {
      failures.push(
        `${row.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (failures.length > 0) {
    throw new Error(
      `scheduled send: ${failures.length} of ${due.length} failed — ${failures.join("; ")}`,
    );
  }
  return summary;
}
