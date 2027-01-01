import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { dynamic as statusFr } from "@/app/(marketing-fr)/fr/etat-du-service/page";
import { dynamic as statusEn } from "@/app/(marketing)/status/page";

const APP = fileURLToPath(new URL("app", import.meta.url));

/** Every file under src/app that can set a route's options. */
function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    return /^(?:page|layout|route)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/**
 * open-next.config.ts serves finished pages from read-only files, so a page on
 * a timer would stop changing after a release, without an error anywhere.
 */
describe("pages served from the build's files", () => {
  it("no route asks to be rebuilt on a timer", () => {
    const files = routeFiles(APP);
    expect(files.length).toBeGreaterThan(50);
    const timed = files.filter((file) =>
      /export const revalidate\s*=\s*(?!false\b)/.test(readFileSync(file, "utf8")),
    );
    expect(timed).toEqual([]);
  });

  it("the status pages read the live line on every visit", () => {
    expect(statusEn).toBe("force-dynamic");
    expect(statusFr).toBe("force-dynamic");
  });
});
