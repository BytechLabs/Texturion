#!/usr/bin/env node
/**
 * Stamps a built bundle with the chunk ids PostHog matches source maps by, and
 * moves the maps out of the folder that is deployed (D146).
 *
 *   node scripts/ci/chunk-ids.mjs --dir <built folder> --symbols <new folder> --release <sha>
 *
 * PostHog reads a minified error by asking the chunk it came from for its id
 * (`_posthogChunkIds`, filled in by a line at the top of the chunk) and looking
 * up the map uploaded with that id. `posthog-cli sourcemap inject` writes that
 * line, but it would have to run on the files customers get. This writes the
 * same bytes with no dependency, so the deployed bundle is this repository's
 * own output, and posthog-cli only ever reads the copies in --symbols.
 *
 * It is `--release-mode symbol-set`: the release is recorded when the maps are
 * uploaded, not asked of PostHog's server during the build. The id is a hash of
 * the release, the file's path and its code, so each release has its own maps
 * and building the same commit again gives the same ids.
 *
 * checks.yml runs posthog-cli's own injection beside this one and compares
 * (scripts/ci/compare-chunk-ids.mjs), so a CLI bump that changes the format
 * fails there.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

const SCRIPT = /\.[cm]?js$/;
const SCRIPT_MAP_COMMENT = /\n?\/\/# sourceMappingURL=(\S+)(\s*)$/;
const STYLE_MAP_COMMENT = /\n?\/\*# sourceMappingURL=\S+\s*\*\/(\s*)$/;
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The line PostHog's SDKs read the chunk's id from, byte for byte what posthog-cli injects. */
export function snippet(id) {
  return `!function(){try{var e="undefined"!=typeof window?window:"undefined"!=typeof global?global:"undefined"!=typeof globalThis?globalThis:"undefined"!=typeof self?self:{},n=(new e.Error).stack;n&&(e._posthogChunkIds=e._posthogChunkIds||{},e._posthogChunkIds[n]="${id}")}catch(e){}}();`;
}

export function chunkId(release, path, code) {
  const hex = createHash("sha256").update(`${release}\0${path}\0${code}`).digest("hex");
  // Version 8 is the UUID layout for an application's own hash.
  const variant = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The base64 VLQ numbers of one mapping segment. */
function decodeSegment(text) {
  const values = [];
  let value = 0;
  let scale = 1;
  for (const character of text) {
    const digit = BASE64.indexOf(character);
    if (digit === -1) throw new Error(`not a source map segment: ${text.slice(0, 20)}`);
    value += (digit & 31) * scale;
    scale *= 32;
    if ((digit & 32) === 0) {
      const magnitude = Math.floor(value / 2);
      values.push(value % 2 === 1 ? -magnitude : magnitude);
      value = 0;
      scale = 1;
    }
  }
  return values;
}

function encodeSegment(values) {
  let text = "";
  for (const value of values) {
    let rest = value < 0 ? -value * 2 + 1 : value * 2;
    do {
      const digit = rest % 32;
      rest = Math.floor(rest / 32);
      text += BASE64[rest > 0 ? digit + 32 : digit];
    } while (rest > 0);
  }
  return text;
}

/** What each position in the generated code maps to, with sources and names spelled out. */
export function mappedPositions(map) {
  const parts = map.sections ?? [{ offset: { line: 0, column: 0 }, map }];
  const positions = [];
  for (const { offset, map: part } of parts) {
    let [source, sourceLine, sourceColumn, name] = [0, 0, 0, 0];
    for (const [line, segments] of (part.mappings ?? "").split(";").entries()) {
      let column = line === 0 ? offset.column : 0;
      for (const segment of segments.split(",")) {
        if (segment === "") continue;
        const values = decodeSegment(segment);
        column += values[0];
        const position = { line: line + offset.line, column };
        if (values.length >= 4) {
          source += values[1];
          sourceLine += values[2];
          sourceColumn += values[3];
          Object.assign(position, {
            source: `${part.sourceRoot ? `${part.sourceRoot.replace(/\/$/, "")}/` : ""}${part.sources[source]}`,
            content: part.sourcesContent?.[source] ?? null,
            ignored: (part.ignoreList ?? []).includes(source),
            sourceLine,
            sourceColumn,
          });
        }
        if (values.length === 5) {
          name += values[4];
          position.name = part.names[name];
        }
        positions.push(position);
      }
    }
  }
  return positions.toSorted((a, b) => a.line - b.line || a.column - b.column);
}

/**
 * One plain map for an index map, which is what Turbopack writes: `sections`,
 * one per module. posthog-cli flattens these when it injects, and uploads
 * whatever it is given, so the copy it uploads has to be flat already.
 */
function flatten(map) {
  if (!map.sections) return map;
  const sources = new Map();
  const names = new Map();
  const contents = [];
  const ignored = new Set();
  const indexOf = (seen, key) => {
    if (!seen.has(key)) seen.set(key, seen.size);
    return seen.get(key);
  };
  const lines = [];
  let previous = [0, 0, 0, 0];
  let column = 0;
  for (const position of mappedPositions(map)) {
    while (lines.length <= position.line) {
      lines.push([]);
      column = 0;
    }
    const values = [position.column - column];
    column = position.column;
    if (position.source !== undefined) {
      const source = indexOf(sources, position.source);
      contents[source] ??= position.content;
      if (position.ignored) ignored.add(source);
      const next = [source, position.sourceLine, position.sourceColumn, previous[3]];
      if (position.name !== undefined) next[3] = indexOf(names, position.name);
      const fields = position.name === undefined ? 3 : 4;
      for (let field = 0; field < fields; field += 1) values.push(next[field] - previous[field]);
      previous = next;
    }
    lines[position.line].push(encodeSegment(values));
  }
  return {
    version: 3,
    sources: [...sources.keys()],
    sourcesContent: contents,
    names: [...names.keys()],
    ignoreList: [...ignored],
    mappings: lines.map((segments) => segments.join(",")).join(";"),
  };
}

/** The map of the same code with `columns` characters put before its first line. */
export function shiftMap(map, columns) {
  const flat = flatten(map);
  const mappings = flat.mappings ?? "";
  // Segments on a line are relative to each other, so only the first one moves.
  const first = /^[^,;]+/.exec(mappings)?.[0];
  if (first === undefined) return { ...flat, mappings };
  const [column, ...rest] = decodeSegment(first);
  return { ...flat, mappings: encodeSegment([column + columns, ...rest]) + mappings.slice(first.length) };
}

function mapFor(file, code) {
  const url = SCRIPT_MAP_COMMENT.exec(code)?.[1];
  const candidates = [`${file}.map`];
  if (url && !url.startsWith("data:")) candidates.unshift(join(dirname(file), decodeURIComponent(url)));
  return candidates.find((path) => existsSync(path));
}

/**
 * Stamps every script in `dir` that has a map, and leaves no map behind there.
 * Everything is worked out before anything is written, so a bundle this cannot
 * stamp is left as it was built.
 */
export function stampChunks({ dir, symbols, release }) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();
  const stamped = [];
  for (const file of files.filter((name) => SCRIPT.test(name))) {
    const code = readFileSync(file, "utf8");
    const mapPath = mapFor(file, code);
    if (!mapPath) continue;
    const path = relative(dir, file).replaceAll("\\", "/");
    const id = chunkId(release, path, code);
    const line = snippet(id);
    const map = { ...shiftMap(JSON.parse(readFileSync(mapPath, "utf8")), line.length), chunk_id: id };
    stamped.push({
      file,
      copy: join(symbols, path),
      code: `${line}${code.replace(SCRIPT_MAP_COMMENT, "$2")}\n//# chunkId=${id}`,
      map: JSON.stringify(map),
    });
  }
  for (const { file, copy, code, map } of stamped) {
    mkdirSync(dirname(copy), { recursive: true });
    writeFileSync(copy, code);
    writeFileSync(`${copy}.map`, map);
    writeFileSync(file, code);
  }
  for (const file of files) {
    if (file.endsWith(".map")) rmSync(file);
    else if (file.endsWith(".css")) {
      const css = readFileSync(file, "utf8");
      if (STYLE_MAP_COMMENT.test(css)) writeFileSync(file, css.replace(STYLE_MAP_COMMENT, "$1"));
    }
  }
  return stamped.length;
}

function main() {
  const { values } = parseArgs({
    options: { dir: { type: "string" }, symbols: { type: "string" }, release: { type: "string" } },
  });
  const { dir, symbols, release } = values;
  if (!dir || !symbols || !release) {
    console.error("usage: chunk-ids.mjs --dir <built folder> --symbols <new folder> --release <sha>");
    process.exit(2);
  }
  if (existsSync(symbols)) {
    console.error(`chunk-ids: ${symbols} already exists; the maps go to a new folder`);
    process.exit(2);
  }
  const inside = relative(resolve(dir), resolve(symbols));
  if (!inside.startsWith("..") && resolve(symbols) !== inside) {
    console.error("chunk-ids: --symbols is inside --dir, which would deploy the maps");
    process.exit(2);
  }
  const stamped = stampChunks({ dir, symbols, release });
  if (stamped === 0) {
    console.error(`chunk-ids: no script with a source map in ${dir}`);
    process.exit(1);
  }
  console.log(`chunk-ids: ${stamped} script(s) in ${dir} stamped for ${release}; their maps are in ${symbols}`);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) main();
