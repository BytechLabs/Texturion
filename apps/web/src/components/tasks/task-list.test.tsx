/**
 * @vitest-environment happy-dom
 *
 * The list over the real task hooks and a fake GET /v1/tasks.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dayKey, shiftDay } from "./day-keys";
import { TaskList } from "./task-list";
import type { TaskPageState } from "./task-view-url";

type Query = Record<string, string | number | boolean | undefined>;
interface Options { method?: string; searchParams?: Query; body?: unknown }

const { apiFetch, openTask, mutate, undoToast, team, canDelete, sayDeleted } = vi.hoisted(() => ({
  canDelete: { value: false },
  sayDeleted: vi.fn(),
  apiFetch: vi.fn<(path: string, options?: Options) => Promise<unknown>>(),
  openTask: vi.fn(),
  mutate: vi.fn(),
  undoToast: vi.fn(),
  team: { members: [] as { user_id: string; display_name: string }[], timezone: undefined as string | undefined },
}));

vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/api/team", () => ({
  useActiveMembers: () => team.members,
  useWorkers: () => team.members,
  useHasTeammates: () => team.members.length > 1,
  useMembers: () => ({ data: { data: team.members } }),
}));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: { timezone: team.timezone } }) }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", role: "owner", userId: "u1" }),
}));
vi.mock("@/lib/hooks/use-records-delete", () => ({ useCanDeleteRecords: () => canDelete.value, useDeletedToast: () => sayDeleted }));
vi.mock("./task-actions", () => ({ useTaskRowActions: () => ({ actions: [], dialogs: null }) }));
vi.mock("./use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask }) }));
vi.mock("./use-task-mutations", () => ({ useTickTask: () => ({ tick: mutate, isPending: false }) }));
vi.mock("@/components/ui/optimistic-undo", () => ({ undoableToast: undoToast }));

const TODAY = dayKey(new Date());
const DANA = { user_id: "u1", display_name: "Dana" };
const SAM = { user_id: "u2", display_name: "Sam" };

const task = (id: string, fields: object = {}) => ({
  id, title: `Task ${id}`, done: false, message_id: null, conversation_id: null,
  labels: [], priority: null, repeat: null, due_at: null, due_on: null, assignee_ids: [], ...fields,
});

let server: { open: unknown[]; done: unknown[] };

beforeEach(() => {
  server = { open: [], done: [] };
  team.members = [DANA, SAM];
  team.timezone = undefined;
  canDelete.value = false;
  vi.clearAllMocks();
  apiFetch.mockImplementation(async (path, options) => {
    if (path === "/v1/tasks/bulk") return { matched: 1, applied: [{ id: "a" }], failed: [], capped: false };
    if (path !== "/v1/tasks") return { data: [] };
    const { status, cursor, limit = 25 } = options?.searchParams ?? {};
    const rows = server[status === "done" ? "done" : "open"];
    const end = Number(cursor ?? 0) + Number(limit);
    return { data: rows.slice(Number(cursor ?? 0), end), next_cursor: end < rows.length ? String(end) : null };
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderList({ state = {}, selecting = false }: { state?: TaskPageState; selecting?: boolean } = {}) {
  const onChange = vi.fn();
  function Page() {
    const [selection, setSelection] = useState<ReadonlySet<string> | null>(selecting ? new Set() : null);
    return <TaskList state={state} onChange={onChange} selection={selection} onSelectionChange={setSelection} />;
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><Page /></QueryClientProvider>);
  return onChange;
}

const section = (name: string) => screen.findByRole("region", { name });

describe("the groups", () => {
  it("lists tasks under when they happen, and says who for and where", async () => {
    server.open = [
      task("b", { title: "Fit the faucet", due_on: TODAY, contact: { id: "p1", name: "Maria Alvarez" }, addr_street: "14 Birch Lane" }),
      task("a", { title: "Order a tank", due_on: shiftDay(TODAY, -3) }),
      task("c"),
    ];
    renderList();
    const today = within(await section("Today"));
    expect(today.getByText("Maria Alvarez, 14 Birch Lane")).toBeDefined();
    // A bare time there would be a visit, so what is only due says so.
    expect(today.getByText("Due")).toBeDefined();
    expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["Overdue", "Today", "No date"]);
  });

  it("goes by the business's clock, and says so on a device with another one", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-23T12:00:00Z"), toFake: ["Date"] });
    team.timezone = "Asia/Tokyo";
    server.open = [task("a", { due_at: "2026-12-23T23:00:00Z" })];
    renderList();
    expect(within(await section("Tomorrow")).getByText("Due 8 AM GMT+9")).toBeDefined();
  });

  it("reads every page before grouping, and shows 20 of a long group", async () => {
    server.open = Array.from({ length: 130 }, (_, index) => task(`t${index}`));
    renderList();
    const rows = within(await section("No date"));
    expect(rows.getAllByRole("listitem")).toHaveLength(20);
    fireEvent.click(rows.getByRole("button", { name: "Show 110 more" }));
    expect(rows.getAllByRole("listitem")).toHaveLength(130);
  }, 20_000);

  it("offers directions for one person's day, and not for everyone's", async () => {
    server.open = [task("a", { due_on: TODAY, addr_street: "9 Mill Rd" }), task("b", { due_on: TODAY, addr_street: "88 Alder St" })];
    renderList({ state: { assignee: "u2" } });
    const link = await screen.findByRole("link", { name: "Directions" });
    expect(new URL(link.getAttribute("href") ?? "").searchParams.get("destination")).toBe("88 Alder St");
    cleanup();
    renderList();
    await section("Today");
    expect(screen.queryByRole("link", { name: "Directions" })).toBeNull();
  });
});

describe("nothing to list", () => {
  it("says somebody's own work is done, and not that a search found nothing", async () => {
    const onChange = renderList({ state: { assignee: "me" } });
    await screen.findByText("No open tasks.");
    fireEvent.click(screen.getByRole("button", { name: "Show all tasks" }));
    expect(onChange).toHaveBeenCalledOnce();
    cleanup();
    renderList({ state: { assignee: "me", q: "sink" } });
    await expect(screen.findByText("No tasks match.")).resolves.toBeInstanceOf(Element);
  });
});

describe("a row", () => {
  it("opens from its title and ticks off from its circle", async () => {
    server.open = [task("a")];
    renderList();
    fireEvent.click(await screen.findByRole("button", { name: "Task a" }));
    expect(openTask).toHaveBeenCalledExactlyOnceWith("a");
    fireEvent.click(screen.getByRole("checkbox", { name: "Mark done" }));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
  });

  it("leaves people out when there is only one", async () => {
    server.open = [task("a")];
    renderList();
    await expect(screen.findByRole("button", { name: "Assign someone" })).resolves.toBeDefined();
    cleanup();
    team.members = [DANA];
    renderList();
    await screen.findByText("Task a");
    expect(screen.queryByRole("button", { name: "Assign someone" })).toBeNull();
  });
});

describe("selecting", () => {
  it("selects from anywhere on the row and acts on what is selected", async () => {
    server.open = [task("a"), task("b")];
    renderList({ selecting: true });
    fireEvent.click(await screen.findByRole("button", { name: "Task a" }));
    expect(openTask).not.toHaveBeenCalled();
    expect(screen.getByText("1 selected")).toBeDefined();
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    fireEvent.click(screen.getByText("Select all 2"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Task b" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(screen.queryByText("1 selected")).toBeNull());
    expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/bulk", expect.objectContaining({ body: { action: "mark_done", ids: ["a"] } }));
  });
});

describe("deleting several", () => {
  it("asks about the texts to their customers in the same notice", async () => {
      const offers = [{ id: "s-1" }];
      canDelete.value = true;
      server.open = [task("a"), task("b")];
      const lists = apiFetch.getMockImplementation();
      apiFetch.mockImplementation(async (path, options) => path === "/v1/tasks/bulk"
        ? { matched: 2, applied: [{ id: "a" }, { id: "b" }], failed: [], capped: false, offers }
        : lists?.(path, options));
      renderList({ selecting: true });
      fireEvent.click(await screen.findByRole("button", { name: "Task a" }));
      fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
      fireEvent.click(screen.getByText("Delete"));
      await waitFor(() => expect(sayDeleted).toHaveBeenCalledOnce());
      expect(sayDeleted.mock.calls[0][0]).toBe("2 tasks moved to Trash");
      expect(sayDeleted.mock.calls[0][2]).toBe(offers);
    });
});

describe("finished tasks", () => {
  it("are asked for only when shown", async () => {
    server.done = [task("z", { title: "Send the quote", done: true })];
    const onChange = renderList();
    fireEvent.click(await screen.findByRole("button", { name: "Show done" }));
    expect(onChange).toHaveBeenCalledWith({ done: true });
    expect(apiFetch.mock.calls.some(([, options]) => options?.searchParams?.status === "done")).toBe(false);
    cleanup();
    renderList({ state: { done: true } });
    await expect(screen.findByText("Send the quote")).resolves.toBeDefined();
  });

  it("say the day they were done, on the business's clock", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-23T18:00:00Z"), toFake: ["Date"] });
    team.timezone = "America/New_York";
    server.done = [
      task("a", { title: "Send the quote", done: true, done_at: "2026-12-23T15:10:00Z" }),
      // The evening before in New York.
      task("b", { title: "Order a tank", done: true, done_at: "2026-12-21T03:00:00Z", due_on: "2026-12-30" }),
    ];
    renderList({ state: { done: true } });
    const rows = await within(await section("Done")).findAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(["Send the quoteToday", "Order a tankDec 20"]);
  });

  it("show who finished them, and no longer who they were given to", async () => {
    server.done = [
      task("a", { done: true, done_at: "2020-01-15T18:10:00Z", done_by_user_id: DANA.user_id, assignee_ids: [SAM.user_id] }),
      task("b", { done: true, done_at: "2020-01-14T18:10:00Z", done_by_user_id: null, assignee_ids: [SAM.user_id] }),
    ];
    renderList({ state: { done: true } });
    const rows = await within(await section("Done")).findAllByRole("listitem");
    expect(rows.map((row) => within(row).queryByRole("img")?.getAttribute("aria-label"))).toEqual(["Done by Dana", undefined]);
    expect(within(rows[0]).queryByRole("button", { name: /Sam/ })).toBeNull();
  });
});

describe("an empty list", () => {
  it("offers all tasks only when a search or filter emptied it", async () => {
    renderList();
    await expect(screen.findByText("No open tasks.")).resolves.toBeDefined();
    expect(screen.queryByRole("button", { name: "Show all tasks" })).toBeNull();
    cleanup();
    const onChange = renderList({ state: { q: "roof", done: true } });
    fireEvent.click(await screen.findByRole("button", { name: "Show all tasks" }));
    expect(onChange).toHaveBeenCalledWith({ done: true });
  });
});
