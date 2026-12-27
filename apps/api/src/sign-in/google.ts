import { createRemoteJWKSet, jwtVerify } from "jose";

import type { Env } from "../env";
import { fetchWithDeadline } from "../http/deadline";
import { readEmail } from "./request";
import { RefusalError } from "./refusals";
import { toBase64Url } from "./secrets";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"), {
  timeoutDuration: 5000,
});

export interface Google {
  clientId: string;
  clientSecret: string;
}

export function googleOf(env: Env): Google {
  const { GOOGLE_SIGN_IN_CLIENT_ID: clientId, GOOGLE_SIGN_IN_CLIENT_SECRET: clientSecret } = env;
  if (clientId === undefined || clientSecret === undefined) {
    throw new RefusalError(400, "validation_failed", "Unsupported provider: provider is not enabled");
  }
  return { clientId, clientSecret };
}

/** What Google says about somebody, once its signature was checked. */
export interface GooglePerson {
  subject: string;
  email: string;
  data: Record<string, unknown>;
}

export interface Leaving {
  state: string;
  nonce: string;
  verifier: string;
  redirect: string;
}

export async function leaveForGoogle(google: Google, leaving: Leaving): Promise<string> {
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    client_id: google.clientId,
    redirect_uri: leaving.redirect,
    response_type: "code",
    scope: "openid email profile",
    state: leaving.state,
    nonce: leaving.nonce,
    code_challenge: await challengeOf(leaving.verifier),
    code_challenge_method: "S256",
    // So nobody is signed in through Google without a press of their own.
    prompt: "select_account",
  }).toString();
  return url.href;
}

export async function whoGoogleSentBack(
  google: Google,
  code: string,
  leaving: Omit<Leaving, "state">,
): Promise<GooglePerson> {
  const response = await fetchWithDeadline(TOKEN, {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: google.clientId,
      client_secret: google.clientSecret,
      redirect_uri: leaving.redirect,
      grant_type: "authorization_code",
      code_verifier: leaving.verifier,
    }),
  }, 10_000);
  if (!response.ok) {
    // Google names what is wrong with our side here, and nothing about the person.
    console.error("google refused a sign-in code:", response.status, (await response.text()).slice(0, 200));
    throw new RefusalError(500, "unexpected_failure", "Unable to exchange external code");
  }
  const { id_token: idToken } = await response.json<{ id_token?: string }>();
  return whoGoogleSigned(google, idToken ?? "", leaving.nonce);
}

async function whoGoogleSigned(
  google: Google,
  idToken: string,
  nonce: string,
): Promise<GooglePerson> {
  const { payload } = await jwtVerify(idToken, keys, {
    algorithms: ["RS256"],
    issuer: ISSUERS,
    audience: google.clientId,
    requiredClaims: ["sub", "exp", "iat"],
  }).catch(() => {
    throw new RefusalError(400, "bad_jwt", "Bad ID token");
  });
  if (payload.nonce !== nonce) {
    throw new RefusalError(400, "bad_jwt", "Nonces mismatch");
  }
  // An address Google hasn't checked could be anybody's, and it decides whose account this is.
  if (payload.email_verified !== true || typeof payload.email !== "string") {
    throw new RefusalError(403, "provider_email_needs_verification", "Google has not verified this email");
  }
  const email = readEmail(payload.email);
  const name = typeof payload.name === "string" ? payload.name.slice(0, 200) : undefined;
  const picture = typeof payload.picture === "string" ? payload.picture.slice(0, 1000) : undefined;
  return {
    subject: payload.sub!,
    email,
    data: {
      iss: payload.iss, email, email_verified: true, provider_id: payload.sub,
      ...(name === undefined ? {} : { name, full_name: name }),
      ...(picture === undefined ? {} : { picture, avatar_url: picture }),
    },
  };
}

/** The S256 challenge for a verifier (RFC 7636). */
export async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return toBase64Url(new Uint8Array(digest));
}
