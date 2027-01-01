/**
 * @vitest-environment happy-dom
 *
 * #713: one control for a tag across a selection.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DropdownMenu, DropdownMenuContent } from "./dropdown-menu";
import { TagChecklist } from "./tag-checklist";

afterEach(cleanup);

const TAGS = [
  { id: "warranty", name: "Warranty" },
  { id: "vip", name: "VIP" },
];

function open(itemTagIds: string[][] | null, onToggle = vi.fn()) {
  render(
    <DropdownMenu open>
      <DropdownMenuContent>
        <TagChecklist tags={TAGS} itemTagIds={itemTagIds} selectionKey="a,b" onToggle={onToggle} />
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  return onToggle;
}

function item(name: string) {
  return screen.getByRole("menuitemcheckbox", { name });
}

describe(TagChecklist, () => {
  it("shows every, some and none of the selection", () => {
    open([["warranty"], ["warranty", "vip"]]);
    expect(item("Warranty").getAttribute("aria-checked")).toBe("true");
    expect(item("VIP").getAttribute("aria-checked")).toBe("mixed");
  });

  it("removes a tag every item has and adds one only some have", () => {
    const onToggle = open([["warranty"], ["warranty", "vip"]]);
    fireEvent.click(item("Warranty"));
    expect(onToggle).toHaveBeenLastCalledWith(TAGS[0], "remove", expect.any(Function));
    fireEvent.click(item("VIP"));
    expect(onToggle).toHaveBeenLastCalledWith(TAGS[1], "add", expect.any(Function));
  });

  it("lets a filter selection take back a tag it just added", () => {
    const onToggle = open(null);
    expect(item("VIP").getAttribute("aria-checked")).toBe("mixed");
    fireEvent.click(item("VIP"));
    expect(onToggle).toHaveBeenLastCalledWith(TAGS[1], "add", expect.any(Function));
    fireEvent.click(item("VIP"));
    expect(onToggle).toHaveBeenLastCalledWith(TAGS[1], "remove", expect.any(Function));
  });

  it("takes the tick back when it wasn't saved", () => {
    const onToggle = open([["warranty"], ["warranty"]], vi.fn((_tag, _action, failed: () => void) => failed()));
    fireEvent.click(item("VIP"));
    expect(onToggle).toHaveBeenCalledOnce();
    expect(item("VIP").getAttribute("aria-checked")).toBe("false");
  });

  it("says so when there are no tags", () => {
    render(
      <DropdownMenu open>
        <DropdownMenuContent>
          <TagChecklist tags={[]} itemTagIds={[[]]} selectionKey="a" emptyLabel="No tags yet." onToggle={vi.fn()} />
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expect(screen.getByText("No tags yet.")).toBeInstanceOf(Element);
  });
});
