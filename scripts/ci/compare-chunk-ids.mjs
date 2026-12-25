#!/usr/bin/env node
/**
 * Fails when scripts/ci/chunk-ids.mjs and `posthog-cli sourcemap inject` no
 * longer write the same thing, ids aside. checks.yml runs it on the API Worker.
 *
 *   node scripts/ci/compare-chunk-ids.mjs --ours <symbols folder> --theirs <folder posthog-cli injected>
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";

import { mappedPositions } from "./chunk-ids.mjs";

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

/** The map a script names: Turbopack gives identical chunks one map between them. */
function mapOf(folder, file) {
  const named = /\/\/# sourceMappingURL=(\S+)/.exec(readFileSync(join(folder, file), "utf8"))?.[1];
  return JSON.parse(readFileSync(named ? join(folder, dirname(file), named) : join(folder, `${file}.map`), "utf8"));
}

/** A number for each source text, so a position does not repeat its whole file. */
const contents = new Map();

/** Two entries for one column come in no fixed order from posthog-cli, and one it repeats says nothing more. */
function positions(map) {
  const lines = mappedPositions(map).map((position) => {
    if (!contents.has(position.content)) contents.set(position.content, contents.size);
    return JSON.stringify({ ...position, content: contents.get(position.content) });
  });
  return [...new Set(lines)].toSorted((a, b) => (a < b ? -1 : Number(a > b)));
}

function comparable(code) {
  return code.replaceAll(UUID, "id").replace(/\/\/# sourceMappingURL=\S+\n(?=\s*\/\/# chunkId=id\s*$)/, "");
}

const { values } = parseArgs({ options: { ours: { type: "string" }, theirs: { type: "string" } } });
const scripts = readdirSync(values.ours, { recursive: true }).filter((file) => /\.[cm]?js$/.test(file));
const problems = [];
for (const file of scripts) {
  const read = (folder, name) => readFileSync(join(folder, name), "utf8");
  if (comparable(read(values.ours, file)) !== comparable(read(values.theirs, file))) {
    problems.push(`${file}: the injected code differs`);
  }
  const [ours, theirs] = [values.ours, values.theirs].map((folder) => mapOf(folder, file));
  if (typeof theirs.chunk_id !== "string") problems.push(`${file}.map: posthog-cli wrote no chunk_id`);
  if (!isDeepStrictEqual(positions(ours), positions(theirs))) {
    problems.push(`${file}.map: the mapped positions differ`);
  }
}
if (scripts.length === 0) problems.push(`no script in ${values.ours}`);
if (problems.length > 0) {
  for (const problem of problems) console.error(`  x ${problem}`);
  console.error("compare-chunk-ids: chunk-ids.mjs no longer matches what posthog-cli injects.");
  process.exit(1);
}
console.log(`compare-chunk-ids: ${scripts.length} script(s) match posthog-cli's own injection.`);
