import { describe, expect, it } from "vitest";

import { contactImportConsentRefusedReason } from "@loonext/shared";

import { makeTranslate } from "@/i18n/translate";
import type { ImportResult } from "@/lib/api/types";

import {
  importHeadline,
  importReason,
  stayingOptedOut,
} from "./import-summary";

function result(over: Partial<ImportResult>): ImportResult {
  return { imported: 0, updated: 0, skipped: 0, errors: [], ...over };
}

const en = makeTranslate("en");
const fr = makeTranslate("fr-CA");

describe(importHeadline, () => {
  it("says who was added and who was updated, and leaves out what didn't happen", () => {
    expect(importHeadline(result({ imported: 41, updated: 3, skipped: 2 }), en)).toBe(
      "41 added, 3 updated",
    );
    expect(importHeadline(result({ imported: 1 }), en)).toBe("1 added");
    expect(importHeadline(result({ updated: 2 }), en)).toBe("2 updated");
    expect(importHeadline(result({ skipped: 2 }), en)).toBe("Nobody was added");
  });

  it("speaks the reader's language", () => {
    expect(importHeadline(result({ imported: 41, updated: 3 }), fr)).toBe("41 ajoutés, 3 mis à jour");
  });
});

describe(importReason, () => {
  it("puts the reasons we know in the reader's words", () => {
    expect(importReason("invalid phone: 415555", en)).toBe("415555 isn't a US or Canada number");
    expect(importReason("invalid phone: (empty)", en)).toBe("No phone number");
    expect(importReason("no phone number", en)).toBe("No phone number");
    expect(importReason("duplicate phone in file: +14155550101", en)).toBe(
      "Same number as another one in the file",
    );
  });

  it("shows any other reason as it came", () => {
    expect(importReason("A tag exceeds 80 characters.", en)).toBe("A tag exceeds 80 characters.");
  });
});

describe(stayingOptedOut, () => {
  const row = (line: number) => ({
    row: line,
    reason: contactImportConsentRefusedReason("+14163014444"),
  });

  it("CR-1: has every person, not a first few", () => {
    const rows = Array.from({ length: 60 }, (_, index) => row(index + 2));
    expect(stayingOptedOut(result({ consent_refused: 60, consent_refusals: rows }))).toEqual({
      count: 60,
      rows,
    });
  });

  it("CR-2: survives an API that predates the fields", () => {
    expect(stayingOptedOut(result({ imported: 4 }))).toEqual({ count: 0, rows: [] });
  });

  it("CR-3: takes the larger one when the count and the rows disagree", () => {
    expect(
      stayingOptedOut(result({ consent_refused: 40, consent_refusals: [row(2)] })).count,
    ).toBe(40);
    expect(
      stayingOptedOut(result({ consent_refused: 0, consent_refusals: [row(2)] })).count,
    ).toBe(1);
  });
});
