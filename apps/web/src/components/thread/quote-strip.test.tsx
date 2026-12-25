/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Quote } from "@/lib/api/quotes";

import { QuoteStrip } from "./quote-strip";

interface CreateArgs { amountCents: number; description: string; replaces?: string }

const world = vi.hoisted(() => ({
  rows: [] as unknown[],
  created: [] as unknown[],
  sent: [] as string[],
  reminded: [] as string[],
}));

const idle = { isPending: false, isError: false, error: null, reset: () => undefined };
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: { billing_currency: "cad" } }) }));
vi.mock("@/lib/api/payments", () => ({ usePayoutAccount: () => ({ data: undefined }) }));
vi.mock("@/lib/api/quotes", () => ({
  useQuotes: () => ({ data: { data: world.rows } }),
  useCreateQuote: () => ({
    ...idle,
    mutate: (args: CreateArgs, { onSuccess }: { onSuccess: (quote: { id: string }) => void }) => {
      world.created.push(args);
      onSuccess({ id: "new-quote" });
    },
  }),
  useSendQuote: () => ({ ...idle, mutate: (id: string) => world.sent.push(id) }),
  useRemindAboutQuote: () => ({ ...idle, mutate: (id: string) => world.reminded.push(id) }),
  useQuoteDecision: () => ({ ...idle, mutate: vi.fn() }),
  useChangeQuoteDraft: () => ({ ...idle, mutate: vi.fn() }),
}));

const quote = (over: Partial<Quote> = {}): Quote => ({
  id: "q1",
  conversation_id: "c1",
  contact_id: "k1",
  amount_cents: 45_000,
  currency: "cad",
  description: "Replace the water heater",
  status: "sent",
  effective_status: "sent",
  allowed_actions: ["remind", "revise", "withdraw", "decline"],
  expires_at: "2099-09-01T00:00:00Z",
  sent_at: "2026-08-10T09:00:00Z",
  viewed_at: null,
  decided_at: null,
  created_at: "2026-08-10T09:00:00Z",
  ...over,
});

const show = (draftOpen = false) =>
  render(<QuoteStrip conversationId="c1" canSend draftOpen={draftOpen} onCloseDraft={() => undefined} />);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  world.rows = [];
  world.created = [];
  world.sent = [];
  world.reminded = [];
});
afterEach(cleanup);

it("sends a new quote from the form", () => {
  show(true);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "450" } });
  fireEvent.change(screen.getByLabelText("What the work is"), { target: { value: "Paint the hall" } });
  press("Send for $450");
  expect(world.created).toMatchObject([{ amountCents: 45_000, description: "Paint the hall" }]);
  expect(world.sent).toEqual(["new-quote"]);
});

it("keeps a draft without texting anybody", () => {
  show(true);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "450" } });
  fireEvent.change(screen.getByLabelText("What the work is"), { target: { value: "Paint the hall" } });
  press("Save draft");
  expect(world.created).toHaveLength(1);
  expect(world.sent).toEqual([]);
});

it("reminds the customer about an open quote", () => {
  world.rows = [quote()];
  show();
  press("Send a reminder");
  expect(world.reminded).toEqual(["q1"]);
});

it("changes an open quote by sending another in its place", () => {
  world.rows = [quote()];
  show();
  press("Change");
  expect(screen.getByText(/withdraws the quote they have now/)).toBeInstanceOf(Element);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "500" } });
  press("Send for $500");
  expect(world.created).toMatchObject([
    { amountCents: 50_000, description: "Replace the water heater", replaces: "q1" },
  ]);
  expect(world.sent).toEqual(["new-quote"]);
});

it("quotes again after a no, with nothing left to withdraw", () => {
  world.rows = [quote({
    status: "declined", effective_status: "declined", allowed_actions: ["revise"], decided_at: new Date().toISOString(),
  })];
  show();
  press("Quote again");
  expect(screen.queryByText(/withdraws the quote/)).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>("Amount").value).toBe("450.00");
});

it("keeps a yes on screen until its work has a day", () => {
  const accepted = quote({
    status: "accepted", effective_status: "accepted", allowed_actions: [], decided_at: "2026-08-11T09:00:00Z",
    task: { id: "task-1", booked: false },
  });
  world.rows = [accepted];
  const { unmount } = show();
  expect(screen.getByRole("link", { name: "Book the work" }).getAttribute("href")).toBe("/tasks/planner?book=task-1");
  unmount();

  world.rows = [{ ...accepted, task: { id: "task-1", booked: true } }];
  const { container } = show();
  expect(container.innerHTML).toBe("");
});
