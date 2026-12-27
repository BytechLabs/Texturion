/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { OwedPayment, PaymentChange } from "@/lib/api/payments";

import { MoneyOwedSection } from "./money-owed-section";

const world = vi.hoisted(() => ({
  rows: [] as OwedPayment[],
  changes: [] as PaymentChange[],
  went: [] as string[],
  undo: null as (() => void) | null,
}));

vi.mock("@/lib/api/payments", () => ({
  useMoneyOwed: () => ({
    data: {
      data: world.rows,
      total: world.rows.length,
      totals: [{ currency: "cad", amount_cents: world.rows.reduce((sum, row) => sum + row.amount_cents, 0) }],
    },
  }),
  useChangePayment: () => ({
    isPending: false,
    mutate: (change: PaymentChange, { onSuccess }: { onSuccess?: () => void }) => {
      world.changes.push(change);
      onSuccess?.();
    },
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (path: string) => world.went.push(path) }) }));
vi.mock("sonner", () => ({
  toast: (_text: string, { action }: { action: { onClick: () => void } }) => {
    world.undo = action.onClick;
  },
}));

const owed = (over: Partial<OwedPayment> = {}): OwedPayment => ({
  id: "p1",
  allowed_actions: ["mark_paid", "remind", "cancel"],
  conversation_id: "conv-42",
  contact_id: "k1",
  contact: { name: "Maria Alvarez", phone_e164: "+14155550199" },
  message_id: null,
  amount_cents: 45_000,
  currency: "cad",
  description: "Water heater",
  status: "requested",
  state: "requested",
  paid_at: null,
  refunded_at: null,
  amount_refunded_cents: null,
  disputed_at: null,
  cancelled_at: null,
  expires_at: "2099-09-01T00:00:00Z",
  created_at: "2026-08-07T09:00:00Z",
  created_by: null,
  ...over,
});

beforeEach(() => {
  world.rows = [owed()];
  world.changes = [];
  world.undo = null;
  world.went = [];
});
afterEach(cleanup);

function pick(row: RegExp, item: string) {
  fireEvent.keyDown(screen.getAllByRole("button", { name: row })[0], { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}

it("is not there when everybody has paid", () => {
  world.rows = [];
  const { container } = render(<MoneyOwedSection />);
  expect(container.innerHTML).toBe("");
});

it("adds up what is owed", () => {
  world.rows = [owed(), owed({ id: "p2", amount_cents: 5000 })];
  render(<MoneyOwedSection />);
  expect(screen.getByText("$500")).toBeInstanceOf(Element);
});

it("doesn't call money late on the day it was written down", () => {
  const today = new Date(Date.now() - 2 * 3_600_000).toISOString();
  world.rows = [owed(), owed({ id: "p2", created_at: today })];
  render(<MoneyOwedSection />);
  expect(screen.getAllByText(/^Overdue/)).toHaveLength(1);
});

it("marks one as paid in cash, and takes it back", () => {
  render(<MoneyOwedSection />);
  pick(/Maria/, "Paid in cash");
  expect(world.changes).toEqual([{ id: "p1", conversationId: "conv-42", action: "paid", paidBy: "cash" }]);
  world.undo?.();
  expect(world.changes[1]).toEqual({ id: "p1", conversationId: "conv-42", action: "unpaid" });
});

it("reminds a customer, and says when that has been done", () => {
  world.rows = [owed(), owed({ id: "p2", allowed_actions: ["mark_paid"], reminded_at: "2026-08-10T09:00:00Z" })];
  render(<MoneyOwedSection />);
  pick(/Maria/, "Send a reminder");
  expect(world.changes).toEqual([{ id: "p1", conversationId: "conv-42", action: "remind" }]);
  expect(screen.getByText("Reminded")).toBeInstanceOf(Element);
});

it("says a request never arrived, and offers no reminder of it", () => {
  world.rows = [owed({ failed_text: { message_id: "m1", send_again: true } })];
  render(<MoneyOwedSection />);
  expect(screen.getByText("Not delivered")).toBeInstanceOf(Element);
  fireEvent.keyDown(screen.getByRole("button", { name: /Maria/ }), { key: "Enter" });
  expect(screen.queryByRole("menuitem", { name: "Send a reminder" })).toBeNull();
});

it("opens the conversation from the row", () => {
  render(<MoneyOwedSection />);
  pick(/Maria/, "Open the conversation");
  expect(world.went).toEqual(["/inbox/conv-42"]);
});
