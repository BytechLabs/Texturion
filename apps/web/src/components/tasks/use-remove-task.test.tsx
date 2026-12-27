/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Task } from "@/lib/api/types";

import { useRemoveTask } from "./use-remove-task";

const mutateAsync = vi.hoisted(() => vi.fn());
const announceDeleted = vi.hoisted(() => vi.fn());
const failed = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api/tasks", () => ({ useDeleteTask: () => ({ mutateAsync, isPending: false }) }));
vi.mock("@/lib/hooks/use-records-delete", () => ({ useDeletedToast: () => announceDeleted }));
vi.mock("sonner", () => ({ toast: { error: failed } }));

const onRemoved = vi.fn();

function Row({ task }: { task: Task }) {
  const { remove, question } = useRemoveTask(task, onRemoved);
  return <><button type="button" onClick={remove}>Delete</button>{question}</>;
}

const task = (repeat: object | null) => ({ id: "a", conversation_id: null, repeat }) as unknown as Task;

beforeEach(() => {
  for (const mock of [mutateAsync, announceDeleted, failed, onRemoved]) mock.mockReset();
  mutateAsync.mockResolvedValue({});
});
afterEach(cleanup);

it("deletes in one press, with Undo in the notice", async () => {
  const correction = { id: "s-1" };
  mutateAsync.mockResolvedValue({ correction });
  render(<Row task={task(null)} />);
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await vi.waitFor(() => expect(onRemoved).toHaveBeenCalledOnce());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(announceDeleted).toHaveBeenCalledWith("Task moved to Trash", [{ kind: "task", id: "a" }], correction);
});

it("asks which ones when the task repeats", async () => {
  render(<Row task={task({ id: "r-1", freq: "weekly", mode: "schedule" })} />);
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(mutateAsync).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Delete this and future" }));
  await vi.waitFor(() => expect(announceDeleted).toHaveBeenCalledOnce());
  expect(mutateAsync.mock.calls[0][0]).toEqual({ taskId: "a", scope: "future" });
});

it("says so when it didn't go through, and stays", async () => {
  mutateAsync.mockRejectedValue(new Error("offline"));
  render(<Row task={task(null)} />);
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await vi.waitFor(() => expect(failed).toHaveBeenCalledWith("Couldn't delete this task."));
  expect(onRemoved).not.toHaveBeenCalled();
});
