#!/usr/bin/env node
/**
 * Whether this commit carries a release that hasn't been cut yet.
 *
 *   node scripts/ci/release-waiting.mjs
 *
 * Merging the release pull request only raises the versions in
 * .release-please-manifest.json. The tags follow once a run on main is green, and
 * release-please cuts from main as it is at that moment, whichever run asks. So a run
 * that finds a release waiting checks everything, the iPhone app too, and a run of an
 * older commit, which knows nothing of the release, never cuts it.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const readJson = (name) => JSON.parse(readFileSync(join(ROOT, name), "utf8"));

/** The tags the versions of this commit get, such as api-v1.2.0. */
export function tagsOf(manifest, config) {
  return Object.entries(manifest).map(([path, version]) => {
    const component = config.packages[path]?.component;
    if (!component) throw new Error(`${path} has a version and no component.`);
    return `${component}-v${version}`;
  });
}

/** The tags that aren't there yet. */
export function waiting(tags, existing) {
  return tags.filter((tag) => !existing.has(tag));
}

if (process.argv[1] === import.meta.filename) {
  const listed = execFileSync("git", ["ls-remote", "--tags", "--refs", "origin"], { cwd: ROOT, encoding: "utf8" });
  const existing = new Set([...listed.matchAll(/refs\/tags\/(\S+)/g)].map(([, tag]) => tag));
  if (existing.size === 0) throw new Error("No tags came back.");
  const missing = waiting(tagsOf(readJson(".release-please-manifest.json"), readJson("release-please-config.json")), existing);
  console.log(missing.length > 0 ? `A release waits: ${missing.join(", ")}.` : "No release waits.");
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `waiting=${missing.length > 0}\n`);
  }
}
