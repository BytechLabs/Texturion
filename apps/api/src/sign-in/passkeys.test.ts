import { afterEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { cbor, newPasskeyDevice } from "../test/passkey-device";
import type { Twist } from "../test/passkey-device";
import type { Person } from "./database";
import {
  checkNewPasskey, checkPasskey, creationOptions, newNonce, passkeyAnswer, requestOptions,
} from "./passkeys";

const CERTIFICATE = vi.hoisted(() =>
  Array.from({ length: 32 }, (_, index) => (index * 7).toString(16).padStart(2, "0").toUpperCase()).join(":"));

vi.mock(import("@loonext/shared"), async (original) => ({ ...(await original()), ANDROID_CERTIFICATES: [CERTIFICATE] }));

const env = { APP_ORIGIN: "https://app.loonext.com" } as Env;
const person = { id: "0b7c1c2e-6f0e-4d5a-9a53-0d2f4f0a7c11", email: "sam@loonext.test" } as Person;
const androidApp = `android:apk-key-hash:${Buffer.from(CERTIFICATE.replaceAll(":", ""), "hex").toString("base64url")}`;

async function madePasskey(twist: Twist = {}) {
  const device = newPasskeyDevice();
  const nonce = newNonce();
  const answer = device.create(await creationOptions(env, person, nonce, []), twist);
  const read = passkeyAnswer.parse(answer);
  if (read.type !== "create") throw new Error("not a new passkey");
  return { device, kept: await checkNewPasskey(env, nonce, read.credential_response) };
}

async function used(twist: Twist = {}, counter = 0) {
  const { device, kept } = await madePasskey({ counter });
  if (kept === null) throw new Error("no passkey was made");
  const nonce = newNonce();
  const read = passkeyAnswer.parse(device.answer(await requestOptions(env, nonce, [kept]), twist));
  if (read.type !== "request") throw new Error("not an answer");
  return checkPasskey(env, person, nonce, [kept], read.credential_response);
}

const WRONG: [string, Twist][] = [
  ["another site", { origin: "https://app.loonext.com.evil.test" }],
  ["a page of ours that isn't the app", { origin: "https://loonext.com" }],
  ["another Android app", { origin: "android:apk-key-hash:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }],
  ["a passkey of another site", { rpId: "evil.test" }],
  ["an answer to another question", { challenge: newNonce() }],
  ["a frame in another site's page", { crossOrigin: true }],
  ["a phone that wasn't unlocked", { isUnlocked: false }],
];

describe("making a passkey", () => {
  it("asks for one that needs a face, a finger or the screen lock, and says nothing about its maker", async () => {
    const options = await creationOptions(env, person, newNonce(), [
      { credential: "b2xk", public_key: "", counter: 0, transports: ["internal"] },
    ]);
    expect(options).toMatchObject({
      rp: { id: "app.loonext.com", name: "Loonext" },
      user: { name: person.email },
      attestation: "none",
      authenticatorSelection: { userVerification: "required", residentKey: "required" },
      excludeCredentials: [{ id: "b2xk", transports: ["internal"] }],
    });
  });

  it("keeps the one that was made", async () => {
    const { device, kept } = await madePasskey();
    expect(kept).toMatchObject({ credential: device.id, counter: 0, transports: ["hybrid", "internal"] });
  });

  it("takes it from our Android app too", async () => {
    expect((await madePasskey({ origin: androidApp })).kept).not.toBeNull();
  });

  it.each([...WRONG, ["an answer from one there is", { type: "webauthn.get" }] as [string, Twist]])("refuses %s", async (_, twist) => {
    expect((await madePasskey(twist)).kept).toBeNull();
  });

  describe("with a statement by its maker", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("doesn't look at the statement, so nothing in it is fetched", async () => {
      const fetched = vi.fn();
      vi.stubGlobal("fetch", fetched);
      const attStmt = cbor.map([
        [cbor.text("alg"), cbor.number(-7)],
        [cbor.text("sig"), cbor.bytes(Buffer.alloc(70, 1))],
        [cbor.text("x5c"), cbor.list([cbor.bytes(Buffer.alloc(300, 2))])],
      ]);
      expect((await madePasskey({ attestation: { fmt: "packed", attStmt } })).kept).not.toBeNull();
      expect(fetched).not.toHaveBeenCalled();
    });
  });
});

describe("answering with a passkey", () => {
  it("works from the website and from our Android app", async () => {
    await expect(used()).resolves.toBe(0);
    await expect(used({ origin: androidApp })).resolves.toBe(0);
  });

  it.each([
    ...WRONG,
    ["one that was just made", { type: "webauthn.create" }] as [string, Twist],
    ["somebody else's", { userHandle: Buffer.from("another-person").toString("base64url") }] as [string, Twist],
  ])("refuses %s", async (_, twist) => {
    await expect(used(twist)).resolves.toBeNull();
  });

  it("refuses one whose count goes back, because that is a copy", async () => {
    await expect(used({ counter: 6 }, 5)).resolves.toBe(6);
    await expect(used({ counter: 5 }, 5)).resolves.toBeNull();
    await expect(used({ counter: 0 }, 5)).resolves.toBeNull();
  });

  it("refuses a passkey they don't have, and one signed by another", async () => {
    const { device, kept } = await madePasskey();
    const { device: other } = await madePasskey();
    const nonce = newNonce();
    const asked = await requestOptions(env, nonce, [kept!]);
    const theirs = passkeyAnswer.parse(other.answer(asked, { userHandle: Buffer.from(person.id).toString("base64url") }));
    if (theirs.type !== "request") throw new Error("not an answer");
    await expect(checkPasskey(env, person, nonce, [kept!], theirs.credential_response)).resolves.toBeNull();
    const pretended = { ...theirs.credential_response, id: device.id, rawId: device.id };
    await expect(checkPasskey(env, person, nonce, [kept!], pretended)).resolves.toBeNull();
  });
});
