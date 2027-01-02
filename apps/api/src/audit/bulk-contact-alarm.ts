/**
 * #345 / #231 / #497 — tell the owner when somebody takes the customer data.
 *
 * #231 named the reason plainly: *"A contact export or mass delete is the
 * departing-employee signature. Log it, and notify the owner when it happens."*
 * The log half is the audit row beside every call to this. This is the other
 * half, and it is the only PROACTIVE thing in the audit system — everything else
 * waits to be read by somebody who already suspects something.
 *
 * That asymmetry is the point. An audit log answers questions; it does not raise
 * them. A workspace owner is not reading /settings/audit-log on an ordinary
 * Tuesday, and the whole customer list leaving on an ordinary Tuesday is exactly
 * the case worth knowing about within the hour rather than during an
 * investigation three weeks later.
 *
 * NEVER FIRES FOR THE OWNER'S OWN EXPORT. They know; they just did it. An alert
 * that mostly reports the owner to themselves is an alert they filter, and then
 * it is not there for the one that matters. That is the whole discipline #231
 * asked for — *"must not be so chatty that a legitimate migration buries the one
 * that matters"* — and it is why this takes the actor rather than reading it
 * from a context.
 *
 * BEST EFFORT, ALWAYS. The export already happened and already has its audit
 * row; a mail failure must not turn a successful download into a 500. Anything
 * that goes wrong here is logged for us and invisible to the customer.
 *
 * ONE EMAIL AN HOUR for each person and kind of action. `claim_bulk_contact_notice`
 * adds small actions up over a day, so ten exports of ten reach the threshold the
 * same as one of a hundred, and carries what happened inside the hour into the next
 * email.
 *
 * COUNTS, NEVER CONTENT. The email says how many rows moved and who moved them.
 * It cannot say which customers, because this is the one email in the product
 * most likely to be forwarded outside the workspace.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { readerOf, sendWords } from "../email/readers";
import type { WriteEmail } from "../email/readers";
import type { Env } from "../env";
import { afterResponse } from "../http/after-response";
import { captureException } from "../observability/capture";

/** What happened to the contacts, in the words the email uses. */
export type BulkContactEvent =
  | "exported"
  | "bulk_deleted"
  | "workspace_exported"
  // #304: one customer's whole correspondence, taken out as a document.
  // Narrower than the workspace dump and the same class of act — it is the
  // record of one relationship leaving the product, and the owner should
  // hear about it for the same reason.
  | "history_exported";

export interface BulkContactAlarm {
  companyId: string;
  /** Who did it. Compared against the owner, and named in the email. */
  actorUserId: string;
  event: BulkContactEvent;
  /**
   * How many contact rows were involved. Ignored for `workspace_exported`,
   * which is built asynchronously and has no count at request time — and does
   * not need one, because "everything the business holds" is not a quantity
   * anybody needs told.
   */
  count: number;
}

/**
 * Below this, say nothing. A member exporting a handful of rows is somebody
 * looking something up, not somebody taking the list — and an alert that fires
 * on a three-row export teaches the owner to ignore the one that fires on three
 * thousand.
 *
 * Deliberately low rather than clever: a real theft is orders of magnitude
 * above it, and the failure mode of setting it too low (a few extra emails) is
 * far cheaper than setting it too high (silence on the one that counts).
 */
export const BULK_CONTACT_ALARM_MIN_ROWS = 25;

/**
 * Fire-and-forget: schedules the alarm and returns immediately.
 *
 * The export route streams a CSV a person is waiting on, and this does a
 * company read, two auth lookups and an email send. Awaiting all of that before
 * the first byte would make every export slower for everybody so that a rare
 * email arrives a second sooner — and an email outage would turn a working
 * download into a timeout. `waitUntil` is the Workers answer: the response goes
 * now, the mail goes after.
 */
export function alarmOnBulkContactAccess(
  c: { executionCtx: { waitUntil: (promise: Promise<unknown>) => void } },
  env: Env,
  db: SupabaseClient,
  alarm: BulkContactAlarm,
): void {
  const work = deliver(env, db, alarm);
  afterResponse(c, work);
}

export function alarmWords(told: {
  event: BulkContactAlarm["event"];
  actor: string;
  company: string;
  count: number;
  actions: number;
  auditLog: string;
}): WriteEmail {
  const { event, actor, company, count, actions, auditLog } = told;
  return (locale) => {
    if (locale === "fr-CA") {
      const did = {
        workspace_exported: `a demandé une exportation complète de ${company}`,
        history_exported: `a exporté l’historique des messages d’un client de ${company}`,
        exported: `a téléchargé ${count} contacts de ${company}`,
        bulk_deleted: `a supprimé ${count} contacts de ${company}`,
      }[event];
      return {
        subject: `${actor} ${did}`,
        text: [
          `${actor} ${did}${actions > 1 ? ` (${actions} fois depuis le dernier courriel)` : ""}.`,
          "Si c’était prévu, vous n’avez rien à faire. Sinon, retirez cette personne de l’équipe sans " +
            "attendre, ou répondez à ce courriel et nous vous aiderons.",
          `Voir ce qui a été fait : ${auditLog}`,
          "Si cela se répète dans l’heure, ce sera noté au même endroit, sans autre courriel.",
        ].join("\n\n"),
      };
    }
    const did = {
      workspace_exported: `requested a full export of ${company}`,
      history_exported: `exported a customer's message history from ${company}`,
      exported: `downloaded ${count} contacts from ${company}`,
      bulk_deleted: `deleted ${count} contacts from ${company}`,
    }[event];
    return {
      subject: `${actor} ${did}`,
      text: [
        `${actor} ${did}${actions > 1 ? ` (${actions} times since the last email)` : ""}.`,
        "If you expected this, there is nothing to do. If not, take that person off the team right " +
          "away, or reply to this email and we'll help.",
        `See what was done: ${auditLog}`,
        "If they do it again in the next hour, it is noted in the same place without another email.",
      ].join("\n\n"),
    };
  };
}

async function deliver(
  env: Env,
  db: SupabaseClient,
  alarm: BulkContactAlarm,
): Promise<void> {
  try {
    const { data: companyRows, error: companyError } = await db
      .from("companies")
      .select("id,name,owner_user_id")
      .eq("id", alarm.companyId)
      .limit(1);
    if (companyError) throw new Error(companyError.message);
    const company = companyRows?.[0] as
      | { id: string; name: string; owner_user_id: string }
      | undefined;
    if (!company) return;

    // The owner doing it themselves is not news.
    if (company.owner_user_id === alarm.actorUserId) return;

    // #497: the threshold is about telling a lookup from a theft, and a
    // WORKSPACE export is never a lookup — it is every contact, message and
    // call the business holds, by definition. #304: one customer's whole history
    // is not a lookup either, whatever its size.
    const countsContacts = alarm.event === "exported" || alarm.event === "bulk_deleted";
    const noticeKey = {
      p_company_id: alarm.companyId,
      p_actor_user_id: alarm.actorUserId,
      p_event: alarm.event,
    };
    const claim = await db.rpc("claim_bulk_contact_notice", {
      ...noticeKey,
      p_count: alarm.count,
      p_min_count: countsContacts ? BULK_CONTACT_ALARM_MIN_ROWS : 0,
    });
    if (claim.error) throw new Error(claim.error.message);
    const notice = claim.data as { send: boolean; count: number; actions: number };
    if (!notice.send) return;

    const [owner, actorResult] = await Promise.all([
      readerOf(db, company.owner_user_id),
      db.auth.admin.getUserById(alarm.actorUserId),
    ]);
    if (!owner) return;

    // The actor's email rather than their display name: a display name is
    // editable by the person it describes, and this is the one email where that
    // matters. Falls back to the id, which is still enough to act on.
    const actor = actorResult.data?.user?.email ?? alarm.actorUserId;
    await sendWords(env, [owner.email], owner.locale, alarmWords({
      event: alarm.event,
      actor,
      company: company.name,
      count: notice.count,
      actions: notice.actions,
      auditLog: `${env.APP_ORIGIN}/settings/audit-log`,
    }));
  } catch (error) {
    // Loud for us, invisible to the customer — the same posture as a failed
    // audit write, and for the same reason: the action succeeded and must not
    // be undone, but a missing alarm is not something to swallow silently.
    void captureException(
      env,
      `bulk contact alarm failed for ${alarm.companyId}/${alarm.event}: ${ 
        error instanceof Error ? error.message : String(error)}`,
      { source: "api", level: "warning" },
    );
  }
}
