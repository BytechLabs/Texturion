/**
 * Every page of the signed-in app sits in PageFrame, so its title and main
 * action stay put from one page to the next. The exceptions are named here.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");

const OWN_WIDTH = [
  // One record or one decision, at reading width.
  "components/calls/call-detail.tsx",
  "components/ownership/ownership-view.tsx",
  "components/tasks/task-route-panel.tsx",
  // A week of columns needs all the room there is.
  "components/tasks/dispatch-planner.tsx",
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return walk(full);
    return entry.endsWith(".tsx") && !entry.includes(".test.") ? [full] : [];
  });
}

describe("page frames", () => {
  it("no page sets a width and side padding of its own", () => {
    const own = [...walk(join(SRC, "app", "(app)")), ...walk(join(SRC, "components"))]
      .map((file) => ({ file: relative(SRC, file).replaceAll("\\", "/"), source: readFileSync(file, "utf8") }))
      .filter(({ file }) => !/^components\/(marketing|public|onboarding)\//.test(file))
      .filter(({ source }) => /"mx-auto (flex )?w-full max-w-\S+[^"]* px-4 py-/.test(source))
      .map(({ file }) => file)
      .filter((file) => file !== "components/ui/page-frame.tsx");
    expect(own.toSorted()).toEqual(OWN_WIDTH.toSorted());
  });
});
