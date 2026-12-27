/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Task } from "@/lib/api/types";

import { TaskBulkBar } from "./task-bulk-bar";

const state = vi.hoisted(() => ({ canDelete: true, people: 2 }));
const mutate = vi.hoisted(() => vi.fn());
const announceDeleted = vi.hoisted(() => vi.fn());

vi.mock("@/lib/hooks/use-records-delete", () => ({
  useCanDeleteRecords: () => state.canDelete,
  useDeletedToast: () => announceDeleted,
}));
vi.mock("@/components/inbox/member-avatar", () => ({
  MemberAvatar: () => null,
  useMemberNames: () => new Map([["u1", "Ana"], ["u2", "Ben"]]),
}));
vi.mock("@/lib/api/tags", () => ({
  useTags: () => ({ data: { data: [{ id: "tag-1", name: "Warranty", color: null }] } }),
}));
vi.mock("@/lib/api/tasks", () => ({ useBulkTasks: () => ({ mutate, isPending: false }) }));
vi.mock("@/lib/api/team", () => ({ useActiveMembers: () => Array.from({ length: state.people }) }));

const tasks = [{ id: "a", labels: [] }, { id: "b", labels: [] }] as unknown as Task[];

beforeEach(() => {
  Object.assign(state, { canDelete: true, people: 2 });
  mutate.mockReset();
  announceDeleted.mockReset();
});
afterEach(cleanup);

function renderBar(selected: string[] = ["a"]) {
  const onSelectionChange = vi.fn();
  render(<TaskBulkBar tasks={tasks} selection={new Set(selected)} onSelectionChange={onSelectionChange} />);
  return onSelectionChange;
}

const openMore = () => fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });

it("shows leave, one main action and the menu, and nothing else to press", () => {
  renderBar();
  expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual([
    "Clear selection",
    "Mark done",
    "More actions",
  ]);
});

it("selects every task on the page, and the X ends selecting", () => {
  const onSelectionChange = renderBar();
  openMore();
  fireEvent.click(screen.getByText("Select all 2"));
  expect(onSelectionChange).toHaveBeenCalledWith(new Set(["a", "b"]));
  fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
  expect(onSelectionChange).toHaveBeenLastCalledWith(null);
});

it("lies over the foot of the list", () => {
  renderBar();
  const bar = screen.getByText("1 selected").closest("[data-slot=selection-bar]");
  expect(bar?.className).toContain("sticky bottom-2");
  expect(bar?.className).toContain("order-last");
});

it("waits for something to be selected", () => {
  renderBar([]);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Mark done" }).disabled).toBe(true);
  openMore();
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Select all 2"]);
});

it("adds everyone ticked in one request", () => {
  renderBar();
  openMore();
  fireEvent.click(screen.getByText("Assign"));
  const apply = screen.getByRole<HTMLButtonElement>("button", { name: "Add to tasks" });
  expect(apply.disabled).toBe(true);
  fireEvent.click(screen.getByRole("option", { name: "Ana" }));
  fireEvent.click(screen.getByRole("option", { name: "Ben" }));
  fireEvent.click(apply);
  expect(mutate.mock.calls[0][0]).toEqual({ action: "assign", assignee_ids: ["u1", "u2"], ids: ["a"] });
});

it("does not offer to assign when there is only one person", () => {
  state.people = 1;
  renderBar();
  openMore();
  expect(screen.queryByText("Assign")).toBeNull();
});

it("sets a priority from More", () => {
  renderBar();
  openMore();
  fireEvent.click(screen.getByText("Set priority"));
  fireEvent.click(screen.getByText("Urgent"));
  expect(mutate.mock.calls[0][0]).toEqual({ action: "set_priority", priority: "urgent", ids: ["a"] });
});

it("offers tags once, as one control", () => {
  renderBar();
  openMore();
  expect(screen.getAllByText("Tags")).toHaveLength(1);
});

it("offers Delete only to someone who may delete records", () => {
  renderBar();
  openMore();
  fireEvent.click(screen.getByText("Delete"));
  expect(mutate.mock.calls[0][0]).toEqual({ action: "delete", ids: ["a"] });
  // Undo brings back what was deleted, which isn't always all that was picked.
  mutate.mock.calls[0][1].onSuccess({ applied: [{ id: "a", previous: {} }], skipped: [{ id: "b", reason: "gone" }] });
  expect(announceDeleted.mock.calls[0][1]).toEqual([{ kind: "task", id: "a" }]);
  cleanup();
  state.canDelete = false;
  renderBar();
  openMore();
  expect(screen.getByText("Set priority")).toBeDefined();
  expect(screen.queryByText("Delete")).toBeNull();
});

it("offers Mark not done only when a done task is picked", () => {
  renderBar();
  openMore();
  expect(screen.queryByText("Mark not done")).toBeNull();
  cleanup();
  // The bar is given the open tasks, so this one is done.
  renderBar(["a", "done-1"]);
  openMore();
  fireEvent.click(screen.getByText("Mark not done"));
  expect(mutate.mock.calls[0][0]).toEqual({ action: "mark_undone", ids: ["a", "done-1"] });
});
