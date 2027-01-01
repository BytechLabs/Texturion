/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MfaChallenge } from "./mfa-challenge";

const { secondFactors, askForPasskey, proveFactor } = vi.hoisted(() => ({
  secondFactors: vi.fn(),
  askForPasskey: vi.fn(),
  proveFactor: vi.fn(),
}));
vi.mock("@/lib/supabase/second-factor", () => ({ secondFactors, askForPasskey }));
vi.mock(import("@/lib/supabase/prove-factor"), async (original) => ({ ...(await original()), proveFactor }));

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const choices = () => screen.getAllByRole("button").map((button) => button.textContent);

async function open(factors: { passkey?: string; code?: string; passkeyElsewhere?: boolean }) {
  secondFactors.mockResolvedValue(factors);
  const onVerified = vi.fn();
  render(<MfaChallenge onVerified={onVerified} />);
  await screen.findByRole("heading");
  return onVerified;
}

beforeEach(() => {
  secondFactors.mockReset();
  askForPasskey.mockReset().mockResolvedValue(true);
  proveFactor.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

describe(MfaChallenge, () => {
  it("leaves the box for a code empty, with a name", async () => {
    await open({ code: "app" });
    const digits = screen.getByLabelText<HTMLInputElement>("Six-digit code");
    expect([digits.value, digits.placeholder]).toEqual(["", ""]);

    press("I don't have my authenticator");
    const recovery = screen.getByLabelText<HTMLInputElement>("Recovery code");
    expect([recovery.value, recovery.placeholder]).toEqual(["", ""]);
  });

  it("asks for a passkey first, with one other way at a time", async () => {
    const onVerified = await open({ passkey: "key", code: "app" });
    expect(choices()).toEqual(["Use my passkey", "Use a code instead"]);
    press("Use a code instead");
    expect(choices()).toEqual(["Continue", "Use my passkey", "I don't have my authenticator"]);
    press("I don't have my authenticator");
    expect(choices()).toEqual(["Use this code", "Use my passkey"]);
    press("Use my passkey");
    press("Use my passkey");
    await waitFor(() => expect(onVerified).toHaveBeenCalledOnce());
    expect(askForPasskey).toHaveBeenCalledWith("key");
  });

  it("offers no code to somebody without an authenticator app", async () => {
    await open({ passkey: "key" });
    expect(choices()).toEqual(["Use my passkey", "Use a recovery code"]);
  });

  it("says so when the passkey failed, and when they closed the browser's window", async () => {
    askForPasskey.mockResolvedValueOnce(false);
    const onVerified = await open({ passkey: "key" });
    press("Use my passkey");
    const problem = async () => (await screen.findByRole("alert")).textContent;
    await expect(problem()).resolves.toBe("We couldn't confirm it's you. Try again.");

    let refuse = (_: Error) => {};
    askForPasskey.mockReturnValueOnce(new Promise((_resolve, reject) => { refuse = reject; }));
    press("Use my passkey");
    expect(screen.queryByRole("alert")).toBeNull();
    refuse(new Error("refused"));
    await expect(problem()).resolves.toBe("We couldn't confirm it's you. Try again.");
    expect(onVerified).not.toHaveBeenCalled();
  });

  it("says so when this browser can't use the passkey they have", async () => {
    await open({ passkeyElsewhere: true });
    expect(screen.getByText(/This browser can't use your passkey/)).toBeInstanceOf(Element);
    expect(choices()).toEqual(["Use this code"]);
  });

  it("asks for a recovery code where nothing else works in this browser", async () => {
    await open({});
    expect(screen.getByLabelText("Recovery code")).toBeInstanceOf(Element);
  });

  it("can be tried again when we couldn't ask what they have", async () => {
    secondFactors.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ code: "app" });
    render(<MfaChallenge onVerified={vi.fn()} footer="Sign out" />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await expect(screen.findByLabelText("Six-digit code")).resolves.toBeInstanceOf(Element);
  });
});
