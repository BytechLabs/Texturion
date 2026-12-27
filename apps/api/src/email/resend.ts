import { SUPPORT_EMAIL } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import { getDb } from "../db";
import type { Env } from "../env";
import { rigResendBudgetRefused } from "../environments/policy";
import { fetchWithDeadline } from "../http/deadline";
import { captureEvent, reportHandledFailure, SYSTEM_DISTINCT_ID } from "../observability/capture";
import { hashToken } from "../public-links/tokens";
import { amazonConfigured, AmazonRefusedError, sendThroughAmazon } from "./amazon";
import type { OutgoingEmail } from "./amazon";
import { emailTextFooter } from "./html";

export interface SendEmailInput {
  /** One address or several. Each address gets its own message. */
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  /** Language of the shared service footer. */
  locale?: Locale;
  /**
   * Per-send Reply-To override (e.g. the contact form sets it to the
   * submitter so support can reply directly). When absent, the env-level
   * RESEND_REPLY_TO applies; when that is unset too, replies fall back to the
   * shared support address rather than to the unmonitored sender (#252).
   */
  replyTo?: string;
  /**
   * Extra SMTP headers Resend should stamp on the message, e.g.
   * `List-Unsubscribe` on recurring notification emails.
   */
  headers?: Record<string, string>;
  /** Names the email, so that a retry within a day never sends it twice. */
  idempotencyKey?: string;
  /**
   * D266: the reader's phone gets the same news as a push. When Amazon won't
   * take it, it is not sent through Resend: there are hundreds of these a day,
   * and they would use up the allowance that sign-in codes and bills need.
   */
  pushCarriesIt?: boolean;
  /**
   * What kind of message this is, which decides whether the service footer
   * belongs on it (#252).
   *
   * Transactional messages get the service footer centrally. Commercial
   * messages carry their own sender identification and unsubscribe link.
   *
   * Defaulted rather than required because transactional is the overwhelming
   * majority and a wrong default there is silent; `commercial-footer.test.ts`
   * is what stops the next commercial sender from inheriting it by omission.
   */
  kind?: "transactional" | "commercial";
  /**
   * #252 — STREAM SEPARATION. True for the handful of messages a customer
   * cannot afford to miss: your payment failed, your number is released in
   * thirty days, it is released in three, it is gone.
   *
   * "Critical account mail should not share a sending reputation with routine
   * notification volume. Losing the second must not take down the first."
   * Routine notification mail is the high-volume stream — a customer texted
   * you, fired all day — and it is the one whose bounces and complaints
   * accumulate. If it poisons the domain, the message that costs somebody
   * their business number goes down with it.
   *
   * The SEAM is here; the separation is a DNS action. `RESEND_FROM_CRITICAL`
   * is optional and falls back to `RESEND_FROM`, so today this changes
   * nothing — and the day a second authenticated subdomain exists, one secret
   * routes every message already classified below through it. Deciding WHICH
   * messages are critical is the part that needed judgement, and it is done
   * and tested rather than waiting on a DNS record.
   */
  critical?: boolean;
}

export interface SentEmail {
  /**
   * Resend's or Amazon's id (the first one, for several recipients), or null when
   * no request was made: every recipient was suppressed, or the day's alerts are
   * used up. Null is a real outcome rather than a failure: there is nothing wrong
   * and nothing to retry (#386).
   */
  id: string | null;
}

const DEFAULT_RESEND_API_BASE = "https://api.resend.com";

/** The most messages Resend takes in one batch. */
const MAX_BATCH = 100;

class ResendRefusedError extends Error {
  constructor(status: number, body: string) {
    super(`Resend send failed: HTTP ${status}${body ? ` — ${body.slice(0, 500)}` : ""}`);
    this.name = "ResendRefusedError";
  }
}

export class RigResendBudgetError extends Error {
  constructor() {
    super("The rig's daily Resend allowance is exhausted");
    this.name = "RigResendBudgetError";
  }
}

/**
 * D142: the rig sends through its guard, which holds the only key and keeps
 * recipients to Resend's test addresses. Unset everywhere else.
 */
function resendEndpoint(env: Env, path: "/emails" | "/emails/batch"): string {
  return `${env.RESEND_API_BASE ?? DEFAULT_RESEND_API_BASE}${path}`;
}

/**
 * Sends every email of the product, through Amazon with Resend behind it, or
 * through Resend alone where Amazon isn't set up (D266). Plain `fetch`, no
 * vendor SDK. Sender comes from RESEND_FROM; Reply-To comes from
 * RESEND_REPLY_TO (alert copy says "reply to this email", so replies must
 * land in a monitored inbox, not the no-reply sender) unless a send
 * overrides it. Throws on any non-2xx so callers (webhook handlers, crons)
 * surface failures into their retry machinery instead of silently dropping
 * notifications.
 */
export async function sendEmail(
  env: Env,
  input: SendEmailInput,
): Promise<SentEmail> {
  // #386: never write to an address that hard-bounced or reported us as spam.
  //
  // This is the whole shared-fate fix. One crew member's dead mailbox bounces
  // every notification forever, and those bounces accumulate against OUR
  // sending domain rather than against that customer — so one stale address
  // degrades delivery for every workspace we have. Continuing to mail somebody
  // who pressed "spam" is the fastest route to a blocklist there is.
  const to = Array.isArray(input.to) ? input.to : [input.to];
  const deliverable = await filterSuppressed(env, to);
  if (deliverable.length === 0) {
    // Every recipient is suppressed. Not an error — there is nothing wrong and
    // nothing to retry, and throwing would fail a webhook or a cron over a
    // mailbox we already know is gone.
    return { id: null };
  }

  /**
   * #252: a Reply-To is ALWAYS stamped, and the last resort is the address a
   * human reads rather than nothing at all.
   *
   * Five customer-facing emails tell the reader to "reply to this email", and
   * two of them are the only stated way to undo an irreversible workspace
   * deletion. Whether that instruction was true used to depend on an OPTIONAL
   * secret: with `RESEND_REPLY_TO` unset, replies went to the `notifications@`
   * sender, which nobody reads. Nothing failed and nothing warned — the copy
   * simply became a lie, on the one path where being ignored costs a customer
   * their workspace.
   *
   * A default cannot be wrong in a way that hurts: the worst case is a reply
   * reaching a monitored address the operator did not configure. The secret is
   * still honoured when set, so a deployment that routes support elsewhere
   * keeps deciding for itself.
   */
  const replyTo = input.replyTo ?? env.RESEND_REPLY_TO ?? SUPPORT_EMAIL;
  const messages = deliverable.map((address): OutgoingEmail => ({
    // #252: the critical stream, when one is configured. Unset falls back
    // to the single sender, so an environment without the second subdomain
    // behaves exactly as it did.
    from:
      input.critical === true
        ? (env.RESEND_FROM_CRITICAL ?? env.RESEND_FROM)
        : env.RESEND_FROM,
    to: [address],
    // Names people typed can hold line breaks, and a subject is one line.
    subject: input.subject.replaceAll(/\s+/g, " ").trim(),
    html: input.html,
    // #252: the same footer as the HTML part, appended HERE rather than by
    // each builder. `emailLayout` frames every html body centrally and the
    // text bodies were hand-written one by one, which is why the label
    // existed in one MIME part and not the other. A per-builder footer is one
    // somebody forgets on the send that matters.
    text: input.kind === "commercial" ? input.text : input.text + emailTextFooter(input.locale),
    reply_to: replyTo,
    ...(input.headers === undefined ? {} : { headers: input.headers }),
  }));
  if (!amazonConfigured(env)) return { id: await sendThroughResend(env, messages, input.idempotencyKey) };
  if (input.pushCarriesIt === true && !(await alertsLeftToday(env, messages.length))) return { id: null };
  return { id: await sendEachThroughAmazon(env, messages, input) };
}

/** One message per address, so a bounce or a spam report is about one person. */
async function sendThroughResend(env: Env, messages: OutgoingEmail[], idempotencyKey?: string): Promise<string | null> {
  // A batch is a single request that Resend takes or refuses as a whole.
  let first: string | null = null;
  for (let start = 0; start < messages.length; start += MAX_BATCH) {
    // Each request has a key of its own, so a retry repeats none of them.
    const key = start === 0 ? idempotencyKey : `${idempotencyKey}:${start}`;
    const id = await postMessages(env, messages.slice(start, start + MAX_BATCH), idempotencyKey ? key : undefined);
    first ??= id;
  }
  return first;
}

/**
 * Amazon takes one message at a time, so some can go out while others don't.
 * With a key the failure is thrown, because the caller's next try skips the
 * people who got it. Without one it is only reported, or they would get the
 * same email twice.
 */
async function sendEachThroughAmazon(
  env: Env,
  messages: OutgoingEmail[],
  { idempotencyKey, pushCarriesIt }: SendEmailInput,
): Promise<string | null> {
  const results = await Promise.allSettled(messages.map(async (message) => {
    if (idempotencyKey === undefined) return sendOne(env, message, pushCarriesIt);
    const key = await hashToken(`${idempotencyKey}:${message.to[0]}`);
    return sendOnce(env, key, () => sendOne(env, message, pushCarriesIt, key));
  }));
  const sent = results.filter((result) => result.status === "fulfilled");
  const failed = results.filter((result) => result.status === "rejected");
  if (failed.length > 0 && (sent.length === 0 || idempotencyKey !== undefined)) throw failed[0].reason;
  for (const { reason } of failed) void reportHandledFailure(env, "email-amazon-partial", reason);
  return sent[0]?.value ?? null;
}

/**
 * D266: alerts share an Amazon account with sign-in codes and bills, and its
 * spend limit pauses all of them together. At $0.10 for 1,000 this many a day
 * is about $15 a month, which leaves the rest of the $20 to the others.
 */
const ALERT_EMAILS_PER_DAY = 5000;

/** Counts these alerts, and says whether they still fit in the day. */
async function alertsLeftToday(env: Env, count: number): Promise<boolean> {
  const { data, error } = await getDb(env).rpc("api_count_alert_emails", { p_count: count });
  if (error) {
    void reportHandledFailure(env, "email-alert-count", new Error(error.message));
    return true;
  }
  // Said once a day, by the alert that crosses the line.
  if (data > ALERT_EMAILS_PER_DAY && data - count <= ALERT_EMAILS_PER_DAY) {
    void reportHandledFailure(env, "email-alerts-used-up", new Error(`${ALERT_EMAILS_PER_DAY} alerts were emailed today. The rest go out as a push only.`));
  }
  return data <= ALERT_EMAILS_PER_DAY;
}

/** Through Amazon, and through Resend when Amazon answers that it won't take it. */
async function sendOne(env: Env, message: OutgoingEmail, pushCarriesIt?: boolean, key?: string): Promise<string | null> {
  try {
    const id = await sendThroughAmazon(env, message);
    void captureEvent(env, "email_sent", SYSTEM_DISTINCT_ID, {});
    return id;
  } catch (error) {
    if (!(error instanceof AmazonRefusedError) || pushCarriesIt === true) throw error;
    void reportHandledFailure(env, "email-amazon-refused", error);
    return sendThroughResend(env, [message], key);
  }
}

/**
 * Amazon has no key of its own that keeps a retry from sending an email twice,
 * so the database holds it. When the database can't be asked, the email goes
 * out: a bill that comes twice is better than one that never comes.
 */
async function sendOnce(env: Env, key: string, send: () => Promise<string | null>): Promise<string | null> {
  const db = getDb(env);
  const claim = await db.rpc("api_claim_email_send", { p_key: key });
  if (claim.error) {
    void reportHandledFailure(env, "email-claim", new Error(claim.error.message));
    return send();
  }
  // The id of the email that already went out, or "" while it is on its way.
  if (claim.data === "") throw new Error("Email send failed: another attempt is still sending it.");
  if (claim.data !== null) return claim.data;

  const finish = async (id: string | null) => {
    const { error } = await db.rpc("api_finish_email_send", { p_key: key, p_message_id: id });
    if (error) void reportHandledFailure(env, "email-claim", new Error(error.message));
  };
  try {
    const id = await send();
    await finish(id);
    return id;
  } catch (error) {
    // After a timeout the claim stays, because the email may have gone out.
    if (error instanceof AmazonRefusedError || error instanceof ResendRefusedError) await finish(null);
    throw error;
  }
}

/** Sends one request, and returns the id Resend gave its first message. */
async function postMessages(env: Env, messages: unknown[], idempotencyKey?: string): Promise<string> {
  const isBatch = messages.length > 1;
  const response = await fetchWithDeadline(resendEndpoint(env, isBatch ? "/emails/batch" : "/emails"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify(isBatch ? messages : messages[0]),
  }, 10_000);

  if (!response.ok) {
    // Resend error bodies are JSON `{ name, message }`; keep whatever we got
    // for the thrown message but never let a broken body mask the status.
    const body = await response.text().catch(() => "");
    if (rigResendBudgetRefused(env, response)) throw new RigResendBudgetError();
    throw new ResendRefusedError(response.status, body);
  }

  const payload = await response.json<{ id?: unknown; data?: { id?: unknown }[] }>();
  const id = isBatch ? payload.data?.[0]?.id : payload.id;
  if (typeof id !== "string") {
    throw new TypeError("Resend send failed: response carried no email id.");
  }

  // The denominator for PostHog's bounce and complaint rates: one event per
  // message. Never awaited, so it cannot be the reason a send is reported failed.
  void Promise.all(messages.map(() => captureEvent(env, "email_sent", SYSTEM_DISTINCT_ID, {})));

  return id;
}


/**
 * Drop addresses we are not allowed to write to.
 *
 * Our own inbox is never dropped: nobody can sign in as it to clear it, and
 * support and abuse messages would go nowhere.
 *
 * One query for the whole recipient list rather than one per address: email is
 * low volume, but a fan-out to a ten-person crew should not be ten round trips
 * on the inbound webhook's latency budget.
 *
 * A LOOKUP FAILURE SENDS ANYWAY, deliberately. The suppression list protects
 * our domain reputation over a long horizon; a database blip must not be the
 * reason a customer never learns their payment failed. Failing open costs a
 * handful of bounces, failing closed costs the message.
 */
async function filterSuppressed(env: Env, to: string[]): Promise<string[]> {
  if (to.length === 0) return [];
  try {
    const { data, error } = await getDb(env)
      .from("email_suppressions")
      .select("email")
      .in("email", to.map((address) => address.trim().toLowerCase()))
      .is("cleared_at", null);
    if (error) throw new Error(error.message);
    const blocked = new Set((data ?? []).map((row) => row.email));
    return to.filter((address) => address === SUPPORT_EMAIL || !blocked.has(address.trim().toLowerCase()));
  } catch (error) {
    void reportHandledFailure(env, "email-suppression-lookup", error);
    return to;
  }
}
