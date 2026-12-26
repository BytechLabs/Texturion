import { describe, expect, it } from "vitest";

import { sameOriginPath } from "./same-origin-path";

const ORIGIN = "https://app.loonext.test";

describe(sameOriginPath, () => {
  it.each([
    ["/inbox/abc?tab=notes#n-2", "/inbox/abc?tab=notes#n-2"],
    ["/settings/../inbox/./abc", "/inbox/abc"],
    ["/contacts?q=a//b", "/contacts?q=a//b"],
    ["/inbox?from=https%3A%2F%2Felsewhere.test", "/inbox?from=https%3A%2F%2Felsewhere.test"],
  ])("returns %s as the path the browser will open", (value, expected) => {
    expect(sameOriginPath(value, ORIGIN)).toBe(expected);
  });

  it.each([
    "/.//elsewhere。test",
    "/.//elsewhere.test",
    "/..//elsewhere.test",
    "/inbox/..//elsewhere.test",
    "/%2e//elsewhere.test",
    "/%2E%2e//elsewhere.test",
    "/inbox/%2e%2e//elsewhere.test",
    "/%2f/elsewhere.test",
    "/%2F%2Felsewhere.test",
    "/%5celsewhere.test",
    "/./%2felsewhere.test",
    "//elsewhere.test",
    String.raw`/\elsewhere.test`,
    String.raw`/.\/elsewhere.test`,
    "/\t/elsewhere.test",
    "/\n/elsewhere.test",
    " //elsewhere.test",
    "https://elsewhere.test/",
    "mailto:someone@example.com",
    "inbox",
    "",
  ])("refuses %j", (value) => {
    expect(sameOriginPath(value, ORIGIN)).toBeNull();
  });

  it("refuses anything that is not a string", () => {
    expect(sameOriginPath(undefined, ORIGIN)).toBeNull();
    expect(sameOriginPath({ path: "/inbox" }, ORIGIN)).toBeNull();
  });
});
