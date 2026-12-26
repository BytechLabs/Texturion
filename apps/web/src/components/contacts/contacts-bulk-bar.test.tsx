/**
 * @vitest-environment happy-dom
 *
 * #713: one Tags control instead of Tag and Untag, and no "More" menu that
 * opens on nothing for a member who may neither merge nor delete.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContactListItem } from "@/lib/api/types";
import { ContactsBulkBar } from "./contacts-bulk-bar";

afterEach(cleanup);

const state = { canDelete: false };
const announceDeleted = vi.fn();
const deletedOnlyTheFirst = {
  action: "delete",
  matched: 1,
  applied: [{ id: "c1", previous: {} }],
  failed: [{ id: "c2", reason: "not_found" }],
};

vi.mock("@/lib/hooks/use-records-delete", () => ({
  useCanDeleteRecords: () => state.canDelete,
  useDeletedToast: () => announceDeleted,
}));
vi.mock("@/lib/api/tags", () => ({
  useTags: () => ({ data: { data: [{ id: "tag-1", name: "Warranty", color: null }] } }),
}));
vi.mock("@/lib/api/contacts", () => ({
  useBulkContacts: () => ({
    mutate: (_request: unknown, { onSuccess }: { onSuccess: (answer: unknown) => void }) => {
      onSuccess(deletedOnlyTheFirst);
    },
    isPending: false,
  }),
}));
vi.mock("@/lib/api/contacts-export-hook", () => ({
  useExportContacts: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/contacts/duplicate-contacts-card", () => ({
  MergeDialog: () => null,
}));

beforeEach(() => {
  state.canDelete = false;
  announceDeleted.mockClear();
});

const ROWS = [
  { id: "c1", name: "Ana", phone_e164: "+16135550101", tags: [{ id: "tag-1", name: "Warranty" }] },
  { id: "c2", name: "Ben", phone_e164: "+16135550102", tags: [] },
] as unknown as ContactListItem[];

function renderBar(canMerge: boolean, canExport = false) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ContactsBulkBar selected={ROWS} canEdit canMerge={canMerge} canExport={canExport} onClear={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe(ContactsBulkBar, () => {
  it("offers one Tags control, not Tag and Untag", () => {
    renderBar(false);
    expect(screen.getByRole("button", { name: "Tags" })).toBeInstanceOf(Element);
    expect(screen.queryByRole("button", { name: "Tag" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Untag" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "Tags" }), { key: "Enter" });
    expect(
      screen.getByRole("menuitemcheckbox", { name: "Warranty" }).getAttribute("aria-checked"),
    ).toBe("mixed");
  });

  it("offers Export only to somebody who may export", () => {
    renderBar(false);
    expect(screen.queryByRole("button", { name: /export/i })).toBeNull();
    cleanup();
    renderBar(false, true);
    expect(screen.getByRole("button", { name: /export/i })).toBeInstanceOf(Element);
  });

  it("shows no More menu to a member who may neither merge nor delete", () => {
    renderBar(false);
    expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
  });

  it("shows More when either item is allowed", () => {
    state.canDelete = true;
    renderBar(false);
    expect(screen.getByRole("button", { name: "More actions" })).toBeInstanceOf(Element);
    cleanup();
    state.canDelete = false;
    renderBar(true);
    expect(screen.getByRole("button", { name: "More actions" })).toBeInstanceOf(Element);
  });

  it("offers to bring back exactly the customers a delete took away", () => {
    state.canDelete = true;
    renderBar(false);
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(announceDeleted).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete 2" }));
    expect(announceDeleted).toHaveBeenCalledWith("Contact moved to Trash", [
      { kind: "contact", id: "c1" },
    ]);
  });
});
