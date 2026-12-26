/**
 * @vitest-environment happy-dom
 *
 * #291 / #711: narrowing the contacts list to a tag or one answer, behind the
 * same Filter button every list uses.
 *
 * CTF-2 is the one to read twice. Only a dropdown or a yes/no field has a
 * closed set of answers. Offering to filter by a serial number would be a text
 * box that returns nothing until it is typed perfectly, which is search, and
 * search already reads those fields.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContactSort } from "@/lib/api/contacts";
import { ContactActiveFilters, ContactListFilter } from "./contact-filter";

const { fieldDefs, tagRows, onField, onTag, onSort } = vi.hoisted(() => ({
  fieldDefs: vi.fn(),
  tagRows: { current: [] as { id: string; name: string }[] },
  onField: vi.fn(),
  onTag: vi.fn(),
  onSort: vi.fn(),
}));

vi.mock("@/lib/api/contact-fields", () => ({
  useContactFields: () => ({ isPending: false, data: fieldDefs() }),
}));
vi.mock("@/lib/api/tags", () => ({
  useTags: () => ({ data: { data: tagRows.current } }),
}));


beforeEach(() => {
  onField.mockReset();
  onTag.mockReset();
  onSort.mockReset();
  tagRows.current = [];
  fieldDefs.mockReturnValue({
    cap: 10,
    data: [
      { key: "system_type", label: "System type", kind: "select", options: ["Combi", "System"] },
      { key: "has_dog", label: "Dog on site", kind: "checkbox", options: null },
      { key: "serial", label: "Serial", kind: "text", options: null },
    ],
  });
});

afterEach(cleanup);

function openFilter(props: { field?: { key: string; value: string }; tag?: string; sort?: ContactSort } = {}) {
  render(
    <ContactListFilter sort="name" onSort={onSort} {...props} onField={onField} onTag={onTag} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /filter/i }));
}

describe("#291 the contacts filter", () => {
  it("CTF-1: sorting is the first thing in it, there in every workspace", () => {
    fieldDefs.mockReturnValue({ cap: 10, data: [] });
    openFilter({ sort: "recent" });
    expect(screen.getByText("Sort by")).toBeInstanceOf(Element);
    const options = screen.getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Name",
      "Recent activity",
      "Recently added",
    ]);
    fireEvent.click(options[2]);
    expect(onSort).toHaveBeenCalledWith("added");
  });

  it("CTF-9: the badge counts filters, never the sort", () => {
    openFilter({ sort: "recent" });
    expect(screen.getByRole("button", { name: /filter/i }).textContent).not.toMatch(/\d/);
    cleanup();
    openFilter({ sort: "recent", tag: "t1" });
    expect(screen.getByRole("button", { name: /filter/i }).textContent).toMatch(/1/);
  });

  it("CTF-2: offers only the fields with a closed set of answers", () => {
    openFilter();
    expect(screen.getByText("System type")).toBeInstanceOf(Element);
    expect(screen.getByText("Dog on site")).toBeInstanceOf(Element);
    expect(screen.queryByText("Serial")).toBeNull();
  });

  it("CTF-3: tags are offered beside the fields", () => {
    tagRows.current = [{ id: "t1", name: "Warranty" }];
    openFilter();
    fireEvent.click(screen.getByRole("option", { name: "Warranty" }));
    expect(onTag).toHaveBeenCalledWith("t1");
  });

  it("CTF-4: an answer is chosen in one step", () => {
    openFilter();
    fireEvent.click(screen.getByRole("option", { name: "Combi" }));
    expect(onField).toHaveBeenCalledWith({ key: "system_type", value: "Combi" });
  });

  it("CTF-5: 'Not set' is a real choice, and it is first", () => {
    openFilter();
    const notSet = screen.getAllByRole("option", { name: "Not set" });
    expect(notSet).toHaveLength(2);
    fireEvent.click(notSet[0]);
    expect(onField).toHaveBeenCalledWith({ key: "system_type", value: "" });
  });

  it("CTF-6: a yes/no field offers yes and no, not its own options list", () => {
    openFilter();
    fireEvent.click(screen.getByRole("option", { name: "Yes" }));
    expect(onField).toHaveBeenCalledWith({ key: "has_dog", value: "yes" });
  });

  it("CTF-7: an applied filter shows as a chip that clears it", () => {
    // A list quietly filtered is a list that looks wrong: somebody scrolls
    // for a customer who is not missing, they are excluded.
    render(
      <ContactActiveFilters
        sort="name"
        onSort={onSort}
        field={{ key: "system_type", value: "Combi" }}
        onField={onField}
        onTag={onTag}
      />,
    );
    expect(screen.getByText("System type: Combi")).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("button", { name: "Remove System type: Combi filter" }));
    expect(onField).toHaveBeenCalledWith(undefined);
  });

  it("CTF-8: nothing applied and sorted by name, nothing shown", () => {
    const { container } = render(
      <ContactActiveFilters sort="name" onSort={onSort} onField={onField} onTag={onTag} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("CTF-10: another order shows as a chip that goes back to the names", () => {
    render(<ContactActiveFilters sort="added" onSort={onSort} onField={onField} onTag={onTag} />);
    expect(screen.getByText("Recently added")).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("button", { name: "Stop sorting by Recently added" }));
    expect(onSort).toHaveBeenCalledWith("name");
    expect(onTag).not.toHaveBeenCalled();
  });

  it("CTF-11: Clear all clears the order too", () => {
    tagRows.current = [{ id: "t1", name: "Warranty" }];
    render(
      <ContactActiveFilters sort="recent" onSort={onSort} tag="t1" onField={onField} onTag={onTag} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(onSort).toHaveBeenCalledWith("name");
    expect(onTag).toHaveBeenCalledWith(undefined);
    expect(onField).toHaveBeenCalledWith(undefined);
  });
});
