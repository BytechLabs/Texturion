/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { OwedPayment, PaymentChange } from "@/lib/api/payments";

import { MoneyOwedSection } from "./money-owed-section";
import { PanelLines } from "./section";

const world = vi.hoisted(() => ({
  rows: [] as OwedPayment[],
  changes: [] as PaymentChange[],
  went: [] as string[],
  resent: [] as unknown[],
  undo: null as (() => void) | null,
  role: "member",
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
vi.mock("@/lib/api/messages", () => ({
  useRetryMessage: () => ({ isPending: false, mutate: (again: unknown) => world.resent.push(again) }),
}));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: world.role }) }));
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
  world.resent = [];
  world.role = "member";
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
  expect(screen.getByText("Overdue, reminded")).toBeInstanceOf(Element);
});

const choices = () => {
  fireEvent.keyDown(screen.getByRole("button", { name: /Maria/ }), { key: "Enter" });
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
};

it("says a request never arrived, and sends it again instead of a reminder", () => {
  world.rows = [owed({ failed_text: { message_id: "m1", send_again: true } })];
  render(<MoneyOwedSection />);
  expect(screen.getByText("Not delivered")).toBeInstanceOf(Element);
  expect(choices().slice(0, 2)).toEqual(["Send again", "Paid in cash"]);
  expect(screen.queryByRole("menuitem", { name: "Send a reminder" })).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Send again" }));
  expect(world.resent).toEqual([{ conversationId: "conv-42", messageId: "m1" }]);
});

it("says when only the reminder never arrived", () => {
  world.rows = [owed({ failed_text: { message_id: "m1", send_again: true, reminder: true } })];
  render(<MoneyOwedSection />);
  expect(screen.getByText("Reminder not delivered")).toBeInstanceOf(Element);
  expect(choices()[0]).toBe("Send again");
});

it("says on the closed line that a request never arrived, before what is late, and puts it first", () => {
  world.rows = [
    owed({ contact: { name: "Old Debt", phone_e164: "+14155550100" }, created_at: "2026-01-01T09:00:00Z" }),
    owed({ id: "p2", contact: { name: "Nina Cole", phone_e164: "+14155550101" }, failed_text: { message_id: "m1", send_again: true } }),
  ];
  render(<PanelLines><MoneyOwedSection /></PanelLines>);
  const line = screen.getByRole("button", { name: /1 not delivered/ });
  expect(line.textContent).not.toContain("overdue");
  fireEvent.click(line);
  expect(screen.getAllByText(/Old Debt|Nina Cole/).map((name) => name.textContent)).toEqual(["Nina Cole", "Old Debt"]);
});

it("doesn't offer to send again what can't arrive, or to somebody who can't text", () => {
  world.rows = [owed({ failed_text: { message_id: "m1", send_again: false } })];
  render(<MoneyOwedSection />);
  expect(choices()[0]).toBe("Paid in cash");
  cleanup();
  world.role = "read_only";
  world.rows = [owed({ failed_text: { message_id: "m1", send_again: true } })];
  render(<MoneyOwedSection />);
  expect(choices()[0]).toBe("Paid in cash");
});

it("opens the conversation from the row", () => {
  render(<MoneyOwedSection />);
  pick(/Maria/, "Open the conversation");
  expect(world.went).toEqual(["/inbox/conv-42"]);
});
