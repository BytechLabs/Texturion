import { describe, expect, it } from "vitest";

import { CANADA_WORDS } from "./canada";

const english = JSON.stringify(CANADA_WORDS.en);
const french = JSON.stringify(CANADA_WORDS["fr-CA"]);

describe("what /canada has to say", () => {
  it("calls each law by its name in the reader's language", () => {
    for (const name of ["CASL", "PIPEDA", "Law 25"]) expect(english).toContain(name);
    for (const name of ["LCAP", "LPRPDE", "Loi 25"]) expect(french).toContain(name);
    expect(french).not.toMatch(/CASL|PIPEDA/);
  });

  it("says where data is kept, which currency is charged and what US texting costs", () => {
    expect(english).toMatch(/In the United States/);
    expect(english).toMatch(/US dollars/);
    expect(english).toMatch(/costs US\$\d+ once/);
    expect(french).toMatch(/Aux États-Unis/);
    expect(french).toMatch(/dollars américains/);
  });

  it("never promises to follow the anti-spam law for them", () => {
    expect(`${english}${french}`).not.toMatch(/compliant|conforme/i);
  });
});
