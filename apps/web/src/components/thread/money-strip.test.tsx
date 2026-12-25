/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Quote } from "@/lib/api/quotes";

import { MoneyStrip } from "./money-strip";

interface CreateArgs { amountCents: number; description: string; replaces?: string }

const world = vi.hoisted(() => ({
  rows: [] as unknown[],
  created: [] as unknown[],
  sent: [] as string[],
  reminded: [] as string[],
  asked: [] as unknown[],
  went: [] as string[],
  payments: [] as unknown[],
  changes: [] as unknown[],
  canCharge: true,
}));

const idle = { isPending: false, isError: false, error: null, reset: () => undefined };
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: { billing_currency: "cad" } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (path: string) => world.went.push(path) }) }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: "owner" }) }));
vi.mock("@/lib/api/payments", () => ({
  usePayoutAccount: () => ({ data: { charges_enabled: world.canCharge } }),
  usePaymentRequests: () => ({ data: { payment_requests: world.payments } }),
  useChangePayment: () => ({ isPending: false, mutate: (change: unknown) => world.changes.push(change) }),
}));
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

const owed = (over: Record<string, unknown> = {}) => ({
  id: "p1",
  conversation_id: "c1",
  amount_cents: 20_000,
  currency: "cad",
  description: "Deposit",
  state: "requested",
  allowed_actions: ["mark_paid", "remind", "cancel"],
  created_at: "2026-08-10T09:00:00Z",
  paid_at: null,
  paid_by: null,
  amount_refunded_cents: null,
  ...over,
});

const show = (quoteOpen = false, canQuote = true) =>
  render(
    <MoneyStrip
      conversationId="c1"
      canQuote={canQuote}
      quoteOpen={quoteOpen}
      onCloseQuote={() => undefined}
      paymentOpen={false}
      onAskForPayment={(prefill) => world.asked.push(prefill)}
    />,
  );
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const openMenu = (name: string) => fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
const pick = (menu: string, item: string) => {
  openMenu(menu);
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
};
const choices = () => screen.getAllByRole("menuitem").map((item) => item.textContent);

beforeEach(() => {
  world.rows = [];
  world.created = [];
  world.sent = [];
  world.reminded = [];
  world.asked = [];
  world.went = [];
  world.payments = [];
  world.changes = [];
  world.canCharge = true;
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
  pick("More for Quote for $450", "Change");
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
  press("Book the work");
  expect(world.went).toEqual(["/tasks/planner?book=task-1"]);
  unmount();

  world.rows = [{ ...accepted, task: { id: "task-1", booked: true } }];
  const { container } = show();
  expect(container.textContent).toBe("");
});

it("is not there while nothing has been quoted or asked for", () => {
  expect(show().container.textContent).toBe("");
});

it("shows one line with one next step, and the rest when asked", () => {
  world.rows = [quote()];
  world.payments = [owed()];
  show();
  expect(screen.getByText("$200 owed")).toBeInstanceOf(Element);
  expect(screen.queryByText("Quote for $450")).toBeNull();
  press("1 more");
  expect(screen.getByText("Not opened yet, Replace the water heater")).toBeInstanceOf(Element);
  // The second line keeps its next step in its menu.
  expect(screen.queryByRole("button", { name: "Send a reminder" })).toBeNull();
  pick("More for Quote for $450", "Send a reminder");
  expect(world.reminded).toEqual(["q1"]);
});

it("marks what they owe as paid, and leaves the rest in the menu", () => {
  world.payments = [owed()];
  show();
  pick("Mark paid", "Cash");
  expect(world.changes).toEqual([{ id: "p1", conversationId: "c1", action: "paid", paidBy: "cash" }]);
  openMenu("More for $200 owed");
  expect(choices()).toEqual(["Send a reminder", "Cancel the request"]);
});

it("offers nothing to somebody who can only read", () => {
  world.rows = [quote({ allowed_actions: [] })];
  show(false, false);
  expect(screen.getByText("Quote for $450")).toBeInstanceOf(Element);
  expect(screen.queryByRole("button")).toBeNull();
});

/** #287: an accepted price is asked for without anybody retyping it. */
const YES = { status: "accepted", effective_status: "accepted", allowed_actions: [], decided_at: new Date().toISOString() } as const;

it("takes an accepted price straight to the payment form", () => {
  world.rows = [quote(YES)];
  show();
  press("Ask for payment");
  expect(world.asked).toEqual([{ amountCents: 45_000, description: "Replace the water heater" }]);
});

it("offers to write it down while the workspace can't take cards", () => {
  world.canCharge = false;
  world.rows = [quote(YES)];
  show();
  expect(screen.getByRole("button", { name: "Record a payment" })).toBeInstanceOf(Element);
});

it.each(["sent", "expired", "declined"] as const)("never asks for money on a quote that is %s", (status) => {
  world.rows = [quote({ effective_status: status, decided_at: new Date().toISOString() })];
  show();
  expect(screen.queryByRole("button", { name: "Ask for payment" })).toBeNull();
});
