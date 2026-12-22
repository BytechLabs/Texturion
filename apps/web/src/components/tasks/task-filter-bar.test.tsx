/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TaskFilterBar } from "./task-filter-bar";
import { TASK_COLUMNS } from "./task-view-url";

const none = vi.hoisted(() => () => ({ data: undefined }));

vi.mock("@/components/saved-views/saved-views-menu", () => ({ SavedViewsMenu: () => null }));
vi.mock("@/components/shell/phone-line", () => ({ usePhoneLine: () => ({ lines: [] }) }));
vi.mock("@/lib/api/contacts", () => ({ useContact: none, useContacts: none }));
vi.mock("@/lib/api/tags", () => ({ useTags: none }));
vi.mock("@/lib/api/team", () => ({ useMembers: none }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ userId: "u1" }) }));

afterEach(cleanup);

describe("the task list's Columns menu", () => {
  it("hides the column whose box is cleared and keeps the rest", () => {
    const onChange = vi.fn();
    render(<TaskFilterBar state={{ view: "list", tab: "all" }} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Columns" }));

    const boxes = screen.getAllByRole("checkbox");
    expect(boxes.map((box) => box.getAttribute("aria-checked"))).toEqual(TASK_COLUMNS.map(() => "true"));
    fireEvent.click(boxes[0]);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ columns: TASK_COLUMNS.slice(1) }),
    );
  });
});
