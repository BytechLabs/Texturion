import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { TEXT_CODE_SIZE, textCode, textCodeLink } from "./text-code";

/** Each one was read back by two other readers (ZXing, and Python's qrcode draws the same). */
const VECTORS = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "vectors", "text-code.json"), "utf8"),
) as { number: string; rows: string[] }[];

describe("a code people scan to text a number (D367)", () => {
  it.each(VECTORS)("draws $number as the phones do", ({ number, rows }) => {
    expect(textCode(number)?.map((row) => row.map((isDark) => (isDark ? "1" : "0")).join(""))).toEqual(rows);
    expect(rows).toHaveLength(TEXT_CODE_SIZE);
  });

  it("opens a text, not a call", () => {
    expect(textCodeLink("+14155550100")).toBe("sms:+14155550100");
  });

  it("draws nothing for what isn't a number we give out", () => {
    for (const number of ["", "4155550100", "+441632960961", "+1415555010", "+1 415 555 0100"]) {
      expect(textCode(number)).toBeNull();
    }
  });
});
