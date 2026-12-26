/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DuplicatePair } from "@/lib/api/contacts";
import { DuplicateContacts } from "./duplicate-contacts";

const state = vi.hoisted(() => ({
  pairs: [] as unknown[],
  contacts: [] as unknown[],
  merge: vi.fn() }));

vi.mock("@/lib/api/contacts", () => ({
  useContacts: () => ({ data: { pages: [{ data: state.contacts, next_cursor: null }] } }),
  useDuplicateContacts: () => ({ data: { data: state.pairs } }),
  useMergeContacts: () => ({ mutate: state.merge, isPending: false }),
  useUnmergeContact: () => ({ mutate: vi.fn(), isPending: false }),
}));

function pair(over: Partial<DuplicatePair> = {}): DuplicatePair {
  return {
    contact_a: "a",
    name_a: "Dana Reyes",
    phone_a: "+14155550104",
    contact_b: "b",
    name_b: "Dana Reyes",
    phone_b: "+14155550105",
    reason: "The same name",
    ...over,
  };
}

function show(pairs: DuplicatePair[], canMerge = true) {
  state.pairs = pairs;
  return render(<DuplicateContacts canMerge={canMerge} />);
}

beforeEach(() => {
  state.merge.mockReset();
  state.contacts = [
    { id: "a", last_activity_at: "2024-03-10T15:00:00Z" },
    { id: "b", last_activity_at: null },
  ];
});
afterEach(cleanup);

describe(DuplicateContacts, () => {
  it("shows nothing without a pair, or to somebody who can't merge", () => {
    expect(show([]).container.childElementCount).toBe(0);
    cleanup();
    expect(show([pair()], false).container.childElementCount).toBe(0);
  });

  it("names the person who is there twice, and the two numbers", () => {
    show([pair({ name_b: " dana reyes " })]);
    expect(screen.getByText("Dana Reyes may be here twice")).toBeDefined();
    expect(screen.getByText("(415) 555-0104 and (415) 555-0105")).toBeDefined();
  });

  it("names nobody when the two don't share a name", () => {
    show([pair({ name_b: "D. Reyes" })]);
    expect(screen.getByText("Two contacts may be one person")).toBeDefined();
    cleanup();
    show([pair({ name_a: null, name_b: null })]);
    expect(screen.getByText("Two contacts may be one person")).toBeDefined();
  });

  it("shows the first of several pairs, and the rest on request", () => {
    const other = pair({ contact_a: "c", contact_b: "d", name_a: "Ana", name_b: "Ana" });
    show([pair(), other]);
    expect(screen.queryByText("Ana may be here twice")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show 1 more" }));
    expect(screen.getByText("Ana may be here twice")).toBeDefined();
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  });
});

describe("choosing which one to keep", () => {
  it("shows a name with its number under it, and merges into the one picked", () => {
    show([pair()]);
    fireEvent.click(screen.getByRole("button", { name: /may be here twice/ }));
    expect(screen.getByRole("dialog").textContent).not.toContain("((");

    const [first, second] = screen.getAllByRole("radio");
    expect(first.getAttribute("aria-checked")).toBe("true");
    expect(first.textContent).toBe("Dana Reyes(415) 555-0104\nLast active Mar 10, 2024");
    expect(second.textContent).toBe("Dana Reyes(415) 555-0105\nNo texting activity yet");
    fireEvent.click(second);
    expect(first.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect(state.merge).toHaveBeenCalledWith(
      { fromContactId: "a", intoContactId: "b" },
      expect.anything(),
    );
  });

  it("says a number once for a contact without a name", () => {
    show([pair({ name_a: null })]);
    fireEvent.click(screen.getByRole("button", { name: /may be one person/ }));
    expect(screen.getAllByRole("radio")[0].textContent).toBe(
      "(415) 555-0104Last active Mar 10, 2024",
    );
  });
});
