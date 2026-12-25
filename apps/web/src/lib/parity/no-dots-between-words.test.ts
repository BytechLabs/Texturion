/** Nothing a person reads in the apps, a push or an email joins words with a dot. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const REPO = join(process.cwd(), "..", "..");
const SOURCES = [
  "apps/web/src",
  "apps/api/src",
  "apps/android/app/src/main/kotlin",
  "apps/ios/Loonext",
  "packages/shared/src",
];
/** The public website has its own type and its own review. */
const WEBSITE = "marketing";
const COMMENT = /^\s*(?:\/\/|\/?\*|\{\/\*)/;
/** A browser tab's title, which ends in our name on every page. */
const TAB_TITLE = /· Loonext/;
/** Xcode and Android Studio previews, which only we see. */
const PREVIEW = /^\s*[#@]Preview/;

function files(folder: string): string[] {
  return readdirSync(folder).flatMap((entry) => {
    const path = join(folder, entry);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(?:tsx?|kt|swift)$/.test(entry) && !entry.includes(".test.") ? [path] : [];
  });
}

describe("dots between words", () => {
  it.each(SOURCES)("%s has none", (source) => {
    const found = files(join(REPO, source))
      .map((path) => ({ path, name: relative(REPO, path).replaceAll("\\", "/") }))
      .filter(({ name }) => !name.includes(WEBSITE))
      .flatMap(({ path, name }) =>
        readFileSync(path, "utf8")
          .split("\n")
          .map((line, index) => ({ line, at: `${name}:${index + 1}` }))
          .filter(({ line }) => line.includes("·"))
          .filter(({ line }) => ![COMMENT, TAB_TITLE, PREVIEW].some((rule) => rule.test(line)))
          .map(({ line, at }) => `${at} ${line.trim()}`),
      );
    expect(found).toEqual([]);
  });
});
