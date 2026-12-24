/**
 * @vitest-environment happy-dom
 *
 * The list row's due picker: a datetime-local fires on every segment, so the
 * typed value is held and sent as one PATCH when the field is left or the
 * popover closes.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EN } from "@/i18n/catalog";
import type { Task } from "@/lib/api/types";
import { InlineWhen } from "./task-inline-edit";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock("@/lib/api/tasks", () => ({
  useUpdateTask: () => ({ mutate }),
}));
vi.mock("./assignee-field", () => ({ AssigneeField: () => null }));

const task = {
  id: "t1",
  title: "Fix sink",
  done: false,
  status: "open",
  message_id: "m1",
  conversation_id: "c1",
  due_at: null,
} as Task;

function openPicker(): HTMLInputElement {
  fireEvent.click(screen.getByRole("button", { name: EN.tasks.setDue }));
  return screen.getByLabelText<HTMLInputElement>(EN.tasks.dueDateTimeAria);
}

function type(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

beforeEach(() => mutate.mockReset());
afterEach(cleanup);

it("says when a task is due, and that pressing it changes that", () => {
  render(<InlineWhen task={{ ...task, due_on: "2099-11-27" }} />);
  const button = screen.getByRole("button", { name: `Due Nov 27, 2099, ${EN.tasks.changeDueAria}` });
  expect(button.textContent).toBe("Due Nov 27, 2099");
});

it("takes a booking to its day in Planner", () => {
  render(<InlineWhen task={{ ...task, scheduled_at: "2099-11-27T18:00:00Z" }} />);
  expect(screen.getByRole("link").getAttribute("href")).toBe("/tasks/planner?day=2099-11-27");
});

describe("InlineWhen sends one PATCH", () => {
  it("not while the date is typed, once when the field is left", () => {
    render(<InlineWhen task={task} />);
    const input = openPicker();
    type(input, "2026-11-20T08:00");
    type(input, "2026-11-20T09:00");
    type(input, "2026-11-20T09:30");
    expect(mutate).not.toHaveBeenCalled();

    fireEvent.blur(input);
    expect(mutate).toHaveBeenCalledOnce();
    expect(mutate.mock.calls[0][0]).toEqual({
      taskId: "t1",
      due_at: new Date("2026-11-20T09:30").toISOString(),
    });
  });

  it("once when the popover closes, and not again", () => {
    render(<InlineWhen task={task} />);
    const input = openPicker();
    type(input, "2026-11-21T08:00");
    type(input, "2026-11-21T10:00");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(mutate).toHaveBeenCalledOnce();
    expect(mutate.mock.calls[0][0]).toMatchObject({
      due_at: new Date("2026-11-21T10:00").toISOString(),
    });
  });

  it("never for a half-typed value or one that did not change", () => {
    render(<InlineWhen task={task} />);
    const input = openPicker();
    type(input, "");
    fireEvent.blur(input);
    expect(mutate).not.toHaveBeenCalled();
  });
});
