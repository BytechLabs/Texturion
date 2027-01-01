/** A phone with a passkey on it, in software: what a browser would send for it (WebAuthn, level 3). */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

interface Asked {
  challenge: string;
  rp?: { id?: string };
  rpId?: string;
  user?: { id: string };
  allowCredentials?: { id: string }[];
  excludeCredentials?: { id: string }[];
}

/** What goes another way than it should. */
export interface Twist {
  origin?: string;
  rpId?: string;
  challenge?: string;
  type?: string;
  crossOrigin?: boolean;
  /** Whether the phone saw a face, a finger or the screen lock. */
  isUnlocked?: boolean;
  counter?: number;
  userHandle?: string;
  attestation?: { fmt: string; attStmt: Uint8Array };
}

const base64Url = (bytes: Uint8Array | string) => Buffer.from(bytes).toString("base64url");
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest();

/** As much CBOR as a passkey is written in. */
function head(major: number, length: number): Buffer {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 256) return Buffer.from([(major << 5) | 24, length]);
  return Buffer.from([(major << 5) | 25, length >> 8, length & 0xFF]);
}
export const cbor = {
  number: (value: number) => (value < 0 ? head(1, -1 - value) : head(0, value)),
  text: (value: string) => Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]),
  bytes: (value: Uint8Array) => Buffer.concat([head(2, value.length), value]),
  list: (items: Uint8Array[]) => Buffer.concat([head(4, items.length), ...items]),
  map: (pairs: [Uint8Array, Uint8Array][]) => Buffer.concat([head(5, pairs.length), ...pairs.flat()]),
};

export function newPasskeyDevice(site = "https://app.loonext.com") {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const id = randomBytes(32);
  let handle = "";

  const clientData = (type: string, challenge: string, twist: Twist) =>
    base64Url(JSON.stringify({
      type: twist.type ?? type,
      challenge: twist.challenge ?? challenge,
      origin: twist.origin ?? site,
      crossOrigin: twist.crossOrigin ?? false,
    }));

  function authenticatorData(rpId: string, twist: Twist, credential?: Uint8Array): Buffer {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(twist.counter ?? 0);
    const present = 0x01;
    const unlocked = twist.isUnlocked === false ? 0 : 0x04;
    const flags = present | unlocked | (credential ? 0x40 : 0);
    return Buffer.concat([sha256(twist.rpId ?? rpId), Buffer.from([flags]), counter, credential ?? Buffer.alloc(0)]);
  }

  return {
    id: base64Url(id),

    create(asked: Asked, twist: Twist = {}) {
      handle = asked.user?.id ?? "";
      const key = cbor.map([
        [cbor.number(1), cbor.number(2)],
        [cbor.number(3), cbor.number(-7)],
        [cbor.number(-1), cbor.number(1)],
        [cbor.number(-2), cbor.bytes(Buffer.from(jwk.x!, "base64url"))],
        [cbor.number(-3), cbor.bytes(Buffer.from(jwk.y!, "base64url"))],
      ]);
      const credential = Buffer.concat([Buffer.alloc(16), Buffer.from([0, id.length]), id, key]);
      const attestation = twist.attestation ?? { fmt: "none", attStmt: cbor.map([]) };
      return {
        type: "create" as const,
        credential_response: {
          id: base64Url(id),
          rawId: base64Url(id),
          type: "public-key" as const,
          response: {
            clientDataJSON: clientData("webauthn.create", asked.challenge, twist),
            attestationObject: base64Url(cbor.map([
              [cbor.text("fmt"), cbor.text(attestation.fmt)],
              [cbor.text("attStmt"), attestation.attStmt],
              [cbor.text("authData"), cbor.bytes(authenticatorData(asked.rp?.id ?? "", twist, credential))],
            ])),
            transports: ["internal", "hybrid"],
          },
          clientExtensionResults: {},
        },
      };
    },

    answer(asked: Asked, twist: Twist = {}) {
      const data = authenticatorData(asked.rpId ?? "", twist);
      const clientDataJSON = clientData("webauthn.get", asked.challenge, twist);
      return {
        type: "request" as const,
        credential_response: {
          id: base64Url(id),
          rawId: base64Url(id),
          type: "public-key" as const,
          response: {
            clientDataJSON,
            authenticatorData: base64Url(data),
            signature: base64Url(sign("sha256", Buffer.concat([data, sha256(Buffer.from(clientDataJSON, "base64url"))]), privateKey)),
            userHandle: twist.userHandle ?? handle,
          },
          clientExtensionResults: {},
        },
      };
    },
  };
}
