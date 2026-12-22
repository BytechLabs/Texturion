/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DispatchDay, DispatchPlan, DispatchTask } from "./dispatch-data";
import { DispatchEditor } from "./dispatch-editor";

vi.mock("./use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask: vi.fn() }) }));

const day: DispatchDay = {
  date: "2026-12-22",
  start: "2026-12-22T00:00:00Z",
  end: "2026-12-23T00:00:00Z",
  closed: false,
  opens_at: "2026-12-22T09:00:00Z",
  closes_at: "2026-12-22T17:00:00Z",
};

const task: DispatchTask = {
  id: "task-1",
  title: "Replace the tap",
  due_on: null,
  due_at: null,
  dispatch_estimate: 60,
  windows: [],
  assigned_user_id: "member-1",
  address: "12 Example Street",
  lat: null,
  lng: null,
  updated_at: "2026-12-20T00:00:00Z",
  done: false,
  scheduled_count: 0,
};

const plan: DispatchPlan = {
  revision: 1,
  timezone: "UTC",
  members: [{ id: "member-1", name: "Sam" }],
  days: [day],
  tasks: [task],
  blocks: [],
  queue_truncated: false,
};

afterEach(cleanup);

describe(DispatchEditor, () => {
  it("asks for the address to be confirmed before an on-site visit can be saved", () => {
    const onEdit = vi.fn();
    const { container } = render(
      <DispatchEditor
        plan={plan} task={task} day={day} busy={false} slots={null}
        onSlots={vi.fn()} onEdit={onEdit} onDetails={vi.fn()} onRemove={vi.fn()}
      />,
    );
    const form = container.querySelector("form");
    if (!form) throw new Error("the editor has no form");
    expect(form.checkValidity()).toBe(true);

    const [onSite, locked] = screen.getAllByRole("checkbox");
    fireEvent.click(onSite);
    fireEvent.click(locked);
    expect(form.checkValidity()).toBe(false);

    fireEvent.click(screen.getByRole("checkbox", { name: /12 Example Street/ }));
    expect(form.checkValidity()).toBe(true);
    fireEvent.submit(form);
    expect(onEdit).toHaveBeenCalledWith(
      expect.objectContaining({ visit: true, confirm_address: true, locked: true }),
      expect.anything(),
    );
  });
});
