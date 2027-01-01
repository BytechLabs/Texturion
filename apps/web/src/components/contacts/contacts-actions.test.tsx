/**
 * @vitest-environment happy-dom
 *
 * #459: closing the dialer's "Add contact" form drops `?new=` from the URL
 * without a router navigation, and keeps the rest of the list's params.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContactsActions, NewContactAction } from "./contacts-actions";

afterEach(cleanup);

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const exportContacts = vi.hoisted(() => vi.fn());
const viewer = vi.hoisted(() => ({ role: "member" }));

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => viewer }));
vi.mock("@/lib/api/contacts-export-hook", () => ({
  useExportContacts: () => ({ mutate: exportContacts, isPending: false }),
}));
vi.mock("./new-contact-dialog", () => ({
  NewContactDialog: ({
    open,
    onOpenChange,
    prefillPhone,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    prefillPhone: string;
  }) =>
    open ? (
      <button type="button" onClick={() => onOpenChange(false)}>
        Close {prefillPhone}
      </button>
    ) : null,
}));


describe(NewContactAction, () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/contacts?q=smith&new=6135550101");
  });

  it("drops only the dialer's param when its form closes", () => {
    const replace = vi.spyOn(window.history, "replaceState");
    render(<NewContactAction />);
    fireEvent.click(screen.getByRole("button", { name: "Close 6135550101" }));
    expect(replace).toHaveBeenCalledWith(null, "", "/contacts?q=smith");
    expect(window.location.search).toBe("?q=smith");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("isn't there for somebody who can only look, whatever the address says", () => {
    viewer.role = "read_only";
    render(<NewContactAction />);
    expect(screen.queryByRole("button")).toBeNull();
    viewer.role = "member";
  });
});

describe(ContactsActions, () => {
  const onSelect = vi.fn();
  const onImport = vi.fn();

  function openMenu(props: Partial<React.ComponentProps<typeof ContactsActions>>) {
    render(<ContactsActions canPick canExport={false} query="" {...props} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    return screen.getAllByRole("menuitem").map((item) => item.textContent);
  }

  it("has everything an owner can do to the whole list, in one menu", () => {
    expect(openMenu({ onSelect, onImport, canExport: true })).toEqual([
      "Select",
      "Import contacts",
      "Export",
      "Blocked numbers",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Import contacts" }));
    expect(onImport).toHaveBeenCalledOnce();
  });

  it("exports the list as it is narrowed", () => {
    const narrowed = { query: "smith", tagId: "t-1", field: { key: "system", value: "Oil" } };
    openMenu({ onSelect, canExport: true, ...narrowed });
    fireEvent.click(screen.getByRole("menuitem", { name: "Export" }));
    expect(exportContacts).toHaveBeenCalledWith(
      { q: "smith", tagId: "t-1", field: { key: "system", value: "Oil" } },
      expect.anything(),
    );
  });

  it("is just the one button for somebody who can only select", () => {
    onSelect.mockReset();
    render(<ContactsActions canPick canExport={false} query="" onSelect={onSelect} />);
    expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("has nothing to select when there is nobody", () => {
    openMenu({ onSelect, onImport, canPick: false });
    expect(screen.getByRole("menuitem", { name: "Select" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
  });

  it("is not there for somebody who can do none of it", () => {
    const { container } = render(<ContactsActions canPick canExport={false} query="" />);
    expect(container.childElementCount).toBe(0);
  });
});
