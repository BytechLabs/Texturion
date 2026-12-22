/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DuplicateContactsCard } from "./duplicate-contacts-card";

const merge = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api/contacts", () => ({
  useDuplicateContacts: () => ({
    data: {
      data: [
        {
          contact_a: "a",
          name_a: "Mike",
          phone_a: "+14155550501",
          contact_b: "b",
          name_b: "Michael Chen",
          phone_b: "+14155550502",
          reason: "same digits",
        },
      ],
    },
  }),
  useMergeContacts: () => ({ mutate: merge, isPending: false }),
  useUnmergeContact: () => ({ mutate: vi.fn(), isPending: false }),
}));

afterEach(cleanup);

describe("choosing which duplicate to keep", () => {
  it("marks one record at a time and merges into the one picked", () => {
    render(<DuplicateContactsCard canMerge />);
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));

    const michael = screen.getByRole<HTMLInputElement>("radio", { name: /Michael Chen/ });
    expect(michael.checked).toBe(false);
    fireEvent.click(michael);
    expect(michael.checked).toBe(true);
    expect(screen.getByRole("dialog").querySelectorAll("label .lucide-check")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: /^Merge/ }));
    expect(merge).toHaveBeenCalledWith(
      { fromContactId: "a", intoContactId: "b" },
      expect.anything(),
    );
  });
});
