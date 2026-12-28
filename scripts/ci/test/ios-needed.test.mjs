import assert from "node:assert/strict";
import { test } from "node:test";

import {
  firstThatCounts,
  functionsNamedIn,
  functionsTheTestsRead,
  migrationCounts,
  pathsNamedIn,
  pathsTheTestsRead,
} from "../ios-needed.mjs";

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
    ".github/workflows/iphone.yml",
    ".github/scripts/ios-simulator.sh",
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
    ".github/scripts/android-ship.sh",
  ];
  assert.equal(firstThatCounts(changed, read), undefined);
});

test("the functions a test looks up are found", () => {
  const source = `
    let sql = try migrationDefining("broadcast_payment_change")
    let live = try latestMigrationDefining(
      "another_one")
    private func migrationsDefining(_ function: String) -> [String] {
  `;
  assert.deepEqual(functionsNamedIn(source), ["broadcast_payment_change", "another_one"]);
  assert.ok(functionsTheTestsRead().includes("broadcast_payment_change"));
});

test("of the migrations, only one that names such a function needs a Mac", () => {
  const functions = functionsTheTestsRead();
  const defines = "create or replace function public.broadcast_payment_change() returns trigger";
  assert.equal(migrationCounts(defines, functions), true);
  assert.equal(migrationCounts("alter role api_server set transaction_timeout = '15s';", functions), false);
  assert.equal(migrationCounts(undefined, functions), true, "a migration that is gone");
  assert.equal(migrationCounts("select 1;", []), true, "no test says which it wants");

  const path = "supabase/migrations/20270101000000_new.sql";
  assert.equal(firstThatCounts([path], read, () => false), undefined);
  assert.equal(firstThatCounts([path], read, () => true), path);
});
