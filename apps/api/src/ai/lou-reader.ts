import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { importJWK, SignJWT } from "jose";
import type { JWK } from "jose";

import { roleHasCapability } from "@loonext/shared";

import { resolveNumberAccess } from "../auth/number-access";
import type { MemberRole } from "../context";
import { databaseTrouble } from "../db-pressure";
import type { Env } from "../env";
import { fetchWithDeadline } from "../http/deadline";

/**
 * The database client Lou's lookups use, and the only one they may use.
 *
 * Every other read in this server goes through `getDb`, which is service_role:
 * it skips row security, so the workspace is a filter each query has to carry.
 * This client is `lou_reader` (20261231100000_lou_reads_through_its_own_role):
 * read only, a listed set of tables and columns, and only the rows of the one
 * workspace named in the pass. A lookup that forgets the workspace still gets
 * one workspace back, and Postgres ends any query after two seconds.
 *
 * The pass also names the phone numbers hidden from the person Lou is working
 * for (20261231110000_lou_reads_as_one_person), and the database leaves out
 * those numbers, their conversations and what hangs off them. So a lookup that
 * forgets who is asking still shows only what that person may see.
 *
 * `companyId` comes from the member's sign-in (the membership the route
 * resolved). It must never come from a model, a tool argument or the request
 * body.
 */
export const LOU_READER_ROLE = "lou_reader";

/** The claim `public.lou_company_id()` reads. */
export const LOU_COMPANY_CLAIM = "lou_company";

/** The claim `public.lou_hidden_numbers()` reads. Missing, the pass reads nothing. */
export const LOU_HIDDEN_CLAIM = "lou_hidden";

/** How long one pass is good for. One Lou request is capped at sixty seconds. */
export const LOU_PASS_SECONDS = 90;

/**
 * Tighter than the ten seconds the rest of the server allows, because the
 * database ends a lou_reader query at two. This only bounds the trip.
 */
export const LOU_READ_TIMEOUT_MS = 5000;

/** Lou cannot read right now. The caller says so; nothing else is affected. */
export class LouUnavailableError extends Error {
  /** The database client retries a failed read unless it looks given up on. */
  readonly code = "ABORT_ERR";
  readonly reason: "not_configured" | "database_busy" | "not_allowed";

  constructor(reason: "not_configured" | "database_busy" | "not_allowed") {
    super(`Lou cannot read the database: ${reason}`);
    this.name = "LouUnavailableError";
    this.reason = reason;
  }
}

/** Whether a read came back empty because Lou stepped back, not because it failed. */
export function louSteppedBack(error: { message?: string } | null | undefined): boolean {
  return error?.message?.includes("Lou cannot read the database: database_busy") === true;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type SigningKey = { key: CryptoKey | Uint8Array; alg: string; kid?: string };

const signingKeys = new WeakMap<Env, Promise<SigningKey>>();

/**
 * Both settings or nothing. With either missing Lou has no way to read, which
 * is the safe failure: there is no fallback to the service key.
 */
export function louReaderConfigured(env: Env): boolean {
  return Boolean(env.LOU_PASS_SIGNING_KEY && env.SUPABASE_PUBLISHABLE_KEY);
}

async function loadSigningKey(raw: string): Promise<SigningKey> {
  // A private JWK that Supabase has been told to trust, or the local stack's
  // shared secret.
  if (raw.trimStart().startsWith("{")) {
    const jwk = JSON.parse(raw) as JWK;
    const alg = jwk.alg ?? "ES256";
    const key = await importJWK(jwk, alg);
    if (key instanceof Uint8Array) throw new TypeError("LOU_PASS_SIGNING_KEY must be a private key");
    return { key, alg, kid: jwk.kid };
  }
  return { key: new TextEncoder().encode(raw), alg: "HS256" };
}

function signingKey(env: Env): Promise<SigningKey> {
  const cached = signingKeys.get(env);
  if (cached) return cached;
  if (!env.LOU_PASS_SIGNING_KEY) throw new LouUnavailableError("not_configured");
  const loaded = loadSigningKey(env.LOU_PASS_SIGNING_KEY);
  signingKeys.set(env, loaded);
  return loaded;
}

/**
 * A pass for one workspace and one person's view of it: a few bytes signed in
 * memory. It is not a user in Supabase and not a database connection.
 *
 * `hiddenNumberIds` has no default on purpose. An empty list says "nothing is
 * hidden from this person", and whoever writes it has to mean it.
 */
export async function louPass(
  env: Env,
  companyId: string,
  hiddenNumberIds: readonly string[],
  nowMs = Date.now(),
): Promise<string> {
  if (!UUID.test(companyId)) throw new Error("louPass needs a workspace id");
  if (!hiddenNumberIds.every((id) => UUID.test(id))) {
    throw new Error("louPass needs phone number ids");
  }
  const { key, alg, kid } = await signingKey(env);
  const now = Math.floor(nowMs / 1000);
  return new SignJWT({
    role: LOU_READER_ROLE,
    [LOU_COMPANY_CLAIM]: companyId,
    [LOU_HIDDEN_CLAIM]: [...hiddenNumberIds],
  })
    .setProtectedHeader(kid ? { alg, kid, typ: "JWT" } : { alg, typ: "JWT" })
    .setIssuedAt(now)
    .setExpirationTime(now + LOU_PASS_SECONDS)
    .sign(key);
}

/**
 * A client fenced to `companyId` and to what one person may see there. Made per
 * Lou request, never cached across workspaces or people. Most callers want
 * {@link louReaderFor}, which works out what is hidden.
 *
 * The API key is the publishable one on purpose. A request whose pass is
 * missing or refused then runs as nobody and is denied, where the secret key
 * would have quietly run it as service_role.
 */
export function louReader(
  env: Env,
  companyId: string,
  hiddenNumberIds: readonly string[],
): SupabaseClient {
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY;
  if (!publishableKey || !env.LOU_PASS_SIGNING_KEY) throw new LouUnavailableError("not_configured");
  if (!UUID.test(companyId)) throw new Error("louReader needs a workspace id");
  if (!hiddenNumberIds.every((id) => UUID.test(id))) {
    throw new Error("louReader needs phone number ids");
  }
  const hidden = [...hiddenNumberIds];

  let pass: { value: string; refreshAt: number } | undefined;

  return createClient(env.SUPABASE_URL, publishableKey, {
    accessToken: async () => {
      const now = Date.now();
      if (!pass || now >= pass.refreshAt) {
        pass = {
          value: await louPass(env, companyId, hidden, now),
          refreshAt: now + (LOU_PASS_SECONDS * 1000) / 2,
        };
      }
      return pass.value;
    },
    global: {
      fetch: (input, init) => {
        // Lou steps back first: a request that has seen the database struggle
        // stops Lou's reads before anything else. The client hands this back
        // as the read's error (see louSteppedBack).
        if (databaseTrouble()) throw new LouUnavailableError("database_busy");
        return fetchWithDeadline(input, init, LOU_READ_TIMEOUT_MS);
      },
    },
  });
}

/**
 * The reader for one member: what they may see, and nothing they may not.
 *
 * `db` is the server's own client, used once to ask the app's own rule which numbers
 * are hidden from this member (#106). A role that may not read conversations at all
 * gets no reader: Lou has nothing to tell somebody the inbox is closed to.
 */
export async function louReaderFor(
  env: Env,
  db: SupabaseClient,
  member: { companyId: string; userId: string; role: MemberRole },
): Promise<SupabaseClient> {
  if (!louReaderConfigured(env)) throw new LouUnavailableError("not_configured");
  if (!roleHasCapability(member.role, "conversations.read")) {
    throw new LouUnavailableError("not_allowed");
  }
  const access = await resolveNumberAccess(db, member);
  return louReader(env, member.companyId, access.hiddenNumberIds ?? []);
}
