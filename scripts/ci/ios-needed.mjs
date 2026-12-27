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
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TESTS = ["apps/ios/LoonextTests", "apps/ios/LoonextUITests"];
const REPO_PATH = /"((?:apps|docs|packages|scripts|supabase|tools)\/[\w./-]+)"/g;

/** The app, what runs its job, and a release, since none ships unchecked. */
const ALWAYS = [
  "apps/ios",
  ".release-please-manifest.json",
  ".github/workflows/checks.yml",
  ".github/scripts",
  "scripts/ci/ios-needed.mjs",
];

const isAtOrUnder = (path, place) => path === place || path.startsWith(`${place}/`);

/** The files and folders outside the app that its tests name. */
export function pathsNamedIn(source) {
  return [...source.matchAll(REPO_PATH)]
    .map(([, path]) => path.replace(/\/$/, ""))
    .filter((path) => !isAtOrUnder(path, "apps/ios"));
}

export function pathsTheTestsRead(root = ROOT) {
  const sources = TESTS.flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".swift"))
      .map((name) => readFileSync(join(root, dir, name), "utf8")),
  );
  return [...new Set(sources.flatMap(pathsNamedIn))].toSorted();
}

/** The first change the iPhone job can notice, or undefined when there is none. */
export function firstThatCounts(changed, read) {
  return changed.find((path) => [...ALWAYS, ...read].some((place) => isAtOrUnder(path, place)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { since: { type: "string" } } });
  if (!values.since) throw new Error("--since is required");
  const changed = execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", "-z", values.since, "HEAD"],
    { cwd: ROOT, encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
  const reason = firstThatCounts(changed, pathsTheTestsRead());
  console.log(reason ? `The iPhone job runs: ${reason} changed.` : "Nothing the iPhone app or its tests read has changed.");
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `run=${reason !== undefined}\n`);
  }
}
