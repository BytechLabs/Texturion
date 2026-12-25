/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Task } from "@/lib/api/types";

import { TaskBulkBar } from "./task-bulk-bar";

const state = vi.hoisted(() => ({ canDelete: true, people: 2 }));
const mutate = vi.hoisted(() => vi.fn());

vi.mock("@/lib/hooks/use-records-delete", () => ({ useCanDeleteRecords: () => state.canDelete }));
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
});
afterEach(cleanup);

function renderBar(selected: string[] = ["a"]) {
  const onSelectionChange = vi.fn();
  render(<TaskBulkBar tasks={tasks} selection={new Set(selected)} onSelectionChange={onSelectionChange} />);
  return onSelectionChange;
}

const openMore = () => fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });

it("selects every task on the page, and Cancel ends selecting", () => {
  const onSelectionChange = renderBar();
  fireEvent.click(screen.getByRole("button", { name: "Select all 2" }));
  expect(onSelectionChange).toHaveBeenCalledWith(new Set(["a", "b"]));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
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
});

it("adds everyone ticked in one request", () => {
  renderBar();
  fireEvent.click(screen.getByRole("button", { name: "Assign" }));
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
  expect(screen.queryByRole("button", { name: "Assign" })).toBeNull();
});

it("sets a priority from More", () => {
  renderBar();
  openMore();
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
  cleanup();
  state.canDelete = false;
  renderBar();
  openMore();
  expect(screen.getByText("Mark not done")).toBeDefined();
  expect(screen.queryByText("Delete")).toBeNull();
});
