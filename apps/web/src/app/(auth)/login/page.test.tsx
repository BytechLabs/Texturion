// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { stubTurnstile } from "@/test/turnstile";

import LoginPage from "./page";

const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn() }));

vi.mock("@/env", () => ({ publicEnv: { NEXT_PUBLIC_TURNSTILE_SITE_KEY: "test-key" } }));
vi.mock("@/lib/supabase/browser", () => ({ getSupabaseBrowser: () => ({ auth }) }));
vi.mock("@/components/auth/mfa-challenge", () => ({ MfaChallenge: () => null }));
vi.mock("@/lib/auth/end-session", () => ({ endSessionOnThisDevice: vi.fn() }));
vi.mock("@/components/auth/oauth-buttons", () => ({ OAuthButtons: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));

let widget: ReturnType<typeof stubTurnstile>;

beforeEach(() => {
  auth.signInWithPassword.mockReset().mockResolvedValue({ error: { message: "Invalid login credentials" } });
  widget = stubTurnstile();
});

afterEach(() => {
  cleanup();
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
