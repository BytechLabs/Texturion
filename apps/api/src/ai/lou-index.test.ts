import { describe, expect, it, vi } from "vitest";

import type { getDb } from "../db";
import type { Env } from "../env";
import { LOU_EMBED_DIMENSIONS, LOU_EMBED_MODEL, louEmbedWorstTextCents } from "./lou-embed";
import type { LouEmbedded, LouEmbedRun } from "./lou-embed";
import { LOU_INDEX_DAY_CENTS, LOU_INDEX_MS, LOU_INDEX_ROWS, louIndexOnce } from "./lou-index";

const ENV = {} as unknown as Env;
const COMPANY = "10000000-0000-4000-8000-0000000000a1";
const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NUMBERS = Array.from({ length: LOU_EMBED_DIMENSIONS }, () => 0.25);
/** What the run that took the rows holds them by. */
const CLAIM = "30000000-0000-4000-8000-000000000001";
const ROW_CENTS = louEmbedWorstTextCents();
const NEXT = { p_limit: LOU_INDEX_ROWS, p_day_limit: LOU_INDEX_DAY_CENTS, p_row_cents: ROW_CENTS };
/** What comes back to the count when `rows` were paid for and the stand-in model's 0.00001 was spent. */
const unspent = (rows: number) => rows * ROW_CENTS - 0.00001;

interface Call {
  readonly name: string;
  readonly args: Record<string, unknown>;
}

/** A database that hands out `waiting` and remembers what it was asked. */
function database(waiting: unknown, kept: unknown = 0, fail: "next" | "put" | null = null) {
  const calls: Call[] = [];
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args });
    if (name === "api_lou_search_next") {
      return fail === "next" ? { data: null, error: { message: "busy" } } : { data: waiting, error: null };
    }
    return fail === "put" ? { data: null, error: { message: "busy" } } : { data: kept, error: null };
  });
  return { db: { rpc } as unknown as ReturnType<typeof getDb>, calls };
}

/** An embedder that answers each text from `by`, numbers when not named. */
function embedder(by: Record<string, LouEmbedded> = {}, stopped: LouEmbedRun["stopped"] = null) {
  const given: { texts: readonly string[]; totalMs: number | undefined }[] = [];
  const embed = vi.fn(async (_env: Env, texts: readonly string[], options?: { totalMs?: number }) => {
    given.push({ texts, totalMs: options?.totalMs });
    return { results: texts.map((text) => by[text] ?? NUMBERS), tokens: 40, cents: 0.00001, stopped };
  });
  return { embed, given };
}

const row = (n: number, words: string | null, kind = "message") => ({
  company_id: COMPANY,
  kind,
  source_id: id(n),
  claim: CLAIM,
  words,
});
const back = (n: number, embedding: number[] | null, kind = "message") => ({
  company_id: COMPANY,
  kind,
  source_id: id(n),
  claim: CLAIM,
  embedding,
});

describe("one run of the index job", () => {
  it("takes rows, has their words read and hands the numbers back", async () => {
    const { db, calls } = database([row(1, "The tap drips."), row(2, "Quote the bathroom", "task")], 2);
    const { embed, given } = embedder();
    const run = await louIndexOnce(ENV, db, { embed });
    expect(given).toEqual([{ texts: ["The tap drips.", "Quote the bathroom"], totalMs: LOU_INDEX_MS }]);
    expect(calls).toEqual([
      { name: "api_lou_search_next", args: NEXT },
      {
        name: "api_lou_search_put",
        args: {
          p_model: LOU_EMBED_MODEL,
          p_rows: [back(1, NUMBERS), back(2, NUMBERS, "task")],
          p_unspent_cents: unspent(2),
        },
      },
    ]);
    expect(run).toEqual({ taken: 2, kept: 2, cleared: 0, waiting: 0, tokens: 40, cents: 0.00001, problem: null });
  });

  it("clears a row that has no words now, without asking the model about it", async () => {
    const { db, calls } = database([row(1, null), row(2, "   "), row(3, "Call back.")], 1);
    const { embed, given } = embedder();
    const run = await louIndexOnce(ENV, db, { embed });
    expect(given[0]?.texts).toEqual(["Call back."]);
    expect(calls[1]?.args.p_rows).toEqual([back(1, null), back(2, null), back(3, NUMBERS)]);
    expect(run).toMatchObject({ taken: 3, kept: 1, cleared: 2, waiting: 0 });
  });

  it("clears a row the model would not take and leaves in the queue what was not read", async () => {
    const { db, calls } = database([row(1, "one"), row(2, "poison"), row(3, "three")], 1);
    const { embed } = embedder({ poison: "refused", three: "later" }, "out_of_time");
    const run = await louIndexOnce(ENV, db, { embed });
    expect(calls[1]?.args.p_rows).toEqual([back(1, NUMBERS), back(2, null)]);
    expect(run).toMatchObject({ taken: 3, kept: 1, cleared: 1, waiting: 1, problem: "out_of_time" });
  });

  it("writes no row when the model read nothing, and hands back what was paid for them", async () => {
    const { db, calls } = database([row(1, "one"), row(2, "two")]);
    const { embed } = embedder({ one: "later", two: "later" }, "failed");
    const run = await louIndexOnce(ENV, db, { embed });
    expect(calls[1]).toEqual({
      name: "api_lou_search_put",
      args: { p_model: LOU_EMBED_MODEL, p_rows: [], p_unspent_cents: unspent(2) },
    });
    expect(run).toMatchObject({ taken: 2, kept: 0, cleared: 0, waiting: 2, problem: "failed" });
  });

  it("hands back each row under the claim it was handed out by", async () => {
    const other = "30000000-0000-4000-8000-000000000002";
    const { db, calls } = database([row(1, "one"), { ...row(2, "two"), claim: other }], 2);
    await louIndexOnce(ENV, db, { embed: embedder().embed });
    expect(calls[1]?.args.p_rows).toEqual([back(1, NUMBERS), { ...back(2, NUMBERS), claim: other }]);
  });

  it("never asks for back more than was paid, and nothing below zero", async () => {
    const { db, calls } = database([row(1, "one")], 1);
    const dear = vi.fn(async (_env: Env, texts: readonly string[]) => ({
      results: texts.map(() => NUMBERS),
      tokens: 9_000_000,
      cents: 500,
      stopped: null,
    }));
    await louIndexOnce(ENV, db, { embed: dear });
    expect(calls[1]?.args.p_unspent_cents).toBe(0);
  });

  it("pays for every row the database handed out, also one it cannot make sense of", async () => {
    const { db, calls } = database([row(1, "one"), { ...row(2, "two"), claim: "mine" }], 1);
    await louIndexOnce(ENV, db, { embed: embedder().embed });
    expect(calls[1]?.args.p_rows).toEqual([back(1, NUMBERS)]);
    expect(calls[1]?.args.p_unspent_cents).toBeCloseTo(unspent(2), 12);
  });

  it("names the day's ceiling and the most a row can cost, and lets the ceiling only be lowered", async () => {
    const lowered = database([]);
    await louIndexOnce(ENV, lowered.db, { dayCents: 5, embed: embedder().embed });
    expect(lowered.calls[0]?.args).toEqual({ ...NEXT, p_day_limit: 5 });
    const raised = database([]);
    await louIndexOnce(ENV, raised.db, { dayCents: 5000, embed: embedder().embed });
    expect(raised.calls[0]?.args).toEqual(NEXT);
    expect(ROW_CENTS).toBeGreaterThan(0);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("takes nothing when the day's ceiling is %s", async (dayCents) => {
    const { db, calls } = database([row(1, "one")]);
    const run = await louIndexOnce(ENV, db, { dayCents, embed: embedder().embed });
    expect(run.taken).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("counts what the database kept, not what it was handed", async () => {
    // One of the two rows went to the Trash while its words were being read.
    const { db } = database([row(1, "one"), row(2, "two")], 1);
    const run = await louIndexOnce(ENV, db, { embed: embedder().embed });
    expect(run).toMatchObject({ taken: 2, kept: 1, cleared: 1, waiting: 0 });
  });

  it.each([
    ["no answer", null],
    ["more than it was handed", 9],
    ["a negative count", -1],
    ["words", "all"],
  ])("believes none kept when the database's count is %s", async (_, kept) => {
    const { db } = database([row(1, "one")], kept);
    const run = await louIndexOnce(ENV, db, { embed: embedder().embed });
    expect(run.kept).toBeLessThanOrEqual(1);
    expect(run.kept).toBe(kept === 9 ? 1 : 0);
  });

  it("does nothing with an empty queue", async () => {
    const { db, calls } = database([]);
    const { embed } = embedder();
    const run = await louIndexOnce(ENV, db, { embed });
    expect(run).toEqual({ taken: 0, kept: 0, cleared: 0, waiting: 0, tokens: 0, cents: 0, problem: null });
    expect(embed).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
  });

  it("says so when the queue cannot be read, and asks the model nothing", async () => {
    const { db } = database([row(1, "one")], 0, "next");
    const { embed } = embedder();
    const run = await louIndexOnce(ENV, db, { embed });
    expect(run).toMatchObject({ taken: 0, problem: "database" });
    expect(embed).not.toHaveBeenCalled();
  });

  it("says so when the numbers cannot be written, and still reports what it spent", async () => {
    const { db } = database([row(1, "one")], 0, "put");
    const run = await louIndexOnce(ENV, db, { embed: embedder().embed });
    expect(run).toEqual({ taken: 1, kept: 0, cleared: 0, waiting: 1, tokens: 40, cents: 0.00001, problem: "database" });
  });

  it("leaves out a queue row it cannot make sense of", async () => {
    const { db, calls } = database(
      [
        row(1, "one"),
        { company_id: "not an id", kind: "message", source_id: id(2), claim: CLAIM, words: "two" },
        { company_id: COMPANY, kind: "invoice", source_id: id(3), claim: CLAIM, words: "three" },
        { company_id: COMPANY, kind: "message", source_id: "3; drop table tasks", claim: CLAIM, words: "four" },
        { company_id: COMPANY, kind: "message", source_id: id(5), words: "five" },
        null,
      ],
      1,
    );
    const { embed, given } = embedder();
    const run = await louIndexOnce(ENV, db, { embed });
    expect(given[0]?.texts).toEqual(["one"]);
    expect(calls[1]?.args.p_rows).toHaveLength(1);
    expect(run.taken).toBe(1);
  });

  it("asks for no more rows than the database allows", async () => {
    const { db, calls } = database([]);
    await louIndexOnce(ENV, db, { rows: 5000, embed: embedder().embed });
    expect(calls[0]?.args).toEqual(NEXT);
    const few = database([]);
    await louIndexOnce(ENV, few.db, { rows: 7, embed: embedder().embed });
    expect(few.calls[0]?.args).toEqual({ ...NEXT, p_limit: 7 });
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("takes nothing when told to take %s rows", async (rows) => {
    const { db, calls } = database([row(1, "one")]);
    const run = await louIndexOnce(ENV, db, { rows, embed: embedder().embed });
    expect(run.taken).toBe(0);
    expect(calls).toHaveLength(0);
  });
});
