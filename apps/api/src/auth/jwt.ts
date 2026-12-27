import { trimTrailingCharacters } from "@loonext/shared";
import { defineMiddleware } from "hono/handler";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";

import type { AppEnv, AssuranceLevel, LinkedAccount } from "../context";
import { getEnv } from "../env";
import type { Env } from "../env";
import { errorResponse, OVERLOADED_MESSAGE } from "../http/errors";
import { reportHandledFailure } from "../observability/capture";
import { signInOf } from "../sign-in/secrets";
import { ownKeySet } from "../sign-in/tokens";

const LINKED_ACCOUNTS: LinkedAccount[] = ["google", "apple"];

/**
 * Remote JWKS resolvers cached per isolate, keyed by URL. jose caches the
 * fetched key set internally (HTTP-cache aware, with a refetch cooldown), so
 * recreating the resolver per request would throw that caching away and
 * refetch Supabase's JWKS (itself edge-cached ~10 min upstream, SPEC §10) on
 * every call.
 */
const jwksResolvers = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/** The keys a token is checked with: our own when we sign people in, or those at SUPABASE_JWKS_URL. */
function keySetOf(env: Env) {
  const signIn = signInOf(env);
  return signIn === null ? remoteJwks(env.SUPABASE_JWKS_URL) : ownKeySet(signIn);
}

function remoteJwks(url: string) {
  let resolver = jwksResolvers.get(url);
  if (!resolver) {
    // Explicit options rather than jose's defaults. The one that matters is
    // `cooldownDuration`: a freshly-signed token whose `kid` is not yet in the
    // cached JWKS (Supabase edge-caches it ~10 min upstream) must trigger a
    // prompt refetch — jose's default 30s cooldown would 401 the very first
    // authenticated call after a brand-new signup for up to half a minute.
    resolver = createRemoteJWKSet(new URL(url), {
      cooldownDuration: 5000,
      timeoutDuration: 5000,
      cacheMaxAge: 600_000,
    });
    jwksResolvers.set(url, resolver);
  }
  return resolver;
}

/** The `iss` claim Supabase Auth mints: `<SUPABASE_URL>/auth/v1` (SPEC §10). */
export function expectedIssuer(supabaseUrl: string): string {
  return `${trimTrailingCharacters(supabaseUrl, "/")}/auth/v1`;
}

/**
 * Verify a Supabase access token locally against the project JWKS (SPEC §10):
 * ES256 only, `iss` = SUPABASE_URL + '/auth/v1', `aud` = 'authenticated',
 * `exp` enforced by jose. Throws on any failure.
 */
/**
 * WHEN a second factor was last proved on this token, in seconds since the epoch,
 * or null when that cannot be established.
 *
 * `aal2` says a factor was verified for this session *at some point*. `amr` says
 * when — and that difference is the whole of #581/#7: every confirmable act was
 * gated on `aal`, which `companyContext` has already forced by the time the route
 * runs, so the act asked an enrolled owner for nothing at all.
 *
 * Shape verified against the installed library rather than assumed:
 * `@supabase/auth-js` types the claim as `AMREntry[] | string[]`, where an entry
 * is `{ method, timestamp }` and the timestamp is SECONDS, not milliseconds. The
 * string form carries no timestamp, so it can never prove freshness — it returns
 * null, which callers must treat as "not recent".
 *
 * The second-factor methods in GoTrue's vocabulary are `totp` and the `mfa/*`
 * family (`mfa/totp`, `mfa/phone`, `mfa/webauthn`). `password`, `oauth`,
 * `magiclink` and friends are first factors and deliberately do not count: this
 * question is "did they reach for the second thing", not "did they log in".
 *
 * The LATEST qualifying entry wins. Re-verifying appends rather than replaces, so
 * an old entry beside a fresh one means the factor was proved again just now.
 */
function factorProvedAt(amr: unknown): number | null {
  return latestProof(amr, isSecondFactor);
}

/** When the person last signed in on this session. Refreshing a token is not signing in. */
function signedInAt(amr: unknown): number | null {
  return latestProof(amr, (method) => !isSecondFactor(method) && method !== "token_refresh");
}

function isSecondFactor(method: string): boolean {
  return method === "totp" || method.startsWith("mfa/");
}

function latestProof(amr: unknown, counts: (method: string) => boolean): number | null {
  if (!Array.isArray(amr)) return null;
  let latest: number | null = null;
  for (const raw of amr) {
    if (typeof raw !== "object" || raw === null) continue;
    const entry = raw as { method?: unknown; timestamp?: unknown };
    if (typeof entry.method !== "string" || !counts(entry.method)) continue;
    if (typeof entry.timestamp !== "number" || !Number.isFinite(entry.timestamp)) {
      continue;
    }
    if (latest === null || entry.timestamp > latest) latest = entry.timestamp;
  }
  return latest;
}

export async function verifyAccessToken(
  token: string,
  env: Env,
): Promise<{
  userId: string;
  sessionId: string | null;
  aal: AssuranceLevel;
  factorProvedAt: number | null;
  signedInAt: number | null;
  linkedAccounts: LinkedAccount[];
  /** When the token ends, in seconds. */
  expiresAt: number;
}> {
  const { payload } = await jwtVerify(token, keySetOf(env), {
    algorithms: ["ES256"],
    issuer: expectedIssuer(env.SUPABASE_URL),
    audience: "authenticated",
  });
  if (typeof payload.sub !== "string" || payload.sub.length === 0) {
    // A JOSE error, so any error that is not one came from fetching the key set.
    throw new errors.JWTInvalid("token has no subject");
  }
  // #236: `session_id` is the GoTrue session this token was minted for, and
  // it is what makes revocation possible without waiting out the expiry.
  // Null is tolerated rather than rejected: the claim lives INSIDE the signed
  // token, so a caller cannot strip it to dodge the check — its absence only
  // ever means a token from before GoTrue emitted one, and failing those
  // closed would sign out the whole customer base to fix nothing.
  const sessionId =
    typeof payload.session_id === "string" && SESSION_ID_RE.test(payload.session_id)
      ? payload.session_id
      : null;
  // #314: GoTrue's assurance level. `aal2` means a second factor was verified
  // for THIS session; `aal1` means password (or OAuth) alone. Absent is read
  // as aal1 — the conservative direction, since the only thing that turns on
  // it is whether we demand a factor.
  const aal = payload.aal === "aal2" ? "aal2" : "aal1";
  return {
    userId: payload.sub,
    sessionId,
    aal,
    factorProvedAt: factorProvedAt(payload.amr),
    signedInAt: signedInAt(payload.amr),
    linkedAccounts: linkedAccounts(payload.app_metadata),
    expiresAt: payload.exp ?? 0,
  };
}

/** The Google and Apple accounts this person can sign in with, as GoTrue lists them. */
function linkedAccounts(appMetadata: unknown): LinkedAccount[] {
  if (typeof appMetadata !== "object" || appMetadata === null) return [];
  const { providers } = appMetadata as { providers?: unknown };
  return Array.isArray(providers)
    ? LINKED_ACCOUNTS.filter((account) => providers.includes(account))
    : [];
}

/**
 * Whether verification failed because the key set could not be fetched, not
 * because the token is bad. A bad token is a 401 and the client signs the
 * person out; a key set that never arrived says nothing about the token, and a
 * 401 there would sign out everyone on a cold isolate during an outage.
 *
 * jose raises a JOSEError for anything about the token. What is left is the key
 * set: its own timeout, an unexpected status from it, or the fetch dying.
 */
export function keySetUnavailable(error: unknown): boolean {
  if (error instanceof errors.JWKSTimeout) return true;
  if (error instanceof errors.JOSEError) {
    return error.message.startsWith("Expected 200 OK from the JSON Web Key Set");
  }
  return true;
}

const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * JWT middleware for /v1/* (SPEC §7, §10). On success attaches `userId`
 * (the verified `sub`); any failure — missing header, malformed token, bad
 * signature, wrong iss/aud/alg, expired — is a uniform 401 `unauthorized`.
 */
export function jwtAuth() {
  return defineMiddleware<AppEnv>(async (c, next) => {
    const env = getEnv(c.env);
    const authorization = c.req.header("Authorization");
    const token = /^Bearer\s+(\S+)$/i.exec(authorization ?? "")?.[1];
    if (!token) {
      return errorResponse(c, "unauthorized", "Missing or invalid access token.");
    }
    try {
      const verified = await verifyAccessToken(token, env);
      const { userId, sessionId, aal, linkedAccounts: linked } = verified;
      c.set("userId", userId);
      c.set("aal", aal);
      c.set("factorProvedAt", verified.factorProvedAt);
      c.set("signedInAt", verified.signedInAt);
      c.set("linkedAccounts", linked);
      if (sessionId) c.set("sessionId", sessionId);
    } catch (error) {
      if (keySetUnavailable(error)) {
        // Not the caller's fault and not a reason to sign them out.
        void reportHandledFailure(env, "auth-jwks-unavailable", error);
        c.header("Retry-After", "5");
        return errorResponse(c, "service_unavailable", OVERLOADED_MESSAGE);
      }
      // Never leak why verification failed (SPEC §7: 401 `unauthorized`).
      return errorResponse(c, "unauthorized", "Missing or invalid access token.");
    }
    await next();
  });
}
