import { describe, expect, it } from "vitest";

import { CREW_QUESTIONS } from "./crew-questions";
import { LOOK_GUIDE, parseLook, runLook } from "./lookups";
import type { LouRead } from "./lookups";
import { LouRecords, rowsUnder } from "./records";
import type { LouSource } from "./records";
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

describe("the rows behind an answer", () => {
  const row = (kind: LouSource["kind"], title: string, text: string) => ({ kind, title, text }) as LouSource;
  const dana = [row("payment", "Dana Reyes", "Gutter repair"), row("task", "Clean the gutter", "Dana Reyes"),
    row("conversation", "Dana Reyes", "Morning!")];
  const dayOf = (at: string) => at.slice(0, 10);
  const titles = (rows: LouSource[]) => rows.map(({ title, text }) => [title, text]);

  it("leads with what each one is for, once the answer has named the only customer", () => {
    expect(titles(rowsUnder("Dana has paid for the gutter.", dana, dayOf))).toEqual([
      ["Gutter repair", ""], ["Clean the gutter", ""], ["Dana Reyes", "Morning!"],
    ]);
  });

  it.each([
    ["the answer leaves out who", dana, "It is paid."],
    ["there are two customers", [...dana, row("payment", "Tom Walsh", "Furnace")], "Dana and Tom owe you."],
    ["there is one row", dana.slice(0, 1), "Dana owes $450."],
    ["a task has no customer", [...dana, row("task", "Wash the van", "")], "Dana is waiting."],
  ])("keeps the name when %s", (_why, rows, answer) => {
    expect(rowsUnder(answer, rows, dayOf)).toEqual(rows);
  });

  it("leaves the day out when the whole list is one day", () => {
    const visit = (at: string) => ({ ...row("task", "Clean the gutter", at), at, all_day: false });
    const hours = (...days: string[]) =>
      rowsUnder("Two visits.", days.map((at) => visit(at)), dayOf).map((entry) => Boolean(entry.hour_only));
    expect(hours("2026-01-06T14:00:00Z", "2026-01-06T16:00:00Z")).toEqual([true, true]);
    expect(hours("2026-01-06T14:00:00Z", "2026-01-07T16:00:00Z")).toEqual([false, false]);
    expect(hours("2026-01-06T14:00:00Z")).toEqual([false]);
  });

  it("shows a few things about one customer, and every one of a list", () => {
    expect(rowsUnder("It is all paid.", [...dana, row("photo", "", ""), row("call", "Dana Reyes", "")], dayOf)).toEqual(dana);
    const tasks = Array.from({ length: 6 }, () => row("task", "Clean the gutter", "Dana Reyes"));
    expect(rowsUnder("Dana has six tasks.", tasks, dayOf)).toHaveLength(6);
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

  it("signs what is finished and leaves what is open bare", async () => {
    const { records } = await show({ tool: "customer", name: "Dana" });
    const states = Object.fromEntries(records.sources(records.allMarks(), 50)
      .filter((row) => row.kind === "payment" || row.kind === "quote").map((row) => [row.id, row.state]));
    expect(states).toEqual({ "p-dana": null, "p-old": "paid" });
    const money = await show({ tool: "money" });
    expect(money.records.sources(money.records.allMarks(), 50).map((row) => row.state)).toEqual([null, null, null]);
    const done = await show({ tool: "tasks", status: "done" });
    expect(done.records.sources(["r1"], 1)).toEqual([expect.objectContaining({ id: "t-filter", state: "done" })]);
  });

  it("signs a late task, and keeps no hour for a finished one", async () => {
    const late = await show({ tool: "tasks", status: "late" });
    expect(late.records.sources(["r1"], 1)).toEqual([expect.objectContaining({ kind: "task", state: "late" })]);
    const done = await show({ tool: "tasks", status: "done" });
    expect(done.records.sources(["r1"], 1)).toEqual([expect.objectContaining({ all_day: true, at: "2025-12-29T12:00:00Z" })]);
  });

  it("says which side wrote a text, and that a note is a note", async () => {
    const { records } = await show({ tool: "customer", name: "Dana" });
    const wrote = [...records.allMarks()].flatMap((mark) => records.sources([mark], 1))
      .filter((row) => row.kind === "conversation" || row.kind === "note")
      .map((row) => [row.kind, row.from_crew, row.text.slice(0, 9)]);
    expect(wrote).toContainEqual(["note", false, "Gate code"]);
    expect(wrote).toContainEqual(["conversation", false, "Morning! "]);
    expect(wrote.some(([kind, isOurs]) => kind === "conversation" && isOurs)).toBe(true);
  });

  it("calls a picture a photo, not by the name the camera gave it", async () => {
    const { records } = await show({ tool: "search", words: "leak" });
    const files = records.sources(records.allMarks(), 50).filter((row) => row.kind === "photo" || row.kind === "file");
    expect(files).toEqual([expect.objectContaining({ kind: "photo", title: "" })]);
  });

  it("marks each record once, and opens the text it quoted", async () => {
    const { records, text } = await show({ tool: "customer", name: "Dana" });
    const mark = /\[(r\d+)\][^\n]*4417/.exec(text)?.[1] ?? "";
    expect(records.sources([mark], 5)).toEqual([expect.objectContaining({
      kind: "note", id: "conv-dana", message_id: "m-dana-1", title: "Dana Reyes", text: "Gate code is 4417, side door sticks",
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
