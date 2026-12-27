import { createLocalJWKSet, importJWK, SignJWT } from "jose";
import type { JSONWebKeySet, JWK } from "jose";

import type { Session } from "./database";
import { fromBase64Url, keyedHash, sameBytes, toBase64Url } from "./secrets";
import type { SignIn } from "./secrets";

/** How long an access token lasts, in seconds. */
const LASTS = 3600;

interface PrivateKey extends JWK {
  kid: string;
}

const parsed = new Map<string, PrivateKey[]>();

function privateKeys(keys: string): PrivateKey[] {
  let known = parsed.get(keys);
  if (known === undefined) {
    known = JSON.parse(keys) as PrivateKey[];
    if (known.length === 0 || known.some((key) => !key.kid || !key.d || key.crv !== "P-256")) {
      throw new Error("SIGN_IN_KEYS must be a list of private P-256 keys, each with a kid");
    }
    parsed.set(keys, known);
  }
  return known;
}

/** The public half of each key, for anyone who checks a token. */
export function publicKeys(signIn: SignIn): JSONWebKeySet {
  // Named one by one, so nothing private can ever come along.
  return {
    keys: privateKeys(signIn.keys).map(({ kid, x, y }) => ({
      kid, x, y, kty: "EC", crv: "P-256", alg: "ES256", use: "sig", key_ops: ["verify"],
    })),
  };
}

const resolvers = new Map<string, ReturnType<typeof createLocalJWKSet>>();

/** The keys our own tokens are checked with, without asking anybody. */
export function ownKeySet(signIn: SignIn): ReturnType<typeof createLocalJWKSet> {
  let resolver = resolvers.get(signIn.keys);
  if (resolver === undefined) {
    resolver = createLocalJWKSet(publicKeys(signIn));
    resolvers.set(signIn.keys, resolver);
  }
  return resolver;
}

/** What an app is given when it signs in or refreshes. */
export async function sessionAnswer(
  signIn: SignIn,
  issuer: string,
  session: Session,
): Promise<Record<string, unknown>> {
  const [key] = privateKeys(signIn.keys);
  const now = Math.floor(Date.now() / 1000);
  const { person } = session;
  const token = await new SignJWT({
    email: person.email,
    phone: "",
    app_metadata: person.app_metadata,
    user_metadata: person.user_metadata,
    role: "authenticated",
    aal: session.aal,
    amr: Object.entries(session.proofs)
      .map(([method, timestamp]) => ({ method, timestamp }))
      .toSorted((a, b) => b.timestamp - a.timestamp),
    session_id: session.session_id,
    is_anonymous: false,
  })
    .setProtectedHeader({ alg: "ES256", kid: key.kid, typ: "JWT" })
    .setIssuer(issuer)
    .setSubject(person.id)
    .setAudience("authenticated")
    .setIssuedAt(now)
    .setExpirationTime(now + LASTS)
    .sign(await importJWK(key, "ES256"));
  return {
    access_token: token,
    token_type: "bearer",
    expires_in: LASTS,
    expires_at: now + LASTS,
    refresh_token: await refreshToken(signIn, session.session_id, session.counter),
    user: person,
  };
}

/**
 * A refresh token names its session and its place there, signed with SIGN_IN_SECRET.
 * The database only knows the place, so a copy of the database signs nobody in.
 */
async function refreshToken(signIn: SignIn, sessionId: string, counter: number | string): Promise<string> {
  const body = `${sessionId}.${counter}`;
  const signature = await keyedHash(signIn, "refresh-token", body);
  return toBase64Url(new TextEncoder().encode(`${body}.${toBase64Url(signature)}`));
}

/** Null when it isn't one of ours. */
export async function readRefreshToken(
  signIn: SignIn,
  token: string,
): Promise<{ sessionId: string; counter: string } | null> {
  if (token.length > 200) return null;
  try {
    const [sessionId, counter] = new TextDecoder().decode(fromBase64Url(token)).split(".");
    const ours = await refreshToken(signIn, sessionId, counter);
    const encoder = new TextEncoder();
    return sameBytes(encoder.encode(token), encoder.encode(ours)) ? { sessionId, counter } : null;
  } catch {
    return null;
  }
}
