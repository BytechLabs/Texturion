/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddressList } from "./address-list";
import type { ContactDetail } from "@/lib/api/types";

const { toastError, refuse } = vi.hoisted(() => ({
  toastError: vi.fn(),
  refuse: (_input: unknown, options?: { onError?: (error: Error) => void }) => options?.onError?.(new Error("Failed to fetch")),
}));

vi.mock("sonner", () => ({ toast: { error: toastError } }));
vi.mock("@/lib/api/contacts", () => ({
  useAddContactAddress: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateContactAddress: () => ({ isPending: false, mutate: refuse }),
  useRemoveContactAddress: () => ({ isPending: false, mutate: refuse }),
}));


function contact(addresses: ContactDetail["addresses"]): ContactDetail {
  return { id: "c1", addresses } as ContactDetail;
}

afterEach(cleanup);

describe("#291 the address list", () => {
  it("AL-1: is one quiet button when there is nothing to say", () => {
    render(<AddressList contact={contact([])} />);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Add another address"]);
  });

  it("AL-2: names the primary rather than relying on its position", () => {
    // "Which address" is the question this list exists to answer, and ordering
    // answers it only for somebody who knows the ordering means something.
    const html = renderToStaticMarkup(
      <AddressList
        contact={contact([
          {
            id: "a1",
            label: "Site",
            address: "12 Elm St",
            is_primary: true,
            created_at: "2026-08-01T00:00:00Z",
          },
        ])}
      />,
    );

    expect(html).toContain("Where the van goes");
    expect(html).toContain("12 Elm St");
    expect(html).toContain("Site");
    expect(html).toContain("Add another address");
  });

  it("AL-3: offers to promote the others, and only the others", () => {
    render(
      <AddressList
        contact={contact([
          {
            id: "a1",
            label: null,
            address: "12 Elm St",
            is_primary: true,
            created_at: "2026-08-01T00:00:00Z",
          },
          {
            id: "a2",
            label: null,
            address: "99 Oak Ave",
            is_primary: false,
            created_at: "2026-08-02T00:00:00Z",
          },
        ])}
      />,
    );

    const menu = (address: string) => {
      fireEvent.keyDown(screen.getByRole("button", { name: `More actions for ${address}` }), { key: "Enter" });
      const items = screen.getAllByRole("menuitem").map((item) => item.textContent);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      return items;
    };
    expect(menu("12 Elm St")).toEqual(["Remove 12 Elm St"]);
    expect(menu("99 Oak Ave")).toEqual(["Make it the main one", "Remove 99 Oak Ave"]);
  });

  it.each(["Make it the main one", "Remove 99 Oak Ave"])("AL-4: says so when \"%s\" fails", (action) => {
    toastError.mockClear();
    render(
      <AddressList
        contact={contact([
          { id: "a2", label: null, address: "99 Oak Ave", is_primary: false, created_at: "2026-08-02T00:00:00Z" },
        ])}
      />,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions for 99 Oak Ave" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: action }));
    expect(toastError).toHaveBeenCalledExactlyOnceWith("Something went wrong. Try again.");
  });
});
