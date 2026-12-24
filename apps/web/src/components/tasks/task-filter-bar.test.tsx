/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TaskFilterBar } from "./task-filter-bar";
import type { TaskPageState } from "./task-view-url";

const team = vi.hoisted(() => ({ members: [] as { user_id: string; display_name: string }[] }));

vi.mock("@/lib/api/me", () => ({ useMe: () => ({ data: { user_id: "u1" } }) }));
vi.mock("@/lib/api/tags", () => ({ useTags: () => ({ data: { data: [{ id: "tag-1", name: "Warranty" }] } }) }));
vi.mock("@/lib/api/team", () => ({
  useActiveMembers: () => team.members,
  useHasTeammates: () => team.members.length > 1,
}));

beforeEach(() => {
  team.members = [{ user_id: "u1", display_name: "Dana" }, { user_id: "u2", display_name: "Sam" }];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderBar(state: TaskPageState = {}) {
  const onChange = vi.fn();
  render(<TaskFilterBar state={state} onChange={onChange} />);
  return onChange;
}

it("asks who only when there is more than one person", () => {
  renderBar();
  expect(screen.getByRole("combobox", { name: "Assignee" }).textContent).toContain("Everyone");
  cleanup();
  team.members = team.members.slice(0, 1);
  renderBar();
  expect(screen.queryByRole("combobox", { name: "Assignee" })).toBeNull();
});

it("searches once typing stops", () => {
  vi.useFakeTimers();
  const onChange = renderBar({ done: true });
  const field = screen.getByRole("searchbox", { name: "Search tasks" });
  fireEvent.change(field, { target: { value: "bir" } });
  fireEvent.change(field, { target: { value: "birch" } });
  expect(onChange).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ done: true, q: "birch" });
});

it("filters by priority and tag from one menu, and clears both", () => {
  const onChange = renderBar({ priority: ["urgent"] });
  const open = () => fireEvent.keyDown(screen.getByRole("button", { name: /Filter/ }), { key: "Enter" });
  open();
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "High" }));
  expect(onChange).toHaveBeenLastCalledWith({ priority: ["urgent", "high"] });
  open();
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Warranty" }));
  expect(onChange).toHaveBeenLastCalledWith({ priority: ["urgent"], tag: "tag-1" });
  open();
  fireEvent.click(screen.getByRole("menuitem", { name: "Clear filters" }));
  expect(onChange).toHaveBeenLastCalledWith({ priority: undefined, tag: undefined });
});
