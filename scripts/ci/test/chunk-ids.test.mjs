import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { mappedPositions, shiftMap, snippet, stampChunks } from "../chunk-ids.mjs";

const folder = mkdtempSync(join(tmpdir(), "chunk-ids-"));
after(() => rmSync(folder, { recursive: true, force: true }));

const map = (mappings) => ({ version: 3, sources: ["a.ts"], sourcesContent: ["a()"], names: [], mappings });

function build(name, files) {
  const dir = join(folder, name, "built");
  mkdirSync(join(dir, "chunks"), { recursive: true });
  for (const [path, content] of Object.entries(files)) {
    writeFileSync(join(dir, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  return { dir, symbols: join(folder, name, "symbols") };
}

test("a built script gets its chunk id and its map moves out of the deployed folder", () => {
  const { dir, symbols } = build("one", {
    "chunks/a.js": "a();\n//# sourceMappingURL=a.js.map",
    "chunks/a.js.map": map("AAAA"),
    "chunks/plain.js": "plain();",
    "chunks/s.css": "a{}\n/*# sourceMappingURL=s.css.map */",
    "chunks/s.css.map": map("AAAA"),
  });
  assert.equal(stampChunks({ dir, symbols, release: "sha" }), 1);

  const code = readFileSync(join(dir, "chunks/a.js"), "utf8");
  const [, id] = /\n\/\/# chunkId=([0-9a-f-]{36})$/.exec(code);
  assert.equal(code, `${snippet(id)}a();\n//# chunkId=${id}`);
  assert.deepEqual(readdirSync(join(dir, "chunks")).toSorted(), ["a.js", "plain.js", "s.css"]);
  assert.equal(readFileSync(join(dir, "chunks/plain.js"), "utf8"), "plain();");
  assert.equal(readFileSync(join(dir, "chunks/s.css"), "utf8"), "a{}");

  assert.equal(readFileSync(join(symbols, "chunks/a.js"), "utf8"), code);
  const moved = JSON.parse(readFileSync(join(symbols, "chunks/a.js.map"), "utf8"));
  assert.equal(moved.chunk_id, id);
  assert.equal(mappedPositions(moved)[0].column, snippet(id).length);
});

test("the stamped script still runs and names itself", () => {
  const { dir, symbols } = build("runs", {
    "chunks/a.js": "globalThis.ran = true;\n//# sourceMappingURL=a.js.map",
    "chunks/a.js.map": map("AAAA"),
  });
  stampChunks({ dir, symbols, release: "sha" });
  const code = readFileSync(join(dir, "chunks/a.js"), "utf8");
  const { stdout } = spawnSync(process.execPath, [
    "-e",
    `${code}\nconsole.log(globalThis.ran, Object.values(globalThis._posthogChunkIds)[0]);`,
  ], { encoding: "utf8" });
  assert.equal(stdout.trim(), `true ${/chunkId=(\S+)$/.exec(code)[1]}`);
});

test("the same commit gives the same ids and another commit gives new ones", () => {
  const ids = ["sha1", "sha1", "sha2"].map((release, index) => {
    const { dir, symbols } = build(`release-${index}`, { "a.js": "a();", "a.js.map": map("AAAA") });
    stampChunks({ dir, symbols, release });
    return JSON.parse(readFileSync(join(symbols, "a.js.map"), "utf8")).chunk_id;
  });
  assert.equal(ids[0], ids[1]);
  assert.notEqual(ids[0], ids[2]);
});

test("an index map becomes one flat map that points at the same places", () => {
  const index = {
    version: 3,
    sections: [
      { offset: { line: 0, column: 0 }, map: { ...map("AAAA,IAAI"), sources: ["b.ts"] } },
      { offset: { line: 0, column: 9 }, map: { ...map("AAAA;AACA"), sources: ["c.ts"] } },
    ],
  };
  const flat = shiftMap(index, 100);
  assert.equal(flat.sections, undefined);
  const expected = mappedPositions(index).map((position) =>
    position.line === 0 ? { ...position, column: position.column + 100 } : position,
  );
  assert.deepEqual(mappedPositions(flat), expected);
});

test("a bundle with a map it cannot read is left as it was built", () => {
  const { dir, symbols } = build("broken", {
    "a.js": "a();",
    "a.js.map": map("AAAA"),
    "b.js": "b();",
    "b.js.map": "not json",
  });
  assert.throws(() => stampChunks({ dir, symbols, release: "sha" }));
  assert.equal(readFileSync(join(dir, "a.js"), "utf8"), "a();");
  assert.ok(existsSync(join(dir, "a.js.map")));
  assert.ok(!existsSync(symbols));
});

test("the comparison with posthog-cli's injection fails when the code or the map differs", () => {
  const script = fileURLToPath(new URL("../compare-chunk-ids.mjs", import.meta.url));
  const { dir, symbols } = build("compare", {
    "a.js": "a();\n//# sourceMappingURL=a.js.map",
    "a.js.map": map("AAAA"),
  });
  stampChunks({ dir, symbols, release: "sha" });
  const theirs = join(folder, "compare", "theirs");
  cpSync(symbols, theirs, { recursive: true });
  const compare = () => spawnSync(process.execPath, [script, "--ours", symbols, "--theirs", theirs]).status;
  assert.equal(compare(), 0);

  const moved = JSON.parse(readFileSync(join(theirs, "a.js.map"), "utf8"));
  writeFileSync(join(theirs, "a.js.map"), JSON.stringify(shiftMap(moved, 1)));
  assert.equal(compare(), 1);
  writeFileSync(join(theirs, "a.js.map"), JSON.stringify(moved));
  writeFileSync(join(theirs, "a.js"), "different();");
  assert.equal(compare(), 1);
});
