/**
 * #232 / D124 — the "Text us" widget's server intake.
 *
 * A public write endpoint, embedded on OTHER PEOPLE'S websites, that spends our
 * money per use. The issue's own devil's advocate is the design brief: build it
 * locked down or do not build it. So the layers come first and the feature is
 * what is left over.
 *
 * ## The order, and why each one is where it is
 *
 *   1. HONEYPOT. A `website` field humans never see. A bot that fills it gets
 *      the same answer as everybody else and nothing happens — it never learns
 *      it was dropped.
 *   2. PER-CONNECTION RATE. `VERIFY_RATE_LIMITER`, the SPEC §10 idiom, keyed on
 *      the network of the CF-Connecting-IP the edge stamps. The only thing between a script and
 *      unlimited attempts, because there is no account to key on.
 *   3. TURNSTILE, when configured. Server-side siteverify, failing closed.
 *   4. THE SEND GATES. `runPreSendGates` — kill switch, AUP ladder,
 *      subscription, NANP, and the OPT-OUT check. A stranger who once texted
 *      STOP to this workspace's number must not receive a code because they
 *      typed their number into a form.
 *   5. THE BUDGETS. `api_claim_widget_verification`, a guarded claim that
 *      counts TEXTS SENT rather than conversations opened — an abandoned code
 *      still cost a segment.
 *
 * Only then does anything cost money.
 *
 * ## One answer for every refusal
 *
 * Wrong company, closed workspace, capped, throttled, opted out — the visitor
 * is told the same thing. They are standing on a plumber's website and can do
 * nothing with a distinction; a caller who CAN distinguish them has an oracle
 * for which numbers have been targeted and which workspaces exist.
 *
 * The one exception is the rate limit, which says "wait a moment", because that
 * is advice a real person can act on and it reveals only that they themselves
 * pressed the button too often.
 */
import { randomInt } from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { errorResponse } from "../http/errors";
import { afterResponse } from "../http/after-response";
import { verifyTurnstile, widgetCaptchaKeys } from "../http/turnstile";
import { finishThreadedInbound, INBOUND_COMPANY_COLUMNS, inboundNotificationLimits } from "../messaging/inbound";
import type { InboundCompany, InboundThreadResult } from "../messaging/inbound";
import { runPreSendGates, sendSystemText } from "../messaging/send";
import { sendWidgetBudgetNotice } from "../notifications/widget-budget";
import { reportHandledFailure } from "../observability/capture";
import { callerIp, callerNetwork } from "../public-links/guard";
import { resolveWidgetNumber } from "./widget-number";

/**
 * How long a code is good for.
 *
 * Ten minutes: long enough for a phone in another room, short enough that a
 * code read over somebody's shoulder is worthless by the time it is used.
 */
export const WIDGET_CODE_TTL_SECONDS = 600;

/**
 * How many codes one workspace's widget may send in a day.
 *
 * The cost ceiling, and it counts TEXTS rather than conversations. Fifty is far
 * above what a trades business's website produces and low enough that a bot
 * pointed at one customer's widget costs us a rounding error before it stops.
 */
export const WIDGET_CODES_PER_COMPANY_PER_DAY = 50;

/**
 * How many codes one NUMBER may receive in a day, across every workspace.
 *
 * Spans companies deliberately. Without it, the widget is a way to text one
 * person once per workspace, and the whole platform becomes the amplifier.
 */
export const WIDGET_CODES_PER_NUMBER_PER_DAY = 5;

/** One connection's share of a workspace's day. */
export const WIDGET_CODES_PER_NETWORK_PER_DAY = 5;

/** The ordinary "I didn't get it" press, bounded. */
export const WIDGET_RESEND_SECONDS = 60;

/** Wrong guesses before the code is dead. */
export const WIDGET_MAX_ATTEMPTS = 5;

const startSchema = z.object({
  /**
   * The embed's own key, NOT a workspace id.
   *
   * `auth/company.test.ts` refuses a company id read off a request body, and it
   * is right about more than the rule: an internal identifier published in
   * every customer's page source cannot be rotated when it is abused, because
   * it IS the workspace. A key is public by design, grants nothing on its own,
   * and an owner can replace it.
   */
  widgetKey: z.uuid(),
  /** As typed by the visitor; normalised below before anything is stored. */
  phone: z.string().trim().min(7).max(20),
  /** Honeypot — rendered invisibly by the widget; humans never fill it. */
  website: z.string().max(400).optional(),
  turnstileToken: z.string().min(1).max(4096).optional(),
  /** The button's language. A copy loaded before it sent one reads English. */
  lang: z.string().max(20).optional(),
});

export type WidgetStartBody = z.infer<typeof startSchema>;

/**
 * E.164, or null.
 *
 * Deliberately strict and deliberately NOT a parser for every format on earth:
 * a widget sends a number a person typed into one field, and the answer to
 * "that is not a number we can text" is to say so rather than to guess. Ten
 * digits are assumed North American because the product is US/CA only and the
 * send gates refuse anything else anyway.
 */
export function normaliseVisitorNumber(raw: string): string | null {
  const digits = raw.replaceAll(/[^\d+]/g, "");
  const bare = digits.startsWith("+") ? digits.slice(1) : digits;
  if (!/^\d+$/.test(bare)) return null;
  if (bare.length === 10) return `+1${bare}`;
  if (bare.length === 11 && bare.startsWith("1")) return `+${bare}`;
  if (digits.startsWith("+") && bare.length >= 8 && bare.length <= 15) {
    return `+${bare}`;
  }
  return null;
}

/**
 * The code a visitor reads off their phone.
 *
 * Use a uniform six-digit code and retain leading zeros.
 */
export function mintWidgetCode(): string {
  return String(randomInt(1_000_000)).padStart(6, "0");
}

/**
 * What is stored instead of the code.
 *
 * SHA-256 of the code and the verification's own id, so two visitors who draw
 * the same six digits do not share a hash, and a stolen table cannot be
 * reversed into a working answer with one rainbow table. The id is not secret;
 * it is a salt, and that is all it needs to be.
 */
export async function hashWidgetCode(id: string, code: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${id}:${code}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** What the visitor is told, whatever went wrong. */
function widgetUnavailable(c: Context<AppEnv>, lang?: string) {
  if (lang === "fr-CA") {
    return errorResponse(
      c,
      "forbidden",
      "Nous n'avons pas pu texter ce numéro. Si vous avez déjà envoyé STOP à cette entreprise, " +
        "textez-lui d'abord START. Sinon, réessayez plus tard ou appelez.",
    );
  }
  return errorResponse(
    c,
    "forbidden",
    "We could not text that number right now. If you once sent STOP to this business, " +
      "text them START first. Otherwise try again later, or call.",
  );
}

export const widgetRoutes = new Hono<AppEnv>();

/**
 * CORS is a WILDCARD here, and that is not an oversight.
 *
 * Every other public route in this API pins the exact origin, because it is
 * called from a page we serve. This one is embedded on customers' own sites —
 * WordPress, Wix, Squarespace, a hand-written page, any of them on a domain we
 * have never heard of. Pinning an origin would mean maintaining a list of our
 * customers' domains, which is a support burden and a new way for a working
 * install to break silently the day somebody moves to a new domain.
 *
 * What makes it safe is that this endpoint grants NOTHING to its caller. It
 * reads no session, returns no data about a workspace, and the only thing it
 * can cause is a text message to a number the caller must then prove they
 * hold — behind five layers, every one of which is server-side.
 */
widgetRoutes.use("/widget/*", cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"] }));

/**
 * The site key the challenge page renders with, or null to share the sign-in
 * captcha. Served beside the secret so the pair always changes together.
 */
widgetRoutes.get("/widget/challenge-key", (c) =>
  c.json({ site_key: widgetCaptchaKeys(getEnv(c.env))?.siteKey ?? null }),
);

widgetRoutes.post("/widget/start", async (c) => {
  const env = getEnv(c.env);
  const parsed = startSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(c, "validation_failed", "Check the number and try again.");
  }
  const body = parsed.data;

  // 1. HONEYPOT. The same answer a real visitor gets, and nothing happens.
  if (body.website !== undefined && body.website !== "") {
    return c.json({ ok: true, verificationId: crypto.randomUUID() }, 202);
  }

  const phone = normaliseVisitorNumber(body.phone);
  if (phone === null) {
    return errorResponse(
      c,
      "validation_failed",
      "That does not look like a mobile number we can text.",
    );
  }

  // 2. PER-CONNECTION RATE. Absent binding (local dev, tests) → skipped, exactly like
  // every other use of this limiter.
  const ip = callerIp(c);
  const network = callerNetwork(c);
  if (env.VERIFY_RATE_LIMITER) {
    const { success } = await env.VERIFY_RATE_LIMITER.limit({ key: `widget:${network}` });
    if (!success) {
      return errorResponse(
        c,
        "rate_limited",
        "Too many tries from this connection. Wait a minute and try again.",
      );
    }
  }

  // 3. TURNSTILE, when configured.
  const secret = widgetCaptchaKeys(env)?.secret ?? env.TURNSTILE_SECRET_KEY;
  if (secret !== undefined) {
    if (body.turnstileToken === undefined) {
      return errorResponse(c, "validation_failed", "Captcha token is required.");
    }
    const human = await verifyTurnstile({
      secret,
      token: body.turnstileToken,
      ip,
      action: "widget",
      origins: [env.APP_ORIGIN],
    });
    if (!human) {
      return errorResponse(c, "forbidden", "Captcha verification failed.");
    }
  }

  const db = getDb(env);

  // The key resolves to a workspace, or to nothing. A closed workspace resolves
  // to nothing too: a widget left embedded on a site outlives the account
  // behind it, and a text sent for a business that no longer exists is the
  // first thing that must not happen.
  const { data: resolved, error: resolveError } = await db.rpc(
    "api_company_for_widget_key",
    { p_key: body.widgetKey },
  );
  if (resolveError) {
    throw new Error(`widget key lookup failed: ${resolveError.message}`);
  }
  const companyId = resolved as string | null;
  if (companyId === null) return widgetUnavailable(c, body.lang);

  // The number the code is sent FROM. Chosen server-side from the workspace's
  // own numbers — a client-supplied `from` would let anybody send from any
  // number we own. #232 phase 3: the SAME resolver the verify path uses, so
  // the code and the conversation can never arrive on two different lines.
  const line = await resolveWidgetNumber(db, companyId);
  if (line === null) return widgetUnavailable(c, body.lang);
  const from = line.number_e164;

  // 4. THE SEND GATES, including opt-out. Every refusal reads the same, so a
  // stranger learns nothing about the business or about the number they typed.
  let clearance: Awaited<ReturnType<typeof runPreSendGates>>;
  try {
    clearance = await runPreSendGates(env, companyId, phone);
  } catch {
    return widgetUnavailable(c, body.lang);
  }

  // 5. THE BUDGETS. Nothing above this line has cost anything.
  const id = crypto.randomUUID();
  const code = mintWidgetCode();
  const { data: claim, error: claimError } = await db.rpc(
    "api_claim_widget_verification",
    {
      p_company_id: companyId,
      p_phone: phone,
      p_code_hash: await hashWidgetCode(id, code),
      p_ip: network === "unknown" ? null : network,
      p_ttl_seconds: WIDGET_CODE_TTL_SECONDS,
      p_company_cap: WIDGET_CODES_PER_COMPANY_PER_DAY,
      p_number_cap: WIDGET_CODES_PER_NUMBER_PER_DAY,
      p_resend_seconds: WIDGET_RESEND_SECONDS,
      p_ip_cap: WIDGET_CODES_PER_NETWORK_PER_DAY,
    },
  );
  if (claimError) throw new Error(`widget claim failed: ${claimError.message}`);
  const claimed = claim as {
    allowed?: boolean;
    id?: string;
    reason?: string;
    spent_unverified?: boolean;
  };
  if (claimed.allowed !== true || claimed.id === undefined) {
    // Every reason, one answer. See the header.
    return widgetUnavailable(c, body.lang);
  }

  if (claimed.spent_unverified === true) {
    afterResponse(c, sendWidgetBudgetNotice(env, db, companyId, WIDGET_CODES_PER_COMPANY_PER_DAY));
  }

  // The hash was computed against a client-side id and the row has its own, so
  // the code is re-hashed against the id that was actually stored. Getting this
  // wrong would make every code wrong — which is why the answer step is tested
  // end to end rather than against a fixture hash.
  const storedHash = await hashWidgetCode(claimed.id, code);
  const { error: rehashError } = await db
    .from("widget_verifications")
    .update({ code_hash: storedHash })
    .eq("id", claimed.id);
  if (rehashError) {
    throw new Error(`widget code hash write failed: ${rehashError.message}`);
  }

  const sent = await sendSystemText(env, {
    from,
    to: phone,
    text: body.lang === "fr-CA"
      ? `${code} est votre code pour texter cette entreprise depuis son site Web. Il expire dans 10 minutes.`
      : `${code} is your code to text this business from their website. It expires in 10 minutes.`,
    clearance,
    idempotencyKey: `widget-code-${claimed.id}`,
  });
  if (!sent.ok) {
    // The row stays. It has already spent its place in the budget, which is the
    // honest accounting: we attempted a text and the carrier refused it, and
    // pretending otherwise would let a failing number be retried without limit.
    console.error(
      `widget code send failed for ${claimed.id}: ${sent.errorCode ?? "unknown"}`,
    );
    return widgetUnavailable(c, body.lang);
  }

  const { error: carrierIdError } = await db.from("widget_verifications")
    .update({ telnyx_message_id: sent.telnyxMessageId })
    .eq("id", claimed.id);
  if (carrierIdError) {
    console.error(`widget carrier id write failed for ${claimed.id}: ${carrierIdError.message}`);
  }

  return c.json({ ok: true, verificationId: claimed.id }, 202);
});

const verifySchema = z.object({
  verificationId: z.uuid(),
  /** Six digits, as read off the visitor's phone. */
  code: z.string().trim().regex(/^\d{6}$/),
  /** What they actually want to say. The reason the whole flow exists. */
  message: z.string().trim().min(1).max(1000),
  name: z.string().trim().max(120).optional(),
});

/**
 * The second half: answer the code, and the message lands in the inbox.
 *
 * The verification is spent BEFORE the message is threaded, and that order is
 * deliberate. A code that is answered correctly is used up whether or not
 * everything after it succeeds — the alternative is a code that stays live
 * because the threading failed, which is a replayable credential created by an
 * error path.
 *
 * The message is threaded through the SAME function a real text goes through:
 * same contact upsert, same conversation rules, same notification claim and
 * budget. #232 asks that a widget conversation be indistinguishable from a text
 * from the crew's side, and reusing the path is the only way that stays true as
 * either side changes. What differs is recorded rather than disguised — the
 * message says `widget`, carries no carrier id, and the conversation records
 * where it started.
 */
widgetRoutes.post("/widget/verify", async (c) => {
  const env = getEnv(c.env);
  const parsed = verifySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(c, "validation_failed", "Check the code and try again.");
  }
  const body = parsed.data;

  if (env.VERIFY_RATE_LIMITER) {
    const { success } = await env.VERIFY_RATE_LIMITER.limit({
      key: `widget-verify:${callerNetwork(c)}`,
    });
    if (!success) {
      return errorResponse(
        c,
        "rate_limited",
        "Too many tries from this connection. Wait a minute and try again.",
      );
    }
  }

  const db = getDb(env);
  const { data: answered, error: answerError } = await db.rpc(
    "api_answer_widget_verification",
    {
      p_id: body.verificationId,
      p_code_hash: await hashWidgetCode(body.verificationId, body.code),
      p_max_attempts: WIDGET_MAX_ATTEMPTS,
    },
  );
  if (answerError) throw new Error(`widget answer failed: ${answerError.message}`);
  const result = answered as {
    ok?: boolean;
    reason?: string;
    company_id?: string;
    phone_e164?: string;
  };
  if (result.ok !== true || !result.company_id || !result.phone_e164) {
    // ONE ANSWER for wrong, expired, spent and unknown. A visitor can act on
    // none of the distinctions, and a caller who could tell them apart would
    // know which ids exist and which codes are still live.
    return errorResponse(
      c,
      "forbidden",
      "That code did not work. Ask for a new one and try again.",
    );
  }

  // The number the conversation lands on: the same one the code came from, so
  // a reply from the crew reaches the phone the visitor just proved they hold.
  // One resolver, called from both halves — see widget-number.ts for why two
  // copies of "oldest active" agreed by accident and would not have survived
  // the setting.
  const companyId = result.company_id;
  const [line, companyResponse] = await Promise.all([
    resolveWidgetNumber(db, companyId),
    db.from("companies").select(INBOUND_COMPANY_COLUMNS).eq("id", companyId).single(),
  ]);
  if (line === null) return widgetUnavailable(c);
  if (companyResponse.error) throw new Error(`widget company lookup failed: ${companyResponse.error.message}`);
  const company = companyResponse.data as InboundCompany;
  const limits = inboundNotificationLimits(company);

  const { data: threaded, error: threadError } = await db.rpc(
    "thread_widget_message",
    {
      p_company_id: companyId,
      p_phone_number_id: line.id,
      p_from_e164: result.phone_e164,
      p_body: body.message,
      p_timezone: company.timezone ?? null,
      p_email_limit: limits.email,
      p_push_limit: limits.push,
      // The VERIFICATION is the key. A visitor who double-taps submit answers
      // the same verification twice, and both attempts must be one thread.
      p_idempotency_key: `widget:${body.verificationId}`,
      p_contact_name: body.name ?? null,
    },
  );
  if (threadError) {
    throw new Error(`widget threading failed: ${threadError.message}`);
  }
  const landed = threaded as InboundThreadResult | null;
  if (!landed?.conversation_id || !landed.message_id) {
    throw new Error("widget threading returned no message");
  }
  if (!landed.created) return c.json({ ok: true }, 201);

  await finishThreadedInbound(env, db, {
    threaded: landed,
    companyId,
    company,
    fromE164: result.phone_e164,
    toE164: line.number_e164,
    body: body.message,
    segments: null,
    mediaCount: 0,
    source: "widget",
  }).catch((error: unknown) => reportHandledFailure(env, "widget-inbound-delivery", error, {
    ids: { companyId, conversationId: landed.conversation_id },
  }));

  return c.json({ ok: true }, 201);
});
