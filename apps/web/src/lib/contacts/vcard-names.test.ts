import { vcardParameterProperty } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import { vcardPropertyName } from "./vcard-names";

const en = makeTranslate("en");
const fr = makeTranslate("fr-CA");

describe(vcardPropertyName, () => {
  it("says what a person calls it", () => {
    expect(vcardPropertyName("NOTE", en)).toBe("Note");
    expect(vcardPropertyName("CATEGORIES", en)).toBe("Category");
    expect(vcardPropertyName("BDAY", fr)).toBe("Anniversaire");
  });

  it("names what is written beside a value", () => {
    expect(vcardPropertyName(vcardParameterProperty("TEL", "TYPE"), en)).toBe("Phone number type");
    expect(vcardPropertyName(vcardParameterProperty("TEL", "X-ABLABEL"), en)).toBe(
      "Phone number (Heading)",
    );
    expect(vcardPropertyName(vcardParameterProperty("TEL", "PREF"), en)).toBe(
      "Phone number (PREF)",
    );
  });

  it("keeps a name nobody knows as the file has it", () => {
    expect(vcardPropertyName("X-STATUS", en)).toBe("X-STATUS");
    expect(vcardPropertyName("X-STATUS;TYPE", en)).toBe("X-STATUS;TYPE");
  });
});
