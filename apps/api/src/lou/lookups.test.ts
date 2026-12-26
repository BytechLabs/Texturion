import { describe, expect, it } from "vitest";

import { CREW_QUESTIONS } from "./crew-questions";
import { LOOK_GUIDE, parseLook, runLook } from "./lookups";
import type { LouRead } from "./lookups";
import { LouRecords } from "./records";
import { SAMPLE_ASKER, SAMPLE_NOW, SAMPLE_TIMEZONE, sampleRead } from "./sample-workspace";

async function show(look: Record<string, unknown>, read: LouRead = sampleRead) {
  const records = new LouRecords(SAMPLE_TIMEZONE, SAMPLE_NOW);
  const parsed = parseLook(look);
  if (!parsed) throw new Error(`not a look: ${JSON.stringify(look)}`);
  return { records, text: await runLook(parsed, { read, records, asker: SAMPLE_ASKER }) };
}

const says = (text: string, need: string | string[]) =>
  [need].flat().some((words) => text.toLowerCase().includes(words.toLowerCase()));

describe("what Lou is shown for a crew's questions", () => {
  it("covers both languages and every place there is", () => {
    expect(CREW_QUESTIONS.length).toBeGreaterThanOrEqual(60);
    expect(CREW_QUESTIONS.filter((row) => row.lang === "fr").length).toBeGreaterThanOrEqual(15);
    const asked = new Set(CREW_QUESTIONS.flatMap((row) => row.look?.tool ?? []));
    const offered = [...LOOK_GUIDE.matchAll(/"tool":"(\w+)"/g)].map(([, tool]) => tool);
    expect([...asked].toSorted()).toEqual(offered.toSorted());
  });

  it.each(CREW_QUESTIONS.filter((row) => row.look !== null))("holds the answer to: $question", async ({ look, needs }) => {
    const { text } = await show(look!);
    for (const need of needs) expect(says(text, need), `${JSON.stringify(need)} is missing from:\n${text}`).toBe(true);
  });

  it("teaches the model only looks we have", () => {
    for (const [example] of LOOK_GUIDE.matchAll(/^\{.*?\}(?=:)/gm)) {
      expect(parseLook(JSON.parse(example)), example).not.toBeNull();
    }
  });
});

describe("what a look says", () => {
  it("leaves out what the filters rule out", async () => {
    const late = await show({ tool: "tasks", status: "late" });
    expect(late.text).toContain("water heater");
    expect(late.text).not.toMatch(/filter|gutter/);
    const today = await show({ tool: "texts", from: "2026-01-05", to: "2026-01-05" });
    expect(today.text).toContain("2 conversations");
    expect(today.text).not.toMatch(/Marie|Lakeside|Ola/);
  });

  it("says a payment is still owed when only its link has run out", async () => {
    const { text } = await show({ tool: "money" });
    expect(text).toMatch(/Lakeside Condos, \$820 CAD for "Boiler service", not paid, its link has run out/);
  });

  it("marks each record once, and opens the text it quoted", async () => {
    const { records, text } = await show({ tool: "customer", name: "Dana" });
    const mark = /\[(r\d+)\][^\n]*4417/.exec(text)?.[1] ?? "";
    expect(records.sources([mark], 5)).toEqual([expect.objectContaining({
      kind: "conversation", id: "conv-dana", message_id: "m-dana-1", title: "Dana Reyes", text: "Gate code is 4417, side door sticks",
    })]);
  });

  it("tells crew notes, texts and customers apart", async () => {
    const { text } = await show({ tool: "customer", name: "Dana" });
    expect(text).toContain('Crew note by Priya Shah: "Gate code');
    expect(text).toContain('Dana Reyes wrote: "Morning!');
    expect(text).toContain("Sam Lee wrote to them:");
  });

  it("says a part can't be seen instead of saying it is empty", async () => {
    const { text } = await show({ tool: "customer", name: "Dana" }, (path) =>
      path.includes("payment-requests") || path.startsWith("/quotes") ? Promise.resolve(null) : sampleRead(path));
    expect(text).toContain("Payments: This person can't see");
    expect(text).toContain("Quotes: This person can't see");
    expect(text).not.toContain("No payments asked of them");
  });

  it("asks for the workspace's own day, not the server's", async () => {
    const paths: string[] = [];
    await show({ tool: "tasks", from: "2026-01-05", to: "2026-01-05" }, (path) => {
      paths.push(decodeURIComponent(path));
      return sampleRead(path);
    });
    expect(paths[0]).toContain("due_after=2026-01-05T05:00:00.000Z");
    expect(paths[0]).toContain("due_before=2026-01-06T04:59:59.000Z");
  });

  it("doesn't guess between two people with one name", async () => {
    const { text } = await show({ tool: "tasks", person: "Alex" });
    expect(text).toBe('Nobody on the team goes by exactly "Alex".');
  });
});
