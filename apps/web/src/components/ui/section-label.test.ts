/**
 * #733 and D207: one small heading, drawn one way, and no words set in capitals.
 *
 * Ten class strings drew the same label before this (11px or 12px or `text-xs`,
 * `tracking-wide` or 0.06em or 0.08em, three colours), most of them in capitals.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { SECTION_LABEL_CLASS } from "./section-label";

const SRC = join(import.meta.dirname, "..", "..");

/** Marketing has its own type scale (`fr-*`). */
const OUT_OF_SCOPE = ["components/marketing/", "app/(marketing)/"];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.tsx?$/.test(entry) && !entry.includes(".test.") ? [full] : [];
  });
}

describe("#733 section labels come from SECTION_LABEL_CLASS", () => {
  const files = walk(SRC)
    .map((file) => ({ file, rel: relative(SRC, file).replaceAll("\\", "/") }))
    .filter(({ rel }) => !OUT_OF_SCOPE.some((prefix) => rel.startsWith(prefix)))
    .filter(({ rel }) => rel !== "components/ui/section-label.tsx");

  it("sets no words in capitals", () => {
    const offenders = files.filter(({ file }) =>
      // `first-letter:uppercase` only starts a sentence.
      /(?<!first-letter:)\buppercase\b[^"\n]*"|textTransform: "uppercase"/.test(readFileSync(file, "utf8")),
    );
    expect(offenders.map(({ rel }) => rel)).toEqual([]);
  });

  it("is used across the app, so an empty scan cannot pass", () => {
    const users = files.filter(({ file }) => readFileSync(file, "utf8").includes("SECTION_LABEL_CLASS"));
    expect(users.length).toBeGreaterThanOrEqual(15);
  });

  it("reads 12px, semibold, in the AA-safe muted ink", () => {
    expect(SECTION_LABEL_CLASS).toBe("text-xs font-semibold text-app-muted");
  });
});
