/**
 * Passkeys (WebAuthn): a second step on somebody's own phone, computer or security key,
 * opened with their face, fingerprint or screen lock.
 *
 * Which site and which apps may answer is decided here and never read from the request,
 * although the apps send it along.
 */
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { AuthenticatorTransport } from "@simplewebauthn/server";
import { decodeAttestationObject, decodeClientDataJSON, isoCBOR } from "@simplewebauthn/server/helpers";
import { z } from "zod";

import { ANDROID_CERTIFICATES } from "@loonext/shared";

import type { Env } from "../env";
import type { Person } from "./database";
import { fromBase64Url, toBase64Url } from "./secrets";

/** ES256 and RS256. Every phone, computer and security key speaks one of them. */
const ALGORITHMS = [-7, -257];
const TIMEOUT = 300_000;

const TRANSPORTS = ["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"] as const;

const encoded = (most: number) => z.string().max(most).regex(/^[\w-]+$/);
const common = {
  id: encoded(1400),
  rawId: encoded(1400),
  type: z.literal("public-key"),
};

/** What the apps send back: a new passkey, or an answer from one there already is. */
export const passkeyAnswer = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("create"),
    credential_response: z.object({
      ...common,
      response: z.object({
        clientDataJSON: encoded(4096),
        attestationObject: encoded(16_384),
        transports: z.array(z.string().max(20)).max(10).optional(),
      }),
    }),
  }),
  z.object({
    type: z.literal("request"),
    credential_response: z.object({
      ...common,
      response: z.object({
        clientDataJSON: encoded(4096),
        authenticatorData: encoded(4096),
        signature: encoded(4096),
        userHandle: z.string().max(200).nullish(),
      }),
    }),
  }),
]);
type PasskeyAnswer = z.infer<typeof passkeyAnswer>;
type Answer<Type extends PasskeyAnswer["type"]> = Extract<PasskeyAnswer, { type: Type }>["credential_response"];

export interface KeptPasskey {
  credential: string;
  public_key: string;
  counter: number;
  transports: string[];
}

/** The website, and our Android app by the certificate it is signed with. An iPhone says it is the website. */
function siteOf(env: Env): { rpID: string; origins: string[] } {
  const { hostname, origin } = new URL(env.APP_ORIGIN);
  const androidApps = ANDROID_CERTIFICATES.map((certificate) =>
    `android:apk-key-hash:${toBase64Url(Uint8Array.from(certificate.split(":"), (byte) => Number.parseInt(byte, 16)))}`);
  return { rpID: hostname, origins: [origin, ...androidApps] };
}

/** Something to sign that nobody can know beforehand. */
export const newNonce = (): string => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

/** An account's id, as a passkey keeps it. */
const handleOf = (person: Person) => Uint8Array.from(new TextEncoder().encode(person.id));

const listed = (passkeys: KeptPasskey[]) =>
  passkeys.map(({ credential, transports }) => ({
    id: credential,
    transports: transports as AuthenticatorTransport[],
  }));

/** What a phone or browser needs to make a passkey. */
export async function creationOptions(env: Env, person: Person, nonce: string, existing: KeptPasskey[]) {
  return generateRegistrationOptions({
    rpName: "Loonext",
    rpID: siteOf(env).rpID,
    userName: person.email,
    userDisplayName: person.email,
    userID: handleOf(person),
    challenge: fromBase64Url(nonce),
    timeout: TIMEOUT,
    attestationType: "none",
    excludeCredentials: listed(existing),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    supportedAlgorithmIDs: ALGORITHMS,
  });
}

/** What one needs to answer with any of the passkeys somebody has. */
export async function requestOptions(env: Env, nonce: string, existing: KeptPasskey[]) {
  return generateAuthenticationOptions({
    rpID: siteOf(env).rpID,
    challenge: fromBase64Url(nonce),
    timeout: TIMEOUT,
    allowCredentials: listed(existing),
    userVerification: "required",
  });
}

/** The new passkey as it is kept, or null when anything about the answer is wrong. */
export async function checkNewPasskey(
  env: Env, nonce: string, answer: Answer<"create">,
): Promise<KeptPasskey | null> {
  const { rpID, origins } = siteOf(env);
  try {
    if (isFramed(answer.response.clientDataJSON)) return null;
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response: {
        ...answer,
        response: { clientDataJSON: answer.response.clientDataJSON, attestationObject: unattested(answer.response.attestationObject) },
        clientExtensionResults: {},
      },
      expectedChallenge: nonce,
      expectedOrigin: origins,
      expectedRPID: rpID,
      requireUserVerification: true,
      supportedAlgorithmIDs: ALGORITHMS,
    });
    if (!verified) return null;
    const { credential } = registrationInfo;
    if (credential.id !== answer.id) return null;
    return {
      credential: credential.id,
      public_key: toBase64Url(credential.publicKey),
      counter: credential.counter,
      transports: TRANSPORTS.filter((transport) => answer.response.transports?.includes(transport)),
    };
  } catch {
    // It throws at the first thing that is wrong, and who asks is only told that it is.
    return null;
  }
}

/** How often the passkey says it was used, or null when it isn't theirs or anything is wrong. */
export async function checkPasskey(
  env: Env, person: Person, nonce: string, existing: KeptPasskey[], answer: Answer<"request">,
): Promise<number | null> {
  const { rpID, origins } = siteOf(env);
  const kept = existing.find(({ credential }) => credential === answer.id);
  if (kept === undefined) return null;
  const { clientDataJSON, authenticatorData, signature, userHandle } = answer.response;
  if (userHandle && userHandle !== toBase64Url(handleOf(person))) return null;
  try {
    if (isFramed(clientDataJSON)) return null;
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response: { ...answer, response: { clientDataJSON, authenticatorData, signature }, clientExtensionResults: {} },
      expectedChallenge: nonce,
      expectedOrigin: origins,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: kept.credential, publicKey: fromBase64Url(kept.public_key), counter: kept.counter },
    });
    return verified ? authenticationInfo.newCounter : null;
  } catch {
    return null;
  }
}

/** Nothing of ours asks for a passkey from inside another site's page. */
const isFramed = (clientDataJSON: string): boolean => decodeClientDataJSON(clientDataJSON).crossOrigin === true;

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
