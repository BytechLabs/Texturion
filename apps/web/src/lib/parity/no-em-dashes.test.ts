/** Nothing in the words the apps show, or in a push, uses an em dash. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const REPO = join(process.cwd(), "..", "..");
const CATALOGUES = [
  "apps/web/src/i18n/sections",
  "apps/android/app/src/main/kotlin/com/loonext/android/core/i18n",
  "apps/ios/Loonext/Core/I18n",
];
const PUSH_COPY = "apps/api/src/notifications/thread-copy.ts";
/** Block comments and whole-line comments. The dash is fine in those. */
const COMMENTS = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;
/** The public website has its own review. */
const WEBSITE = /marketing/i;

function dashes(name: string): string[] {
  return readFileSync(join(REPO, name), "utf8")
    .replaceAll(COMMENTS, (comment) => comment.replaceAll(/[^\n]/g, ""))
    .split("\n")
    .flatMap((line, index) => (line.includes("—") ? [`${name}:${index + 1} ${line.trim()}`] : []));
}

describe("em dashes", () => {
  it.each(CATALOGUES)("%s has none", (folder) => {
    const files = readdirSync(join(REPO, folder)).filter(
      (file) => /\.(?:ts|kt|swift)$/.test(file) && !file.includes(".test.") && !WEBSITE.test(file),
    );
    expect(files.length).toBeGreaterThan(0);
    expect(files.flatMap((file) => dashes(`${folder}/${file}`))).toEqual([]);
  });

  it("the push notifications have none", () => {
    expect(dashes(PUSH_COPY)).toEqual([]);
  });
});
