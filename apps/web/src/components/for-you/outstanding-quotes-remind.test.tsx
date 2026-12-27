/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";
import type { Quote } from "@/lib/api/quotes";

import { OutstandingQuotesSection } from "./outstanding-quotes-section";

const world = vi.hoisted(() => ({
  rows: [] as Quote[],
  reminded: [] as string[],
  went: [] as string[],
  error: null as Error | null,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (path: string) => world.went.push(path) }) }));
vi.mock("@/lib/api/quotes", () => ({
  useOutstandingQuotes: () => ({ data: { data: world.rows } }),
  useRemindAboutQuote: () => ({
    mutate: (id: string) => world.reminded.push(id),
    isPending: false,
    isError: world.error !== null,
    error: world.error,
    variables: "q1",
  }),
}));

const quote = (over: Partial<Quote> = {}): Quote => ({
  id: "q1",
  conversation_id: "conv-42",
  contact_id: "k1",
  contact: { name: "Maria Alvarez", phone_e164: "+14155550199" },
  amount_cents: 45_000,
  currency: "usd",
  description: "Replace the water heater",
  status: "sent",
  effective_status: "sent",
  allowed_actions: ["remind", "revise"],
  expires_at: "2099-09-01T00:00:00Z",
  sent_at: "2026-08-07T09:00:00Z",
  viewed_at: null,
  decided_at: null,
  created_at: "2026-08-07T09:00:00Z",
  ...over,
});

beforeEach(() => {
  world.rows = [quote()];
  world.reminded = [];
  world.went = [];
  world.error = null;
});
afterEach(cleanup);

const openRow = () => fireEvent.keyDown(screen.getByRole("button", { name: /Maria/ }), { key: "Enter" });
const items = () => screen.getAllByRole("menuitem").map((item) => item.textContent);

it("says who each quote is for, and reminds that customer from the row", () => {
  render(<OutstandingQuotesSection />);
  expect(screen.getByText("Maria Alvarez")).toBeInstanceOf(Element);
  openRow();
  fireEvent.click(screen.getByRole("menuitem", { name: "Send a reminder" }));
  expect(world.reminded).toEqual(["q1"]);
});

it("says a reminder went out, and the row opens the conversation at once", () => {
  world.rows = [quote({ allowed_actions: ["revise"], reminded_at: "2026-08-10T09:00:00Z" })];
  render(<OutstandingQuotesSection />);
  expect(screen.getByText("Reminded")).toBeInstanceOf(Element);
  expect(screen.getByRole("link", { name: /Maria/ }).getAttribute("href")).toBe("/inbox/conv-42");
});

it("says a quote never arrived, and offers no reminder of it", () => {
  world.rows = [quote({ failed_text: { message_id: "m1", send_again: true } })];
  render(<OutstandingQuotesSection />);
  expect(screen.getByText("Not delivered")).toBeInstanceOf(Element);
  expect(screen.getByRole("link", { name: /Maria/ }).getAttribute("href")).toBe("/inbox/conv-42");
});

it("offers the conversation after what can be done", () => {
  render(<OutstandingQuotesSection />);
  openRow();
  expect(items()).toEqual(["Send a reminder", "Open the conversation"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Open the conversation" }));
  expect(world.went).toEqual(["/inbox/conv-42"]);
});

it("says why a reminder didn't go out and keeps the choice", () => {
  world.error = new ApiError("conflict", "This customer has opted out.", 409);
  render(<OutstandingQuotesSection />);
  expect(screen.getByRole("alert").textContent).toBe("This customer has opted out.");
  openRow();
  expect(items()).toEqual(["Send a reminder", "Open the conversation"]);
});

it("shows the rest when asked", () => {
  world.rows = Array.from({ length: 9 }, (_, index) => quote({ id: `q${index}`, description: `Work ${index}` }));
  render(<OutstandingQuotesSection />);
  expect(screen.queryByText("Work 8")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show all 9" }));
  expect(screen.getByText("Work 8")).toBeInstanceOf(Element);
});
