import type { Context } from "hono";
import { z } from "zod";

import type { AppEnv } from "../context";
import { getEnv } from "../env";
import { callerNetwork } from "../public-links/guard";
import { verifyTurnstile } from "../http/turnstile";
import { askSignIn } from "./database";
import { invalid, RefusalError, tooManyTries } from "./refusals";
import { keyedHash, toHex } from "./secrets";
import type { SignIn } from "./secrets";

const LARGEST_BODY = 32_768;

/** The request's JSON, with what the apps send along for the captcha. */
export async function readBody<Shape extends z.ZodRawShape>(
  c: Context<AppEnv>,
  shape: Shape,
): Promise<z.infer<z.ZodObject<Shape>>> {
  const text = await c.req.text();
  if (text.length > LARGEST_BODY) throw new RefusalError(413, "validation_failed", "Request body is too large");
  let raw: unknown;
  try {
    raw = text === "" ? {} : JSON.parse(text);
  } catch {
    throw new RefusalError(400, "bad_json", "Could not parse request body as JSON");
  }
  // Postgres keeps no such character.
  if (JSON.stringify(raw).includes(String.raw`\u0000`)) throw invalid("Request body has a NUL character in it");
  const read = z.object(shape).safeParse(raw);
  if (!read.success) {
    const [issue] = read.error.issues;
    throw invalid(`${issue.path.join(".") || "body"}: ${issue.message}`);
  }
  return read.data;
}

const address = z.email().max(254);

/** An address as it is kept: without spaces around it, in small letters. */
export function readEmail(text: string): string {
  const email = text.trim().toLowerCase();
  if (!address.safeParse(email).success) {
    throw new RefusalError(400, "validation_failed", "Unable to validate email address: invalid format");
  }
  return email;
}

/** Some details about themselves: a name, a language. They travel in every token. */
export const details = z
  .record(z.string().max(100), z.unknown())
  .refine((data) => JSON.stringify(data).length <= 4096, "is too large");

export const captcha = z.object({ captcha_token: z.string().max(4096).optional() }).optional();

/** Refuses anyone who hasn't done the captcha, where there is one. */
export async function requireCaptcha(
  c: Context<AppEnv>,
  given: z.infer<typeof captcha>,
): Promise<void> {
  const env = getEnv(c.env);
  if (env.TURNSTILE_SECRET_KEY === undefined) return;
  const token = given?.captcha_token;
  const passed = token !== undefined && token !== "" && (await verifyTurnstile({
    secret: env.TURNSTILE_SECRET_KEY,
    token,
    ip: ipOf(c) || "unknown",
    action: null,
    origins: [env.APP_ORIGIN],
  }));
  if (!passed) {
    throw new RefusalError(400, "captcha_failed", "captcha protection: request disallowed");
  }
}

export const ipOf = (c: Context<AppEnv>): string => c.req.header("cf-connecting-ip") ?? "";

/** What a session is remembered by in the list of signed-in devices. */
export const deviceOf = (c: Context<AppEnv>) => ({
  agent: c.req.header("User-Agent") ?? "",
  ip: ipOf(c),
});

/**
 * How often something may be tried. Everything counts, not only what fails, so a
 * hundred guesses at once are a hundred guesses.
 */
const LIMITS = {
  /**
   * Passwords for one account from one place, and from everywhere together. The second
   * doesn't count where its owner signed in before, or strangers could keep them out.
   */
  "password-here": [10, 900],
  "password-account": [100, 3600],
  "password-place": [100, 900],
  /**
   * Codes typed for one address from one place, and from one place altogether. A code
   * has a limit of its own as well, which it takes several places to use up.
   */
  "code-here": [6, 600],
  "code-place": [30, 300],
  /** Codes from an authenticator, in the same way. */
  "factor-here": [10, 900],
  "factor-account": [50, 86_400],
  /**
   * Emails asked for from one place, to one address from there, to it from everywhere
   * except where its owner signed in before, and by everybody together.
   */
  "email-place": [30, 300],
  "email-here": [10, 3600],
  "email-address": [30, 3600],
  "email-everybody": [2000, 3600],
  "email-own": [10, 3600],
  trip: [60, 300],
} as const;

/** Counts one more, refuses it when it is too many, and answers how many there are. */
export async function countTry(signIn: SignIn, limit: keyof typeof LIMITS, who: string): Promise<number> {
  const [most, seconds] = LIMITS[limit];
  const count = await askSignIn(signIn, "count_try", { key: await limitKey(signIn, limit, who), seconds });
  if (count > most) throw tooManyTries();
  return count;
}

type PlaceLimit = Extract<keyof typeof LIMITS, `${string}-place`> | "trip";

/** The same for one place, after the limiter in front of the database. */
export async function countPlace(c: Context<AppEnv>, signIn: SignIn, limit: PlaceLimit): Promise<void> {
  if (await isTooFast(c, `${limit}|${placeOf(c)}`)) throw tooManyTries();
  await countTry(signIn, limit, placeOf(c));
}

/** More than once a second for a minute. This asks no database. */
export async function isTooFast(c: Context<AppEnv>, key: string): Promise<boolean> {
  const permit = await getEnv(c.env).SIGN_IN_RATE_LIMITER?.limit({ key });
  return permit?.success === false;
}

export async function forgetTries(signIn: SignIn, limit: keyof typeof LIMITS, who: string): Promise<void> {
  await askSignIn(signIn, "forget_tries", { key: await limitKey(signIn, limit, who) });
}

/** Hashed, so the table of tries names nobody. */
async function limitKey(signIn: SignIn, limit: string, who: string): Promise<string> {
  return `${limit}:${toHex(await keyedHash(signIn, "limit", who))}`;
}

/** A place an account is used from, as it is remembered for that account. */
export async function placeKey(c: Context<AppEnv>, signIn: SignIn, email: string): Promise<string> {
  return toHex(await keyedHash(signIn, "limit", `known|${email}|${placeOf(c)}`));
}

export const placeOf = (c: Context<AppEnv>): string => callerNetwork(c);
