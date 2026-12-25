/** On a settings page anything pressable looks pressable, so a ghost button holds only an icon. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const FOLDERS = ["components/settings", "app/(app)/settings"];

function screens(folder: string): string[] {
  return readdirSync(folder).flatMap((entry) => {
    const path = join(folder, entry);
    if (statSync(path).isDirectory()) return screens(path);
    return entry.endsWith(".tsx") && !entry.includes(".test.") ? [path] : [];
  });
}

/** Each `variant` that can be ghost, with the props written around it. */
function ghosts(source: string): string[] {
  return source
    .split(/(?=<[A-Z])/)
    .filter((tag) => /variant=(?:"ghost"|\{[^}]*"ghost")/.test(tag));
}

describe("buttons in settings", () => {
  const files = FOLDERS.flatMap((folder) => screens(join(SRC, folder)));

  it("reads the settings screens", () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it("gives a button with words an outline", () => {
    const wordsOnly = files.flatMap((file) =>
      ghosts(readFileSync(file, "utf8"))
        .filter((tag) => !/size="icon(?:-\w+)?"/.test(tag))
        .map((tag) => `${relative(SRC, file)}: ${tag.slice(0, 120)}`),
    );
    expect(wordsOnly).toEqual([]);
  });
});
