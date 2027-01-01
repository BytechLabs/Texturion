// @vitest-environment happy-dom

import { AuthApiError } from "@supabase/supabase-js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { stubTurnstile } from "@/test/turnstile";

import SignupPage from "./page";

const auth = vi.hoisted(() => ({
  signUp: vi.fn(),
  resend: vi.fn(async (): Promise<{ error: unknown }> => ({ error: null })),
  verifyOtp: vi.fn(),
}));
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));

vi.mock("@/env", () => ({ publicEnv: { NEXT_PUBLIC_TURNSTILE_SITE_KEY: "test-key" } }));
vi.mock("@/lib/auth/use-link-invite", () => ({
  useLinkInvite: (token: string | null) => ({ data: token ? { name: "Jake" } : undefined }),
}));
vi.mock("@/lib/supabase/browser", () => ({ getSupabaseBrowser: () => ({ auth }) }));
vi.mock("@/components/auth/oauth-buttons", () => ({ OAuthButtons: () => null }));
vi.mock("@/lib/analytics/events", () => ({
  trackSignupStarted: () => {},
  trackSignupCompleted: () => {},
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

let widget: ReturnType<typeof stubTurnstile>;

beforeEach(() => {
  auth.signUp.mockReset().mockResolvedValue({
    data: { session: null, user: { identities: [{}] } },
    error: null,
  });
  auth.verifyOtp.mockReset();
  widget = stubTurnstile();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  delete window.turnstile;
});

async function signUp() {
  await act(async () => { render(<SignupPage />); });
  fireEvent.change(screen.getByLabelText(/name/i), { target: { value: "Ana" } });
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "ana@example.test" } });
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "example-password" } });
  await widget.pass("signup-token");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  });
}

const codeBox = () => screen.getByLabelText<HTMLInputElement>("Code from the email");

const type = (code: string) =>
  act(async () => { fireEvent.change(codeBox(), { target: { value: code } }); });

it("links each input to its own error only when the message exists", async () => {
  await act(async () => { render(<SignupPage />); });
  const fields = [
    screen.getByLabelText(/name/i),
    screen.getByLabelText(/email/i),
    screen.getByLabelText(/^password$/i),
  ];
  for (const field of fields) {
    expect(field.hasAttribute("aria-describedby")).toBe(false);
  }
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  });
  for (const field of fields) {
    const message = field.closest('[data-slot="form-item"]')?.querySelector('[data-slot="form-message"]');
    expect(message?.textContent).toMatch(/\S/);
    expect(field.getAttribute("aria-describedby")).toBe(message?.id);
  }
  expect(auth.signUp).not.toHaveBeenCalled();
});

it("keeps plan selection for onboarding without pitching it on the account form", () => {
  window.history.replaceState(null, "", "/signup?plan=pro&market=us");
  render(<SignupPage />);
  expect(screen.getByRole("heading").textContent).toBe("Create your account");
  expect(document.body.textContent).not.toMatch(/\$|registration fee|bring your local number|plan selected/i);
  expect(window.sessionStorage.getItem("loonext.plan_intent")).toContain("pro");
});

it("requires a fresh captcha and keeps the plan when sending a new code after a minute", async () => {
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/signup?plan=pro");
  await signUp();

  expect(screen.getByText(/spam folder/i)).toBeInstanceOf(Element);
  const resend = screen.getByRole("button", { name: "Send a new code in 60 s" });
  expect(resend.hasAttribute("disabled")).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(59_000); });
  expect(resend.textContent).toBe("Send a new code in 1 s");
  expect(widget.render).toHaveBeenCalledOnce();
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(widget.render).toHaveBeenCalledTimes(2);

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Send a new code" }));
  });
  expect(auth.resend).not.toHaveBeenCalled();
  await widget.pass("resend-token");

  expect(auth.resend).toHaveBeenCalledExactlyOnceWith({
    type: "signup",
    email: "ana@example.test",
    options: {
      captchaToken: "resend-token",
      emailRedirectTo: `${window.location.origin}/onboarding?plan=pro`,
    },
  });
  expect(screen.getByRole("status").textContent).toBe("We sent a new code. Only the newest one works.");
  expect(resend.hasAttribute("disabled")).toBe(true);
});

it("says when a new code could not be sent", async () => {
  vi.useFakeTimers();
  await signUp();
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  auth.resend.mockResolvedValueOnce({
    error: new AuthApiError("limit", 429, "over_email_send_rate_limit"),
  });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send a new code" })); });
  await widget.pass("resend-token");
  expect(screen.getByRole("alert").textContent).toMatch(/Too many attempts/);
  expect(screen.getByRole("status").textContent).toMatch(/spam folder/);
});

it("opens onboarding once the last digit is right", async () => {
  await signUp();
  auth.verifyOtp.mockResolvedValueOnce({ data: { session: null }, error: new AuthApiError("expired", 403, "otp_expired") });
  await type("123456");
  expect(auth.verifyOtp).not.toHaveBeenCalled();
  await type("11111111");
  expect(screen.getByRole("alert").textContent).toMatch(/isn't right or has expired/);
  expect(router.replace).not.toHaveBeenCalled();

  auth.verifyOtp.mockResolvedValueOnce({ data: { session: { user: {} } }, error: null });
  // As pasted from the email, space and all.
  await type("1234 5678");
  expect(auth.verifyOtp).toHaveBeenLastCalledWith({
    email: "ana@example.test",
    token: "12345678",
    type: "signup",
  });
  expect(router.replace).toHaveBeenCalledWith("/onboarding");
});

it("asks for a password when two people had signed up with the address", async () => {
  await signUp();
  auth.verifyOtp.mockResolvedValueOnce({ data: { session: { user: { has_password: false } } }, error: null });
  await type("12345678");
  expect(router.replace).toHaveBeenCalledWith("/update-password?next=%2Fonboarding");
});

it("sends a six-digit code from an earlier email when asked to", async () => {
  await signUp();
  const press = screen.getByRole<HTMLButtonElement>("button", { name: "Continue" });
  await type("12345");
  expect(press.disabled).toBe(true);
  await type("123456");
  auth.verifyOtp.mockResolvedValueOnce({ data: { session: { user: {} } }, error: null });
  await act(async () => { fireEvent.click(press); });
  expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({
    email: "ana@example.test",
    token: "123456",
    type: "signup",
  });
});

it("says at once that the email already has an account", async () => {
  auth.signUp.mockResolvedValue({ data: { session: null, user: { identities: [] } }, error: null });
  await signUp();
  expect(screen.getByRole("alert").textContent).toBe(
    "You already have an account with this email. Sign in instead.",
  );
  expect(screen.getByLabelText<HTMLInputElement>(/email/i).value).toBe("ana@example.test");
});

it("goes back to the form as it was filled in", async () => {
  await signUp();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Use a different email" })); });
  expect(screen.getByLabelText<HTMLInputElement>(/name/i).value).toBe("Ana");
  expect(screen.getByLabelText<HTMLInputElement>(/email/i).value).toBe("ana@example.test");
});

it("goes back to the invitation instead of setting up a business", async () => {
  const link = `/invite/${"A".repeat(43)}`;
  window.history.replaceState(null, "", `/signup?next=${encodeURIComponent(link)}`);
  await signUp();
  expect(auth.signUp.mock.calls[0][0].options.emailRedirectTo).toBe(`${window.location.origin}${link}`);
  auth.verifyOtp.mockResolvedValueOnce({ data: { session: { user: {} } }, error: null });
  await type("12345678");
  expect(router.replace).toHaveBeenLastCalledWith(link);
});

it("fills in the name somebody was invited by, and leaves it alone without an invite", async () => {
  await act(async () => { render(<SignupPage />); });
  expect(screen.getByLabelText<HTMLInputElement>(/name/i).value).toBe("");
  cleanup();

  window.history.replaceState(null, "", `/signup?next=${encodeURIComponent(`/invite/${"A".repeat(43)}`)}`);
  await act(async () => { render(<SignupPage />); });
  expect(screen.getByLabelText<HTMLInputElement>(/name/i).value).toBe("Jake");
});
