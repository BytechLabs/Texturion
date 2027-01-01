// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { TaskLink } from "@/lib/api/types";

import { TaskBlockers, TaskLinksSection } from "./task-links-section";

const { links, remove, viewer } = vi.hoisted(() => ({ viewer: { role: "member" }, links: vi.fn<() => unknown>(), remove: vi.fn<(link: unknown) => void>() }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => viewer }));
vi.mock("@/lib/api/task-links", () => ({
  useTaskLinks: () => ({ data: { data: links() } }),
  useRemoveTaskLink: () => ({ mutateAsync: remove }),
  useAddTaskLink: () => ({ mutateAsync: vi.fn() }),
}));

const link = (relation: TaskLink["relation"], done: boolean): TaskLink =>
  ({ relation, done, task_id: `${relation}-${done}`, number: 4, title: "Order the part" });

afterEach(cleanup);

const addresses = () => screen.queryAllByRole("link").map((row) => row.getAttribute("href"));

it("says what a task waits on by itself, until that is done", () => {
  links.mockReturnValue([link("blocked_by", true), link("blocked_by", false), link("sub_task", true), link("blocks", true)]);
  render(<TaskBlockers taskId="t1" />);
  expect(addresses()).toEqual(["/tasks?task=blocked_by-false"]);
  cleanup();
  render(<TaskLinksSection taskId="t1" />);
  expect(addresses()).toEqual(["/tasks?task=blocks-true", "/tasks?task=sub_task-true"]);
  expect(screen.queryByText("Blocked by")).toBeNull();
});

it("opens the other task when pressed, and is unlinked from a right click", () => {
  links.mockReturnValue([link("blocked_by", false)]);
  render(<TaskBlockers taskId="t1" />);
  const row = screen.getByRole("link", { name: "Blocked by Order the part" });
  expect(row.getAttribute("href")).toBe("/tasks?task=blocked_by-false");
  fireEvent.contextMenu(row);
  fireEvent.click(screen.getByRole("menuitem", { name: "Remove link" }));
  expect(remove).toHaveBeenCalledExactlyOnceWith({ relation: "blocked_by", otherTaskId: "blocked_by-false" });
});

it("still opens the other task for somebody who can only look, who can't unlink it", () => {
  viewer.role = "read_only";
  links.mockReturnValue([link("blocked_by", false)]);
  render(<TaskBlockers taskId="t1" />);
  fireEvent.contextMenu(screen.getByRole("link", { name: "Blocked by Order the part" }));
  expect(screen.queryByRole("menuitem")).toBeNull();
});
