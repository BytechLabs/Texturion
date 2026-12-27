/**
 * D20: the export mirrors the view, and the view is the URL, so the toolbar
 * reads the search, the tag and the custom field from it (and from a link or Back as well).
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ContactsPage from "./page";
import type * as ContactsTableModule from "@/components/contacts/contacts-table";

const url = { search: "" };

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(url.search),
}));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: "owner" }),
}));
vi.mock("@/components/contacts/contacts-actions", () => ({
  ContactsActions: ({
    query,
    tagId,
    field,
  }: {
    query: string;
    tagId?: string;
    field?: { key: string; value: string };
  }) => (
    <p>
      export:{query}|{tagId ?? "none"}|{field ? `${field.key}=${field.value}` : "none"}
    </p>
  ),
  NewContactAction: () => null,
}));
vi.mock("@/components/contacts/duplicate-contacts", () => ({
  DuplicateContacts: () => null,
}));
vi.mock("@/components/contacts/import-contacts-dialog", () => ({
  ImportContactsDialog: () => null,
}));
vi.mock("@/components/contacts/contacts-table", async (importOriginal) => ({
  ...(await importOriginal<typeof ContactsTableModule>()),
  ContactsTable: () => null,
}));


describe("/contacts export toolbar", () => {
  it("exports the search, tag and custom field the URL names", () => {
    url.search = "q=smith&tag=t-1&field=system&value=Oil&new=6135550101";
    expect(renderToStaticMarkup(<ContactsPage />)).toContain("export:smith|t-1|system=Oil");
  });

  it("exports everything when the URL names nothing", () => {
    url.search = "";
    expect(renderToStaticMarkup(<ContactsPage />)).toContain("export:|none|none");
  });
});
