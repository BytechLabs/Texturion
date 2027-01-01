import { describe, expect, it } from "vitest";
import { firstOf, mendJson, parseWhole, wholeText } from "./whole-text";

const HALF = "😀".slice(0, 1);

describe(firstOf, () => {
  it("leaves out an emoji that would be cut in two", () => {
    expect(firstOf("abc😀", 4)).toBe("abc");
    expect(firstOf("abc😀", 5)).toBe("abc😀");
  });

  it("cuts anything else where it is asked to", () => {
    expect(firstOf("Leaky tap", 5)).toBe("Leaky");
    expect(firstOf("Tap", 5)).toBe("Tap");
  });
});

describe(wholeText, () => {
  it("drops half an emoji and a zero character, and nothing else", () => {
    expect(wholeText(`a${HALF}b\0c`)).toBe("abc");
    expect(wholeText("Zoé 👩🏽‍🔧\n1 < 2")).toBe("Zoé 👩🏽‍🔧\n1 < 2");
  });
});

describe(parseWhole, () => {
  it("mends every text in the answer, however deep", () => {
    expect(parseWhole(JSON.stringify({ a: [{ b: `x${HALF}` }], n: 1, no: null, z: "\0" }))).toEqual({
      a: [{ b: "x" }],
      n: 1,
      no: null,
      z: "",
    });
  });

  it("keeps an emoji written as an escape, and a backslash somebody typed", () => {
    expect(parseWhole(String.raw`{"a":"\ud83d\ude00"}`)).toEqual({ a: "😀" });
    expect(parseWhole(JSON.stringify({ a: String.raw`\u0000` }))).toEqual({ a: String.raw`\u0000` });
  });

  it("refuses what isn't JSON", () => {
    expect(() => parseWhole("{")).toThrow(SyntaxError);
  });
});

describe(mendJson, () => {
  it("gives the same JSON back when there is nothing to mend", () => {
    expect(mendJson('{ "a": "😀" }')).toBe('{ "a": "😀" }');
    expect(mendJson(JSON.stringify([`x${HALF}`]))).toBe('["x"]');
  });
});
