/**
 * @vitest-environment happy-dom
 *
 * Selecting tasks takes the header's buttons away, and the keyboard goes to the bar.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { TasksPage } from "./tasks-page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/api/client", () => ({
  apiFetch: async (path: string) =>
    path === "/v1/tasks"
      ? { data: [{ id: "a", title: "Fit the faucet", done: false, labels: [], assignee_ids: [] }], next_cursor: null }
      : { data: [] },
}));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: undefined }) }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", role: "owner", userId: "u1" }),
}));
vi.mock("./new-task", () => ({ NewTaskButton: () => <button type="button">New task</button> }));
vi.mock("./export-tasks", () => ({ ExportTasksMenuItem: () => null, useCanExportTasks: () => false }));
vi.mock("./task-filter-bar", () => ({ TaskFilterBar: () => null }));
vi.mock("./task-actions", () => ({ useTaskRowActions: () => ({ actions: [], dialogs: null }) }));
vi.mock("./use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask: vi.fn() }) }));

afterEach(cleanup);

it("has one main action while selecting, and gives the header's back on leaving", async () => {
  render(<QueryClientProvider client={new QueryClient()}><TasksPage /></QueryClientProvider>);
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
