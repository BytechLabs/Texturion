/**
 * Puts the crew's questions to a real model and marks the answers. Run it
 * before pointing Lou at another model, and after changing what Lou is told:
 *
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... pnpm --filter @loonext/api lou:check
 *
 * The token needs Workers AI. A run costs under ten cents. LOU_MODEL tries
 * another model in place of the first one. The marks are read by a person: an
 * answer can be right in words nobody thought of here.
 */
import { expect, it } from "vitest";

import { DEFAULT_AI_SETTINGS } from "../ai/settings";
import type { getDb } from "../db";
import type { Env } from "../env";
import { fetchWithDeadline } from "../http/deadline";
import { ASK_LOU_MODEL, askLou } from "./ask";
import { CREW_QUESTIONS } from "./crew-questions";
import type { CrewQuestion } from "./crew-questions";
import type { LouSource } from "./records";
import { moneyText } from "./records";
import { SAMPLE_ASKER, SAMPLE_NOW, SAMPLE_TIMEZONE, sampleRead } from "./sample-workspace";

const PASS_MARK = 0.85;
const AT_ONCE = 4;
const CALL_TIMEOUT_MS = 30_000;

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, LOU_MODEL: other } = process.env;

async function run(model: string, input: Record<string, unknown>): Promise<unknown> {
  const used = other && model === ASK_LOU_MODEL ? other : model;
  const response = await fetchWithDeadline(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${used}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  }, CALL_TIMEOUT_MS);
  if (!response.ok) throw new Error(`${used} answered ${response.status}`);
  return (await response.json<{ result: unknown }>()).result;
}

/** A workspace that pays and has its whole month left. */
const chain = {
  select: () => chain, eq: () => chain, is: () => chain, or: () => chain, in: () => chain, limit: () => chain,
  retry: async () => ({ data: [{ subscription_status: "active" }], error: null }),
  // oxlint-disable-next-line unicorn/no-thenable -- the database client's own queries are awaited like this
  then: (done: (rows: { data: never[]; error: null }) => unknown) => done({ data: [], error: null }),
};
const db = {
  from: () => chain, rpc: async () => ({ data: { count: 1, over_cap: false, reached_cap: false }, error: null }),
} as unknown as ReturnType<typeof getDb>;

const says = (text: string, need: string | string[]) =>
  [need].flat().some((words) => text.toLowerCase().includes(words.toLowerCase()));

const rowText = ({ title, text, amount_cents: cents, currency }: LouSource) =>
  `${title} ${text} ${cents !== null && currency ? moneyText(cents, currency) : ""}`;

async function mark(row: CrewQuestion): Promise<{ right: boolean; line: string }> {
  const start = Date.now();
  const result = await askLou({ AI: { run } } as unknown as Env, db, {
    companyId: "00000000-0000-4000-8000-000000000000", settings: DEFAULT_AI_SETTINGS, timezone: SAMPLE_TIMEZONE,
    now: SAMPLE_NOW, asker: SAMPLE_ASKER, read: sampleRead, question: row.question, earlier: [],
  });
  const said = result.ok ? result.answer : `(${result.reason})`;
  // The rows under an answer are part of what it tells somebody.
  const shown = `${said}\n${result.ok ? result.sources.map((source) => rowText(source)).join("\n") : ""}`;
  const missing = row.needs.filter((need) => !says(shown, need));
  const wrong = (row.never ?? []).filter((words) => says(shown, words));
  const right = result.ok && missing.length === 0 && wrong.length === 0;
  const why = [missing.length > 0 && `missing ${JSON.stringify(missing)}`, wrong.length > 0 && `says ${JSON.stringify(wrong)}`]
    .filter(Boolean).join(", ");
  return {
    right,
    line: `${right ? "right" : "WRONG"} ${((Date.now() - start) / 1000).toFixed(1)}s  ${row.question}\n      ${shown.trim().replaceAll("\n", " / ")}${why ? `\n      ${why}` : ""}`,
  };
}

it("answers the crew's questions", async () => {
  if (!account || !token) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");
  const marks: { right: boolean; line: string }[] = [];
  for (let at = 0; at < CREW_QUESTIONS.length; at += AT_ONCE) {
    marks.push(...await Promise.all(CREW_QUESTIONS.slice(at, at + AT_ONCE).map((row) => mark(row))));
  }
  const right = marks.filter((row) => row.right).length;
  console.log(`${marks.map((row) => row.line).join("\n")}\n\n${right} of ${marks.length} right`);
  expect(right / marks.length).toBeGreaterThanOrEqual(PASS_MARK);
});
