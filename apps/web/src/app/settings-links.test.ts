// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(import.meta.dirname, "../../../..");
const SETTINGS = join(import.meta.dirname, "(app)/settings");
const SOURCES = ["apps/web/src", "apps/api/src", "packages/shared/src"];
/** A settings page's address at the start of a link, or right after a site's own address. */
const LINK = /["'`}]\/settings\/([a-z][a-z-]*)["'`?#]/g;

function sourceFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /(?<!\.test)\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
}

describe("links to a settings page", () => {
  it("all lead to a page that exists", () => {
    const links = SOURCES.flatMap((source) => sourceFiles(join(REPO_ROOT, source))).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(LINK)].map((match) => match[1]),
    );
    const missing = links.filter((slug) => !existsSync(join(SETTINGS, slug, "page.tsx")));
    expect(links.length).toBeGreaterThan(20);
    expect(missing).toEqual([]);
  });
});
