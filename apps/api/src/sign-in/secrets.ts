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
type Purpose = "refresh-token" | "code" | "password" | "trip" | "factor" | "limit";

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

export async function encrypt(signIn: SignIn, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await sealingKey(signIn),
    encoder.encode(text),
  );
  return `${SEALED}${toBase64Url(iv)}.${toBase64Url(new Uint8Array(sealed))}`;
}

/** Opens what `encrypt` made. Anything else was stored before this and is returned as it is. */
export async function decrypt(signIn: SignIn, text: string): Promise<{ text: string; sealed: boolean }> {
  if (!text.startsWith(SEALED)) return { text, sealed: false };
  const [iv, sealed] = text.slice(SEALED.length).split(".");
  const opened = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(iv) },
    await sealingKey(signIn),
    fromBase64Url(sealed),
  );
  return { text: new TextDecoder().decode(opened), sealed: true };
}

const SEALED = "sealed1:";

async function sealingKey(signIn: SignIn): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", await derive(signIn.secret, "factor"), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

/** A token nobody can guess, for a link or a trip. */
export function randomToken(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** A token this long needs no key: only its hash is kept. */
export async function hashOf(token: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token))));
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
