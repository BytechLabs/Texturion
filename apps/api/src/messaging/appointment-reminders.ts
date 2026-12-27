/**
 * #237 — turning a job's due date into queued reminders.
 *
 * This module owns exactly one decision: WHEN each reminder should go, and what
 * it should say. Everything after that — firing once, running the pre-send
 * gates, holding and disclosing, expiring rather than arriving late — belongs
 * to #233's scheduled-message queue, because a reminder IS one of those rows.
 * See the migration header for why that is not a shortcut.
 *
 * THE ONE RULE THAT MUST NOT MOVE: the offset is subtracted from the
 * appointment instant, which is absolute, and the RESULT is then described in
 * the CUSTOMER's clock. It is tempting to think of "the day before at 9am" and
 * do calendar arithmetic in a timezone — that is how a reminder for a Monday
 * job lands on Saturday night across a DST boundary. `due_at` is a timestamptz;
 * an offset in minutes off an instant is exact, and `resolveDestinationClock`
 * is asked which clock to DESCRIBE it in, never to compute it.
 */
import {
  APPOINTMENT_CONFIRMED_EVENT,
  companyLocalDate,
  copyFor,
  EN_COPY,
  FR_CA_COPY,
  isAppointmentConfirmation,
  REMINDER_OFFSET_MAX_MINUTES,
  REMINDER_OFFSET_MIN_MINUTES,
  resolveLocale,
  zonedToInstant,
} from "@loonext/shared";

import type { SupabaseClient } from "@supabase/supabase-js";
import { insertConversationEvents } from "../routes/core/events";
import { unwrap, unwrapOptional } from "../routes/core/http";
import {
  lastSendableInstantBefore,
  nextSendableInstant,
  resolveDestinationClock,
} from "./destination-clock";
import { loadAutomaticTextSettings } from "./automatic-text-settings";
import { applySendMergeFields, resolveSendMergeFields } from "./merge";

const STOCK_REMINDER_OFFSETS = new Map(
  [...EN_COPY.appointmentReminders, ...FR_CA_COPY.appointmentReminders]
    .map((rule) => [rule.body, rule.offset_minutes]),
);

export interface ReminderRule {
  offset_minutes: number;
  body: string;
  enabled: boolean;
}

/** One reminder, ready for `api_sync_task_reminders`. */
export interface PlannedReminder {
  offset_minutes: number;
  body: string;
  send_at: string;
}

/**
 * Which reminders a job should have, from its due date and the workspace rules.
 *
 * Pure, so the interesting cases are testable without a database: a job in the
 * past, a job so close that the 2-hour reminder has already passed, a rule
 * switched off, an offset outside the allowed window.
 *
 * `now` is a parameter rather than `new Date()` for the same reason — and
 * because "is this reminder still in the future" is the whole of the logic.
 */
export function planReminders(input: {
  dueAt: Date | null;
  rules: readonly ReminderRule[];
  now: Date;
  /** Renders one rule's template. Injected so this stays pure. */
  render: (body: string) => string;
}): PlannedReminder[] {
  const { dueAt, rules, now, render } = input;
  if (dueAt === null || Number.isNaN(dueAt.getTime())) return [];

  return rules
    .filter((rule) => rule.enabled)
    .filter(
      (rule) =>
        rule.offset_minutes >= REMINDER_OFFSET_MIN_MINUTES &&
        rule.offset_minutes <= REMINDER_OFFSET_MAX_MINUTES,
    )
    .map((rule) => ({
      rule,
      at: new Date(dueAt.getTime() - rule.offset_minutes * 60_000),
    }))
    // A reminder whose moment has passed is simply not queued. NOT sent late
    // and not sent immediately: a job booked for two hours from now should get
    // the day-before reminder never, and firing it on creation would text
    // somebody "reminder that we're booked tomorrow" about today.
    .filter((planned) => planned.at.getTime() > now.getTime())
    .map((planned) => ({
      offset_minutes: planned.rule.offset_minutes,
      body: render(planned.rule.body),
      send_at: planned.at.toISOString(),
    }));
}

/** How long before the visit a reminder must arrive to be worth sending. */
const REMINDER_LEAD_MS = 3_600_000;

/**
 * The hour a reminder may go when its own hour is in the customer's night.
 *
 * #237's fourth acceptance criterion: "No reminder ever fires after a STOP or
 * OUTSIDE THE LEGAL SEND WINDOW." The STOP half is asked again at fire time.
 * This half has to be settled here, because nobody is there to answer it when
 * an offset lands wherever the arithmetic puts it.
 *
 * Later the same morning when that still leaves the customer an hour, so "the
 * day before" stays the day before. Otherwise back to the evening before: two
 * hours ahead of a 7am job is 5am, and 8am is after the van.
 */
function sendableReminderInstant(
  clock: { timezone: string; region: string | null },
  at: Date,
  visitAt: Date,
): Date | null {
  const opens = nextSendableInstant(clock.timezone, clock.region, at);
  if (opens === null) return at;
  if (
    companyLocalDate(clock.timezone, opens) === companyLocalDate(clock.timezone, at) &&
    visitAt.getTime() - opens.getTime() >= REMINDER_LEAD_MS
  ) {
    return opens;
  }
  return lastSendableInstantBefore(clock.timezone, clock.region, at);
}

/**
 * "Today" and "tomorrow" in a rule are written for the hour the rule names. When
 * the night moved the text to another day they would be wrong, so they become the
 * visit's own day.
 */
function namesTheVisitDay(
  body: string,
  days: { visitDay: string | null; meant: string | null; sent: string | null },
): string {
  if (days.meant === days.sent) return body;
  const word = days.meant === days.visitDay ? TODAY : TOMORROW;
  return body.replaceAll(word, "{job_day}");
}

const TODAY = /(?<!\p{L})(?:today|aujourd['’]hui)(?!\p{L})/giu;
const TOMORROW = /(?<!\p{L})(?:tomorrow|demain)(?!\p{L})/giu;

/**
 * Regenerate one job's reminders against the current rules.
 *
 * Called after every write that can change whether a job deserves reminders:
 * its due date, its completion, its deletion, its suppression flag. Cheap
 * enough to call unconditionally, which is the point — a caller that has to
 * decide whether a change is "reminder-relevant" is a caller that will one day
 * decide wrong, and the failure is silent.
 *
 * Best-effort by contract. A task write must never fail because a reminder
 * could not be queued: the job is the thing the crew is doing, and a missing
 * reminder is recoverable by touching the task again. The caller logs.
 */
export async function syncTaskReminders(
  db: SupabaseClient,
  input: {
    companyId: string;
    taskId: string;
    userId: string;
    now?: Date;
  },
): Promise<{ outcome: string; added?: number; removed?: number }> {
  const now = input.now ?? new Date();

  const task = unwrapOptional<{
    appointment_at: string | null;
    appointment_on: string | null;
    // Null for a standalone task with no conversation (#689): no thread to text.
    conversation_id: string | null;
    reminders_off: boolean;
    companies: { locale: string | null; name: string } | null;
    conversations: {
      // #291: the number the thread is with. The timezone stays the
      // contact's — a second number is not a second country.
      contact_phone_e164: string | null;
      contacts: { timezone: string | null; locale: string | null; name: string | null } | null;
    } | null;
  }>(
    await db
      .from("tasks")
      .select(
        "appointment_at:task_appointment_at,appointment_on:task_appointment_on,conversation_id,reminders_off," +
          // #291: the number the THREAD is with, not the contact's
          // primary. The timezone still comes from the contact — a
          // second number does not put somebody in a second country.
          "conversations(contact_phone_e164,contacts(timezone,locale,name)),companies(locale,name)",
      )
      .eq("id", input.taskId)
      .eq("company_id", input.companyId)
      .maybeSingle(),
    "reminder task lookup",
  );
  if (!task) return { outcome: "not_found" };

  const rules = unwrap<ReminderRule[]>(
    await db
      .from("appointment_reminder_rules")
      .select("offset_minutes,body,enabled")
      .eq("company_id", input.companyId)
      .order("offset_minutes", { ascending: false }),
    "reminder rules",
  );

  // How long a held reminder stays worth sending is the workspace's call.
  const settings = await loadAutomaticTextSettings(db, input.companyId);

  const destination = task.conversations?.contact_phone_e164;
  const appointment = task.appointment_at ? new Date(task.appointment_at) : null;
  const day = task.appointment_on;

  // The clock is resolved against the APPOINTMENT, not against now: a job three
  // weeks out may sit the other side of a DST change, and the provenance we
  // store has to be the one the reminder will be read in.
  const clock = destination
    ? await resolveDestinationClock(db, {
        companyId: input.companyId,
        phoneE164: destination,
        atUtc: appointment ?? (day ? new Date(`${day}T12:00:00Z`) : now),
        contactTimezone: task.conversations?.contacts?.timezone ?? null,
      })
    : null;

  let dueAt = appointment;
  if (day && clock) {
    const [y, m, d] = day.split("-").map(Number);
    dueAt = new Date(zonedToInstant({ y, m, d }, { h: 0, mi: 0 }, clock.timezone));
  }
  const planned: PlannedReminder[] = [];
  if (dueAt !== null && !task.reminders_off && clock && task.conversation_id) {
    const workspaceLocale = resolveLocale(null, task.companies?.locale);
    const contactLocale = resolveLocale(task.conversations?.contacts?.locale, workspaceLocale);
    const stockReminders = copyFor(contactLocale).appointmentReminders;
    const localizedRules = rules.filter((rule) => rule.enabled && (!day || rule.offset_minutes >= 1440)).map((rule) => {
      const stockOffset = STOCK_REMINDER_OFFSETS.get(rule.body);
      const stock = stockReminders.find((defaultRule) => defaultRule.offset_minutes === stockOffset);
      return stock ? { ...rule, body: stock.body } : rule;
    });
    // Planned with the owner's words still unfilled: which day they may name
    // depends on when the text can go.
    const moved = planReminders({ dueAt, rules: localizedRules, now, render: (body) => body }).flatMap((reminder) => {
      const at = new Date(reminder.send_at);
      const legal = sendableReminderInstant(clock, at, dueAt);
      if (legal === null) return [];
      const visitDay = day ?? companyLocalDate(clock.timezone, dueAt);
      return [{
        ...reminder,
        stock: STOCK_REMINDER_OFFSETS.has(reminder.body),
        body: namesTheVisitDay(reminder.body, {
          visitDay,
          meant: companyLocalDate(clock.timezone, at),
          sent: companyLocalDate(clock.timezone, legal),
        }),
        send_at: legal.toISOString(),
      }];
    })
      // Shifting back can land in the past — a job booked this morning for
      // 7am tomorrow has no legal slot left for its 2-hour reminder. The
      // future filter runs again rather than being trusted from before the
      // shift, because the shift is what can invalidate it.
      .filter((reminder) => new Date(reminder.send_at).getTime() > now.getTime());

    for (const { stock, ...reminder } of moved) {
      const ctx = await resolveSendMergeFields(db, reminder.body, {
        companyId: input.companyId,
        conversationId: task.conversation_id,
        jobTaskId: input.taskId,
        userId: input.userId,
        timeZone: clock.timezone,
        locale: stock ? contactLocale : workspaceLocale,
        now,
      });
      planned.push({
        ...reminder,
        body: applySendMergeFields(reminder.body, {
          ...ctx,
          contactName: task.conversations?.contacts?.name,
          businessName: task.companies?.name,
        }),
      });
    }
  }

  const result = unwrap<{ outcome: string; added?: number; removed?: number }>(
    await db.rpc("api_sync_task_reminders", {
      p_company_id: input.companyId,
      p_task_id: input.taskId,
      p_user_id: input.userId,
      p_reminders: planned,
      // A job with no destination still needs its reminders CLEARED, and the
      // RPC's columns are NOT NULL — so the fallback is the workspace's own
      // clock on a call that is only ever passing an empty array.
      p_clock_timezone: clock?.timezone ?? "UTC",
      p_clock_source: clock?.source ?? "company",
      p_expires_at: new Date(
        (dueAt ?? now).getTime() + settings.reminder_expiry_hours * 3_600_000,
      ).toISOString(),
    }),
    "sync task reminders",
  );
  return result;
}

/**
 * #237 — "Reply C to confirm", answered.
 *
 * ONLY CONFIRMS A JOB THE CUSTOMER WAS ACTUALLY ASKED ABOUT. The obvious
 * version marks the conversation's next due-dated task confirmed on any
 * matching reply, and it is wrong in the direction that matters: a customer
 * saying "ok" in an unrelated exchange would silently mark a job confirmed, and
 * a dispatcher would then trust it. So this requires a reminder for that job to
 * have been SENT — the question has to have been asked before an answer can
 * mean anything.
 *
 * The caller runs this only on a message the carrier keyword layer did not
 * claim; see `inbound.ts` for why that ordering is load-bearing rather than
 * tidy.
 *
 * Returns the task id when something was confirmed, so a caller can decide
 * whether to say anything. Nothing is texted back either way: "thanks for
 * confirming" is a second message the customer did not ask for, on a thread
 * they have already dealt with, and it costs a segment every time. The crew
 * needs to know; the customer already does.
 */
export async function confirmAppointmentFromReply(
  db: SupabaseClient,
  input: { companyId: string; conversationId: string; messageId: string; body: string },
): Promise<string | null> {
  if (!isAppointmentConfirmation(input.body)) return null;

  // The jobs this thread has been reminded about, soonest first. Ordered by
  // the reminder's send_at rather than the job's due_at because the question
  // was asked at that moment — if two jobs are queued on one thread, the reply
  // answers the one they were most recently asked about.
  const sent = unwrap<{ task_id: string | null }[]>(
    await db
      .from("scheduled_messages")
      .select("task_id")
      .eq("company_id", input.companyId)
      .eq("conversation_id", input.conversationId)
      .eq("origin", "reminder")
      .eq("status", "sent")
      .not("task_id", "is", null)
      .order("send_at", { ascending: false })
      .limit(1),
    "reminded jobs lookup",
  );
  const taskId = sent[0]?.task_id ?? null;
  if (!taskId) return null;

  const result = unwrap<{ outcome: string }>(
    await db.rpc("api_confirm_task", {
      p_company_id: input.companyId,
      p_task_id: taskId,
      p_by: "customer",
    }),
    "confirm task",
  );
  // 'already' is a customer replying twice, or replying to both reminders.
  // They confirmed once; saying so twice in the timeline would be noise.
  if (result.outcome === "already") await countReplyAsRead(db, input, taskId);
  if (result.outcome !== "confirmed") return null;

  // #554: through the TYPED helper, so a type the union cannot express is a
  // compile error rather than a caught-and-logged runtime one. The hand-rolled
  // insert that used to be here is how 'appointment_confirmed' shipped without
  // ever being added to the enum, and how it stayed that way.
  //
  // STILL THROWS, unlike its twin in job-ratings.ts, and the difference is not an
  // oversight. #237 argues the case for throwing here — "swallowing the event
  // error would leave the crew with a confirmed job and no line saying who
  // confirmed it" — and it costs nothing, because the caller
  // (messaging/inbound.ts) discards this function's result and nothing runs after
  // it. Ratings are the opposite shape: `escalatePoorRating` runs on the value
  // that function returns, so a throw there loses the alert as well as the row,
  // and the alert is the point of the feature. Same bug, two callers, two
  // answers.
  await insertConversationEvents(db, [
    {
      company_id: input.companyId,
      conversation_id: input.conversationId,
      actor_user_id: null, // the customer, who has no user row
      type: APPOINTMENT_CONFIRMED_EVENT,
      payload: { task_id: taskId },
    },
  ]);
  await countReplyAsRead(db, input, taskId);

  return taskId;
}

/**
 * A reminder waits when the customer wrote after it was planned, so it can't
 * talk over them. The yes a reminder asked for is no such thing, so the visit's
 * other reminders go out as planned. Anything written after the yes still holds.
 */
async function countReplyAsRead(
  db: SupabaseClient,
  input: { companyId: string; messageId: string },
  taskId: string,
): Promise<void> {
  const reply = unwrapOptional<{ created_at: string }>(
    await db
      .from("messages")
      .select("created_at")
      .eq("company_id", input.companyId)
      .eq("id", input.messageId)
      .maybeSingle(),
    "confirming reply lookup",
  );
  if (!reply) return;
  const { error } = await db
    .from("scheduled_messages")
    .update({ inbound_watermark: reply.created_at })
    .eq("company_id", input.companyId)
    .eq("task_id", taskId)
    .eq("origin", "reminder")
    .in("status", ["pending", "held"]);
  if (error) throw new Error(`confirmed reminders still wait: ${error.message}`);
}
