import type { Env } from "../env";

const HMAC = { name: "HMAC", hash: "SHA-256" };
const encoder = new TextEncoder();

/** What sign-in runs on. All of it is set together, or sign-in happens elsewhere. */
export interface SignIn {
  connectionString: string;
  /** Private keys as JWKs. The first signs, and the others still count until their tokens end. */
  keys: string;
  secret: string;
}

/** Null where people still sign in at SUPABASE_URL. */
export function signInOf(env: Env): SignIn | null {
  if (env.AUTH_DB === undefined) return null;
  if (env.SIGN_IN_KEYS === undefined || env.SIGN_IN_SECRET === undefined) {
    throw new Error("AUTH_DB needs SIGN_IN_KEYS and SIGN_IN_SECRET");
  }
  return {
    connectionString: env.AUTH_DB.connectionString,
    keys: env.SIGN_IN_KEYS,
    secret: env.SIGN_IN_SECRET,
  };
}

/** What a derived key is for. One never stands in for another. */
type Purpose =
  | "refresh-token" | "code" | "token" | "password" | "moved-password" | "recovery-code" | "trip" | "factor" | "limit";

async function derive(secret: string, purpose: Purpose): Promise<ArrayBuffer> {
  const root = await crypto.subtle.importKey("raw", encoder.encode(secret), HMAC, false, ["sign"]);
  return crypto.subtle.sign("HMAC", root, encoder.encode(`sign-in:${purpose}`));
}

/** The keyed hash of a text. Without SIGN_IN_SECRET it can't be made or guessed at. */
export async function keyedHash(signIn: SignIn, purpose: Purpose, text: string): Promise<Uint8Array> {
  const raw = await derive(signIn.secret, purpose);
  const key = await crypto.subtle.importKey("raw", raw, HMAC, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));
}

/** Seals a text for one purpose, so that only SIGN_IN_SECRET opens it. */
export async function encrypt(signIn: SignIn, purpose: Purpose, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await sealingKey(signIn, purpose),
    encoder.encode(text),
  );
  return `${SEALED}${toBase64Url(iv)}.${toBase64Url(new Uint8Array(sealed))}`;
}

/** Opens what `encrypt` made for the same purpose. Throws on anything else. */
export async function decrypt(signIn: SignIn, purpose: Purpose, text: string): Promise<string> {
  if (!text.startsWith(SEALED)) throw new Error("not sealed by us");
  const [iv, sealed] = text.slice(SEALED.length).split(".");
  const opened = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(iv) },
    await sealingKey(signIn, purpose),
    fromBase64Url(sealed),
  );
  return new TextDecoder().decode(opened);
}

const SEALED = "sealed1:";

async function sealingKey(signIn: SignIn, purpose: Purpose): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", await derive(signIn.secret, purpose), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

/** Half of a token is random and the other half shows that we made it. */
const HALF = 16;

/** A token nobody can guess or make, for a link or a trip. */
export async function newToken(signIn: SignIn): Promise<string> {
  const random = crypto.getRandomValues(new Uint8Array(HALF));
  const mark = await keyedHash(signIn, "token", `mark|${toHex(random)}`);
  return toBase64Url(new Uint8Array([...random, ...mark.subarray(0, HALF)]));
}

/** What a token is stored as, or null when we never made it, which needs no database. */
export async function hashOf(signIn: SignIn, token: string): Promise<string | null> {
  if (!/^[\w-]{43}$/.test(token)) return null;
  const bytes = fromBase64Url(token);
  const mark = await keyedHash(signIn, "token", `mark|${toHex(bytes.subarray(0, HALF))}`);
  if (!sameBytes(bytes.subarray(HALF), mark.subarray(0, HALF))) return null;
  return toHex(await keyedHash(signIn, "token", `stored|${toHex(bytes)}`));
}

/** The same for a token we have just made. */
export async function tokenHash(signIn: SignIn, token: string): Promise<string> {
  const stored = await hashOf(signIn, token);
  if (stored === null) throw new Error("a token we just made is not ours");
  return stored;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCodePoint(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** Throws on anything that isn't base64url. */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (character) =>
    character.codePointAt(0)!,
  );
}

/** Compares without giving away how much of it was right. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (const [index, byte] of a.entries()) difference |= byte ^ b[index];
  return difference === 0;
}
