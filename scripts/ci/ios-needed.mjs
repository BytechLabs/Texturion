#!/usr/bin/env node
/**
 * Whether a change can reach the iPhone app or its tests.
 *
 *   node scripts/ci/ios-needed.mjs --since <sha>
 *
 * The iPhone job holds a Mac for most of an hour, and only a few run at once, so
 * a change to a server route or a public page shouldn't wait for one. The tests
 * also read files of the website, the server and packages/shared. Those paths come
 * from the tests themselves, so a new one counts without a list to keep.
 *
 * Of the migrations, the tests read the ones that define a function they ask for by name.
 * Nearly every change to the server brings a migration, so only those count.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const ROOT = resolve(import.meta.dirname, "../..");
const TESTS = ["apps/ios/LoonextTests", "apps/ios/LoonextUITests"];
const REPO_PATH = /"((?:apps|docs|packages|scripts|supabase|tools)\/[\w./-]+)"/g;

/** The app, what runs its job, and a release, since none ships unchecked. */
const ALWAYS = [
  "apps/ios",
  ".release-please-manifest.json",
  ".github/workflows/checks.yml",
  ".github/scripts/install-tool.sh",
  ".github/scripts/ios-simulator.sh",
  "scripts/ci/ios-needed.mjs",
];

const MIGRATIONS = "supabase/migrations";
const ASKED_FUNCTION = /\b(?:latestMigration|migrations?)Defining\(\s*"(\w+)"/g;

const isAtOrUnder = (path, place) => path === place || path.startsWith(`${place}/`);

/** The files and folders outside the app that its tests name. */
export function pathsNamedIn(source) {
  return [...source.matchAll(REPO_PATH)]
    .map(([, path]) => path.replace(/\/$/, ""))
    .filter((path) => !isAtOrUnder(path, "apps/ios"));
}

/** The database functions whose migrations the tests look up. */
export function functionsNamedIn(source) {
  return [...source.matchAll(ASKED_FUNCTION)].map(([, name]) => name);
}

function testSources(root) {
  return TESTS.flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".swift"))
      .map((name) => readFileSync(join(root, dir, name), "utf8")),
  );
}

const sortedOnce = (names) => [...new Set(names)].toSorted((a, b) => a.localeCompare(b));

export function pathsTheTestsRead(root = ROOT) {
  return sortedOnce(testSources(root).flatMap(pathsNamedIn));
}

export function functionsTheTestsRead(root = ROOT) {
  return sortedOnce(testSources(root).flatMap(functionsNamedIn));
}

/**
 * Whether the tests notice this migration. `sql` is undefined when the file is gone, and
 * then it counts, as it does when no test says which function it wants.
 */
export function migrationCounts(sql, functions) {
  return sql === undefined || functions.length === 0 || functions.some((name) => sql.includes(name));
}

/** The first change the iPhone job can notice, or undefined when there is none. */
export function firstThatCounts(changed, read, counts = () => true, always = ALWAYS) {
  return changed.find((path) =>
    [...always, ...read].some((place) => isAtOrUnder(path, place) && (place !== MIGRATIONS || counts(path))),
  );
}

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
  const functions = functionsTheTestsRead();
  const reason = firstThatCounts(changed, pathsTheTestsRead(), (path) => {
    const file = join(ROOT, path);
    return migrationCounts(existsSync(file) ? readFileSync(file, "utf8") : undefined, functions);
  });
  console.log(reason ? `The iPhone job runs: ${reason} changed.` : "Nothing the iPhone app or its tests read has changed.");
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `run=${reason !== undefined}\n`);
  }
}
