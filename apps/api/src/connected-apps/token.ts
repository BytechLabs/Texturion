import type { Env } from "../env";
import { timingSafeEqual } from "../webhooks/timing-safe-equal";

/**
 * D275: the tokens, codes and secrets a connected app carries.
 *
 * Each one is a random string that the database looks up by its SHA-256 hash, so
 * holding one proves nothing until the row is found and is still good. What this
 * file adds is the step before the lookup. A token carries a check made with a key
 * of ours, so a string we never issued is refused here, in code, and costs the
 * database nothing however many are sent.
 *
 *   <start>_<key number>_<43 random characters><22 characters of check>
 *
 * A bot's own token starts `lnx_app`, so the scanners that already know `lnx_` find
 * one committed by mistake; the others start `loonext_` and two letters. Letters and
 * digits only after the start, so a double click takes the whole token.
 *
 * The check is not what makes a token good: the row is. It only tells ours from
 * anybody's guess. Its keys are numbered and live in the Worker's settings, never
 * in the database, so a key can be replaced without ending every token: tokens made
 * with an older number keep passing for as long as that number stays in the list.
 */

const KINDS = {
  /** One hour, for one connection, at one place. */
  access: "loonext_at",
  /** One use, then replaced. */
  refresh: "loonext_rt",
  /** A bot's own token, until it is disconnected or its end date. */
  app: "lnx_app",
  /** An authorization code: 60 seconds, one use. */
  code: "loonext_ac",
  /** What an app we registered with a secret proves itself with. */
  client_secret: "loonext_cs",
} as const;

export type AppTokenKind = keyof typeof KINDS;

const KIND_OF_MARK = new Map<string, AppTokenKind>(
  Object.entries(KINDS).map(([kind, mark]) => [mark, kind as AppTokenKind]),
);

const RANDOM_BYTES = 32;
const RANDOM_CHARS = 43;
const CHECK_BYTES = 16;
const CHECK_CHARS = 22;
/** How much of a token is kept beside its hash, so an owner can tell two apart. */
const SHOWN_RANDOM_CHARS = 6;

/** The whole shape, and nothing else: no spaces, no line breaks, no other alphabet. */
const SHAPE = new RegExp(
  `^(${Object.values(KINDS).join("|")})_([1-9][0-9]{0,3})_([A-Za-z0-9]{${RANDOM_CHARS}})([A-Za-z0-9]{${CHECK_CHARS}})$`,
);
const LENGTH_AT_MOST = "loonext_at_9999_".length + RANDOM_CHARS + CHECK_CHARS;

/** How a stored hash was made. A row keeps this beside the hash, so the way can change one day. */
export const APP_TOKEN_HASHED_WITH = "sha256";

export interface AppTokenKeyring {
  /** The number new tokens are made with. */
  readonly active: string;
  /** Number to key, base64url for 32 bytes. */
  readonly keys: Readonly<Record<string, string>>;
}

/** The rings `appTokenKeyring` made. No other is used: one put together by hand skipped its checks. */
const CHECKED = new WeakSet<AppTokenKeyring>();

function checked(keyring: AppTokenKeyring): AppTokenKeyring {
  if (!CHECKED.has(keyring)) throw new Error("this keyring did not come from appTokenKeyring");
  return keyring;
}

/**
 * The keys of the check, from the Worker's settings. Null when neither setting is
 * there: connected apps are then switched off, and whoever asks must refuse, never
 * go on without the check. A setting that is there and wrong throws.
 */
export function appTokenKeyring(
  env: Pick<Env, "APP_TOKEN_CHECK_KEYS" | "APP_TOKEN_CHECK_ACTIVE_KEY">,
): AppTokenKeyring | null {
  const encoded = env.APP_TOKEN_CHECK_KEYS;
  const active = env.APP_TOKEN_CHECK_ACTIVE_KEY;
  if (!encoded && !active) return null;
  if (!encoded || !active) throw new Error("APP_TOKEN_CHECK_KEYS and APP_TOKEN_CHECK_ACTIVE_KEY go together");

  let parsed: unknown;
  try {
    parsed = JSON.parse(encoded);
  } catch {
    throw new Error("APP_TOKEN_CHECK_KEYS must be a JSON object");
  }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
    throw new Error("APP_TOKEN_CHECK_KEYS must be a JSON object");
  }
  const keys: Record<string, string> = {};
  for (const [number, value] of Object.entries(parsed)) {
    if (!/^[1-9][0-9]{0,3}$/.test(number)) throw new Error("APP_TOKEN_CHECK_KEYS is numbered from 1 to 9999");
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) {
      throw new Error(`app token check ${number} must be base64url for 32 bytes`);
    }
    const bytes = bytesOf(value);
    // One spelling for one value, so the same key cannot stand under two numbers unnoticed.
    if (bytes.length !== RANDOM_BYTES || base64url(bytes) !== value) {
      throw new Error(`app token check ${number} must be base64url for 32 bytes, spelled the one way`);
    }
    // Not proof that it is random, only that nobody left a filler in its place.
    if (new Set(bytes).size < 16 || bytes.every((byte) => byte >= 0x20 && byte < 0x7F)) {
      throw new Error(`app token check ${number} is not a random value`);
    }
    keys[number] = value;
  }
  // JSON takes the last of two entries with one name and says nothing.
  if ((encoded.match(/"[^"]*"\s*:/g) ?? []).length !== Object.keys(keys).length) {
    throw new Error("APP_TOKEN_CHECK_KEYS names a number twice");
  }
  if (new Set(Object.values(keys)).size !== Object.keys(keys).length) {
    throw new Error("APP_TOKEN_CHECK_KEYS holds the same value under two numbers");
  }
  if (!Object.hasOwn(keys, active)) throw new Error("APP_TOKEN_CHECK_ACTIVE_KEY is absent from APP_TOKEN_CHECK_KEYS");
  const keyring: AppTokenKeyring = Object.freeze({ active, keys: Object.freeze(keys) });
  CHECKED.add(keyring);
  return keyring;
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function bytesOf(encoded: string): Uint8Array<ArrayBuffer> {
  const binary = atob(encoded.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

const LETTERS_AND_DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** Bytes as one number written in letters and digits, always `width` long: one spelling for one value. */
function base62(bytes: Uint8Array, width: number): string {
  let rest = 0n;
  for (const byte of bytes) rest = (rest << 8n) | BigInt(byte);
  let written = "";
  while (rest > 0n) {
    written = LETTERS_AND_DIGITS[Number(rest % 62n)] + written;
    rest /= 62n;
  }
  return written.padStart(width, "0");
}

/** The check for one token body: an HMAC over everything before it, cut to 16 bytes. */
async function checkFor(keyValue: string, mark: string, number: string, random: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", bytesOf(keyValue), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  // The parts are named and counted, so no two different tokens sign the same text.
  const text = `loonext-app-token\0v1\0${mark}\0${number}\0${random}`;
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return base62(new Uint8Array(signature).slice(0, CHECK_BYTES), CHECK_CHARS);
}

/**
 * What else these keys sign, besides the check of a token. Each use has its own
 * name in the text that is signed, so nothing signed for one passes for
 * another, or for a token.
 */
export type AppKeyUse = "allow-ticket";

/**
 * The whole HMAC of a text, for one use, with one numbered key. Null when the
 * list holds no key of that number: whatever carries such a signature is not ours.
 */
export async function appKeySignature(
  keyring: AppTokenKeyring,
  use: AppKeyUse,
  number: string,
  text: string,
): Promise<string | null> {
  if (!Object.hasOwn(checked(keyring).keys, number)) return null;
  const key = await crypto.subtle.importKey("raw", bytesOf(keyring.keys[number]), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = `loonext-${use}\0v1\0${number}\0${text}`;
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signed))));
}

/** What the database keeps of anything it must know again without holding it: the SHA-256, in hex. */
export async function hashOf(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface MintedAppToken {
  /** Shown to its holder once, and kept nowhere on our side. */
  token: string;
  /** What the database keeps. */
  hash: string;
  hashedWith: typeof APP_TOKEN_HASHED_WITH;
  /** The start of it, kept beside the hash so two can be told apart on a screen. Never looked up by. */
  shown: string;
}

/** Make a new token of one kind, with the key in use now. */
export async function mintAppToken(keyring: AppTokenKeyring, kind: AppTokenKind): Promise<MintedAppToken> {
  if (!Object.hasOwn(KINDS, kind)) throw new Error("not a kind of app token");
  const mark = KINDS[kind];
  const number = checked(keyring).active;
  const keyValue = keyring.keys[number];
  const random = base62(crypto.getRandomValues(new Uint8Array(RANDOM_BYTES)), RANDOM_CHARS);
  const start = `${mark}_${number}_`;
  const token = `${start}${random}${await checkFor(keyValue, mark, number, random)}`;
  return {
    token,
    hash: await hashOf(token),
    hashedWith: APP_TOKEN_HASHED_WITH,
    shown: `${start}${random.slice(0, SHOWN_RANDOM_CHARS)}`,
  };
}

export type ReadAppToken =
  /** Ours by its check. Whether it is still good is the row's to say: look `hash` up. */
  | { ours: true; kind: AppTokenKind; hash: string; hashedWith: typeof APP_TOKEN_HASHED_WITH }
  /** Not a token we issued, or made with a key that is gone. Refuse without a lookup. */
  | { ours: false };

const NOT_OURS: ReadAppToken = Object.freeze({ ours: false });

/**
 * Is this a token we issued? Anything that is not exactly the shape, any number
 * that is not in the list, and any check that does not match answers no, without
 * throwing and without saying which. Yes means only that the lookup is worth making.
 * (A keyring that did not come from `appTokenKeyring` is our own mistake, and throws.)
 */
export async function readAppToken(keyring: AppTokenKeyring, presented: unknown): Promise<ReadAppToken> {
  checked(keyring);
  if (typeof presented !== "string" || presented.length > LENGTH_AT_MOST) return NOT_OURS;
  const parts = SHAPE.exec(presented);
  if (!parts) return NOT_OURS;
  const [, mark, number, random, check] = parts;
  const kind = KIND_OF_MARK.get(mark);
  if (!kind || !Object.hasOwn(keyring.keys, number)) return NOT_OURS;
  const expected = await checkFor(keyring.keys[number], mark, number, random);
  if (!timingSafeEqual(expected, check)) return NOT_OURS;
  return { ours: true, kind, hash: await hashOf(presented), hashedWith: APP_TOKEN_HASHED_WITH };
}

/**
 * Has this string the whole shape of a token of that kind? The step that reads a
 * request asks this to choose between an app token and one of today's keys, which
 * also start `lnx_`. By the whole shape and never by how it starts: a key of today
 * can begin with the same letters. Shape alone says nothing about whose it is.
 */
export function hasAppTokenShape(presented: unknown, kind: AppTokenKind): boolean {
  if (!Object.hasOwn(KINDS, kind)) return false;
  if (typeof presented !== "string" || presented.length > LENGTH_AT_MOST) return false;
  const start = SHAPE.exec(presented)?.[1];
  return start !== undefined && start === KINDS[kind];
}

/** Is this token of that kind and ours? For a caller that takes one kind only. */
export async function readAppTokenOfKind(
  keyring: AppTokenKeyring,
  presented: unknown,
  kind: AppTokenKind,
): Promise<ReadAppToken> {
  const read = await readAppToken(keyring, presented);
  return read.ours && read.kind === kind ? read : NOT_OURS;
}
