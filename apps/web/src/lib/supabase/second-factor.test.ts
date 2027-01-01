/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { askForPasskey, secondFactors } from "./second-factor";

const { mfa } = vi.hoisted(() => ({
  mfa: { listFactors: vi.fn(), challenge: vi.fn(), verify: vi.fn() },
}));
vi.mock("./browser", () => ({ getSupabaseBrowser: () => ({ auth: { mfa } }) }));

const credentials = { create: vi.fn(), get: vi.fn() };
const wants = (type: "create" | "request") =>
  mfa.challenge.mockResolvedValue({
    data: { id: "question", webauthn: { type, credential_options: { publicKey: { challenge: type } } } },
    error: null,
  });

beforeEach(() => {
  for (const ask of [...Object.values(mfa), ...Object.values(credentials)]) ask.mockReset();
  mfa.verify.mockResolvedValue({ data: {}, error: null });
  credentials.create.mockResolvedValue({ id: "made" });
  credentials.get.mockResolvedValue({ id: "used" });
  vi.stubGlobal("PublicKeyCredential", vi.fn());
  vi.stubGlobal("navigator", { credentials });
});
afterEach(() => vi.unstubAllGlobals());

describe(askForPasskey, () => {
  it.each([["create", "made"], ["request", "used"]] as const)("does what the server wants: %s", async (type, id) => {
    wants(type);
    await expect(askForPasskey("factor")).resolves.toBe(true);
    const asked = type === "create" ? credentials.create : credentials.get;
    expect(asked).toHaveBeenCalledExactlyOnceWith({ publicKey: { challenge: type } });
    expect(mfa.verify).toHaveBeenCalledExactlyOnceWith({
      factorId: "factor",
      challengeId: "question",
      webauthn: expect.objectContaining({ type, credential_response: { id } }),
    });
  });

  it("is false when the person closed the browser's window", async () => {
    wants("request");
    credentials.get.mockRejectedValueOnce(new DOMException("closed", "NotAllowedError")).mockResolvedValueOnce(null);
    await expect(askForPasskey("factor")).resolves.toBe(false);
    await expect(askForPasskey("factor")).resolves.toBe(false);
    expect(mfa.verify).not.toHaveBeenCalled();
  });

  it("fails when the device or the server refuses", async () => {
    wants("create");
    credentials.create.mockRejectedValueOnce(new DOMException("already here", "InvalidStateError"));
    await expect(askForPasskey("factor")).rejects.toThrow("already here");
    mfa.verify.mockResolvedValueOnce({ data: null, error: new Error("wrong") });
    await expect(askForPasskey("factor")).rejects.toThrow("wrong");
    mfa.challenge.mockResolvedValueOnce({ data: null, error: new Error("offline") });
    await expect(askForPasskey("factor")).rejects.toThrow("offline");
  });
});

describe(secondFactors, () => {
  it("names a passkey only where the browser knows them", async () => {
    mfa.listFactors.mockResolvedValue({ data: { webauthn: [{ id: "key" }], totp: [{ id: "app" }] }, error: null });
    await expect(secondFactors()).resolves.toEqual({ passkey: "key", code: "app" });
    vi.stubGlobal("PublicKeyCredential", undefined);
    await expect(secondFactors()).resolves.toEqual({ passkeyElsewhere: true, code: "app" });
  });
});
