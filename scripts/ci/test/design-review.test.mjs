import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { problem, QUESTIONS, reviewSection, screenFiles } from "../../check-design-review.mjs";

const SCREEN = ["apps/web/src/components/tasks/task-row.tsx"];
const answers = (change = {}) =>
  Array.from({ length: QUESTIONS }, (_, i) => `${i + 1}. ${change[i + 1] ?? "Yes."}`).join("\n");
const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

test("knows a screen on each app, and what isn't one", () => {
  const screens = [
    ...SCREEN,
    "apps/web/src/app/globals.css",
    "apps/android/app/src/main/kotlin/com/loonext/android/features/tasks/TaskScreen.kt",
    "apps/android/app/src/main/kotlin/com/loonext/android/ui/common/Ds.kt",
    "apps/ios/Loonext/Features/Tasks/TaskView.swift",
  ];
  const others = [
    "apps/web/src/components/tasks/task-row.test.tsx",
    "apps/web/src/lib/api.ts",
    "apps/android/app/src/main/kotlin/com/loonext/android/features/tasks/TaskViewModel.kt",
    "apps/android/app/src/test/kotlin/com/loonext/android/features/tasks/TaskScreenTest.kt",
    "apps/ios/LoonextTests/TaskTests.swift",
    "apps/api/src/index.ts",
    "docs/DESIGN.md",
  ];
  assert.deepEqual(screenFiles([...screens, ...others]), screens);
});

test("asks nothing when no screen changed", () => {
  assert.equal(problem(["apps/api/src/index.ts"], null), null);
});

test("wants the section, and the template's own words don't count", () => {
  assert.match(problem(SCREEN, "Some words"), /no "Design review" section/);
  assert.match(problem(SCREEN, null), /no "Design review" section/);
  assert.match(problem(SCREEN, read(".github/pull_request_template.md")), /Question 1 .* no answer/);
});

test("passes every answer, with other sections around them", () => {
  const body = `Words\r\n\r\n## Design review\r\n\r\n${answers({ 4: "Doesn't apply.", 9: "**Yes.** One button went." })}\r\n\r\n## Checks\r\n\r\n1. No`;
  assert.equal(problem(SCREEN, body), null);
});

test("stops at a no, a can't tell and a missing answer", () => {
  assert.match(problem(SCREEN, `## Design review\n${answers({ 3: "No. Every row has a button." })}`), /Question 3 .*isn't a yes/);
  assert.match(problem(SCREEN, `## Design review\n${answers({ 7: "Can't tell." })}`), /Question 7 .*isn't a yes/);
  assert.match(problem(SCREEN, `## Design review\n${answers().replace("\n10. Yes.", "")}`), /Question 10 .* no answer/);
});

test("takes no visible change only with a reason", () => {
  assert.equal(problem(SCREEN, "### Design review\nNo visible change: the hook moved to its own file."), null);
  assert.match(problem(SCREEN, "### Design review\nNo visible change:"), /no answer/);
});

test("the reviewer asks as many questions as the check counts", () => {
  const [, after] = read(".claude/skills/design-review/reviewer.md").split("## Then answer ten questions");
  const [asked] = after.split("\n## ");
  assert.equal([...asked.matchAll(/^\d+\. /gm)].length, QUESTIONS);
  assert.equal(reviewSection("nothing"), null);
});
