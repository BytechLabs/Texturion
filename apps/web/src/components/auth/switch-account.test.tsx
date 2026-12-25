/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { SwitchAccount } from "./switch-account";

const { endSession, replace, toastError } = vi.hoisted(() => ({
  endSession: vi.fn(),
  replace: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/lib/auth/end-session", () => ({ endSessionOnThisDevice: endSession }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

const LINK = "/auth/confirm?type=signup&token_hash=abc";

beforeEach(() => {
  endSession.mockReset().mockResolvedValue({ error: null });
  replace.mockReset();
  toastError.mockReset();
  vi.stubGlobal("location", { ...window.location, replace });
});
afterEach(cleanup);

it("says who is signed in, and does nothing until asked", () => {
  render(<SwitchAccount email="ana@example.com" linkHref={LINK} />);
  expect(screen.getByText(/signed in as ana@example\.com/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Stay signed in" }).getAttribute("href")).toBe("/for-you");
  expect(endSession).not.toHaveBeenCalled();
});

it("signs out first, then opens the link", async () => {
  render(<SwitchAccount email={null} linkHref={LINK} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign out and open the link" }));
  await waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith(LINK));
  expect(endSession).toHaveBeenCalledOnce();
});

it("stays put when signing out fails", async () => {
  endSession.mockResolvedValue({ error: new Error("offline") });
  render(<SwitchAccount email={null} linkHref={LINK} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign out and open the link" }));
  await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
  expect(replace).not.toHaveBeenCalled();
});
