/**
 * @vitest-environment happy-dom
 *
 * The files people really have: Excel's semicolons and Windows letters, and an Android
 * phone's vCard. `vectors/contact-files.json` is run by the server and the phones too,
 * because the server refuses columns or properties it doesn't see itself.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { contactFileText } from "@loonext/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import { readVCardProperties } from "@/lib/contacts/vcard-properties";
import type * as CsvImport from "@/lib/contacts/csv-import";

import cases from "../../../../../packages/shared/vectors/contact-files.json";
import { ImportContactsDialog } from "./import-contacts-dialog";

const { columns } = vi.hoisted(() => ({ columns: vi.fn() }));

vi.mock("@/lib/api/contacts", () => ({
  useImportContacts: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/api/contacts-vcard", () => ({
  useImportVCard: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/contacts/csv-import", async (importOriginal) => {
  const original = await importOriginal<typeof CsvImport>();
  return {
    ...original,
    importColumns: (...args: Parameters<typeof original.importColumns>) => {
      columns(...args);
      return original.importColumns(...args);
    },
  };
});

const en = makeTranslate("en");
const bytes = (file: string) => Uint8Array.from(atob(file), (char) => char.charCodeAt(0));

afterEach(() => {
  cleanup();
  columns.mockReset();
});

function choose(name: string, file: string) {
  render(<ImportContactsDialog open onOpenChange={() => {}} />);
  fireEvent.change(screen.getByLabelText(en("contacts.importChooseFile")), {
    target: { files: [new File([bytes(file)], name)] },
  });
}

describe("a file somebody chooses", () => {
  it.each(cases.csv)("$name", async ({ file, rows }) => {
    choose("customers.csv", file);
    await waitFor(() => expect(columns).toHaveBeenCalled());
    const [[headings, data]] = columns.mock.calls;
    expect([headings, ...data.map((row: { cells: string[] }) => row.cells)]).toEqual(rows);
  });

  it.each(cases.cards)("$name", ({ file, shown, properties }) => {
    const read = readVCardProperties(contactFileText(bytes(file)));
    expect(read.names).toEqual(shown);
    expect(read.properties.map(({ property }) => property).toSorted()).toEqual(properties);
  });
});
