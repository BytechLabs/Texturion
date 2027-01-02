/** @vitest-environment happy-dom */
/**
 * The line under a customer's name and the panel behind it (D245), from what
 * the server answers to what somebody reads and presses. Which thing leads is
 * `packages/shared/src/conversation-lead.test.ts`, run on all three clients.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api/error";
import type { ConversationDetail } from "@/lib/api/types";

import { useMoney } from "./use-money";
import { useWork } from "./use-work";
import { WorkBar } from "./work-bar";
import { WorkPanel } from "./work-panel";

const { apiFetch, openTask, undoableToast, answers, team } = vi.hoisted(() => ({
  team: { names: new Map([["sam", "Sam"], ["me", "Dana"]]) },
  apiFetch: vi.fn(),
  undoableToast: vi.fn(),
  openTask: vi.fn(),
  answers: {} as { current: Record<string, unknown[]> },
}));

vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "co-1",
  useActiveCompany: () => ({ companyId: "co-1", userId: "me", role: "owner" }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/" }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/components/ui/optimistic-undo", () => ({ undoableToast }));
vi.mock("@/components/tasks/use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask }) }));
vi.mock("@/components/inbox/member-avatar", () => ({ useMemberNames: () => team.names }));

const HOUR = 3_600_000;
/** Midday, so an hour either way is still today. */
const NOW = new Date(new Date().setHours(12, 0, 0, 0));
const from = (hours: number) => new Date(NOW.getTime() + hours * HOUR).toISOString();

const task = (over: Record<string, unknown>) => ({
  id: "t1", conversation_id: "c1", message_id: null, title: "Swap the water heater", description: "", done: false,
  assigned_user_id: null, assignee_ids: [], assignees: [], due_at: null, due_on: null, scheduled_at: null, created_at: from(-100), ...over,
});
const owed = (over: Record<string, unknown> = {}) => ({
  id: "p1", conversation_id: "c1", amount_cents: 45_000, currency: "cad", description: "Water heater", status: "requested", state: "requested",
  paid_at: null, reminded_at: null, created_at: from(-24 * 6), allowed_actions: ["mark_paid", "remind"], ...over,
});
const quote = (over: Record<string, unknown> = {}) => ({
  id: "q1", conversation_id: "c1", amount_cents: 180_000, currency: "cad", description: "Water heater", status: "accepted",
  effective_status: "accepted", expires_at: from(900), created_at: from(-50), allowed_actions: [], task: { id: "t9", booked: false }, ...over,
});
const said = (id: string, hours: number, over: Record<string, unknown> = {}) => ({
  id, conversation_id: "c1", direction: "inbound", body: "Ok", status: "received", sent_by_user_id: null, done_at: null, pinned_at: null,
  created_at: from(hours), attachments: [], ...over,
});
const note = (id: string, hours: number, over: Record<string, unknown> = {}) =>
  said(id, hours, { direction: "note", status: null, body: "Gate code is 7730", sent_by_user_id: "sam", ...over });

const onJump = vi.fn();
const onWrite = vi.fn();

function Screen({ onToggle, wide, askFor: link = null, askForTask = null }: { onToggle: () => void; wide?: boolean; askFor?: string | null; askForTask?: string | null }) {
  const [askFor, setAskFor] = useState(link);
  const money = useMoney({ conversationId: "c1", contactLocale: null, onOpenForm: () => {}, onWrite, askFor, askForTask, onAskedFor: () => setAskFor(null) });
  const work = useWork({
    conversation: { id: "c1", last_read_at: from(-30) } as ConversationDetail,
    money, contactLocale: null, canText: true, wide, onShowNote: onJump,
  });
  return (
    <>
      <div data-testid="bar"><WorkBar lead={work.lead} onOpen={onToggle} /></div>
      {money.dialog}
      {work.handleCloseLate && <p data-testid="late" />}
      <div data-testid="panel">
        <WorkPanel
          who={["(415) 556-0111", "1214 Cypress Ave"]} tags={[]} memo="Two labs in the yard" conversationId="c1" work={work} money={money} canAddTasks hasFiles
          onOpenGallery={vi.fn()} onOpenHistory={vi.fn()} onOpenDetails={vi.fn()}
        />
      </div>
    </>
  );
}

async function show({ wide, askFor, askForTask, ...given }: { askFor?: string; askForTask?: string; task?: unknown[]; done?: unknown[]; payments?: unknown[]; quotes?: unknown[]; tasks?: unknown[]; messages?: unknown[]; offers?: unknown[]; wide?: boolean }) {
  answers.current = given;
  const onToggle = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider><Screen onToggle={onToggle} wide={wide} askFor={askFor} askForTask={askForTask} /></TooltipProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(apiFetch.mock.calls.length).toBeGreaterThan(4));
  await waitFor(() => expect(screen.queryByText(/Loading/)).toBeNull());
  return { bar: within(screen.getByTestId("bar")), panel: within(screen.getByTestId("panel")), onToggle };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, options: { method?: string; searchParams?: Record<string, unknown> } = {}) => {
    const { payments = [], quotes = [], tasks = [], messages = [], offers = [], task: [one] = [], done: [work_done] = [] } = answers.current;
    if (options.method && options.method !== "GET") return Promise.resolve({});
    if (path.endsWith("/payment-requests")) return Promise.resolve({ payment_requests: payments, work_done });
    if (path === "/v1/tasks/t1") return Promise.resolve(one);
    if (path === "/v1/visit-offers") return Promise.resolve({ offers });
    if (path.startsWith("/v1/quotes")) return Promise.resolve({ data: quotes });
    if (path === "/v1/payments/account") return Promise.resolve({ readiness: "ready", charges_enabled: true, currency: "cad" });
    if (path.endsWith("/tasks")) return Promise.resolve({ data: tasks });
    if (path.endsWith("/messages")) {
      const rows = options.searchParams?.only === "notes"
        ? (messages as { direction: string }[]).filter((row) => row.direction === "note")
        : messages;
      return Promise.resolve({ data: rows, next_cursor: null });
    }
    return Promise.resolve({ data: [] });
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  onJump.mockReset();
  onWrite.mockReset();
  openTask.mockReset();
  undoableToast.mockClear();
});

it("asks to book the time they picked, and for another one when it isn't free any more", async () => {
  const picked = {
    id: "o1", task_id: "t1", conversation_id: "c1", picked: 1, clash: false, times: [{ starts_at: from(48), ends_at: from(50) }],
  };
  const { bar } = await show({ tasks: [task({})], offers: [picked] });
  await expect(bar.findByRole("button", { name: /^They picked .*, Swap the water heater/ })).resolves.toBeInstanceOf(Element);
  expect(bar.getByRole("button", { name: "Book it" })).toBeInstanceOf(Element);
  cleanup();
  const taken = await show({ tasks: [task({})], offers: [{ ...picked, clash: true }] });
  await expect(taken.bar.findByRole("button", { name: /^They picked .*, Not free then/ })).resolves.toBeInstanceOf(Element);
  expect(taken.bar.queryByRole("button", { name: "Book it" })).toBeNull();
  expect(taken.bar.getByRole("button", { name: "Book a time" })).toBeInstanceOf(Element);
  expect(taken.panel.getByText("Not free then")).toBeInstanceOf(Element);
});

it("isn't there when nothing is open", async () => {
  const { bar } = await show({});
  expect(bar.queryByRole("button")).toBeNull();
});

it("says quietly what comes next when nothing is pressing, and opens on a press", async () => {
  const { bar, onToggle } = await show({ tasks: [task({ assignee_ids: ["sam"], assigned_user_id: "sam" }), task({ id: "t2", title: "Old job", done: true })] });
  const line = await bar.findByRole("button", { name: "Swap the water heater, Sam. Open money, tasks and notes" });
  expect(bar.getAllByRole("button")).toHaveLength(1);
  fireEvent.click(line);
  expect(onToggle).toHaveBeenCalledOnce();
});

it("doesn't tell somebody who works alone that each task is theirs", async () => {
  const mine = [task({ assignee_ids: ["me"], assigned_user_id: "me" })];
  const crew = await show({ tasks: mine });
  await expect(crew.bar.findByText("You")).resolves.toBeInstanceOf(Element);
  cleanup();
  const everybody = team.names;
  team.names = new Map([["me", "Dana"]]);
  const { bar } = await show({ tasks: mine });
  await expect(bar.findByRole("button", { name: "Swap the water heater. Open money, tasks and notes" })).resolves.toBeInstanceOf(Element);
  team.names = everybody;
});

it("leads with a yes that has no day, and one button to book it", async () => {
  const { bar } = await show({ quotes: [quote()], payments: [owed()] });
  await expect(bar.findByText("Said yes to $1,800")).resolves.toBeInstanceOf(Element);
  expect(bar.getByRole("button", { name: "Book the work" })).toBeInstanceOf(Element);
});

const finished = (over: Record<string, unknown> = {}) => quote({ task: { id: "t9", booked: true, done: true }, to_bill_cents: 180_000, ...over });

it("D338: leads with finished work nobody asked the money for, and fills in what to ask", async () => {
  const { bar, panel } = await show({ quotes: [finished()], payments: [owed()] });
  await expect(bar.findByText("Done, $1,800 to bill")).resolves.toBeInstanceOf(Element);
  fireEvent.click(await bar.findByRole("button", { name: "Ask for payment" }));
  await waitFor(() => expect(panel.getByLabelText("Amount")).toHaveProperty("value", "1800"));
  expect(panel.getByLabelText("What for")).toHaveProperty("value", "Water heater");
});

it("D338: the form stands in for the work it asks for, and a payment of its own starts empty", async () => {
  const { bar, panel } = await show({ quotes: [finished()] });
  fireEvent.click(await bar.findByRole("button", { name: "Ask for payment" }));
  await panel.findByLabelText("Amount");
  expect(panel.queryByText(/to bill/)).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: "Cancel" }));
  await expect(panel.findByText("Done, $1,800 to bill")).resolves.toBeInstanceOf(Element);
  fireEvent.keyDown(panel.getByRole("button", { name: "Send a quote or ask for a payment" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "New payment" }));
  await expect(panel.findByLabelText("Amount")).resolves.toHaveProperty("value", "");
  await waitFor(() => expect(document.activeElement).toBe(panel.getByLabelText("Amount")));
});

it("D338: once the money is asked for, the request is the only line of that work", async () => {
  const billed = finished({ to_bill_cents: null, allowed_actions: ["undo_acceptance"] });
  const { panel } = await show({ quotes: [billed], payments: [owed()] });
  await expect(panel.findByText(/owed for/)).resolves.toBeInstanceOf(Element);
  expect(panel.queryByText(/Said yes/)).toBeNull();
});

it("D338: writes down cash for it from the same menu, and says when nothing is left to bill", async () => {
  const { panel } = await show({ quotes: [finished()] });
  fireEvent.keyDown(await panel.findByRole("button", { name: /Done, \$1,800 to bill/ }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "Paid in cash" }));
  await waitFor(() => expect(apiFetch.mock.calls.find(([path]) => path === "/v1/conversations/c1/payments")?.[1].body)
    .toMatchObject({ amount_cents: 180_000, quote_id: "q1", paid_by: "cash" }));
  cleanup();
  const settled = await show({ quotes: [finished({ to_bill_cents: null, settled: true, allowed_actions: ["undo_acceptance"] })] });
  fireEvent.keyDown(await settled.panel.findByRole("button", { name: /\$1,800, nothing left to bill/ }), { key: "Enter" });
  expect(settled.panel.queryByText(/Said yes/)).toBeNull();
  // "Undo their yes" beside the way back would be pressed for it.
  expect(screen.getAllByRole("menuitem")).toHaveLength(1);
  fireEvent.click(screen.getByRole("menuitem", { name: "Still to bill" }));
  await waitFor(() => expect(apiFetch.mock.calls.find(([path]) => path === "/v1/quotes/q1/settled")?.[1].body).toEqual({ settled: false }));
});

it("D338: asks for the rest after a deposit", async () => {
  const { bar, panel } = await show({ quotes: [finished({ to_bill_cents: 130_000 })] });
  fireEvent.click(await bar.findByRole("button", { name: "Ask for payment" }));
  await waitFor(() => expect(panel.getByLabelText("Amount")).toHaveProperty("value", "1300"));
});

it("D338: stops asking once somebody says there is nothing left to bill, with a way back", async () => {
  const { panel } = await show({ quotes: [finished()] });
  fireEvent.keyDown(await panel.findByRole("button", { name: /Done, \$1,800 to bill/ }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "Nothing left to bill" }));
  const settled = () => apiFetch.mock.calls.filter(([path]) => path === "/v1/quotes/q1/settled").map(([, options]) => options.body);
  await waitFor(() => expect(undoableToast).toHaveBeenCalledOnce());
  expect(settled()).toEqual([{ settled: true }]);
  undoableToast.mock.calls[0][0].onUndo();
  await waitFor(() => expect(settled()).toEqual([{ settled: true }, { settled: false }]));
});

it("D338: a link to ask for the money opens the form once, and not for work that was asked for meanwhile", async () => {
  const { panel } = await show({ quotes: [finished()], askFor: "q1" });
  await waitFor(() => expect(panel.getByLabelText("Amount")).toHaveProperty("value", "1800"));
  cleanup();
  const late = await show({ quotes: [finished({ to_bill_cents: null })], payments: [owed()], askFor: "q1" });
  await late.panel.findByText(/owed for/);
  expect(late.panel.queryByLabelText("Amount")).toBeNull();
});

it("D345: a link to ask for work nobody quoted names it and leaves the price to them, once", async () => {
  const { panel } = await show({ task: [task({ done: true, ask_in: "c1" })], askForTask: "t1" });
  await waitFor(() => expect(panel.getByLabelText("What for")).toHaveProperty("value", "Swap the water heater"));
  expect(panel.getByLabelText("Amount")).toHaveProperty("value", "");
  cleanup();
  const late = await show({ task: [task({ done: true, ask_in: null })], payments: [owed()], askForTask: "t1" });
  await late.panel.findByText(/owed for/);
  expect(late.panel.queryByLabelText("Amount")).toBeNull();
});

it("D345: a new payment starts with the work finished last", async () => {
  const { panel } = await show({ done: [{ task_id: "t1", title: "Swap the water heater" }] });
  fireEvent.keyDown(await panel.findByRole("button", { name: "Send a quote or ask for a payment" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "New payment" }));
  await waitFor(() => expect(panel.getByLabelText("What for")).toHaveProperty("value", "Swap the water heater"));
});

it("offers a new payment only once it knows what was finished last", async () => {
  const answer = apiFetch.getMockImplementation() as (path: string, options?: object) => Promise<unknown>;
  const known = Promise.withResolvers<null>();
  apiFetch.mockImplementation((path: string, options?: object) =>
    path.endsWith("/payment-requests") ? known.promise.then(() => answer(path, options)) : answer(path, options));
  const { panel } = await show({ done: [{ task_id: "t1", title: "Swap the water heater" }] });
  const both = { name: "Send a quote or ask for a payment" };
  expect(panel.queryByRole("button", both)).toBeNull();
  known.resolve(null);
  fireEvent.keyDown(await panel.findByRole("button", both), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "New payment" }));
  await waitFor(() => expect(panel.getByLabelText("What for")).toHaveProperty("value", "Swap the water heater"));
});

it("offers On my way on the day of a visit, and says what the press will send", async () => {
  const { bar } = await show({ tasks: [task({ scheduled_at: from(1), assignee_ids: ["me"], assigned_user_id: "me" })] });
  await expect(bar.findByText(/^Today 1/)).resolves.toBeInstanceOf(Element);
  fireEvent.keyDown(bar.getByRole("button", { name: "On my way" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: /20/ }));
  await waitFor(() => expect(apiFetch.mock.calls.find(([path]) => path === "/v1/messages/send")?.[1].body.body).toContain("about 20 minutes"));
});

it("keeps the button of what leads in the list, and no button for ticking a task that has its box", async () => {
  const mine = { assignee_ids: ["me"], assigned_user_id: "me" };
  const { panel } = await show({ payments: [owed()], tasks: [task({ scheduled_at: from(1), ...mine }), task({ id: "t2", title: "Order the filters" })] });
  await expect(panel.findByRole("button", { name: "On my way" })).resolves.toBeInstanceOf(Element);
  // What they owe can wait while somebody has to be on the road.
  expect(panel.queryByRole("button", { name: "Mark paid" })).toBeNull();
  cleanup();
  const late = await show({ tasks: [task({ scheduled_at: from(-30), ...mine })] });
  await late.panel.findByText("Swap the water heater");
  expect(late.panel.queryByRole("button", { name: "Mark done" })).toBeNull();
});

it.each([
  ["declined", "Said no to $1,800"],
  ["withdrawn", "Quote for $1,800, withdrawn"],
  ["expired", "Quote for $1,800, expired"],
])("says in the title how a quote ended: %s", async (status, title) => {
  const ended = quote({ status, effective_status: status, decided_at: from(-2), allowed_actions: ["revise"], task: null });
  const { panel } = await show({ quotes: [ended] });
  await expect(panel.findByText(title)).resolves.toBeInstanceOf(Element);
  expect(panel.getByText("Water heater")).toBeInstanceOf(Element);
});

it("shows the crew who is on the way, and doesn't offer to say it again", async () => {
  const said20 = said("m1", 0, { direction: "outbound", body: "On my way - about 20 minutes.", status: "delivered", sent_by_user_id: "sam" });
  const visit = task({ scheduled_at: from(1), assignee_ids: ["me"], assigned_user_id: "me" });
  const { bar } = await show({ tasks: [visit], messages: [said20] });
  await expect(bar.findByText(/^Sam arrives about\s/)).resolves.toBeInstanceOf(Element);
  // Nobody is there yet, so there is nothing to mark done either.
  expect(bar.queryByRole("button", { name: "On my way" })).toBeNull();
  expect(bar.queryByRole("button", { name: "Mark done" })).toBeNull();
  // The list says the same, for who has no line: on a computer it stands beside the conversation.
  expect(screen.getByTestId("panel").textContent).toMatch(/Sam arrives about\s/);
  cleanup();
  const own = await show({ tasks: [visit], messages: [{ ...said20, sent_by_user_id: "me" }] });
  await expect(own.bar.findByText(/^You arrive about\s/)).resolves.toBeInstanceOf(Element);
});

const today = (trip: Record<string, unknown>) =>
  ({ id: "t1", on_my_way: { coming: null, expected: null, failed: false, choices: [], late: true, conversation_id: "c1", ...trip } });

it("offers to run late beside On my way, and alone once they drive", async () => {
  const visit = task({ scheduled_at: from(1), assignee_ids: ["me"], assigned_user_id: "me" });
  const { bar } = await show({ tasks: [visit], task: [today({})] });
  await waitFor(() => expect(apiFetch.mock.calls.map(([path]) => path)).toContain("/v1/tasks/t1"));
  fireEvent.keyDown(bar.getByRole("button", { name: "On my way" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Running late" }));
  await expect(screen.findByTestId("late")).resolves.toBeInstanceOf(Element);
  cleanup();
  const drives = said("m1", 0, { direction: "outbound", body: "On my way - about 20 minutes.", status: "delivered", sent_by_user_id: "me" });
  const road = await show({ tasks: [visit], messages: [drives], task: [today({ coming: { by: "me", there_at: from(1 / 3) } })] });
  fireEvent.click(await road.bar.findByRole("button", { name: "Running late" }));
  await expect(screen.findByTestId("late")).resolves.toBeInstanceOf(Element);
});

it("says that they still expect the time somebody told them, and the one it has now", async () => {
  const drives = said("m1", 0, { direction: "outbound", body: "On my way - about 20 minutes.", status: "delivered", sent_by_user_id: "sam" });
  const visit = task({ scheduled_at: from(1), assignee_ids: ["sam"], assigned_user_id: "sam" });
  const { bar, panel } = await show({ tasks: [visit], messages: [drives], task: [today({ late: false, expected: { by: "sam", there_at: from(1 / 3) } })] });
  await expect(bar.findByText(/^Still expects Sam about\s12:20/)).resolves.toBeInstanceOf(Element);
  // Who goes there is said once.
  expect(bar.getByText(/^Booked today 1/).textContent).not.toContain("Sam");
  // Only whoever drives there can say how much later it gets.
  expect(screen.queryByRole("button", { name: "Running late" })).toBeNull();
  expect(panel.getByText(/^Booked today 1/)).toBeInstanceOf(Element);
  expect(panel.getByText(/Still expects Sam about\s12:20/)).toBeInstanceOf(Element);
  cleanup();
  // The office can tell them as well, in the same two places.
  const tell = await show({ tasks: [visit], messages: [drives], task: [today({ late: false, tell: true, expected: { by: "sam", there_at: from(1 / 3) } })] });
  await expect(tell.panel.findByRole("button", { name: "Tell them" })).resolves.toBeInstanceOf(Element);
  fireEvent.click(tell.bar.getByRole("button", { name: "Tell them" }));
  await waitFor(() => expect(apiFetch.mock.calls.map(([path]) => path)).toContain("/v1/tasks/t1/late-text"));
});

it("asks whether it is done once the visit is under way, and not before", async () => {
  const { bar } = await show({ tasks: [task({ scheduled_at: from(-1) })] });
  await expect(bar.findByRole("button", { name: "Mark done" })).resolves.toBeInstanceOf(Element);
  cleanup();
  const theirs = await show({ tasks: [task({ scheduled_at: from(1), assignee_ids: ["sam"], assigned_user_id: "sam" })] });
  await expect(theirs.bar.findByText(/^Today 1.*, Sam$/)).resolves.toBeInstanceOf(Element);
  expect(theirs.bar.queryByRole("button", { name: "On my way" })).toBeNull();
  expect(theirs.bar.queryByRole("button", { name: "Mark done" })).toBeNull();
});

it("says how long money has been owed", async () => {
  const { bar } = await show({ payments: [owed()] });
  await expect(bar.findByText("$450 owed for 6 days")).resolves.toBeInstanceOf(Element);
  expect(bar.getByRole("button", { name: "Mark paid" })).toBeInstanceOf(Element);
});

it("says everything they owe when that is more than one amount", async () => {
  const { bar, panel } = await show({ payments: [owed(), owed({ id: "p2", amount_cents: 120_000, description: "Repipe", created_at: from(-24), allowed_actions: ["mark_paid"] })] });
  await expect(bar.findByText("$1,650 owed")).resolves.toBeInstanceOf(Element);
  expect(bar.getByText("Water heater, and 1 more")).toBeInstanceOf(Element);
  // No one button stands for two amounts: each is pressed to say it was paid.
  expect(screen.queryByRole("button", { name: "Mark paid" })).toBeNull();
  fireEvent.keyDown(panel.getByRole("button", { name: /^\$1,200 owed/ }), { key: "Enter" });
  expect(screen.getByRole("menuitem", { name: "Paid in cash" })).toBeInstanceOf(Element);
});

const paid = () => owed({ status: "paid", state: "paid", paid_at: from(-1), allowed_actions: [] });
const chat = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((ago) => said(`m${ago}`, -ago));

it("leads with a quote whose text never arrived, before a payment that came in, and sends it again", async () => {
  const lost = quote({ status: "draft", effective_status: "draft", task: null, allowed_actions: ["send"], failed_text: { message_id: "m10", send_again: true } });
  const { bar, panel } = await show({ quotes: [lost], payments: [paid()], messages: chat });
  await expect(bar.findByText("Quote for $1,800, not delivered")).resolves.toBeInstanceOf(Element);
  expect(panel.getByText("Quote for $1,800, not delivered")).toBeInstanceOf(Element);
  fireEvent.click(bar.getByRole("button", { name: "Send again" }));
  await waitFor(() => expect(apiFetch.mock.calls.map(([path]) => path)).toContain("/v1/messages/m10/retry"));
});

it("has one button to press while a new quote is being written", async () => {
  const lost = quote({ status: "draft", effective_status: "draft", task: null, allowed_actions: ["edit"], failed_text: { message_id: "m10", send_again: true } });
  const { panel } = await show({ quotes: [lost], messages: chat });
  await expect(panel.findByRole("button", { name: "Send again" })).resolves.toBeInstanceOf(Element);
  fireEvent.keyDown(panel.getByRole("button", { name: "Send a quote or ask for a payment" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "New quote" }));
  await expect(panel.findByLabelText("The work")).resolves.toBeInstanceOf(Element);
  await waitFor(() => expect(document.activeElement).toBe(panel.getByLabelText("The work")));
  expect(panel.queryByRole("button", { name: "Send again" })).toBeNull();
  // The amount of another job beside a form gets typed into it.
  expect(panel.queryByText(/^Quote for/)).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: "Cancel" }));
  await expect(panel.findByRole("button", { name: "Send again" })).resolves.toBeInstanceOf(Element);
});

it("leaves sending it again to the text while that is in sight, and keeps it in the list's menu", async () => {
  const lost = quote({ status: "sent", effective_status: "sent", task: null, allowed_actions: ["remind", "withdraw"], failed_text: { message_id: "m2", send_again: true } });
  const { bar, panel } = await show({ quotes: [lost], messages: chat });
  await expect(bar.findByText("Quote for $1,800, not delivered")).resolves.toBeInstanceOf(Element);
  expect(screen.queryByRole("button", { name: "Send again" })).toBeNull();
  fireEvent.keyDown(panel.getByRole("button", { name: /^Quote for \$1,800, not\sdelivered/ }), { key: "Enter" });
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Send again", "Withdraw"]);
});

it("says when a request for money never arrived, and still takes that it was paid", async () => {
  const { bar, panel } = await show({ payments: [owed({ failed_text: { message_id: "m1", send_again: false } })], messages: chat });
  await expect(bar.findByText("Request for $450, not delivered")).resolves.toBeInstanceOf(Element);
  fireEvent.keyDown(panel.getByRole("button", { name: /^Request for \$450/ }), { key: "Enter" });
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(expect.arrayContaining(["Paid in cash"]));
  expect(screen.queryByRole("menuitem", { name: "Send again" })).toBeNull();
});

it("says that only the reminder never arrived", async () => {
  const lost = { message_id: "m10", send_again: true, reminder: true };
  const { bar, panel } = await show({
    quotes: [quote({ status: "viewed", effective_status: "viewed", task: null, allowed_actions: ["remind", "accept"], failed_text: lost })],
    payments: [owed({ failed_text: { ...lost, message_id: "m11" } })],
    messages: chat,
  });
  await expect(panel.findByRole("button", { name: /^Quote for \$1,800, reminder not\sdelivered/ })).resolves.toBeInstanceOf(Element);
  expect(panel.getByText("$450 owed, reminder not\u00A0delivered", { normalizer: (text) => text })).toBeInstanceOf(Element);
  // The top line is the first one in the list.
  expect(bar.getByText(/^\$450 owed, reminder not\sdelivered/)).toBeInstanceOf(Element);
  fireEvent.click(bar.getByRole("button", { name: "Send again" }));
  await waitFor(() => expect(apiFetch.mock.calls.map(([path]) => String(path)).some((path) => /messages\/m1[01]\/retry$/.test(path))).toBe(true));
});

it("doesn't repeat a note on a computer, where more of the conversation is in sight", async () => {
  const messages = [...chat, note("n1", -10)];
  const { panel } = await show({ messages, wide: true });
  await panel.findByRole("button", { name: /^Notes/ });
  expect(screen.queryByText("Sam: Gate code is 7730")).toBeNull();
  expect(panel.queryByText("Gate code is 7730")).toBeNull();
});

it("shows a teammate's note that has gone out of sight, and takes you to it", async () => {
  const { panel, bar } = await show({ messages: [...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((ago) => said(`m${ago}`, -ago)), note("n1", -10)] });
  await expect(bar.findByText("Sam: Gate code is 7730")).resolves.toBeInstanceOf(Element);
  // The list is open at it, without asking.
  fireEvent.click(panel.getByRole("button", { name: /Gate code is 7730/ }));
  expect(onJump).toHaveBeenCalledWith("n1");
  // Seen now, so it stops leading.
  await waitFor(() => expect(bar.queryByRole("button")).toBeNull());
});

it("lists the money, the tasks and the notes, each thing once", async () => {
  const { panel } = await show({
    payments: [owed()],
    tasks: [task({ due_on: "2099-01-05", message_id: "n2" }), task({ id: "t2", title: "Old job", done: true, done_at: "2020-01-15T18:00:00Z", assignee_ids: ["sam"] })],
    messages: [note("n1", -40), note("n2", -41, { body: "Swap the heater when it comes in" })],
  });
  // How late it is, here as in the line under the name.
  await expect(panel.findByText("$450 owed for 6 days")).resolves.toBeInstanceOf(Element);
  // The one that presses carries its button here too, and nothing else does.
  expect(panel.getAllByRole("button", { name: "Mark paid" })).toHaveLength(1);
  fireEvent.click(await panel.findByRole("button", { name: "Open the task: Swap the water heater" }));
  expect(openTask).toHaveBeenCalledWith("t1");
  expect(panel.queryByText("Old job")).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: "Show 1 done" }));
  // Who it was given to may not be who did it.
  expect(panel.getByText("Old job").closest("li")?.textContent).toBe("Old jobDone Jan 15, 2020");
  // A note that became a task is that task.
  expect(panel.queryByText(/Swap the heater when/)).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: /^Notes/ }));
  fireEvent.click(panel.getByRole("button", { name: /Gate code is 7730/ }));
  expect(onJump).toHaveBeenCalledWith("n1");
});

it("says which task waits for another, and not that it is urgent", async () => {
  const { panel } = await show({ tasks: [task({ title: "Fix the steps", priority: "urgent", blocked_by: "Order the lumber" })] });
  await expect(panel.findByText("Blocked by")).resolves.toBeInstanceOf(Element);
  expect(panel.getByText("Blocked by").closest("li")?.textContent).toContain("Order the lumber");
  expect(panel.queryByText("Urgent")).toBeNull();
});

it("says which task is urgent", async () => {
  const { panel } = await show({
    tasks: [task({ title: "Fix the steps", priority: "urgent" }), task({ id: "t2", title: "Swap the faucet", priority: "normal" })],
  });
  await expect(panel.findByText("Fix the steps")).resolves.toBeInstanceOf(Element);
  expect(panel.getAllByText("Urgent")).toHaveLength(1);
  expect(panel.getByText("Urgent").closest("li")?.textContent).toContain("Fix the steps");
});

it("keeps the notes folded, with their details first and the finished ones last", async () => {
  const { panel } = await show({ messages: [note("n1", -40, { body: "Handled", done_at: from(-39) }), note("n2", -41, { body: "Dog is loose" })] });
  const notes = await panel.findByRole("button", { name: "Notes 3" });
  expect(panel.queryByText("Dog is loose")).toBeNull();
  fireEvent.click(notes);
  const rows = panel.getAllByRole("button", { name: /Handled|Dog is loose|Two labs/ }).map((row) => row.textContent);
  expect(rows[0]).toContain("Two labs in the yard");
  expect(rows[1]).toContain("Dog is loose");
});

it("offers the booking with the quote they said yes to, in the words of the line", async () => {
  const wanted = task({ id: "t9", title: "Repipe the bath" });
  const { panel } = await show({ quotes: [quote()], tasks: [wanted, task({})] });
  await panel.findByText("Swap the water heater");
  expect(panel.getByRole("button", { name: "Book the work" }).closest("li")?.textContent).toContain("Said yes to $1,800");
  // It becomes a task to do once it has a day.
  expect(panel.queryByText("Repipe the bath")).toBeNull();
  expect(panel.getAllByRole("button", { name: "Book the work" })).toHaveLength(1);
  cleanup();
  const booked = await show({ quotes: [quote({ task: { id: "t9", booked: true } })], tasks: [{ ...wanted, scheduled_at: from(30) }] });
  await expect(booked.panel.findByText("Repipe the bath")).resolves.toBeInstanceOf(Element);
  expect(booked.panel.queryByRole("button", { name: "Book the work" })).toBeNull();
});

it("says when a quote reminds them by itself, and stops it with a way back", async () => {
  const day = new Date(Date.now() + 2 * 86_400_000);
  const waiting = quote({
    status: "sent", effective_status: "sent", task: null, allowed_actions: ["revise", "remind"], next_reminder_at: day.toISOString(),
  });
  const { bar, panel } = await show({ quotes: [waiting] });
  const line = await panel.findByRole("button", { name: /^Quote for/ });
  const stands = `Not opened yet, reminder ${day.toLocaleDateString("en", { weekday: "short" })}`;
  // Apart from the work, and the same words in the conversation.
  expect(panel.getByText(stands)).toBeInstanceOf(Element);
  expect(panel.getByText(waiting.description)).toBeInstanceOf(Element);
  expect(bar.getByText(stands)).toBeInstanceOf(Element);
  // It goes out by itself, so sending one now moves out of the button.
  expect(panel.queryByRole("button", { name: "Send a reminder" })).toBeNull();
  fireEvent.keyDown(line, { key: "Enter" });
  await expect(screen.findByRole("menuitem", { name: "Send a reminder" })).resolves.toBeDefined();
  fireEvent.click(screen.getByRole("menuitem", { name: "Stop reminders" }));
  await waitFor(() => expect(undoableToast).toHaveBeenCalledOnce());
  const path = "/v1/quotes/q1/reminders";
  expect(apiFetch).toHaveBeenCalledWith(path, expect.objectContaining({ body: { on: false } }));
  undoableToast.mock.calls[0][0].onUndo();
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(path, expect.objectContaining({ body: { on: true } })));
});

it("says when the second reminder goes, not that the first one went", async () => {
  const day = new Date(Date.now() + 4 * 86_400_000);
  const { panel } = await show({ quotes: [quote({
    status: "viewed", effective_status: "viewed", task: null, allowed_actions: ["revise"], reminded_at: from(-1), next_reminder_at: day.toISOString(),
  })] });
  await expect(panel.findByText(`Opened, no answer, reminder ${day.toLocaleDateString("en", { weekday: "short" })}`)).resolves.toBeInstanceOf(Element);
  expect(panel.queryByText(/Reminded/)).toBeNull();
});

it.each(["sent", "expired"] as const)("notes a yes heard on the phone for a quote that is %s, and takes back a slip", async (stands) => {
  const waiting = quote({ status: "sent", effective_status: stands, task: null, allowed_actions: ["revise", "accept", "decline"] });
  const { panel } = await show({ quotes: [waiting] });
  const press = async () => {
    fireEvent.keyDown(panel.getByRole("button", { name: /^Quote for/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "They said yes" }));
  };
  await press();
  await waitFor(() => expect(undoableToast).toHaveBeenCalledOnce());
  expect(apiFetch).toHaveBeenCalledWith("/v1/quotes/q1/accept", expect.objectContaining({ method: "POST" }));
  expect(undoableToast.mock.calls[0][0]).toMatchObject({ message: "They said yes", undoLabel: "Undo" });
  undoableToast.mock.calls[0][0].onUndo();
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/quotes/q1/undo-acceptance", expect.objectContaining({ method: "POST" })));

  apiFetch.mockRejectedValueOnce(new ApiError("conflict", "This quote can no longer be accepted.", 409));
  await press();
  await waitFor(() => expect(panel.getByRole("alert").textContent).toBe("This quote can no longer be accepted."));
});

it("D282: asks which price they said yes to when there were several", async () => {
  const options = [{ name: "One coat", amount_cents: 180_000 }, { name: "Two coats", amount_cents: 240_000 }];
  const waiting = quote({ options, status: "sent", effective_status: "sent", task: null, allowed_actions: ["accept", "decline"] });
  const { panel } = await show({ quotes: [waiting] });
  fireEvent.keyDown(await panel.findByRole("button", { name: /^Quote for \$1,800 to \$2,400/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "They said yes" }));
  const yes = await screen.findByRole("button", { name: "They said yes" });
  expect(yes).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("radio", { name: /Two coats/ }));
  fireEvent.click(yes);
  await waitFor(() => expect(undoableToast).toHaveBeenCalledOnce());
  expect(apiFetch).toHaveBeenCalledWith("/v1/quotes/q1/accept", expect.objectContaining({ body: { option: 1 } }));
});

it("D282: is the price they picked once they said yes", async () => {
  const options = [{ name: "One coat", amount_cents: 180_000 }, { name: "Two coats", amount_cents: 240_000 }];
  const { panel } = await show({ quotes: [quote({ options, chosen_option: 0 })] });
  await expect(panel.findByText("Said yes to $1,800")).resolves.toBeInstanceOf(Element);
});

it("D282: a no is to all of the prices", async () => {
  const options = [{ name: "One coat", amount_cents: 180_000 }, { name: "Two coats", amount_cents: 240_000 }];
  const { panel } = await show({ quotes: [quote({
    options, status: "declined", effective_status: "declined", decided_at: from(-1), task: null, allowed_actions: ["revise"],
  })] });
  await expect(panel.findByText("Said no to every price")).resolves.toBeInstanceOf(Element);
});

it("makes every late amount stand out when they owe more than one, with no button to press for the wrong one", async () => {
  const { bar, panel } = await show({
    payments: [
      owed(),
      owed({ id: "p2", amount_cents: 85_000, description: "Deck repair" }),
      owed({ id: "p3", amount_cents: 9500, description: "Filters", created_at: from(-1) }),
    ],
  });
  await expect(bar.findByText("$1,395 owed")).resolves.toBeInstanceOf(Element);
  const look = (words: RegExp) => panel.getByText(words).closest("li")?.className ?? "";
  expect(look(/Water heater/)).toContain("bg-");
  expect(look(/Deck repair/)).toContain("bg-");
  expect(look(/Filters/)).not.toContain("bg-");
  expect(panel.queryByRole("button", { name: "Remind them" })).toBeNull();
});

it("puts a receipt for what they paid in the message box", async () => {
  const { panel } = await show({
    payments: [owed({ status: "paid", state: "paid", paid_at: from(-1), paid_by: "cash", allowed_actions: ["mark_unpaid"], receipt_text: "Receipt from Harbour" })],
  });
  fireEvent.pointerDown(await panel.findByRole("button", { name: /450/ }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Text a receipt" }));
  await waitFor(() => expect(onWrite).toHaveBeenCalledExactlyOnceWith("Receipt from Harbour"));
});

it("says when only part of it went back", async () => {
  const refunded = { status: "paid", state: "refunded", paid_at: from(-24), refunded_at: from(-1), allowed_actions: [] };
  const { panel } = await show({
    payments: [owed({ ...refunded, amount_refunded_cents: 10_000 }), owed({ ...refunded, id: "p2", amount_refunded_cents: 45_000 })],
  });
  await panel.findByText("$100 of $450 refunded");
  expect(panel.getAllByText("Refunded, $450")).toHaveLength(1);
});

/** D365. Paid two months ago, since that is when most disputes start. */
const disputed = (dispute: Record<string, unknown>, over: Record<string, unknown> = {}) => owed({
  status: "paid", state: "disputed", paid_at: from(-24 * 60), created_at: from(-24 * 62), contact_id: "k1", allowed_actions: [],
  dispute: { answer_by: null, outcome: null, closed_at: null, ...dispute }, ...over,
});

it("D365: says until when to answer a dispute, with the way to Stripe and what a bank wants to see", async () => {
  const { bar, panel } = await show({ payments: [disputed({ answer_by: "2027-06-12T20:00:00Z" }, { allowed_actions: ["answer_dispute", "export_history"] })] });
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  await expect(bar.findByText("Disputed $450")).resolves.toBeInstanceOf(Element);
  expect(bar.getByText(/^Answer in Stripe by Jun\s12$/)).toBeInstanceOf(Element);

  const line = apiFetch.getMockImplementation();
  apiFetch.mockImplementation((path: string, options) =>
    path === "/v1/payments/account/dashboard" ? Promise.resolve({ url: "https://stripe.example/login" }) : line?.(path, options));
  fireEvent.click(bar.getByRole("button", { name: "Open Stripe" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith("https://stripe.example/login"));

  fireEvent.pointerDown(panel.getByRole("button", { name: /Disputed/ }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Export texts and calls" }));
  await expect(screen.findByRole("dialog", { name: "Export texts and calls" })).resolves.toBeInstanceOf(Element);
});

it.each([
  { stands: {}, says: "Waiting for their bank to decide", state: "disputed", title: "Disputed, $450" },
  { stands: { outcome: "lost", closed_at: from(-24) }, says: "You lost the dispute", state: "disputed", title: "$450 lost" },
  { stands: { outcome: "won", closed_at: from(-24) }, says: "You won the dispute", state: "paid", title: "$450 paid" },
])("D365: keeps a dispute with nothing to do in the list: $says", async ({ stands, says, state, title }) => {
  const { bar, panel } = await show({ payments: [disputed(stands, { state })] });
  await expect(panel.findByText(says)).resolves.toBeInstanceOf(Element);
  expect(panel.getByText(title)).toBeInstanceOf(Element);
  expect(bar.queryByText("Disputed $450")).toBeNull();
  expect(panel.queryByRole("button", { name: "Open Stripe" })).toBeNull();
});

it("D365: lets a decided dispute go after a week", async () => {
  const { panel } = await show({ payments: [disputed({ outcome: "lost", closed_at: from(-24 * 8) })], tasks: [task({})] });
  await expect(panel.findByText("Swap the water heater")).resolves.toBeInstanceOf(Element);
  expect(panel.queryByText("You lost the dispute")).toBeNull();
});
