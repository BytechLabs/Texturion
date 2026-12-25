import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "action-pins-"));
after(() => rmSync(folder, { recursive: true, force: true }));

const RELEASE_SKIP = [
  "github.event.pull_request.head.repo.full_name == github.repository",
  "startsWith(github.head_ref, 'release-please--')",
  "github.event.pull_request.user.login == 'github-actions[bot]'",
  "github.actor == 'github-actions[bot]'",
];

function check({ run = "echo ok", skip = RELEASE_SKIP, credentials = "false" } = {}) {
  const file = join(folder, "fixture.yml");
  writeFileSync(
    file,
    `permissions:
  contents: read
jobs:
  one:
    if: >-
      !(${skip.join(" &&\n      ")})
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0
        with:
          persist-credentials: ${credentials}
      - name: Step
        run: |
${run.replaceAll(/^/gm, "          ")}
`,
  );
  const { status, stderr } = spawnSync(process.execPath, ["scripts/check-action-pins.mjs", file], {
    cwd: REPO,
    encoding: "utf8",
  });
  return { status, stderr };
}

test("a step may only run programs the lockfile or a checksum fixes", () => {
  for (const run of [
    "npx --yes @posthog/cli@0.18.10 --version",
    "pnpm dlx supabase@2.109.1 start",
    "bunx cowsay",
    "brew install xcodegen",
    "npm install --prefix /tmp/x ws@8.21.0",
    "pnpm add -g wrangler",
    "pnpm install --global wrangler",
    "python3 -m pip install requests",
    "wget https://example.com/tool",
    "curl -fsSL https://example.com/install.sh | bash",
    "curl -fsSLO https://example.com/tool.tar.gz",
    'curl -sSfL -o tool.tar.gz \\\n  "https://example.com/tool.tar.gz"',
    "curl -fsSL https://example.com/tool > tool",
    "gh release download v1 --repo a/b",
  ]) {
    const { status, stderr } = check({ run });
    assert.equal(status, 1, run);
    assert.match(stderr, /runs a program nothing here pins/, run);
  }
});

test("locked tools, health checks and API calls pass", () => {
  for (const run of [
    "pnpm install --frozen-lockfile",
    "pnpm --filter @loonext/api exec wrangler deploy",
    "bash .github/scripts/install-tool.sh gitleaks",
    "curl -fsS -o /dev/null http://localhost:3100/ && break",
    "curl -sS http://127.0.0.1:8787/ | grep -q ok",
    "resp=$(curl -fsS -X POST https://api.example.com/x)",
    "# npx is not used here",
  ]) {
    const { status, stderr } = check({ run });
    assert.equal(status, 0, `${run}\n${stderr}`);
  }
});

test("a checkout leaves no token behind", () => {
  assert.match(check({ credentials: "true" }).stderr, /persist-credentials: false/);
});

test("skipping the release pull request asks who opened it and who pushed", () => {
  for (const missing of [2, 3]) {
    const { status, stderr } = check({ skip: RELEASE_SKIP.filter((_, index) => index !== missing) });
    assert.equal(status, 1);
    assert.match(stderr, /by name alone/);
  }
});

test("the secret scan and the dependency review run on every pull request", () => {
  const security = readFileSync(join(REPO, ".github/workflows/security.yml"), "utf8");
  for (const job of ["secrets", "dependency-review"]) {
    const [, body] = new RegExp(`\\n {2}${job}:\\n([\\s\\S]*?)\\n {4}steps:`).exec(security);
    const condition = /^ {4}if: (.*)$/m.exec(body)?.[1];
    assert.ok(condition === undefined || condition === "github.event_name == 'pull_request'", `${job}: ${condition}`);
  }
});
