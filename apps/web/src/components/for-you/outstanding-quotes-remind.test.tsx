/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";
import type { Quote } from "@/lib/api/quotes";

import { OutstandingQuotesSection } from "./outstanding-quotes-section";
import { PanelLines } from "./section";

const world = vi.hoisted(() => ({
  rows: [] as Quote[],
  reminded: [] as string[],
  went: [] as string[],
  resent: [] as unknown[],
  decided: [] as unknown[],
  refusal: null as Error | null,
  undo: null as (() => void) | null,
  said: [] as string[],
  error: null as Error | null,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (path: string) => world.went.push(path) }) }));
vi.mock("@/lib/api/messages", () => ({
  useRetryMessage: () => ({ isPending: false, mutate: (again: unknown) => world.resent.push(again) }),
}));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: "member" }) }));
vi.mock("sonner", () => ({
  toast: Object.assign(
    (_text: string, { action }: { action: { onClick: () => void } }) => {
      world.undo = action.onClick;
    },
    { error: (text: string) => world.said.push(text) },
  ),
}));
vi.mock("@/lib/api/quotes", () => ({
  useQuoteDecision: () => ({
    isPending: false,
    error: world.refusal,
    variables: world.refusal ? { id: "q1" } : undefined,
    reset: () => {},
    mutateAsync: (decision: unknown) => {
      world.decided.push(decision);
      return world.refusal ? Promise.reject(world.refusal) : Promise.resolve();
    },
  }),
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
  allowed_actions: ["remind", "revise", "accept", "decline"],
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
  world.resent = [];
  world.decided = [];
  world.refusal = null;
  world.undo = null;
  world.said = [];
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

it("says a reminder went out, and what's left is noting the answer", () => {
  world.rows = [quote({ allowed_actions: ["revise", "accept"], reminded_at: "2026-08-10T09:00:00Z" })];
  render(<OutstandingQuotesSection />);
  expect(screen.getByText("Reminded")).toBeInstanceOf(Element);
  openRow();
  expect(items()).toEqual(["They said yes", "Open the conversation"]);
});

it("says a quote never arrived, and sends it again instead of a reminder", () => {
  world.rows = [quote({ failed_text: { message_id: "m1", send_again: true } })];
  render(<OutstandingQuotesSection />);
  expect(screen.getByText("Not delivered")).toBeInstanceOf(Element);
  openRow();
  expect(items()).toEqual(["Send again", "They said yes", "Open the conversation"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Send again" }));
  expect(world.resent).toEqual([{ conversationId: "conv-42", messageId: "m1" }]);
});

it("says when only the reminder never arrived", () => {
  world.rows = [quote({ failed_text: { message_id: "m1", send_again: true, reminder: true } })];
  render(<OutstandingQuotesSection />);
  expect(screen.getByText("Reminder not delivered")).toBeInstanceOf(Element);
  openRow();
  expect(items()).toEqual(["Send again", "They said yes", "Open the conversation"]);
});

it("opens the conversation at once when a quote can't be sent again or answered", () => {
  world.rows = [quote({ allowed_actions: ["edit"], failed_text: { message_id: "m1", send_again: false } })];
  render(<OutstandingQuotesSection />);
  expect(screen.getByRole("link", { name: /Maria/ }).getAttribute("href")).toBe("/inbox/conv-42");
});

it("notes a yes heard on the phone, and takes it back", async () => {
  render(<OutstandingQuotesSection />);
  openRow();
  fireEvent.click(screen.getByRole("menuitem", { name: "They said yes" }));
  await vi.waitFor(() => expect(world.undo).toBeInstanceOf(Function));
  world.undo?.();
  expect(world.decided).toEqual([
    { id: "q1", conversationId: "conv-42", action: "accept" },
    { id: "q1", conversationId: "conv-42", action: "undo-acceptance" },
  ]);
});

it("asks which of several prices they said yes to", async () => {
  world.rows = [quote({
    amount_cents: 48_000,
    options: [{ name: "Repair", amount_cents: 48_000 }, { name: "New heater", amount_cents: 395_000 }],
  })];
  render(<OutstandingQuotesSection />);
  expect(screen.getByText("$480 to $3,950")).toBeInstanceOf(Element);
  openRow();
  fireEvent.click(screen.getByRole("menuitem", { name: "They said yes" }));
  expect(world.decided).toEqual([]);
  const confirm = await screen.findByRole("button", { name: "They said yes" });
  expect(confirm).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("radio", { name: /New heater/ }));
  fireEvent.click(confirm);
  await vi.waitFor(() => expect(world.undo).toBeInstanceOf(Function));
  expect(world.decided).toEqual([{ id: "q1", conversationId: "conv-42", action: "accept", option: 1 }]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("says why a yes couldn't be taken back, though its row is gone", async () => {
  render(<OutstandingQuotesSection />);
  openRow();
  fireEvent.click(screen.getByRole("menuitem", { name: "They said yes" }));
  await vi.waitFor(() => expect(world.undo).toBeInstanceOf(Function));
  world.refusal = new ApiError("conflict", "This quote can no longer be reopened.", 409);
  world.undo?.();
  await vi.waitFor(() => expect(world.said).toEqual(["This quote can no longer be reopened."]));
});

it("says why a yes wasn't noted", () => {
  world.refusal = new ApiError("conflict", "They already answered.", 409);
  render(<OutstandingQuotesSection />);
  expect(screen.getByRole("alert").textContent).toBe("They already answered.");
});

it("offers the conversation after what can be done", () => {
  render(<OutstandingQuotesSection />);
  openRow();
  expect(items()).toEqual(["Send a reminder", "They said yes", "Open the conversation"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Open the conversation" }));
  expect(world.went).toEqual(["/inbox/conv-42"]);
});

it("says why a reminder didn't go out and keeps the choice", () => {
  world.error = new ApiError("conflict", "This customer has opted out.", 409);
  render(<OutstandingQuotesSection />);
  expect(screen.getByRole("alert").textContent).toBe("This customer has opted out.");
  openRow();
  expect(items()).toEqual(["Send a reminder", "They said yes", "Open the conversation"]);
});

it("shows the rest when asked", () => {
  world.rows = Array.from({ length: 9 }, (_, index) => quote({ id: `q${index}`, description: `Work ${index}` }));
  render(<OutstandingQuotesSection />);
  expect(screen.queryByText("Work 8")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show all 9" }));
  expect(screen.getByText("Work 8")).toBeInstanceOf(Element);
});

it("says on the closed line that a quote never arrived, and puts that one first", () => {
  world.rows = [
    quote({ id: "old", contact: { name: "Old Waiting", phone_e164: "+14155550100" }, sent_at: "2026-08-01T09:00:00Z" }),
    quote({ id: "lost", contact: { name: "Nina Cole", phone_e164: "+14155550101" }, failed_text: { message_id: "m1", send_again: true } }),
  ];
  render(<PanelLines><OutstandingQuotesSection /></PanelLines>);
  const line = screen.getByRole("button", { name: /Quotes to follow up/ });
  expect(line.textContent).toContain("1 not delivered");
  fireEvent.click(line);
  expect(line.textContent).not.toContain("not delivered");
  const names = screen.getAllByText(/Old Waiting|Nina Cole/).map((name) => name.textContent);
  expect(names).toEqual(["Nina Cole", "Old Waiting"]);
});
