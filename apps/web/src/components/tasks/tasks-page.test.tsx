/**
 * @vitest-environment happy-dom
 *
 * Selecting tasks takes the header's buttons away, and the keyboard goes to the bar. "Just me"
 * stays chosen.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { TaskPageState } from "./task-view-url";
import { TasksPage } from "./tasks-page";

const crew = vi.hoisted(() => ({ size: 2 }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/lib/api/client", () => ({
  apiFetch: async (path: string, { searchParams }: { searchParams?: { assigned_user_id?: string } } = {}) => {
    if (path === "/v1/me") return { user_id: "u1" };
    if (path === "/v1/members") return { data: Array.from({ length: crew.size }, (_, index) => ({ user_id: `u${index + 1}`, display_name: "Sam", role: "member", deactivated_at: null })) };
    if (path !== "/v1/tasks") return { data: [] };
    const title = searchParams?.assigned_user_id === "me" ? "Paint my wall" : "Fit the faucet";
    return { data: [{ id: "a", title, done: false, labels: [], assignee_ids: [] }], next_cursor: null };
  },
}));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: undefined }) }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", role: "owner", userId: "u1" }),
}));
vi.mock("./new-task", () => ({ NewTaskButton: () => <button type="button">New task</button> }));
vi.mock("./export-tasks", () => ({ ExportTasksMenuItem: () => null, useCanExportTasks: () => false }));
vi.mock("./task-filter-bar", () => ({
  TaskFilterBar: ({ state, onChange }: { state: TaskPageState; onChange: (next: TaskPageState) => void }) => (
    <>
      <button type="button" onClick={() => onChange({ ...state, unassigned: undefined, assignee: "me" })}>Just me</button>
      <button type="button" onClick={() => onChange({ ...state, unassigned: undefined, assignee: "u2" })}>Sam</button>
      <button type="button" onClick={() => onChange({ ...state, unassigned: true, assignee: undefined })}>Nobody</button>
      <button type="button" onClick={() => onChange({ ...state, unassigned: undefined, assignee: undefined })}>Everyone</button>
    </>
  ),
}));
vi.mock("./task-actions", () => ({ useTaskRowActions: () => ({ actions: [], dialogs: null }) }));
vi.mock("./use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask: vi.fn() }) }));

afterEach(() => {
  cleanup();
  crew.size = 2;
  window.localStorage.clear();
  window.history.replaceState(null, "", "/tasks");
});

/** The page as somebody finds it who comes back later. */
function open(address = "/tasks") {
  cleanup();
  window.history.replaceState(null, "", address);
  render(<QueryClientProvider client={new QueryClient()}><TasksPage /></QueryClientProvider>);
}
const choose = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("has one main action while selecting, and gives the header's back on leaving", async () => {
  open();
  await screen.findByText("Fit the faucet");
  fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Select tasks" }));
  const leave = await screen.findByRole("button", { name: "Clear selection" });
  await waitFor(() => expect(document.activeElement).toBe(leave));
  expect(screen.queryByRole("button", { name: "New task" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Planner" })).toBeNull();
  fireEvent.click(leave);
  expect(screen.getByRole("button", { name: "New task" })).toBeDefined();
});

it("stays on somebody's own work once they chose it, until they want everybody's", async () => {
  open();
  await screen.findByText("Fit the faucet");
  choose("Just me");
  open();
  await expect(screen.findByText("Paint my wall")).resolves.toBeInstanceOf(Element);
  choose("Everyone");
  open();
  await expect(screen.findByText("Fit the faucet")).resolves.toBeInstanceOf(Element);
});

it("doesn't change whose list it is for a look at somebody else's, or for a link", async () => {
  open("/tasks?assignee=me");
  await screen.findByText("Paint my wall");
  open();
  await screen.findByText("Fit the faucet");
  choose("Just me");
  choose("Sam");
  choose("Nobody");
  open();
  await expect(screen.findByText("Paint my wall")).resolves.toBeInstanceOf(Element);
  choose("Nobody");
  choose("Everyone");
  open();
  await expect(screen.findByText("Fit the faucet")).resolves.toBeInstanceOf(Element);
});

it("hides nothing from somebody who works alone, whatever was chosen before", async () => {
  open();
  choose("Just me");
  crew.size = 1;
  open();
  await expect(screen.findByText("Fit the faucet")).resolves.toBeInstanceOf(Element);
});
