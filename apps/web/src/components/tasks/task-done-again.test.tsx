/**
 * @vitest-environment happy-dom
 *
 * Finished work: what there was still to plan makes way for doing it again later.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "@/components/ui/sonner";
import { TaskDetailPanel } from "./task-detail-panel";

const { apiFetch } = vi.hoisted(() => ({
  apiFetch: vi.fn<(path: string, options?: { method?: string; body?: unknown }) => Promise<unknown>>(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", role: "owner", userId: "u-1" }),
}));
const team = vi.hoisted(() => ({ size: 2 }));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({ data: { data: [{ user_id: "u-2", display_name: "Sam Rivera" }] } }),
  useWorkers: () => [],
  useHasTeammates: () => team.size > 1,
}));

/** What a customer was asked for it. */
const payment = {
  id: "p1", conversation_id: "c1", contact_id: "k1", message_id: "m2", amount_cents: 45_000, currency: "cad", description: "Replace the sink",
  status: "requested", state: "requested", allowed_actions: ["mark_paid"], paid_at: null, paid_by: null, refunded_at: null, amount_refunded_cents: null,
  disputed_at: null, cancelled_at: null, expires_at: "2099-01-01T00:00:00Z", created_at: new Date().toISOString(), created_by: null,
} as const;

const finished = {
  id: "t1", company_id: "c-1", title: "Service the furnace", description: "", done: true, status: "done",
  done_at: "2020-01-15T18:10:00.000Z", done_by_user_id: "u-2",
  message_id: null, conversation_id: null, contact: null, labels: [], priority: "normal", repeat: null, next_task: null,
  due_at: null, due_on: null, scheduled_at: null, visits: [], assignee_ids: [], assignees: [], attachments: [], activity: [],
  source_message: null, source_call: null, subscribed: false, viewer_level: "text", allowed_actions: ["reopen"],
  confirmed_at: null, created_at: "2026-12-01T12:00:00.000Z", updated_at: "2026-12-01T12:00:00.000Z",
};

function open(task: object, takesCards = true) {
  const answers: Record<string, object> = { "/v1/tasks/t1": task, "/v1/payments/account": { charges_enabled: takesCards } };
  apiFetch.mockImplementation(async (path) => answers[path] ?? { data: [], next_cursor: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TaskDetailPanel taskId="t1" />
      <Toaster />
    </QueryClientProvider>,
  );
}

const saved = () => apiFetch.mock.calls.filter(([, options]) => options?.method === "PATCH").map(([, options]) => options?.body);

beforeEach(() => {
  apiFetch.mockReset();
  team.size = 2;
});
afterEach(async () => {
  // A notice still leaving when the file ends would throw after it.
  await act(async () => { toast.dismiss(); });
  await vi.waitUntil(() => document.querySelector("[data-sonner-toast]") === null);
  cleanup();
});

describe("an open task with a day", () => {
  const offers = async (task: object) => {
    open({ ...finished, done: false, done_at: null, status: "open", due_on: "2030-01-10", ...task });
    fireEvent.keyDown(await screen.findByRole("button", { name: "Task actions" }), { key: "Enter" });
    return [...document.querySelectorAll("[role^=menuitem]")].map((item) => item.textContent);
  };

  it("can be confirmed by its customer, when it has one", async () => {
    await expect(offers({ contact: { id: "p-1", name: "Maria Alvarez" } })).resolves.toContain("Customer confirmed");
    cleanup();
    await expect(offers({})).resolves.not.toContain("Customer confirmed");
  });
});

describe("a finished task", () => {
  it("says when it was done and by whom, in place of when it was due", async () => {
    open({ ...finished, due_on: "2020-01-10", scheduled_at: "2020-01-14T18:10:00.000Z" });
    await expect(screen.findByText(/^Done Jan 15, 2020, .*:10\s[AP]M by Sam Rivera$/)).resolves.toBeDefined();
    expect(screen.getByText(/^Was booked Jan 14, 2020/)).toBeDefined();
    expect(screen.queryByRole("button", { name: /^Due/ })).toBeNull();
    cleanup();
    open({ ...finished, done_by_user_id: "u-1" });
    await expect(screen.findByText(/by you$/)).resolves.toBeDefined();
  });

  it("names whoever finished it once, and somebody else it was given to as well", async () => {
    open({ ...finished, assignee_ids: ["u-2"] });
    await expect(screen.findByText(/by Sam Rivera$/)).resolves.toBeDefined();
    expect(screen.queryByRole("button", { name: "Sam Rivera" })).toBeNull();
    cleanup();
    open({ ...finished, done_by_user_id: "u-1", assignee_ids: ["u-2"] });
    await expect(screen.findByText(/by you$/)).resolves.toBeDefined();
    expect(screen.getByRole("button", { name: "Sam Rivera" })).toBeDefined();
  });

  it("leaves out who, working alone", async () => {
    team.size = 1;
    open(finished);
    await expect(screen.findByText(/^Done Jan 15, 2020, .*:10\s[AP]M$/)).resolves.toBeDefined();
  });

  it("offers to do it again, in place of what plans open work", async () => {
    open(finished);
    const again = await screen.findByRole("button", { name: "Do this again" });
    for (const name of ["Repeat", "Add due date", "Assign someone", "Book a time"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    fireEvent.keyDown(again, { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Every 3 months", "Every 6 months", "Every year"]);
  });

  it("D338: says what is left to bill, and takes you to the customer to ask for it", async () => {
    const unpaid = { ...finished, to_bill: { quote_id: "q1", conversation_id: "c1", amount_cents: 45_000, currency: "cad", description: "Replace the sink" } };
    open(unpaid);
    await expect(screen.findByText("$450 to bill")).resolves.toBeDefined();
    const ask = await screen.findByRole("link", { name: "Ask for payment" });
    expect(ask.getAttribute("href")).toBe("/inbox/c1?ask=q1");
    cleanup();
    open(unpaid, false);
    await expect(screen.findByRole("link", { name: "New payment" })).resolves.toBeDefined();
  });

  it("D345: work nobody quoted can be asked for too, where the customer can be", async () => {
    open({ ...finished, ask_in: "c1" });
    const ask = await screen.findByRole("link", { name: "Ask for payment" });
    expect(ask.getAttribute("href")).toBe(`/inbox/c1?askTask=${finished.id}`);
    cleanup();
    open({ ...finished, ask_in: "c1" }, false);
    await expect(screen.findByRole("link", { name: "New payment" })).resolves.toBeDefined();
    cleanup();
    open({ ...finished, ask_in: null });
    await screen.findByRole("button", { name: "Do this again" });
    expect(screen.queryByRole("link", { name: "Ask for payment" })).toBeNull();
  });

  it("D345: keeps doing it again behind More while there is money to ask for", async () => {
    open({ ...finished, ask_in: "c1" });
    await screen.findByRole("link", { name: "Ask for payment" });
    expect(screen.queryByRole("button", { name: "Do this again" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Do this again" }));
    await expect(screen.findByRole("menuitem", { name: "Every year" })).resolves.toBeDefined();
  });

  it("D338: writes down that they paid in cash without leaving the task", async () => {
    const work = { quote_id: "q1", conversation_id: "c1", amount_cents: 45_000, currency: "cad", description: "Replace the sink" };
    open({ ...finished, to_bill: work });
    fireEvent.keyDown(await screen.findByRole("button", { name: "$450 to bill" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").at(-1)?.textContent).toBe("Nothing left to bill");
    fireEvent.click(screen.getByRole("menuitem", { name: "Paid in cash" }));
    await waitFor(() => expect(apiFetch.mock.calls.find(([path]) => path === "/v1/conversations/c1/payments")?.[1]?.body)
      .toMatchObject({ amount_cents: 45_000, description: "Replace the sink", quote_id: "q1", paid_by: "cash" }));
  });

  it("takes back \"No longer owed\", at once and later", async () => {
    const posted = () => apiFetch.mock.calls.filter(([, options]) => options?.method === "POST").map(([path]) => path);
    open({ ...finished, payment: { ...payment, allowed_actions: ["mark_paid", "cancel"] } });
    fireEvent.keyDown(await screen.findByRole("button", { name: "$450 owed" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "No longer owed" }));
    await expect(screen.findByText("$450 is no longer owed.")).resolves.toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(posted()).toEqual(["/v1/payment-requests/p1/cancel", "/v1/payment-requests/p1/unpaid"]));
    cleanup();
    open({ ...finished, payment: { ...payment, status: "cancelled", state: "cancelled", allowed_actions: ["mark_unpaid"] } });
    fireEvent.keyDown(await screen.findByRole("button", { name: "No longer owed, $450" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Still owed" }));
    await waitFor(() => expect(posted()).toHaveLength(3));
  });

  it("D338: goes on saying where that money stands once it was asked for", async () => {
    open({ ...finished, to_bill: null, payment });
    fireEvent.keyDown(await screen.findByRole("button", { name: "$450 owed" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Paid in cash" }));
    await waitFor(() => expect(apiFetch.mock.calls.find(([path]) => path === "/v1/payment-requests/p1/paid")?.[1]?.body).toEqual({ paid_by: "cash" }));
    cleanup();
    open({ ...finished, payment: { ...payment, status: "paid", state: "paid", paid_by: "card", paid_at: payment.created_at, allowed_actions: [] } });
    await expect(screen.findByText("$450 paid")).resolves.toBeDefined();
    expect(screen.queryByRole("button", { name: "$450 paid" })).toBeNull();
    cleanup();
    open({ ...finished, settled: { quote_id: "q1", amount_cents: 45_000, currency: "cad" } });
    fireEvent.keyDown(await screen.findByRole("button", { name: "$450, nothing left to bill" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Still to bill" }));
    await waitFor(() => expect(apiFetch.mock.calls.find(([path]) => path === "/v1/quotes/q1/settled")?.[1]?.body).toEqual({ settled: false }));
  });

  it("makes the next one without booking it, and Undo takes it back", async () => {
    open(finished);
    fireEvent.keyDown(await screen.findByRole("button", { name: "Do this again" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Every year" }));
    await waitFor(() => expect(saved()).toEqual([
      { repeat: { kind: "after_done", unit: "month", every: 12, ends: { kind: "never" }, books_itself: false } },
    ]));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(saved()).toHaveLength(2));
    expect(saved()[1]).toEqual({ repeat: null });
  });

  it("says when the next one is and opens it, instead of the rule behind it", async () => {
    const nextYear = new Date().getFullYear() + 1;
    open({
      ...finished,
      repeat: { id: "s1", kind: "after_done", unit: "month", every: 12, weekdays: null, month_day: null, nth: null, nth_weekday: null, ends: { kind: "never", on: null, after: null }, paused: false, stopped: false },
      next_task: { id: "t2", due_on: `${nextYear}-12-31`, due_at: null, scheduled_at: null },
    });
    const link = await screen.findByRole("link", { name: `Next one Dec 31, ${nextYear}` });
    expect(link.getAttribute("href")).toBe("/tasks?task=t2");
    expect(screen.queryByRole("button", { name: "Do this again" })).toBeNull();
    expect(screen.queryByText(/after it's done/)).toBeNull();
  });

  it("says on the one that came back when it was done last", async () => {
    const lastYear = new Date().getFullYear() - 1;
    open({ ...finished, done: false, status: "open", last_task: { id: "t0", done_at: `${lastYear}-01-15T18:00:00.000Z` } });
    const link = await screen.findByRole("link", { name: `Last done Jan 15, ${lastYear}` });
    expect(link.getAttribute("href")).toBe("/tasks?task=t0");
    expect(screen.getByRole("button", { name: "Repeat" })).toBeInstanceOf(Element);
  });
});
