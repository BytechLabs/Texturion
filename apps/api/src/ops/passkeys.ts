/**
 * The portal's own second lock (WebAuthn), behind Cloudflare Access. A passkey can't be
 * typed into a copied page, and these work only on the portal's address.
 */
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { decodeAttestationObject, decodeClientDataJSON, isoCBOR } from "@simplewebauthn/server/helpers";
import { z } from "zod";

import { fromBase64Url, toBase64Url } from "../sign-in/secrets";
import type { OpsEnv } from "./env";

/** ES256 and RS256. Every phone, computer and security key speaks one of them. */
const ALGORITHMS = [-7, -257];
const TIMEOUT = 300_000;

const encoded = (most: number) => z.string().min(1).max(most).regex(/^[\w-]+$/u);
const common = { id: encoded(1400), rawId: encoded(1400), type: z.literal("public-key") };
const newPasskey = z.object({
  ...common, response: z.object({ clientDataJSON: encoded(4096), attestationObject: encoded(16_384) }),
});
const signature = z.object({
  ...common, response: z.object({ clientDataJSON: encoded(4096), authenticatorData: encoded(4096), signature: encoded(4096) }),
});
export const addRequest = z.object({ link: encoded(100), answer: newPasskey });
export const signInRequest = z.object({ answer: signature });

const host = (env: OpsEnv) => new URL(env.OPS_ORIGIN).hostname;
const listed = (ids: string[]) => ids.map((id) => ({ id }));

export async function creationOptions(env: OpsEnv, email: string, challenge: string, existing: string[]) {
  return generateRegistrationOptions({
    rpName: "Loonext support",
    rpID: host(env),
    userName: email,
    userDisplayName: email,
    userID: new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email))),
    challenge: fromBase64Url(challenge),
    timeout: TIMEOUT,
    attestationType: "none",
    excludeCredentials: listed(existing),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
    supportedAlgorithmIDs: ALGORITHMS,
  });
}

export async function requestOptions(env: OpsEnv, challenge: string, existing: string[]) {
  return generateAuthenticationOptions({
    rpID: host(env),
    challenge: fromBase64Url(challenge),
    timeout: TIMEOUT,
    allowCredentials: listed(existing),
    userVerification: "required",
  });
}

/** What was signed. The database then uses it up, so it counts once. */
export function challengeIn(clientDataJSON: string): string | null {
  try {
    const { challenge, crossOrigin } = decodeClientDataJSON(clientDataJSON);
    // Nothing of ours asks from inside another site's page.
    return crossOrigin === true ? null : challenge;
  } catch {
    return null;
  }
}

/** The new passkey as it is kept, or null when anything about it is wrong. */
export async function checkNewPasskey(env: OpsEnv, challenge: string, answer: z.infer<typeof newPasskey>) {
  try {
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response: {
        ...answer,
        response: { ...answer.response, attestationObject: unattested(answer.response.attestationObject) },
        clientExtensionResults: {},
      },
      expectedChallenge: challenge,
      expectedOrigin: env.OPS_ORIGIN,
      expectedRPID: host(env),
      requireUserVerification: true,
      supportedAlgorithmIDs: ALGORITHMS,
    });
    if (!verified || registrationInfo.credential.id !== answer.id) return null;
    const { id, publicKey, counter } = registrationInfo.credential;
    return { id, publicKey: toBase64Url(publicKey), counter };
  } catch {
    return null;
  }
}

/** How often the passkey says it was used, or null when anything is wrong. */
export async function checkPasskey(
  env: OpsEnv, challenge: string, kept: { public_key: string; counter: number }, answer: z.infer<typeof signature>,
): Promise<number | null> {
  try {
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response: { ...answer, clientExtensionResults: {} },
      expectedChallenge: challenge,
      expectedOrigin: env.OPS_ORIGIN,
      expectedRPID: host(env),
      requireUserVerification: true,
      credential: { id: answer.id, publicKey: fromBase64Url(kept.public_key), counter: kept.counter },
    });
    return verified ? authenticationInfo.newCounter : null;
  } catch {
    return null;
  }
}

type Encodable = Parameters<typeof isoCBOR.encode>[0];

/**
 * The same passkey without what its maker says about it. We ask for no such statement, and
 * checking one that came anyway would fetch addresses that whoever sent it chose.
 */
function unattested(attestationObject: string): string {
  const authData = decodeAttestationObject(fromBase64Url(attestationObject)).get("authData");
  return toBase64Url(isoCBOR.encode(new Map<string, Encodable>([
    ["fmt", "none"], ["attStmt", new Map()], ["authData", authData],
  ])));
}
