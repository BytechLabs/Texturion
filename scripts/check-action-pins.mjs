#!/usr/bin/env node
/**
 * [#444, #581] Nobody outside this repository decides what our workflows run —
 * or whether they run at all.
 *
 *   node scripts/check-action-pins.mjs                     # every workflow
 *   node scripts/check-action-pins.mjs path/to/fixture.yml # one file
 *
 * Offline and dependency-free: it reads the workflow files and checks the SHAPE
 * of what it finds. No network, so it cannot rate-limit — which matters, because
 * the incident this guard descends from WAS a rate-limited lookup taking a deploy
 * down.
 *
 * ---------------------------------------------------------------------------
 * WHICH FILES MUST PIN, AND WHY IT IS NO LONGER A LIST OF NAMES.
 *
 * The first version of this guard named `ship.yml` and exempted the rest, on this
 * rationale:
 *
 *     "`checks.yml` and `main.yml` keep readable major tags on purpose. A
 *      surprise there costs a red build, which is the system working."
 *
 * That is true of `checks.yml`, which grants `contents: read` and can only make a
 * build red. It was never true of `main.yml`, which grants `contents: write`,
 * `pull-requests: write` and `issues: write` and ran a third party's action on a
 * major tag with all three in scope (#581). One sentence covered two files and
 * described only one of them, and the file it described wrongly is the one that
 * holds the token.
 *
 * So the tier is DERIVED FROM WHAT THE FILE HOLDS rather than typed:
 *
 *   STRICT — every non-local `uses:` must be a 40-character commit SHA with the
 *            release in a comment beside it. A file is strict when it grants any
 *            write scope that can change this repository, when it declares no
 *            workflow-level `permissions:` at all (the inherited default is a
 *            repository SETTING this script cannot read, so unknown counts as
 *            privileged), or when it is one of ALWAYS_STRICT below.
 *
 *   LENIENT — a readable major tag is allowed, and that is still deliberate: ten
 *            hand-maintained SHAs for a solo founder buys nothing where a
 *            surprise costs a red build, and a guard that is more work than the
 *            risk is the #403 failure where people learn to click past it. What
 *            is NOT allowed is a ref that is not even version-shaped —
 *            `@main`, `@latest`, a branch name, or no ref at all.
 *
 * A version-shaped ref can still secretly be a branch: `supabase/setup-cli@v1`
 * was one, and it was the least pinned thing in the deploy path while carrying
 * the comment about the outage. Offline shape-checking cannot tell those apart,
 * which is exactly why the privileged tier demands a SHA instead.
 *
 * ALWAYS_STRICT is a FLOOR, not the rule. Derivation alone would let a file
 * downgrade its own coverage by relaxing its permissions block, and the deploy
 * path is not something to work that out about from a diff.
 *
 * ---------------------------------------------------------------------------
 * WHY THE VERSION COMMENT IS MANDATORY.
 *
 * A bare SHA is unreadable. `# v4.4.0` beside it is the only thing telling a
 * human what they are looking at, and it is what makes the quarterly bump
 * possible at all — `scripts/ops/bump-action-pins.mjs` reports drift against
 * these comments. A pin without one is a pin nobody can maintain, so it fails
 * here rather than being tidied up later.
 *
 * ---------------------------------------------------------------------------
 * AND THE SECOND QUESTION: WHETHER THE CHECK RUNS.
 *
 * Pinning answers "whose code runs". It says nothing about "does the job run at
 * all", and #581 was both: every job in `checks.yml` and `security.yml` was
 * gated on the head BRANCH NAME, which on a pull request from a fork is chosen by
 * the contributor. Name a branch `release-please--x` and twelve jobs skipped —
 * and GitHub reports a skipped job as a pass. Same class of defect as a floating
 * tag (somebody outside the repository steering our pipeline), same scan, so it
 * is asked here rather than left to a guard nobody wrote. It would read better as
 * its own `check-workflow-trust.mjs`; splitting it is a rename, not a rethink.
 *
 * ---------------------------------------------------------------------------
 * AND THE THIRD: WHAT A STEP DOWNLOADS.
 *
 * A pinned action beside `npx some-cli` pins nothing: npx fetches whatever the
 * registry serves that minute, with whatever the package's own installer fetches
 * after it. So a program comes from pnpm-lock.yaml or from
 * .github/scripts/install-tool.sh, which holds a checksum for each one, and the
 * commands that fetch anything else are refused in the workflows and in the
 * scripts beside them. Every checkout also says `persist-credentials: false`, so
 * no later step finds the job's token in .git/config.
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const WORKFLOW_DIR = ".github/workflows";
const SCRIPT_DIR = ".github/scripts";

/** The one script that may download a program, because it checks what it got. */
const INSTALLER = "install-tool.sh";

/** Commands that run or install something neither the lockfile nor a checksum fixes. */
const UNPINNED_COMMANDS = [
  [/\bnpx\s/, "npx"],
  [/\bbunx\s/, "bunx"],
  [/\b(?:pnpm|yarn)\b[^|;&]*\sdlx\s/, "dlx"],
  [/\bnpm\s+(?:[^|;&]*\s)?(?:i|install|add|ci|exec|x)\b/, "npm install"],
  [/\b(?:pnpm|yarn)\s+(?:[^|;&]*\s)?(?:add|(?:i|install)\s[^|;&]*(?:-g|--global))\b/, "a global or added package"],
  [/\bbrew\s+(?:[^|;&]*\s)?(?:re)?install\b/, "brew install"],
  [/\bpipx?3?\s+(?:[^|;&]*\s)?install\b/, "pip install"],
  [/\b(?:cargo|gem|go)\s+install\b/, "a source install"],
  [/\bgh\s+release\s+download\b/, "gh release download"],
  [/\bwget\s/, "wget"],
];

/**
 * Strict no matter what their permissions say.
 *
 * This used to be `ship.yml` and `main.yml` alone — the deploy path — on the
 * argument that a read-only workflow's worst case is a red build. #579 retired
 * that argument for two reasons the first version did not weigh.
 *
 * `checks.yml` is the merge GATE, and a gate is not read-only in the way that
 * matters: a third party who can change what it runs can change what it says
 * about a change, and the answer to "is this safe to merge?" is the whole
 * product of that file. It is also reached by `workflow_call` from `main.yml`,
 * where it sees the caller's secrets.
 *
 * And the exemption was resting on a claim nobody had checked. #579 measured the
 * refs and found `supabase/setup-cli@v1` and `actions/dependency-review-action@v4`
 * are BRANCHES, not tags — `refs/heads/v1` with no `refs/tags/v1` at all. A
 * major tag is at least a publisher's deliberate move; a branch head is whatever
 * was pushed last.
 *
 * So: every workflow file, no exemption. The cost is a dependabot pull request
 * per bump, which `.github/dependabot.yml` already opens.
 */
/** Every workflow file. Kept as a function so the reason above has somewhere to live. */
function isAlwaysStrict(_file) {
  return true;
}

/**
 * Write scopes that cannot change this repository or reach a customer.
 *
 * `security-events: write` files code-scanning alerts and nothing else — it
 * cannot edit a file, open a pull request, or deploy. CodeQL requires it on every
 * run, so counting it would drag six more pins into `security.yml` and buy
 * against a threat whose worst outcome is a false alert.
 */
const NOT_REPO_WRITE = new Set(["security-events"]);

/** A SHA is 40 hex characters; anything else upstream can move. */
const SHA = /^[0-9a-f]{40}$/;

/** `v4`, `v4.4.0`, `2.109.1` — shaped like a release rather than a branch. */
const VERSION_SHAPED = /^v?\d+(?:\.\d+)*$/;

/** The submitter picks the head branch on a fork pull request. */
const SUBMITTER_CHOSEN = /github\.head_ref|github\.event\.pull_request\.head\.ref\b/;

/** The one comparison a submitter cannot satisfy: is this branch OURS? */
const FORK_TEST = new RegExp(
  String.raw`github\.event\.pull_request\.head\.repo\.full_name\s*==\s*github\.repository` +
    String.raw`|github\.repository\s*==\s*github\.event\.pull_request\.head\.repo\.full_name`,
);

/** Who opened the pull request, and who pushed what it checks. A branch name says neither. */
const OPENED_BY_WORKFLOW = /github\.event\.pull_request\.user\.login\s*==\s*'github-actions\[bot\]'/;
const PUSHED_BY_WORKFLOW = /github\.actor\s*==\s*'github-actions\[bot\]'/;

/**
 * Every `write` this file hands out, at workflow OR job level.
 *
 * A hand parser rather than a YAML dependency, for the same reason the rest of
 * this script is offline: it runs in the gate before `pnpm install`. Job-level
 * `permissions:` REPLACES the workflow-level block rather than narrowing it, so a
 * read-only workflow can still contain a job holding write — both are read here.
 */
function grantedWriteScopes(source) {
  const scopes = new Set();
  let blockIndent = null;
  for (const line of source.split(/\r?\n/)) {
    if (blockIndent !== null) {
      const entry = /^(\s*)([\w-]+):\s*(read|write|none)\s*$/.exec(line);
      if (entry && entry[1].length > blockIndent) {
        if (entry[3] === "write") scopes.add(entry[2]);
        continue;
      }
      // Blank lines and comments do not end a block; a dedent does.
      if (line.trim() === "" || /^\s*#/.test(line)) continue;
      blockIndent = null;
    }
    const header = /^(\s*)permissions:\s*(\S*)\s*$/.exec(line);
    if (!header) continue;
    if (header[2] === "write-all") scopes.add("write-all");
    else if (header[2] === "") blockIndent = header[1].length;
  }
  return scopes;
}

function tierFor(name, source) {
  if (isAlwaysStrict(name)) {
    return { strict: true, why: "every workflow, since #579" };
  }
  if (!/^permissions:/m.test(source)) {
    return {
      strict: true,
      why: "no workflow-level `permissions:` block, so its token is whatever the " +
        "repository default grants — a setting this script cannot read",
    };
  }
  const writes = [...grantedWriteScopes(source)].filter(
    (scope) => !NOT_REPO_WRITE.has(scope),
  );
  if (writes.length > 0) {
    return {
      strict: true,
      why: `grants ${writes
        .map((scope) => (scope === "write-all" ? "permissions: write-all" : `${scope}: write`))
        .join(", ")}`,
    };
  }
  return { strict: false, why: "read-only token" };
}

/** Every `if:` in the file, with block scalars folded back into one line. */
function ifExpressions(source) {
  const lines = source.split(/\r?\n/);
  const found = [];
  let cursor = 0;
  while (cursor < lines.length) {
    const head = /^(\s*)if:\s*(.*?)\s*$/.exec(lines[cursor]);
    if (!head) {
      cursor += 1;
      continue;
    }
    const [, indent, inline] = head;
    const at = cursor + 1;
    let text = inline;
    cursor += 1;
    // `>-`, `>` or `|`: the expression is on the lines below, each indented past
    // the key. Anything at or left of the key's indent ends it.
    if (/^[>|][-+]?$/.test(inline)) {
      text = "";
      while (cursor < lines.length) {
        const line = lines[cursor];
        if (line.trim() !== "" && /^\s*/.exec(line)[0].length <= indent.length) break;
        text += ` ${line.trim()}`;
        cursor += 1;
      }
    }
    found.push({ line: at, text: text.trim() });
  }
  return found;
}

function checkRefs(file, source, strict) {
  const problems = [];
  let refs = 0;

  for (const [index, line] of source.split(/\r?\n/).entries()) {
    // `- uses: owner/repo@ref # comment` or `uses: owner/repo@ref`, at any indent.
    const match = /^\s*(?:-\s+)?uses:\s*(\S+)\s*(?:#\s*(.*))?$/.exec(line);
    if (!match) continue;
    const [, ref, comment] = match;
    const where = `${file}:${index + 1}`;

    // Local actions and workflows are pinned by this repository's commit.
    if (ref.startsWith("./")) continue;
    refs += 1;

    const at = ref.lastIndexOf("@");
    if (at === -1) {
      problems.push(`${where}: \`${ref}\` has no ref at all — it floats freely.`);
      continue;
    }
    const version = ref.slice(at + 1);

    if (SHA.test(version)) {
      // A SHA nobody can read is a SHA nobody will ever bump.
      if (!comment || !/v?\d+\.\d+/.test(comment)) {
        problems.push(
          `${where}: \`${ref.slice(0, at)}\` is pinned but says nothing about ` +
            "which version that is.\n      Add the release beside it, e.g. " +
            "`# v4.4.0`.",
        );
      }
      continue;
    }

    if (strict) {
      problems.push(
        `${where}: \`${ref}\` is pinned to "${version}", which is mutable.\n` +
          "      A tag or branch is moved by its publisher, so what this " +
          "privileged job runs\n      can change with no commit in this " +
          "repository. Resolve it:\n" +
          "        node scripts/ops/bump-action-pins.mjs",
      );
      continue;
    }

    if (!VERSION_SHAPED.test(version)) {
      problems.push(
        `${where}: \`${ref}\` is not even version-shaped — "${version}" reads ` +
          "as a branch.\n      A branch head moves on every push rather than " +
          "every release. A major tag is\n      allowed in this file; a moving " +
          "target with no version in its name is not.",
      );
    }
  }

  return { problems, refs };
}

function checkTrust(file, source) {
  const problems = [];
  const conditions = ifExpressions(source);

  for (const { line, text } of conditions) {
    if (!SUBMITTER_CHOSEN.test(text)) continue;
    if (FORK_TEST.test(text)) {
      if (OPENED_BY_WORKFLOW.test(text) && PUSHED_BY_WORKFLOW.test(text)) continue;
      problems.push(
        `${file}:${line}: this condition skips a branch of ours by name alone, whoever pushed to it. ` +
          "Ask as well that\n      release-please did the work:\n" +
          "        github.event.pull_request.user.login == 'github-actions[bot]' &&\n" +
          "        github.actor == 'github-actions[bot]'",
      );
      continue;
    }
    problems.push(
      `${file}:${line}: this condition decides whether the job runs from the ` +
        "HEAD BRANCH NAME:\n" +
        `        ${text}\n` +
        "      On a pull request from a fork the contributor picks that name, and " +
        "GitHub\n      reports a skipped job as a PASS — so the answer to \"is " +
        "this safe to merge?\"\n      is chosen by the submitter. Ask whether the " +
        "branch is ours as well:\n" +
        "        github.event.pull_request.head.repo.full_name == github.repository",
    );
  }

  return { problems, conditions: conditions.length };
}

/** The commands of a workflow or script: comments dropped, `\\` continuations joined. */
function commandLines(source) {
  const found = [];
  let open = null;
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const text = raw.replace(/(^|\s)#.*$/, "$1");
    open = open ? { ...open, text: `${open.text} ${text.trim()}` } : { line: index + 1, text: text.trim() };
    if (open.text.endsWith("\\")) {
      open.text = open.text.slice(0, -1);
      continue;
    }
    if (open.text !== "") found.push(open);
    open = null;
  }
  if (open) found.push(open);
  return found;
}

/** What a `curl` does with the body: null when it is only read as an answer. */
function curlDownload(command) {
  for (const call of command.matchAll(/\bcurl\s([^;&]*)/g)) {
    const [request, ...pipes] = call[1].split("|");
    if (pipes.some((next) => /^\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|^\s*(?:sudo\s+)?(?:tar|node|python3?|unzip|gunzip)\b/.test(next))) {
      return "a download piped into a program";
    }
    if (/\s-[a-zA-Z]*O\b|\s--remote-name/.test(` ${request}`)) return "a download saved to a file";
    const saved = /\s(?:-[a-zA-Z]*o\s*|--output[=\s]\s*|>\s*)(\S+)/.exec(` ${request}`)?.[1];
    if (saved && saved !== "/dev/null") return "a download saved to a file";
  }
  return null;
}

function checkDownloads(file, source) {
  const problems = [];
  for (const { line, text } of commandLines(source)) {
    if (/^(?:- )?name:/.test(text)) continue;
    const named = UNPINNED_COMMANDS.find(([pattern]) => pattern.test(`${text} `))?.[1] ?? curlDownload(text);
    if (!named) continue;
    problems.push(
      `${file}:${line}: ${named} runs a program nothing here pins:\n        ${text}\n` +
        `      Lock it in pnpm-lock.yaml and call it with \`pnpm exec\`, or give it a checksum in ${SCRIPT_DIR}/${INSTALLER}.`,
    );
  }
  return problems;
}

/** Every checkout step must say `persist-credentials: false`. */
function checkCheckouts(file, source) {
  const lines = source.split(/\r?\n/);
  const problems = [];
  for (const [index, line] of lines.entries()) {
    const step = /^(\s*)(- )?uses:\s*actions\/checkout@/.exec(line);
    if (!step) continue;
    const indent = step[1].length + (step[2]?.length ?? 0);
    let off = false;
    for (const next of lines.slice(index + 1)) {
      if (next.trim() === "") continue;
      if (/^\s*/.exec(next)[0].length < indent) break;
      if (/^\s*persist-credentials:\s*false\s*(?:#.*)?$/.test(next)) off = true;
    }
    if (!off) {
      problems.push(
        `${file}:${index + 1}: this checkout leaves the job's token in .git/config for every later step.\n` +
          "      Add `persist-credentials: false` under its `with:`.",
      );
    }
  }
  return problems;
}

// Overridable so the failure paths can be exercised against a fixture. A guard
// whose red branch has never run once is a guess about what it would do.
const { 2: only } = process.argv;
const files = only
  ? [only]
  : readdirSync(WORKFLOW_DIR)
      .filter((name) => /\.ya?ml$/.test(name))
      .toSorted()
      .map((name) => join(WORKFLOW_DIR, name));

const problems = [];
let refs = 0;
let conditions = 0;
const strictFiles = [];
const lenientFiles = [];

for (const file of files) {
  const source = readFileSync(file, "utf8");
  const tier = tierFor(basename(file), source);
  const pins = checkRefs(file, source, tier.strict);
  const trust = checkTrust(file, source);
  problems.push(...pins.problems, ...trust.problems, ...checkDownloads(file, source), ...checkCheckouts(file, source));
  refs += pins.refs;
  conditions += trust.conditions;
  (tier.strict ? strictFiles : lenientFiles).push(`${basename(file)} (${tier.why})`);
}

if (!only) {
  for (const name of readdirSync(SCRIPT_DIR).toSorted()) {
    if (name === INSTALLER) continue;
    const file = join(SCRIPT_DIR, name);
    problems.push(...checkDownloads(file, readFileSync(file, "utf8")));
  }
}

// A guard that matches nothing passes forever, so every way this could see
// nothing is its own failure rather than a green tick over an unread directory.
const vacuous = [];
if (files.length === 0) vacuous.push(`No workflow files under ${WORKFLOW_DIR}.`);
if (refs === 0) vacuous.push("No third-party action refs found — the parser stopped matching.");
if (conditions === 0) vacuous.push("No `if:` conditions found — the parser stopped matching.");
if (!only && strictFiles.length === 0) {
  vacuous.push(
    "No workflow was classed as privileged, which cannot be true while a deploy " +
      "path exists.",
  );
}
if (!only) {
  // The deploy path must still be PRESENT. Every file is strict now, so the old
  // membership check could not fail — but "ship.yml went missing" has to stay a
  // loud failure rather than one fewer file to walk.
  const present = new Set(files.map((file) => basename(file)));
  for (const name of ["ship.yml", "ship-iphone.yml", "main.yml", "checks.yml", "iphone.yml", "security.yml"]) {
    if (!present.has(name)) {
      vacuous.push(`${name} is expected in ${WORKFLOW_DIR} and is not — it moved or was renamed.`);
    }
  }
  if (strictFiles.length !== files.length) {
    vacuous.push(
      `Only ${strictFiles.length} of ${files.length} workflow files were held to ` +
        "commit pins. Since #579 every one of them is; a file escaping that is a " +
        "hole, not a policy.",
    );
  }
}

if (vacuous.length > 0) {
  console.error("\nThis check was about to report on nothing:\n");
  for (const line of vacuous) console.error(`  x ${line}`);
  console.error("\nA check that silently sees nothing is worse than one that fails.\n");
  process.exit(1);
}

if (problems.length > 0) {
  console.error("\nSomebody outside this repository can steer these workflows:\n");
  for (const problem of problems) console.error(`  x ${problem}`);
  console.error(
    "\n#444: a major tag is mutable, so a third party decides what a job runs.\n" +
      "That is what took a deploy down on 2026-07-24, one layer lower.\n" +
      "#581: and a head branch name is the submitter's, so it cannot decide " +
      "whether\na job runs either. A read-only workflow may keep major tags — " +
      "there, a surprise\ncosts a red build and nothing more.\n",
  );
  process.exit(1);
}

console.log(
  `Privileged (commit pins required): ${strictFiles.join(", ")}\n` +
    `Read-only (major tags allowed):   ${lenientFiles.join(", ") || "none"}\n` +
    `${refs} action ref(s) and ${conditions} job/step condition(s) checked.`,
);
