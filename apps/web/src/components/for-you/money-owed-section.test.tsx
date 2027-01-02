/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { OwedPayment, PaymentChange, WorkToBill } from "@/lib/api/payments";

import { MoneyOwedSection } from "./money-owed-section";
import { PanelLines } from "./section";

const world = vi.hoisted(() => ({
  rows: [] as OwedPayment[],
  toBill: [] as WorkToBill[],
  toAnswer: [] as OwedPayment[],
  recorded: [] as Record<string, unknown>[],
  settled: [] as unknown[],
  canCharge: true,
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
      totals: world.rows.length > 0 ? [{ currency: "cad", amount_cents: world.rows.reduce((sum, row) => sum + row.amount_cents, 0) }] : [],
      to_bill: world.toBill,
      to_answer: world.toAnswer,
    },
  }),
  useStripeDashboardLink: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePayoutAccount: () => ({ data: { charges_enabled: world.canCharge } }),
  useRecordPayment: () => ({
    isPending: false,
    mutate: (args: Record<string, unknown>, { onSuccess }: { onSuccess: (row: object) => void }) => {
      world.recorded.push(args);
      onSuccess({ id: "p9", conversation_id: args.conversationId, amount_cents: args.amountCents, currency: "cad" });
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
vi.mock("@/lib/api/quotes", () => ({
  useSettleQuote: () => ({ mutateAsync: async (change: unknown) => { world.settled.push(change); } }),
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

const unasked = (over: Partial<WorkToBill> = {}): WorkToBill => ({
  quote_id: "q1", conversation_id: "conv-7", amount_cents: 60_000, currency: "cad", description: "Fence panels",
  done_at: "2026-08-09T09:00:00Z", can_ask: true, contact: { name: "Hank Howell", phone_e164: "+14155550177" }, ...over,
});

beforeEach(() => {
  world.rows = [owed()];
  world.toBill = [];
  world.toAnswer = [];
  world.recorded = [];
  world.settled = [];
  world.canCharge = true;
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

it("puts a dispute to answer first, with until when, and leaves it out of what is owed (D365)", () => {
  world.toAnswer = [owed({
    id: "p7", conversation_id: "conv-9", contact: { name: "Priya Natarajan", phone_e164: "+14155550122" }, amount_cents: 18_000, status: "paid", state: "disputed",
    dispute: { answer_by: "2027-06-12T20:00:00Z", outcome: null, closed_at: null }, allowed_actions: ["answer_dispute", "export_history"],
  })];
  render(<PanelLines><MoneyOwedSection /></PanelLines>);
  expect(screen.getByRole("button", { name: /owed/ }).textContent).toMatch(/1 disputed, 1 overdue.*\$450/);
  cleanup();
  render(<MoneyOwedSection />);
  const row = screen.getByRole("link", { name: /Priya Natarajan.*Disputed.*Answer by Jun\s12/s });
  expect(row.getAttribute("href")).toBe("/inbox/conv-9");
  expect(row.compareDocumentPosition(screen.getByRole("button", { name: /Maria/ }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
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

it("D338: has finished work nobody asked the money for first, and counts it", () => {
  world.toBill = [unasked()];
  render(<MoneyOwedSection />);
  expect(screen.getByText("$1,050")).toBeInstanceOf(Element);
  const rows = screen.getAllByRole("button").map((row) => row.textContent);
  expect(rows[0]).toBe("Hank Howell$600Fence panelsTo bill");
  pick(/Hank/, "Ask for payment");
  expect(world.went).toEqual(["/inbox/conv-7?ask=q1"]);
});

it("D338: says on the closed line how much work is still to bill, beside what is late", () => {
  world.toBill = [unasked()];
  world.rows = [owed({ status: "expired", state: "expired" })];
  render(<PanelLines><MoneyOwedSection /></PanelLines>);
  expect(screen.getByText("1 to bill, 1 overdue")).toBeInstanceOf(Element);
});

it("D338: writes down that they paid already, for that quote, and takes it back", () => {
  world.rows = [];
  world.toBill = [unasked()];
  render(<MoneyOwedSection />);
  pick(/Hank/, "Paid by cheque");
  expect(world.recorded).toEqual([
    { id: expect.any(String), conversationId: "conv-7", amountCents: 60_000, description: "Fence panels", quoteId: "q1", paidBy: "cheque" },
  ]);
  world.undo?.();
  expect(world.changes).toEqual([{ id: "p9", conversationId: "conv-7", action: "unpaid" }]);
});

it("D338: lets go of work that was billed another way, with Undo", async () => {
  world.toBill = [unasked()];
  render(<MoneyOwedSection />);
  pick(/Hank/, "Nothing left to bill");
  await vi.waitFor(() => expect(world.undo).not.toBeNull());
  world.undo?.();
  expect(world.settled).toEqual([{ id: "q1", settled: true }, { id: "q1", settled: false }]);
});

it("D338: has nothing to text them without card payments, and nothing to press for somebody who only reads", () => {
  world.canCharge = false;
  world.rows = [];
  world.toBill = [unasked()];
  render(<MoneyOwedSection />);
  fireEvent.keyDown(screen.getByRole("button", { name: /Hank/ }), { key: "Enter" });
  expect(screen.queryByRole("menuitem", { name: "Ask for payment" })).toBeNull();
  expect(screen.getByRole("menuitem", { name: "Nothing left to bill" })).toBeInstanceOf(Element);
  cleanup();
  world.toBill = [unasked({ can_ask: false })];
  render(<MoneyOwedSection />);
  expect(screen.getByRole("link", { name: /Hank/ }).getAttribute("href")).toBe("/inbox/conv-7");
});
