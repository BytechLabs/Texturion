#!/usr/bin/env node
/**
 * Whether a change can reach the Android app or its tests.
 *
 *   node scripts/ci/android-needed.mjs --since <sha>
 *
 * The Android job holds a machine for about half an hour, longer than all the other
 * checks of a pull request together, so a change to a server route or a public page
 * shouldn't ask for it. What the tests read outside the app stands in
 * apps/android/app/test-contract-inputs.txt, and a test there fails when one is missing.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { firstThatCounts } from "./ios-needed.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const INPUTS = "apps/android/app/test-contract-inputs.txt";

/** The app, what runs its job, and a release, since none ships unchecked. */
const ALWAYS = [
  "apps/android",
  ".release-please-manifest.json",
  ".github/workflows/checks.yml",
  "scripts/ci/android-needed.mjs",
  "scripts/ci/ios-needed.mjs",
];

/**
 * What the two tests that read the migrations look for in them: the function behind the
 * payment events (PaymentRealtimeTest) and the longest note (SettingsLogicTest).
 */
export const IN_MIGRATIONS = /broadcast_payment_change|note\s+is\s+null\s+or\s+char_length/;

/** `sql` is undefined when the file is gone, and then it counts. */
export const migrationCounts = (sql) => sql === undefined || IN_MIGRATIONS.test(sql);

export function pathsTheTestsRead(root = ROOT) {
  return readFileSync(join(root, INPUTS), "utf8")
    .split("\n")
    .map((line) => line.split("#")[0].trim())
    .filter(Boolean);
}

/** The first change the Android job can notice, or undefined when there is none. */
export const firstForAndroid = (changed, read, counts) => firstThatCounts(changed, read, counts, ALWAYS);

if (process.argv[1] === import.meta.filename) {
  const { values } = parseArgs({ options: { since: { type: "string" } } });
  if (!values.since) throw new Error("--since is required");
  const changed = execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", "-z", values.since, "HEAD"],
    { cwd: ROOT, encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
  const reason = firstForAndroid(changed, pathsTheTestsRead(), (path) => {
    const file = join(ROOT, path);
    return migrationCounts(existsSync(file) ? readFileSync(file, "utf8") : undefined);
  });
  console.log(reason ? `The Android job runs: ${reason} changed.` : "Nothing the Android app or its tests read has changed.");
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `run=${reason !== undefined}\n`);
  }
}
