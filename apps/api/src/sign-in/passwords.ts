import { compare, hash } from "bcryptjs";

import { fetchWithDeadline } from "../http/deadline";
import { RefusalError } from "./refusals";
import { decrypt, encrypt, keyedHash, toBase64Url } from "./secrets";
import type { SignIn } from "./secrets";

const ROUNDS = 10;
const SHORTEST = 8;
/** Any longer is not a password, and hashing it is work for nothing. */
const LONGEST = 256;

/** Marks a hash of the password together with SIGN_IN_SECRET. */
const KEYED = "keyed1:";
/** Marks a plain bcrypt hash that came along from Supabase, sealed with SIGN_IN_SECRET. */
const MOVED = "moved1:";

/**
 * Hashed with a secret the database doesn't have, so a copy of the database is not
 * enough to start guessing. It also gives bcrypt, which reads 72 bytes, all of it.
 */
export async function hashPassword(signIn: SignIn, password: string): Promise<string> {
  return KEYED + (await hash(await keyed(signIn, password), ROUNDS));
}

export async function isPassword(signIn: SignIn, password: string, stored: string): Promise<boolean> {
  if (password.length > LONGEST) return false;
  if (stored.startsWith(MOVED)) {
    return compare(password, await decrypt(signIn, "moved-password", stored.slice(MOVED.length)));
  }
  // Anything else was not written by us.
  if (!stored.startsWith(KEYED)) return false;
  return compare(await keyed(signIn, password), stored.slice(KEYED.length));
}

/** Seals a bcrypt hash made elsewhere (scripts/seal-sign-ins.ts). */
export async function movedPassword(signIn: SignIn, bcryptHash: string): Promise<string> {
  return MOVED + (await encrypt(signIn, "moved-password", bcryptHash));
}

/** Of nothing anybody can type. Checked when there is no account, to take the same time. */
export const NO_ACCOUNT = "keyed1:$2b$10$2ihINamkWKUd1jATIMy7reBU/RcWctY0lzltl0D2CGumJW2jpgnS.";

async function keyed(signIn: SignIn, password: string): Promise<string> {
  return toBase64Url(await keyedHash(signIn, "password", password));
}

/** Refuses a password that is too short or known from another site's leak. */
export async function requireStrong(password: string): Promise<void> {
  if (password.length < SHORTEST) {
    throw weak(`Password should be at least ${SHORTEST} characters.`, "length");
  }
  if (password.length > LONGEST) {
    throw new RefusalError(400, "validation_failed", `Password cannot be longer than ${LONGEST} characters`);
  }
  if (await isLeaked(password)) {
    throw weak(
      "Password is known to be weak and easy to guess, please choose a different one.",
      "pwned",
    );
  }
}

const weak = (message: string, reason: string) =>
  new RefusalError(422, "weak_password", message, { weak_password: { reasons: [reason] } });

/**
 * Have I Been Pwned is sent five characters of a hash that hundreds of passwords share,
 * and padding hides how many came back. When it can't be reached, nobody is held up.
 */
async function isLeaked(password: string): Promise<boolean> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  try {
    const response = await fetchWithDeadline(
      `https://api.pwnedpasswords.com/range/${hex.slice(0, 5)}`,
      { headers: { "Add-Padding": "true" } },
      2000,
    );
    if (!response.ok) return false;
    const found = (await response.text())
      .split("\n")
      .find((line) => line.startsWith(`${hex.slice(5)}:`));
    return found !== undefined && Number(found.split(":")[1]) > 0;
  } catch {
    return false;
  }
}
