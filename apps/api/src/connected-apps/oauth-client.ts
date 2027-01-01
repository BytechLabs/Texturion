/**
 * Which app is asking for tokens (D275), or nobody.
 *
 * An app proves itself in one way only, the way its entry in
 * packages/shared/data/registered-apps.json says, and in the body of the
 * request:
 *
 *   - `client_id_document`: a public client. It sends its client id and no
 *     secret. What proves it is the code and the PKCE secret behind it, or the
 *     refresh token, which the database checks.
 *   - `client_secret`: it sends its client id and a secret we gave it, and its
 *     id never works without that secret.
 *
 * Nothing else is taken: no Authorization header, no secret from a public
 * client, no two ways at once. A secret is one of our own tokens, so one we
 * never issued is refused by its check before any list is read.
 */
import { registeredApp } from "@loonext/shared";
import type { RegisteredApp } from "@loonext/shared";

import type { Env } from "../env";
import { timingSafeEqual } from "../webhooks/timing-safe-equal";
import { readAppTokenOfKind } from "./token";
import type { AppTokenKeyring } from "./token";

/** The ways an app proves itself here, as our metadata names them, in the order it lists them. */
export const TOKEN_ENDPOINT_AUTH_METHODS = Object.freeze(["none", "client_secret_post"] as const);

/** The most secrets one app has at a time: the one in use, and the next while it is being replaced. */
const SECRETS_AT_MOST = 2;

const APP_ID = /^[a-z][a-z0-9_]{1,39}$/;
const HASH = /^[0-9a-f]{64}$/;

/**
 * The hashes of the secrets we gave out, by the app's id of ours, from the
 * Worker's settings. Empty when the setting is not there: no app can then
 * prove itself with a secret. A setting that is there and wrong throws, so a
 * mistake in it is never read as "this app has no secret".
 */
export function appClientSecretHashes(
  env: Pick<Env, "APP_CLIENT_SECRET_HASHES">,
): ReadonlyMap<string, readonly string[]> {
  const encoded = env.APP_CLIENT_SECRET_HASHES;
  if (!encoded) return new Map();

  let parsed: unknown;
  try {
    parsed = JSON.parse(encoded);
  } catch {
    throw new Error("APP_CLIENT_SECRET_HASHES must be a JSON object");
  }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
    throw new Error("APP_CLIENT_SECRET_HASHES must be a JSON object");
  }
  const byApp = new Map<string, readonly string[]>();
  const seen = new Set<string>();
  for (const [id, hashes] of Object.entries(parsed)) {
    if (!APP_ID.test(id)) throw new Error("APP_CLIENT_SECRET_HASHES names something that is not an app's id");
    if (!Array.isArray(hashes) || hashes.length === 0 || hashes.length > SECRETS_AT_MOST) {
      throw new Error(`APP_CLIENT_SECRET_HASHES holds one or two hashes for ${id}`);
    }
    for (const hash of hashes) {
      if (typeof hash !== "string" || !HASH.test(hash)) {
        throw new Error(`APP_CLIENT_SECRET_HASHES holds something for ${id} that is not a SHA-256 in hex`);
      }
      // One secret is one app's. The same hash twice would let one app pass for another.
      if (seen.has(hash)) throw new Error("APP_CLIENT_SECRET_HASHES holds the same hash twice");
      seen.add(hash);
    }
    byApp.set(id, Object.freeze([...(hashes as string[])]));
  }
  // JSON takes the last of two entries with one name and says nothing.
  if ((encoded.match(/"[^"]*"\s*:/g) ?? []).length !== byApp.size) {
    throw new Error("APP_CLIENT_SECRET_HASHES names an app twice");
  }
  return byApp;
}

/** What a token request says about who sends it. Each is the raw value, or undefined when it was not sent. */
export interface TokenAskerSaid {
  readonly clientId: string | undefined;
  readonly clientSecret: string | undefined;
  /** The Authorization header. Nothing is read from it: its being there is already a second way. */
  readonly authorization: string | undefined;
}

export interface TokenAsker {
  readonly app: RegisteredApp;
  /**
   * True when it showed a secret only that app holds. A public client is never
   * proven here: anybody can send its client id.
   */
  readonly proven: boolean;
}

/**
 * The app behind a token request, or null. Null says nothing about why, and
 * every null is answered the same.
 */
export async function tokenAsker(
  env: Pick<Env, "APP_CLIENT_SECRET_HASHES">,
  keyring: AppTokenKeyring,
  said: TokenAskerSaid,
): Promise<TokenAsker | null> {
  if (said.authorization !== undefined) return null;
  const app = registeredApp(said.clientId);
  if (!app) return null;

  if (app.proves_itself_by === "client_id_document") {
    return said.clientSecret === undefined ? Object.freeze({ app, proven: false }) : null;
  }

  // Every other app on the list holds a secret, and is nobody without it.
  const read = await readAppTokenOfKind(keyring, said.clientSecret, "client_secret");
  if (!read.ours) return null;
  const kept = appClientSecretHashes(env).get(app.id) ?? [];
  // Every kept hash is compared, whichever matches, so the time taken says nothing.
  let matched = false;
  for (const hash of kept) {
    if (timingSafeEqual(hash, read.hash)) matched = true;
  }
  return matched ? Object.freeze({ app, proven: true }) : null;
}
