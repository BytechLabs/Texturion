// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import UpdatePasswordPage from "./page";

const auth = vi.hoisted(() => ({
  verifyOtp: vi.fn(),
  updateUser: vi.fn(),
  mfa: { getAuthenticatorAssuranceLevel: vi.fn() },
}));
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
const session = vi.hoisted(() => ({ state: "ready" }));

vi.mock("@/lib/supabase/browser", () => ({ getSupabaseBrowser: () => ({ auth }) }));
vi.mock("@/lib/auth/use-session-ready", () => ({ useSessionState: () => session.state }));
vi.mock("@/components/auth/mfa-challenge", () => ({
  MfaChallenge: ({ onVerified }: { onVerified: () => void }) => (
    <button type="button" onClick={onVerified}>Authenticator</button>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  vi.clearAllMocks();
  session.state = "ready";
  auth.updateUser.mockResolvedValue({ error: null });
  auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
    data: { currentLevel: "aal1", nextLevel: "aal1" },
  });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

const open = () =>
  act(async () => { render(<StrictMode><UpdatePasswordPage /></StrictMode>); });

async function savePassword() {
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: "example-password" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save password" })); });
}

it("saves the new password and carries on into the app", async () => {
  await open();
  await savePassword();
  expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: "example-password" });
  expect(router.replace).toHaveBeenCalledWith("/for-you");
});

it("goes back to the invitation that asked for a password", async () => {
  window.history.replaceState(null, "", "/update-password?next=%2Finvite%2Finvite-id");
  await open();
  await savePassword();
  expect(router.replace).toHaveBeenCalledWith("/invite/invite-id");
});

it("takes the password they already had", async () => {
  auth.updateUser.mockResolvedValue({ error: { code: "same_password" } });
  await open();
  await savePassword();
  expect(router.replace).toHaveBeenCalledWith("/for-you");
});

it("asks for the authenticator before the password, which is refused without it", async () => {
  auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
    data: { currentLevel: "aal1", nextLevel: "aal2" },
  });
  await open();
  expect(screen.queryByLabelText("New password")).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Authenticator" })); });
  await savePassword();
  expect(router.replace).toHaveBeenCalledWith("/for-you");
});

it("uses the email's link once and takes it out of the address", async () => {
  session.state = "signed-out";
  auth.verifyOtp.mockResolvedValue({ data: { session: {} } });
  window.history.replaceState(null, "", "/update-password?token_hash=example");
  await open();
  expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({ type: "recovery", token_hash: "example" });
  expect(window.location.search).toBe("");
  expect(screen.getByLabelText("New password")).toBeInstanceOf(HTMLInputElement);
});

it("never changes the signed-in person's password with a link that was refused", async () => {
  auth.verifyOtp.mockResolvedValue({ data: { session: null } });
  window.history.replaceState(null, "", "/update-password?token_hash=used");
  await open();
  expect(screen.getByRole("heading").textContent).toBe("This link has expired");
  expect(screen.queryByLabelText("New password")).toBeNull();
});
