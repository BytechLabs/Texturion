import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { firstForAndroid, IN_MIGRATIONS, migrationCounts, pathsTheTestsRead } from "../android-needed.mjs";

const ROOT = resolve(import.meta.dirname, "../../..");
const read = pathsTheTestsRead();

test("the app, a release and what its tests read need the Android job", () => {
  for (const path of [
    "apps/android/app/src/main/kotlin/com/loonext/android/MainActivity.kt",
    "apps/android/gradle/libs.versions.toml",
    "packages/shared/vectors/a-new-one.json",
    "packages/shared/src/porting.ts",
    "apps/api/src/routes/core/events.ts",
    ".github/workflows/checks.yml",
    ".release-please-manifest.json",
  ]) {
    assert.equal(firstForAndroid(["README.md", path], read), path);
  }
});

test("another server route, a public page or an iPhone screen doesn't", () => {
  const changed = [
    "apps/api/src/routes/planner.ts",
    "apps/web/src/components/marketing/page-words.tsx",
    "apps/ios/Loonext/Features/Contacts/ContactsScreen.swift",
    "docs/DECISIONS.md",
    ".github/scripts/android-ship.sh",
  ];
  assert.equal(firstForAndroid(changed, read), undefined);
});

test("of the migrations, only one the tests look into does", () => {
  assert.equal(migrationCounts("create or replace function public.broadcast_payment_change()"), true);
  assert.equal(migrationCounts("check (joining_note is null or char_length(joining_note) <= 500)"), true);
  assert.equal(migrationCounts("alter role api_server set transaction_timeout = '15s';"), false);
  assert.equal(migrationCounts(undefined), true, "a migration that is gone");
  const path = "supabase/migrations/20270101000000_new.sql";
  assert.equal(firstForAndroid([path], read, () => false), undefined);
});

test("only the two known tests read the migrations", () => {
  const dir = join(ROOT, "apps/android/app/src/test/kotlin");
  const readers = readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".kt") && !name.endsWith("TestContractInputsTest.kt"))
    .filter((name) => readFileSync(join(dir, name), "utf8").includes('"supabase/migrations"'))
    .map((name) => name.split("/").at(-1));
  assert.deepEqual(
    readers.toSorted((a, b) => a.localeCompare(b)),
    ["PaymentRealtimeTest.kt", "SettingsLogicTest.kt"],
    `A new one looks for something else: add it to IN_MIGRATIONS (${IN_MIGRATIONS}).`,
  );
});
