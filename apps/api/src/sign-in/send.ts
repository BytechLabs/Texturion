import type { Context } from "hono";

import type { AppEnv } from "../context";
import { sendEmail } from "../email/resend";
import { getEnv } from "../env";
import type { SignInEmail } from "./emails";
import { countPlace, countTry } from "./request";
import { hashOf, keyedHash, randomToken, toHex } from "./secrets";
import type { SignIn } from "./secrets";

/** How long a code and its link work, in seconds. */
export const CODE_LASTS = 600;
/** How long before another one can be asked for. */
export const CODE_WAIT = 60;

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
  const token = randomToken();
  return {
    code,
    token,
    codeHash: await hashCode(signIn, kind, email, code),
    tokenHash: await hashOf(token),
  };
}

/** Before anything is written: every request that could send an email counts, sent or not. */
export async function countEmail(c: Context<AppEnv>, signIn: SignIn, email: string): Promise<void> {
  await countPlace(c, signIn, "email-place");
  await countTry(signIn, "email-address", email);
  await countTry(signIn, "email-everybody", "");
}

export async function send(c: Context<AppEnv>, to: string, email: SignInEmail): Promise<void> {
  await sendEmail(getEnv(c.env), { to, ...email, critical: true });
}
