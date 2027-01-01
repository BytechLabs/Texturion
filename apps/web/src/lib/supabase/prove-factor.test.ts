import { beforeEach, expect, it, vi } from "vitest";

import { NoAuthenticatorError, proveFactor } from "./prove-factor";

const { listFactors, challengeAndVerify } = vi.hoisted(() => ({
  listFactors: vi.fn(),
  challengeAndVerify: vi.fn(),
}));
vi.mock("./browser", () => ({
  getSupabaseBrowser: () => ({ auth: { mfa: { listFactors, challengeAndVerify } } }),
}));

beforeEach(() => {
  listFactors.mockReset().mockResolvedValue({ data: { totp: [{ id: "old" }, { id: "new" }] }, error: null });
  challengeAndVerify.mockReset();
});

it("takes the code from any of somebody's authenticators", async () => {
  challengeAndVerify.mockImplementation(async ({ factorId }: { factorId: string }) => ({
    error: factorId === "new" ? null : new Error("no"),
  }));
  await expect(proveFactor("123456")).resolves.toBeUndefined();
  expect(challengeAndVerify).toHaveBeenLastCalledWith({ factorId: "new", code: "123456" });
});

it("refuses a code that none of them shows, and an account without one", async () => {
  challengeAndVerify.mockResolvedValue({ error: new Error("no") });
  await expect(proveFactor("123456")).rejects.toThrow("no");
  listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
  await expect(proveFactor("123456")).rejects.toThrow(NoAuthenticatorError);
});
