// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { stubTurnstile } from "@/test/turnstile";

import LoginPage from "./page";

const address = vi.hoisted(() => ({ search: "" }));
const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), resend: vi.fn() }));

vi.mock("@/env", () => ({ publicEnv: { NEXT_PUBLIC_TURNSTILE_SITE_KEY: "test-key" } }));
vi.mock("@/lib/supabase/browser", () => ({ getSupabaseBrowser: () => ({ auth }) }));
vi.mock("@/components/auth/mfa-challenge", () => ({ MfaChallenge: () => null }));
vi.mock("@/lib/auth/end-session", () => ({ endSessionOnThisDevice: vi.fn() }));
vi.mock("@/components/auth/oauth-buttons", () => ({ OAuthButtons: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams(address.search),
}));

let widget: ReturnType<typeof stubTurnstile>;

beforeEach(() => {
  auth.signInWithPassword.mockReset().mockResolvedValue({ error: { message: "Invalid login credentials" } });
  widget = stubTurnstile();
});

afterEach(() => {
  cleanup();
  address.search = "";
  delete window.turnstile;
});

const button = () => screen.getByRole<HTMLButtonElement>("button", { name: /log in|logging in/i });

async function fillAndPress() {
  await act(async () => { render(<LoginPage />); });
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "ana@example.test" } });
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "example-password" } });
  expect(button().disabled).toBe(false);
  await act(async () => { fireEvent.click(button()); });
}

it("holds the sign-in until the security check hands over a token", async () => {
  await fillAndPress();
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
  expect(button().disabled).toBe(true);

  await widget.pass("fresh-token");
  expect(auth.signInWithPassword).toHaveBeenCalledExactlyOnceWith({
    email: "ana@example.test",
    password: "example-password",
    options: { captchaToken: "fresh-token" },
  });
  // The refused attempt spent that token, so a new check is already running.
  expect(widget.render).toHaveBeenCalledTimes(2);
  expect(button().disabled).toBe(false);
});

it("sends nothing when the check fails, and gives the button back", async () => {
  await fillAndPress();
  await act(async () => { widget.latest()["error-callback"](); });
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("security check");
  expect(button().disabled).toBe(false);
});

it("asks somebody who never confirmed their email for a new code", async () => {
  auth.signInWithPassword.mockResolvedValue({ error: { code: "email_not_confirmed" } });
  // The email they got a moment ago still works, so this is not a failure.
  auth.resend.mockResolvedValue({ error: { code: "over_email_send_rate_limit" } });
  await fillAndPress();
  await widget.pass("sign-in-token");
  await widget.pass("code-token");

  expect(auth.resend).toHaveBeenCalledExactlyOnceWith({
    type: "signup",
    email: "ana@example.test",
    options: {
      captchaToken: "code-token",
      emailRedirectTo: `${window.location.origin}/onboarding`,
    },
  });
  expect(screen.getByLabelText("Code from the email")).toBeInstanceOf(HTMLInputElement);
});

it("says why when this device was signed out elsewhere", async () => {
  address.search = "reason=signed-out&next=%2Finbox";
  await act(async () => { render(<LoginPage />); });
  expect(screen.getByRole("status").textContent).toBe("This device was signed out. Log in again to continue.");
});
