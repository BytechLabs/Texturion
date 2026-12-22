import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { sourceEntries, stripComments } from "@/test/source-tree";

const SRC = join(import.meta.dirname, "..", "..");
const PLAIN_CHECKBOX = /type=(?:"checkbox"|\{\s*["'`]checkbox["'`]\s*\})/;

const files = sourceEntries(SRC, [".tsx"])
  .map(([file, text]) => ({
    path: relative(SRC, file).split(sep).join("/"),
    text: stripComments(text),
  }))
  .filter(({ path }) => !path.endsWith(".test.tsx"));

describe("one checkbox", () => {
  it("recognises a plain browser checkbox", () => {
    expect(PLAIN_CHECKBOX.test(`<input type="checkbox" />`)).toBe(true);
    expect(PLAIN_CHECKBOX.test(`<input type={"checkbox"} />`)).toBe(true);
    expect(PLAIN_CHECKBOX.test("<Checkbox checked />")).toBe(false);
  });

  it("no screen draws a plain browser checkbox", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(
      files.filter(({ text }) => PLAIN_CHECKBOX.test(text)).map(({ path }) => path),
      "use <Checkbox> from components/ui/checkbox.tsx",
    ).toEqual([]);
  });
});
