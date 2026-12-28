import { createRemoteJWKSet, errors, jwtVerify } from "jose";

import { readEmail } from "./request";
import { RefusalError } from "./refusals";
import { toHex } from "./secrets";

const ISSUER = "https://appleid.apple.com";
/** Our iPhone app. A token Apple made for any other app opens nothing here. */
const APP = "com.loonext.ios";
const keys = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"), { timeoutDuration: 5000 });

/** What Apple says about somebody, once its signature was checked. */
export interface ApplePerson {
  subject: string;
  email: string;
  data: Record<string, unknown>;
}

/**
 * Reads the token the iPhone app got from Apple. `nonce` is what the app made up for this
 * one sign-in: Apple only ever saw its hash, so a token taken from elsewhere is no use.
 */
export async function whoAppleSigned(idToken: string, nonce: string): Promise<ApplePerson> {
  const { payload } = await jwtVerify(idToken, keys, {
    algorithms: ["RS256"],
    issuer: ISSUER,
    audience: APP,
    requiredClaims: ["sub", "exp", "iat"],
    // Apple's own limit is a day. The app sends it on within seconds.
    maxTokenAge: "10m",
    clockTolerance: 30,
  }).catch((error: unknown) => {
    // Apple's keys out of reach is our trouble, and worth another try.
    if (!(error instanceof errors.JOSEError) || error instanceof errors.JWKSTimeout || error.code === "ERR_JOSE_GENERIC") {
      throw error;
    }
    throw new RefusalError(400, "bad_jwt", "Bad ID token");
  });
  if (payload.nonce !== (await sha256(nonce))) throw new RefusalError(400, "bad_jwt", "Nonces mismatch");

  const { sub: subject, iss, email: named } = payload;
  // An address Apple hasn't checked could be anybody's, and it decides whose account this
  // is. Apple writes yes as true or as "true", and names no address for some accounts
  // that a school or a company manages.
  if (typeof named !== "string" || !isYes(payload.email_verified)) {
    throw new RefusalError(403, "provider_email_needs_verification", "Apple has not verified this email");
  }
  const email = readEmail(named);
  return {
    subject: subject!,
    email,
    data: {
      iss, email, email_verified: true, provider_id: subject,
      ...(isYes(payload.is_private_email) && { is_private_email: true }),
    },
  };
}

const isYes = (claim: unknown): boolean => claim === true || claim === "true";

async function sha256(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}
