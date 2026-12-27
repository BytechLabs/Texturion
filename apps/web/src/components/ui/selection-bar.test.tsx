/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RecordAction } from "@/lib/record-actions/types";

import { SelectionBar } from "./selection-bar";
import { TagChecklist } from "./tag-checklist";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function onAPhone() {
  vi.spyOn(window, "matchMedia").mockImplementation((query) =>
    Object.assign(new EventTarget(), {
      matches: query.includes("max-width"), media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
    }));
}

const onToggle = vi.fn();
const actions: RecordAction[] = [
  { id: "assign", label: "Assign", group: "state", allowed: true, onSelect: vi.fn() },
  {
    id: "tags",
    label: "Tags",
    group: "state",
    allowed: true,
    panel: (
      <TagChecklist
        tags={[{ id: "vip", name: "VIP" }, { id: "late", name: "Late payer" }]}
        itemTagIds={[["vip"], []]}
        selectionKey="a,b"
        onToggle={onToggle}
      />
    ),
  },
];

describe(SelectionBar, () => {
  it("shows the tags in the menu's own place on a phone, and stays open for several", () => {
    onAPhone();
    const clock = vi.spyOn(performance, "now").mockReturnValue(10_000);
    render(<SelectionBar count={2} onLeave={vi.fn()} actions={actions} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    fireEvent.click(screen.getByText("Tags"));
    expect(screen.queryByText("Assign")).toBeNull();
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    // The second half of a double press lands on what stands there now.
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "VIP" }));
    expect(onToggle).not.toHaveBeenCalled();
    clock.mockReturnValue(11_000);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "VIP" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Late payer" }));
    expect(onToggle.mock.calls.map(([tag, change]) => [tag.id, change])).toEqual([["vip", "add"], ["late", "add"]]);
  });

  it("has no menu while nothing can be done", () => {
    render(<SelectionBar count={0} onLeave={vi.fn()} actions={actions.map((action) => ({ ...action, allowed: false }))} />);
    expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
  });
});
