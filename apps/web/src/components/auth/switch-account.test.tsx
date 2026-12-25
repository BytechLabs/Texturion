/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { SwitchAccount } from "./switch-account";

const { endSession, fetchMock, replace, toastError } = vi.hoisted(() => ({
  endSession: vi.fn(),
  fetchMock: vi.fn(),
  replace: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/lib/auth/end-session", () => ({ endSessionOnThisDevice: endSession }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

beforeEach(() => {
  vi.clearAllMocks();
  endSession.mockResolvedValue({ error: null });
  fetchMock.mockResolvedValue(Response.json({ next: "/onboarding" }));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(window.location, "replace").mockImplementation(replace);
  render(<SwitchAccount email="ana@example.com" linkEmail="ben@example.com" />);
});
afterEach(cleanup);

const agree = () => fireEvent.click(screen.getByRole("button", { name: "Sign out and continue" }));

it("names both accounts, and does nothing until asked", () => {
  expect(screen.getByText(/link is for/).textContent).toBe("This link is for ben@example.com. You're signed in as ana@example.com.");
  expect(screen.getByRole("link", { name: "Stay signed in" }).getAttribute("href")).toBe("/for-you");
  expect(endSession).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("signs out first, then opens the link's account", async () => {
  fetchMock.mockImplementation(async () => {
    expect(endSession).toHaveBeenCalledOnce();
    return Response.json({ next: "/onboarding" });
  });
  agree();
  await waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith("/onboarding"));
  expect(fetchMock).toHaveBeenCalledWith("/auth/confirm", { method: "POST" });
});

it("stays put when signing out fails", async () => {
  endSession.mockResolvedValue({ error: new Error("offline") });
  agree();
  await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
  expect(fetchMock).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
});

it("can be pressed again when the switch was lost", async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
  agree();
  await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
  agree();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/onboarding"));
});
