#!/usr/bin/env node
/**
 * A pull request that changes a screen says how its design review went (D238).
 *
 * WHY. Every part of a screen can pass its own guard while the screen as a whole
 * is cluttered, and only somebody looking at it can tell. That look is the
 * design-review skill. Written down as a rule alone it would be skipped by the
 * next session that never read the rule, so this asks for the answers.
 *
 * WHAT IT CAN'T DO. It sees that ten answers were written and none is "no". It
 * can't see whether anybody looked.
 *
 * The description is read when this runs, not from the event that started the
 * run: a rerun replays the old event, and editing the description is the fix.
 * The files come from the merge commit GitHub checks out, whose first parent is
 * the branch being merged into.
 *
 * Usage: node scripts/check-design-review.mjs --pull-request <number>
 */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const SCREENS = [
  /^apps\/web\/src\/.+\.(tsx|css)$/,
  /^apps\/android\/app\/src\/main\/kotlin\/.+\/(ui|features)\/.+\.kt$/,
  /^apps\/android\/app\/src\/main\/res\/(drawable|layout|values)[^/]*\/.+\.xml$/,
  /^apps\/ios\/Loonext\/(Features|Support|Theme)\/.+\.swift$/,
];
const NOT_SCREENS = [/\.test\.tsx$/, /ViewModel\.kt$/];

export const QUESTIONS = 10;

export function screenFiles(files) {
  return files.filter(
    (file) => SCREENS.some((is) => is.test(file)) && !NOT_SCREENS.some((is) => is.test(file)),
  );
}

/** Goes on until nothing changes: taking one comment out can close up another. */
function withoutComments(words) {
  let text = words;
  let before;
  do {
    before = text;
    text = text.replaceAll(/<!--[\s\S]*?-->/g, "");
  } while (text !== before);
  return text;
}

/** The words under the "Design review" heading, without the template's comments. */
export function reviewSection(body) {
  const lines = withoutComments(body ?? "").split(/\r?\n/);
  const start = lines.findIndex((line) => /^#{2,4}\s+design review\s*$/i.test(line));
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,4}\s/.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
}

/** What is wrong with the description, or null when nothing is. */
export function problem(files, body) {
  if (screenFiles(files).length === 0) return null;
  const section = reviewSection(body);
  if (section === null) return 'The description has no "Design review" section.';
  if (/^no visible change:\s*\S/im.test(section)) return null;

  const answers = new Map(
    [...section.matchAll(/^\s*(\d+)[.)]\s+(.+)$/gm)].map(([, n, answer]) => [Number(n), answer]),
  );
  for (let n = 1; n <= QUESTIONS; n++) {
    const answer = answers.get(n)?.replace(/^[*_]+/, "");
    if (!answer) return `Question ${n} of the design review has no answer.`;
    if (!/^(yes|doesn['’]t apply)\b/i.test(answer)) {
      return `Question ${n} of the design review isn't a yes: "${answer}"`;
    }
  }
  return null;
}

async function description(number) {
  const { GITHUB_API_URL = "https://api.github.com", GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
  // The issues address, because this workflow's token may read issues.
  const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/issues/${number}`, {
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${GITHUB_TOKEN}` },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for pull request ${number}`);
  return (await response.json()).body;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const number = process.argv[process.argv.indexOf("--pull-request") + 1];
  if (!/^\d+$/.test(number ?? "")) {
    console.error("Usage: node scripts/check-design-review.mjs --pull-request <number>");
    process.exit(2);
  }
  const files = execFileSync("git", ["diff", "--name-only", "HEAD^1", "HEAD"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
  const screens = screenFiles(files);
  if (screens.length === 0) {
    console.log("No screen files changed.");
  } else {
    const wrong = problem(files, await description(number));
    if (wrong) {
      console.error(
        `${wrong}\n\nThis changes ${screens.length} screen file(s), such as ${screens[0]}.\n` +
          "Run the review in .claude/skills/design-review/SKILL.md, put its answers in the\n" +
          "description, and rerun this job. If nobody can see a difference, write\n" +
          '"No visible change: " and the reason under the heading instead.',
      );
      process.exit(1);
    }
    console.log(`The design review is written down (${screens.length} screen files).`);
  }
}
