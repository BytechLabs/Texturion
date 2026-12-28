import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("iOS reuses previously uploaded dSYM UUIDs", () => {
  const ship = new URL("../../../.github/workflows/ship-iphone.yml", import.meta.url);
  const commands = readFileSync(ship, "utf8").replaceAll(/\\\r?\n[ \t]*/g, "");
  assert.match(
    commands,
    /^ +posthog-cli dsym upload [^\r\n]* --skip-on-conflict(?:[ \t]|$)/m,
  );
});

test("ship-iphone.yml wires iOS signing secrets and ios-ship.sh", () => {
  const ship = readFileSync(new URL("../../../.github/workflows/ship-iphone.yml", import.meta.url), "utf8");
  const script = readFileSync(new URL("../../../.github/scripts/ios-ship.sh", import.meta.url), "utf8");
  assert.match(ship, /APPLE_DISTRIBUTION_P12_BASE64/);
  assert.match(ship, /APP_STORE_CONNECT_API_PRIVATE_KEY/);
  assert.match(ship, /ios-ship\.sh/);
  assert.match(script, /xcrun altool --upload-app/);
});

test("ship.yml and build.gradle.kts wire Android signing and Play upload", () => {
  const ship = readFileSync(new URL("../../../.github/workflows/ship.yml", import.meta.url), "utf8");
  const script = readFileSync(new URL("../../../.github/scripts/android-ship.sh", import.meta.url), "utf8");
  const handoff = readFileSync(new URL("../../../.github/scripts/store-handoff.sh", import.meta.url), "utf8");
  const gradle = readFileSync(new URL("../../../apps/android/app/build.gradle.kts", import.meta.url), "utf8");
  for (const secret of [
    "ANDROID_KEYSTORE_BASE64",
    "ANDROID_KEYSTORE_PASSWORD",
    "ANDROID_KEY_ALIAS",
    "ANDROID_KEY_PASSWORD",
    "PLAY_SERVICE_ACCOUNT_JSON",
  ]) {
    assert.match(ship, new RegExp(secret));
  }
  assert.match(ship, /android-ship\.sh build/);
  assert.match(ship, /android-ship\.sh upload/);
  assert.match(script, /androidpublisher\.googleapis\.com/);
  assert.match(handoff, /ANDROID_UPLOADED/);
  assert.match(gradle, /ANDROID_KEYSTORE_PATH/);
});

/** Each step of one job, as its text. */
function stepsOf(workflow, job) {
  const [, body] = new RegExp(`\\n {2}${job}:\\n([\\s\\S]*?)(?=\\n {2}(?:# -|[a-z-]+:\\n)|$)`).exec(workflow);
  const [header, ...steps] = body.split(/\n {6}(?=- )/);
  return { header, steps };
}

test("only the steps that deploy, purge or read Cloudflare hold its token", () => {
  const ship = readFileSync(new URL("../../../.github/workflows/ship.yml", import.meta.url), "utf8");
  const { header, steps } = stepsOf(ship, "backend");
  assert.doesNotMatch(header, /secrets\.CLOUDFLARE_/);
  const holding = steps.filter((step) => step.includes("secrets.CLOUDFLARE_API_TOKEN"));
  assert.deepEqual(
    holding.map((step) => /name: (.*)/.exec(step)[1]),
    ["Verify the database is asked without a cache", "Deploy keeper Worker", "Deploy api Worker", "Deploy web Worker", "Purge Cloudflare cache", "Verify the TLS floor has not been lowered"],
  );
  for (const step of steps) assert.doesNotMatch(step, /posthog-cli /);
  const first = stepsOf(ship, "ready").steps.filter((step) => step.includes("secrets.CLOUDFLARE_API_TOKEN"));
  assert.equal(ship.split("secrets.CLOUDFLARE_API_TOKEN").length - 1, holding.length + first.length);
});

test("every job that ships names the production environment", () => {
  const ship = readFileSync(new URL("../../../.github/workflows/ship.yml", import.meta.url), "utf8");
  for (const job of ["ready", "amazon", "backend", "symbols", "android"]) {
    assert.match(stepsOf(ship, job).header, /^ {4}environment: production$/m, job);
  }
  const iphone = readFileSync(new URL("../../../.github/workflows/ship-iphone.yml", import.meta.url), "utf8");
  assert.match(stepsOf(iphone, "ios").header, /^ {4}environment: production$/m);
});

test("a release checks Cloudflare before it changes anything", () => {
  const ship = readFileSync(new URL("../../../.github/workflows/ship.yml", import.meta.url), "utf8");
  const { header, steps } = stepsOf(ship, "ready");
  assert.doesNotMatch(header, /needs:|id-token/);
  assert.deepEqual(
    steps.map((step) => /(?:uses|run): (\S+(?: \S+)?)/.exec(step)[1].split("@")[0]),
    ["actions/checkout", "node scripts/ops/verify-release-token.mjs", "node scripts/ops/verify-locked-files.mjs"],
  );
  assert.match(stepsOf(ship, "amazon").header, /^ {4}needs: ready$/m);
});

test("the job that may change the database at Amazon installs and builds nothing", () => {
  const ship = readFileSync(new URL("../../../.github/workflows/ship.yml", import.meta.url), "utf8");
  const { steps } = stepsOf(ship, "amazon");
  assert.deepEqual(
    steps.map((step) => /(?:uses|run): (\S+ \S+)/.exec(step)[1].split("@")[0]),
    ["actions/checkout", "bash scripts/amazon/build.sh"],
  );
  assert.equal(ship.split("id-token: write").length - 1, 1);
  assert.match(stepsOf(ship, "backend").header, /^ {4}needs: amazon$/m);
});

test("production ships from main, after the gate, whether pushed or started by hand", () => {
  const main = readFileSync(new URL("../../../.github/workflows/main.yml", import.meta.url), "utf8");
  const ship = main.slice(main.indexOf("\n  ship:\n"), main.indexOf("\n  ship-iphone:\n"));
  assert.match(ship, /needs: \[gate, release\]/);
  assert.match(ship, /github\.ref == 'refs\/heads\/main' &&/);
  assert.match(ship, /needs\.gate\.result == 'success' &&/);
  const release = main.slice(main.indexOf("\n  release:\n"), main.indexOf("\n  ship:\n"));
  assert.match(release, /^ {4}if: github\.event_name == 'push' && needs\.gate\.result == 'success'$/m);
  const gate = main.slice(main.indexOf("\n  gate:\n"), main.indexOf("\n  iphone:\n"));
  // Skipped only for a commit that main has more on top of, and that carries no release.
  assert.match(gate, /^ {4}if: needs\.asked\.outputs\.gate == 'true'$/m);
  assert.match(
    main,
    /gate: \$\{\{ github\.event_name == 'workflow_dispatch' \|\| steps\.release\.outputs\.waiting == 'true' \|\| steps\.newer\.outputs\.exists == 'false' \}\}/,
  );
  assert.doesNotMatch(gate, /secrets: inherit/);
});

test("only the iPhone app waits for a Mac, and it never goes out before its own tests", () => {
  const read = (name) => readFileSync(new URL(`../../../.github/workflows/${name}`, import.meta.url), "utf8");
  const main = read("main.yml");
  const job = (name) => new RegExp(`\\n {2}${name}:\\n([\\s\\S]*?)(?=\\n {2}[a-z-]+:\\n|$)`).exec(main)[1];
  assert.match(job("iphone"), /uses: \.\/\.github\/workflows\/iphone\.yml/);
  for (const name of ["release", "ship"]) assert.doesNotMatch(job(name), /iphone/, name);
  const app = job("ship-iphone");
  assert.match(app, /needs: \[gate, iphone, release\]/);
  for (const name of ["gate", "iphone"]) assert.match(app, new RegExp(`needs\\.${name}\\.result == 'success' &&`));
  for (const name of ["checks.yml", "ship.yml"]) assert.doesNotMatch(read(name), /runs-on: macos/, name);
  // On main the gate leaves the iPhone's tests to the job beside it.
  assert.match(read("checks.yml"), /\n {2}iphone:\n {4}name: iPhone\n {4}if: >-\n {6}github\.event_name == 'pull_request' &&/);
});

test("the store to-do only reads issues this workflow filed", () => {
  const handoff = readFileSync(new URL("../../../.github/scripts/store-handoff.sh", import.meta.url), "utf8");
  const lists = handoff.match(/gh issue list[^\n]*/g);
  assert.equal(lists.length, 2);
  for (const list of lists) assert.match(list, /--app github-actions --label P1/);
});

test("the store to-do gets the tags this run cut, since they can sit below the commit that ships", () => {
  const main = readFileSync(new URL("../../../.github/workflows/main.yml", import.meta.url), "utf8");
  const handoff = readFileSync(new URL("../../../.github/scripts/store-handoff.sh", import.meta.url), "utf8");
  for (const app of ["android", "ios"]) {
    assert.ok(main.includes(`${app}_tag: \${{ steps.please.outputs['apps/${app}--tag_name'] }}`), app);
    assert.ok(main.includes(`${app.toUpperCase()}_TAG: \${{ needs.release.outputs.${app}_tag }}`), app);
  }
  assert.doesNotMatch(handoff, /points-at/);
});
