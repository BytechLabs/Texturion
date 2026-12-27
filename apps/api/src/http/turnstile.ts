/** The captcha check, shared by every public form that verifies its own token. */
import type { Env } from "../env";
import { fetchWithDeadline } from "./deadline";

const TURNSTILE_VERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Cloudflare's published test secrets. Their answers name a placeholder page
 * and action, so only `success` means anything (the rig uses one).
 */
const TEST_SECRET = /^[123]x0+AA$/;

/** What each page passes to Turnstile, so a token works only where it was made. */
export type TurnstileAction = "contact" | "comparison" | "widget";

export interface TurnstileCheck {
  secret: string;
  token: string;
  /** Sent only when known: Cloudflare refuses a malformed address. */
  ip: string;
  /** Null on the sign-in pages, which name none. */
  action: TurnstileAction | null;
  /** The origins that serve the page. Unset ones are skipped. */
  origins: readonly (string | undefined)[];
}

/**
 * The website widget's own captcha keys, or null when they are not both set
 * and the widget shares the sign-in captcha.
 */
export function widgetCaptchaKeys(env: Env): { siteKey: string; secret: string } | null {
  const { TURNSTILE_WIDGET_SITE_KEY: siteKey, TURNSTILE_WIDGET_SECRET_KEY: secret } = env;
  return siteKey && secret ? { siteKey, secret } : null;
}

/**
 * False on every uncertainty: a non-200, an unparseable body, a network error.
 * Each caller is a public endpoint that spends money or stores a stranger's data.
 */
export async function verifyTurnstile(check: TurnstileCheck): Promise<boolean> {
  const { secret, token, ip, action, origins } = check;
  try {
    const response = await fetchWithDeadline(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        secret,
        response: token,
        ...(ip === "unknown" ? {} : { remoteip: ip }),
      }),
    }, 5000);
    if (!response.ok) return false;
    const answer = await response.json<{ success?: unknown; action?: unknown; hostname?: unknown }>();
    if (answer.success !== true) return false;
    if (TEST_SECRET.test(secret)) return true;
    return (
      (answer.action || null) === action &&
      origins.some((origin) => origin !== undefined && new URL(origin).hostname === answer.hostname)
    );
  } catch {
    return false;
  }
}
