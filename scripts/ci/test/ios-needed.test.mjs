import assert from "node:assert/strict";
import { test } from "node:test";

import { firstThatCounts, pathsNamedIn, pathsTheTestsRead } from "../ios-needed.mjs";

const read = pathsTheTestsRead();

test("a path in a test counts, and a sentence about one doesn't", () => {
  const source = `
    let file = try repoPath("packages/shared/src/porting.ts")
    let folder = root.appendingPathComponent("supabase/migrations/")
    let own = try repoPath("apps/ios/Loonext/Features/Contacts")
    XCTFail("packages/shared is not reachable from here")
  `;
  assert.deepEqual(pathsNamedIn(source), ["packages/shared/src/porting.ts", "supabase/migrations"]);
});

test("the tests' own files are found", () => {
  for (const path of ["packages/shared/vectors", "apps/web/src/i18n/sections/domain.ts", "supabase/migrations"]) {
    assert.ok(read.includes(path), path);
  }
});

test("the app and what its tests read need a Mac", () => {
  for (const path of [
    "apps/ios/Loonext/Info.plist",
    "packages/shared/vectors/a-new-one.json",
    "supabase/migrations/20270101000000_new.sql",
    ".github/workflows/checks.yml",
    ".release-please-manifest.json",
  ]) {
    assert.equal(firstThatCounts(["README.md", path], read), path);
  }
});

test("a server route, a page of the website or an Android screen doesn't", () => {
  const changed = [
    "apps/api/src/routes/planner.ts",
    "apps/web/src/components/marketing/page-words.tsx",
    "apps/android/app/src/main/kotlin/com/loonext/android/MainActivity.kt",
    "docs/DECISIONS.md",
    "apps/ios-notes.md",
  ];
  assert.equal(firstThatCounts(changed, read), undefined);
});
