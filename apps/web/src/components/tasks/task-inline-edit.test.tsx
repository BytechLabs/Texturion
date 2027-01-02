/**
 * @vitest-environment happy-dom
 *
 * The list row's due date: a day and a time are one change, saved when the
 * picker closes.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Task } from "@/lib/api/types";
import type * as BookTask from "./book-task-dialog";
import { InlineWhen } from "./task-inline-edit";

const { mutate, bookTask } = vi.hoisted(() => ({ mutate: vi.fn(), bookTask: vi.fn() }));

vi.mock("@/lib/api/tasks", () => ({
  useUpdateTask: () => ({ mutateAsync: mutate }),
}));
const company = vi.hoisted(() => ({ data: undefined as { timezone: string } | undefined }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => company }));
const member = vi.hoisted(() => ({ role: "member" }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => member }));
vi.mock("./book-task-dialog", async (importOriginal) => ({
  ...await importOriginal<typeof BookTask>(),
  BookTaskDialog: (props: object) => {
    bookTask(props);
    return null;
  },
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

it("keeps the words on the button together, and says the heading's day after them", () => {
  const now = new Date("2026-12-28T20:00:00Z");
  render(<InlineWhen underHeading clock={{ now, timeZone: "America/Toronto" }} task={{ ...task, due_at: "2026-12-29T15:30:00Z" }} />);
  const due = screen.getByRole("button", { name: /^Due 10:30.+, tomorrow$/ });
  expect(due.getAttribute("aria-label")).toContain(due.textContent);
});

it("opens the visit a task is booked for, to change it where it is", () => {
  render(<InlineWhen clock={{ ...clock, timeZone: "America/Toronto" }} task={{ ...task, scheduled_at: "2099-11-27T18:00:00Z" }} />);
  const visit = screen.getByRole("button", { name: /^Booked Nov 27, 2099/ });
  // The row shows the day alone, and a screen reader still hears what it is.
  expect(visit.textContent).toMatch(/^Nov 27, 2099/);
  fireEvent.click(visit);
  expect(bookTask).toHaveBeenCalledWith(expect.objectContaining({ taskId: "t1", visit: { date: "2099-11-27", time: "13:00" } }));
});

it("says who goes when it isn't the person whose list this is", () => {
  const now = new Date("2026-12-28T12:00:00Z");
  const starts_at = "2026-12-28T13:00:00Z";
  const visit = { ...task, scheduled_at: starts_at, teammate_visit: { name: "Dana Brightside", starts_at } };
  render(<InlineWhen underHeading clock={{ now, timeZone: "America/Toronto" }} task={visit} />);
  const when = screen.getByRole("button", { name: /^Dana is booked 8 AM.*, today$/ });
  expect(when.getAttribute("aria-label")).toContain(when.textContent);
  cleanup();
  render(<InlineWhen clock={{ now, timeZone: "America/Toronto" }} task={{ ...visit, teammate_visit: { name: null, starts_at } }} />);
  expect(screen.getByRole("button", { name: /^Teammate is booked today 8 AM/ })).toBeInstanceOf(Element);
});

it("only says when the visit is to somebody who can only read", () => {
  member.role = "read_only";
  render(<InlineWhen clock={{ ...clock, timeZone: "America/Toronto" }} task={{ ...task, scheduled_at: "2099-11-27T18:00:00Z" }} />);
  member.role = "member";
  expect(screen.getByText(/^Nov 27, 2099/)).toBeInstanceOf(Element);
  expect(screen.queryByRole("button")).toBeNull();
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
