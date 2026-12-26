import { describe, expect, it } from "vitest";

import { EN as WEB_EN, FR_CA as WEB_FR } from "../../../apps/web/src/i18n/catalog";
import { isPortDated, PORT_DATED_ADVICE } from "./porting";

const words = (table: typeof WEB_EN | typeof WEB_FR, key: string): string =>
  (table.settingsMore as Record<string, string>)[key.split(".")[1]];

describe("what a customer is told once their number has a date", () => {
  it("is said only while there is a date and the number hasn't moved", () => {
    expect(isPortDated("foc-date-confirmed")).toBe(true);
    expect(isPortDated("activation-in-progress")).toBe(true);
    for (const status of ["draft", "submitted", "in-process", "exception", "ported", "cancelled", ""]) {
      expect(isPortDated(status), status).toBe(false);
    }
  });

  it("starts with the one that can lose the number, in both languages", () => {
    const [first] = PORT_DATED_ADVICE;
    expect(words(WEB_EN, first)).toMatch(/keep your old service/i);
    expect(words(WEB_EN, first)).toMatch(/lose/i);
    expect(words(WEB_FR, first)).toMatch(/perdre/i);
  });
});
