/** @vitest-environment happy-dom */
/**
 * The line under a customer's name and the panel behind it (D245), from what
 * the server answers to what somebody reads and presses. Which thing leads is
 * `packages/shared/src/conversation-lead.test.ts`, run on all three clients.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { ConversationDetail } from "@/lib/api/types";

import { useMoney } from "./use-money";
import { useWork } from "./use-work";
import { WorkBar } from "./work-bar";
import { WorkPanel } from "./work-panel";

const { apiFetch, openTask, answers } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  openTask: vi.fn(),
  answers: {} as { current: Record<string, unknown[]> },
}));

vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "co-1",
  useActiveCompany: () => ({ companyId: "co-1", userId: "me", role: "owner" }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/" }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/components/tasks/use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask }) }));
vi.mock("@/components/tasks/linked-tasks", () => ({ LinkedTasks: () => null }));
vi.mock("@/components/inbox/member-avatar", () => ({ useMemberNames: () => new Map([["sam", "Sam"], ["me", "Dana"]]) }));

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

function Screen({ onToggle }: { onToggle: () => void }) {
  const money = useMoney({ conversationId: "c1", contactLocale: null, onOpenForm: () => {} });
  const work = useWork({
    conversation: { id: "c1", last_read_at: from(-30) } as ConversationDetail,
    money, contactLocale: null, canText: true, onShowNote: onJump,
  });
  return (
    <>
      <div data-testid="bar"><WorkBar lead={work.lead} onOpen={onToggle} /></div>
      <div data-testid="panel">
        <WorkPanel
          who={["(415) 556-0111", "1214 Cypress Ave"]} tags={[]} memo="Two labs in the yard" conversationId="c1" work={work} money={money} leads canAddTasks hasFiles onJump={onJump}
          onOpenGallery={vi.fn()} onOpenHistory={vi.fn()} onOpenDetails={vi.fn()}
        />
      </div>
    </>
  );
}

async function show(given: { payments?: unknown[]; quotes?: unknown[]; tasks?: unknown[]; messages?: unknown[] }) {
  answers.current = given;
  const onToggle = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider><Screen onToggle={onToggle} /></TooltipProvider>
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
    const { payments = [], quotes = [], tasks = [], messages = [] } = answers.current;
    if (options.method && options.method !== "GET") return Promise.resolve({});
    if (path.endsWith("/payment-requests")) return Promise.resolve({ payment_requests: payments });
    if (path.startsWith("/v1/quotes")) return Promise.resolve({ data: quotes });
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
  openTask.mockReset();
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

it("leads with a yes that has no day, and one button to book it", async () => {
  const { bar } = await show({ quotes: [quote()], payments: [owed()] });
  await expect(bar.findByText("Said yes to $1,800")).resolves.toBeInstanceOf(Element);
  expect(bar.getByRole("button", { name: "Book the work" })).toBeInstanceOf(Element);
});

it("offers On my way on the day of a visit, and says what the press will send", async () => {
  const { bar } = await show({ tasks: [task({ scheduled_at: from(1), assignee_ids: ["me"], assigned_user_id: "me" })] });
  await expect(bar.findByText(/^Today 1/)).resolves.toBeInstanceOf(Element);
  fireEvent.keyDown(bar.getByRole("button", { name: "On my way" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: /20/ }));
  await waitFor(() => expect(apiFetch.mock.calls.find(([path]) => path === "/v1/messages/send")?.[1].body.body).toContain("about 20 minutes"));
});

it("shows the crew who is on the way, and doesn't offer to say it again", async () => {
  const said20 = said("m1", 0, { direction: "outbound", body: "On my way - about 20 minutes.", status: "delivered", sent_by_user_id: "sam" });
  const visit = task({ scheduled_at: from(1), assignee_ids: ["me"], assigned_user_id: "me" });
  const { bar } = await show({ tasks: [visit], messages: [said20] });
  await expect(bar.findByText(/^Sam is on the way, about /)).resolves.toBeInstanceOf(Element);
  expect(bar.queryByRole("button", { name: "On my way" })).toBeNull();
  expect(bar.getByRole("button", { name: "Mark done" })).toBeInstanceOf(Element);
  cleanup();
  const own = await show({ tasks: [visit], messages: [{ ...said20, sent_by_user_id: "me" }] });
  await expect(own.bar.findByText(/^You're on the way, about /)).resolves.toBeInstanceOf(Element);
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
  fireEvent.keyDown(panel.getByRole("button", { name: /^More for \$1,200 owed/ }), { key: "Enter" });
  expect(screen.getByRole("menuitem", { name: "Paid in cash" })).toBeInstanceOf(Element);
});

it("shows a teammate's note that has gone out of sight, and takes you to it", async () => {
  const { bar } = await show({ messages: [said("m3", -1), said("m2", -2), said("m1", -3), note("n1", -4)] });
  await expect(bar.findByText("Sam: Gate code is 7730")).resolves.toBeInstanceOf(Element);
  fireEvent.click(bar.getByRole("button", { name: "Show it" }));
  expect(onJump).toHaveBeenCalledWith("n1");
  // Seen now, so it stops leading.
  await waitFor(() => expect(bar.queryByRole("button")).toBeNull());
});

it("lists the money, the tasks and the notes, each thing once", async () => {
  const { panel } = await show({
    payments: [owed()],
    tasks: [task({ due_on: "2099-01-05", message_id: "n2" }), task({ id: "t2", title: "Old job", done: true })],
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
  expect(panel.getByText("Old job")).toBeInstanceOf(Element);
  // A note that became a task is that task.
  expect(panel.queryByText(/Swap the heater when/)).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: /^Notes/ }));
  fireEvent.click(panel.getByRole("button", { name: /Gate code is 7730/ }));
  expect(onJump).toHaveBeenCalledWith("n1");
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
