import type { Context } from "hono";

import type { AppEnv } from "../context";
import { sendEmail } from "../email/send";
import { getEnv } from "../env";
import { reportHandledFailure } from "../observability/capture";
import { askSignIn } from "./database";
import type { SignInEmail } from "./emails";
import { countPlace, countTry, placeKey, placeOf } from "./request";
import { keyedHash, newToken, toHex, tokenHash } from "./secrets";
import type { SignIn } from "./secrets";

/** How long a code and its link work, in seconds. */
export const CODE_LASTS = 600;
/** How long before another one can be asked for. */
export const CODE_WAIT = 60;
/** Half the emails an hour allows, when we want to hear about it. */
const EMAIL_ALARM = 1000;

/** A new eight-digit code. Rejects the few numbers that would make some codes likelier. */
function newCode(): string {
  const box = new Uint32Array(1);
  do crypto.getRandomValues(box);
  while (box[0] >= 4_200_000_000);
  return String(box[0] % 100_000_000).padStart(8, "0");
}

/** What a code is stored as. It counts for this address and purpose, and no other. */
export async function hashCode(signIn: SignIn, kind: string, email: string, code: string): Promise<string> {
  return toHex(await keyedHash(signIn, "code", `${kind}|${email}|${code}`));
}

export interface Fresh {
  code: string;
  token: string;
  codeHash: string;
  tokenHash: string;
}

export async function freshCode(signIn: SignIn, kind: string, email: string): Promise<Fresh> {
  const code = newCode();
  const token = await newToken(signIn);
  return {
    code,
    token,
    codeHash: await hashCode(signIn, kind, email, code),
    tokenHash: await tokenHash(signIn, token),
  };
}

/** Before anything is written: every request that could send an email counts, sent or not. */
export async function countEmail(c: Context<AppEnv>, signIn: SignIn, email: string): Promise<void> {
  await countPlace(c, signIn, "email-place");
  await countTry(signIn, "email-here", `${email}|${placeOf(c)}`);
  const account = await askSignIn(signIn, "password_of", { email, place: await placeKey(c, signIn, email) });
  if (account?.known_place !== true) await countTry(signIn, "email-address", email);
  const sent = await countTry(signIn, "email-everybody", "");
  if (sent === EMAIL_ALARM) {
    void reportHandledFailure(getEnv(c.env), "sign-in-emails", new Error(`${sent} sign-in emails asked for within an hour`));
  }
}

/** The same for somebody signed in. Theirs never use up what people signing in need. */
export async function countOwnEmail(signIn: SignIn, user: string): Promise<void> {
  await countTry(signIn, "email-own", user);
}

export async function send(
  c: Context<AppEnv>,
  to: string,
  email: SignInEmail,
  { orThrow = false } = {},
): Promise<void> {
  await sendEmail(getEnv(c.env), { to, ...email, critical: true, orThrow });
}

/** Sends one with a code or link in it. If it can't leave, the next one needn't wait. */
export async function sendFresh(
  c: Context<AppEnv>,
  signIn: SignIn,
  to: string,
  email: SignInEmail,
  fresh: Fresh,
): Promise<void> {
  try {
    await send(c, to, email, { orThrow: true });
  } catch (error) {
    await askSignIn(signIn, "not_sent", { token: fresh.tokenHash });
    throw error;
  }
}
