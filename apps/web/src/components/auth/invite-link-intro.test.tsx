// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { InviteLinkIntro } from "./invite-link-intro";

vi.mock("@/env", () => ({ publicEnv: { NEXT_PUBLIC_API_URL: "https://api.example.test" } }));

const TOKEN = "A".repeat(43);

function open(answer: Response) {
  vi.stubGlobal("fetch", vi.fn(async () => answer));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><InviteLinkIntro token={TOKEN} /></QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("says who is asking and carries the invitation through both ways in", async () => {
  open(Response.json({ company_name: "Pine Plumbing", invited_by: "Ana" }));
  expect((await screen.findByRole("heading")).textContent).toBe("Ana invited you to join Pine Plumbing");
  const next = `next=${encodeURIComponent(`/invite/${TOKEN}`)}`;
  expect(screen.getByRole("link", { name: "Create an account to join" }).getAttribute("href"))
    .toBe(`/signup?${next}`);
  expect(screen.getByRole("link", { name: "I have an account" }).getAttribute("href")).toBe(`/login?${next}`);
});

it("says what to do when the link is used up", async () => {
  open(new Response(null, { status: 404 }));
  await expect(screen.findByText(/Ask whoever sent it for a new one/)).resolves.toBeInstanceOf(Element);
  expect(screen.queryByRole("link")).toBeNull();
});

it("offers another try when it could not be read", async () => {
  open(new Response(null, { status: 500 }));
  await expect(screen.findByRole("button", { name: /again/i })).resolves.toBeInstanceOf(Element);
});
