import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { tagsOf, waiting } from "../release-waiting.mjs";

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const config = JSON.parse(read("release-please-config.json"));

test("a version without its tag is a release that waits", () => {
  const tags = tagsOf({ "apps/api": "1.3.0", "apps/web": "2.0.0" }, config);
  assert.deepEqual(tags, ["api-v1.3.0", "web-v2.0.0"]);
  assert.deepEqual(waiting(tags, new Set(["api-v1.2.0", "web-v2.0.0"])), ["api-v1.3.0"]);
  assert.deepEqual(waiting(tags, new Set(["api-v1.3.0", "web-v2.0.0"])), []);
});

test("every version in the manifest has a tag name", () => {
  const manifest = JSON.parse(read(".release-please-manifest.json"));
  assert.equal(tagsOf(manifest, config).length, Object.keys(manifest).length);
  assert.throws(() => tagsOf({ "apps/new": "0.1.0" }, config), /no component/);
});

test("only a run that carries the release cuts it, and such a run checks the iPhone app", () => {
  const main = read(".github/workflows/main.yml");
  assert.match(main, /skip-github-release: \$\{\{ steps\.carries\.outputs\.waiting != 'true' \}\}/);
  assert.ok(main.indexOf("release-waiting.mjs") < main.indexOf("googleapis/release-please-action@"));
  const checks = read(".github/workflows/iphone.yml");
  for (const output of ["tests", "oldest"]) {
    assert.match(checks, new RegExp(`${output}: \\$\\{\\{ [^\\n]*steps\\.release\\.outputs\\.waiting == 'true' \\|\\| steps\\.${output}\\.`));
  }
});
