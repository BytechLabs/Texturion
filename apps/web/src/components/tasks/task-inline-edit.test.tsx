/**
 * @vitest-environment happy-dom
 *
 * The list row's due date: a day and a time are one change, saved when the
 * picker closes.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Task } from "@/lib/api/types";
import { InlineWhen } from "./task-inline-edit";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock("@/lib/api/tasks", () => ({
  useUpdateTask: () => ({ mutate }),
}));
const company = vi.hoisted(() => ({ data: undefined as { timezone: string } | undefined }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => company }));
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

const clock = { now: new Date() };

function openPicker(name = "Add a due date") {
  fireEvent.click(screen.getByRole("button", { name }));
}

beforeEach(() => {
  mutate.mockReset();
  company.data = undefined;
});
afterEach(cleanup);

it("says when a task is due, and lets that be pressed to change it", () => {
  render(<InlineWhen clock={clock} task={{ ...task, due_on: "2099-11-27" }} />);
  expect(screen.getByRole("button", { name: "Due Nov 27, 2099" })).toBeInstanceOf(Element);
});

it("takes a booking to its day in Planner", () => {
  render(<InlineWhen clock={clock} task={{ ...task, scheduled_at: "2099-11-27T18:00:00Z" }} />);
  expect(screen.getByRole("link").getAttribute("href")).toBe("/tasks/planner?day=2099-11-27");
});

describe("InlineWhen saves once", () => {
  it("when a day is picked and then a time", () => {
    render(<InlineWhen clock={clock} task={{ ...task, due_on: "2099-11-27" }} />);
    openPicker("Due Nov 27, 2099");
    fireEvent.click(screen.getByRole("button", { name: /November 20/ }));
    const time = screen.getByLabelText("Time");
    fireEvent.change(time, { target: { value: "08:00" } });
    fireEvent.change(time, { target: { value: "09:30" } });
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(mutate).toHaveBeenCalledOnce();
    expect(mutate.mock.calls[0][0]).toEqual({ taskId: "t1", due_at: new Date("2099-11-20T09:30").toISOString() });
  });

  it("with the time the business's clock says", () => {
    const timezone = "Asia/Tokyo";
    company.data = { timezone };
    render(<InlineWhen clock={{ ...clock, timeZone: timezone }} task={{ ...task, due_on: "2099-11-27" }} />);
    openPicker("Due Nov 27, 2099");
    expect(screen.getByText("Japan Standard Time")).toBeInstanceOf(Element);
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "09:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(mutate.mock.calls[0][0]).toEqual({ taskId: "t1", due_at: "2099-11-27T00:30:00.000Z" });
  });

  it("at once for today, tomorrow and next week", () => {
    render(<InlineWhen clock={clock} task={task} />);
    openPicker();
    fireEvent.click(screen.getByRole("button", { name: "Tomorrow" }));
    expect(mutate).toHaveBeenCalledOnce();
    expect(mutate.mock.calls[0][0]).toEqual({ taskId: "t1", due_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  it("and not at all when nothing changed", () => {
    render(<InlineWhen clock={clock} task={{ ...task, due_on: "2099-11-27" }} />);
    openPicker("Due Nov 27, 2099");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(mutate).not.toHaveBeenCalled();
  });

  it("with no date once it is removed", () => {
    render(<InlineWhen clock={clock} task={{ ...task, due_on: "2099-11-27" }} />);
    openPicker("Due Nov 27, 2099");
    fireEvent.click(screen.getByRole("button", { name: "Remove date" }));
    expect(mutate.mock.calls[0][0]).toEqual({ taskId: "t1", due_at: null });
  });
});
