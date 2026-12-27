import { describe, expect, it, vi } from "vitest";

import type { getDb } from "../db";
import type { Env } from "../env";
import { LOU_EMBED_DIMENSIONS, LOU_EMBED_MODEL } from "./lou-embed";
import type { LouEmbedded, LouEmbedRun } from "./lou-embed";
import { LOU_INDEX_MS, LOU_INDEX_ROWS, louIndexOnce } from "./lou-index";

const ENV = {} as unknown as Env;
const COMPANY = "10000000-0000-4000-8000-0000000000a1";
const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NUMBERS = Array.from({ length: LOU_EMBED_DIMENSIONS }, () => 0.25);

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
  words,
});

describe("one run of the index job", () => {
  it("takes rows, has their words read and hands the numbers back", async () => {
    const { db, calls } = database([row(1, "The tap drips."), row(2, "Quote the bathroom", "task")], 2);
    const { embed, given } = embedder();
    const run = await louIndexOnce(ENV, db, { embed });
    expect(given).toEqual([{ texts: ["The tap drips.", "Quote the bathroom"], totalMs: LOU_INDEX_MS }]);
    expect(calls).toEqual([
      { name: "api_lou_search_next", args: { p_limit: LOU_INDEX_ROWS } },
      {
        name: "api_lou_search_put",
        args: {
          p_model: LOU_EMBED_MODEL,
          p_rows: [
            { company_id: COMPANY, kind: "message", source_id: id(1), embedding: NUMBERS },
            { company_id: COMPANY, kind: "task", source_id: id(2), embedding: NUMBERS },
          ],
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
    expect(calls[1]?.args.p_rows).toEqual([
      { company_id: COMPANY, kind: "message", source_id: id(1), embedding: null },
      { company_id: COMPANY, kind: "message", source_id: id(2), embedding: null },
      { company_id: COMPANY, kind: "message", source_id: id(3), embedding: NUMBERS },
    ]);
    expect(run).toMatchObject({ taken: 3, kept: 1, cleared: 2, waiting: 0 });
  });

  it("clears a row the model would not take and leaves in the queue what was not read", async () => {
    const { db, calls } = database([row(1, "one"), row(2, "poison"), row(3, "three")], 1);
    const { embed } = embedder({ poison: "refused", three: "later" }, "out_of_time");
    const run = await louIndexOnce(ENV, db, { embed });
    expect(calls[1]?.args.p_rows).toEqual([
      { company_id: COMPANY, kind: "message", source_id: id(1), embedding: NUMBERS },
      { company_id: COMPANY, kind: "message", source_id: id(2), embedding: null },
    ]);
    expect(run).toMatchObject({ taken: 3, kept: 1, cleared: 1, waiting: 1, problem: "out_of_time" });
  });

  it("writes nothing when the model read nothing", async () => {
    const { db, calls } = database([row(1, "one"), row(2, "two")]);
    const { embed } = embedder({ one: "later", two: "later" }, "failed");
    const run = await louIndexOnce(ENV, db, { embed });
    expect(calls.map((call) => call.name)).toEqual(["api_lou_search_next"]);
    expect(run).toMatchObject({ taken: 2, kept: 0, cleared: 0, waiting: 2, problem: "failed" });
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
        { company_id: "not an id", kind: "message", source_id: id(2), words: "two" },
        { company_id: COMPANY, kind: "invoice", source_id: id(3), words: "three" },
        { company_id: COMPANY, kind: "message", source_id: "3; drop table tasks", words: "four" },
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
    expect(calls[0]?.args).toEqual({ p_limit: LOU_INDEX_ROWS });
    const few = database([]);
    await louIndexOnce(ENV, few.db, { rows: 7, embed: embedder().embed });
    expect(few.calls[0]?.args).toEqual({ p_limit: 7 });
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("takes nothing when told to take %s rows", async (rows) => {
    const { db, calls } = database([row(1, "one")]);
    const run = await louIndexOnce(ENV, db, { rows, embed: embedder().embed });
    expect(run.taken).toBe(0);
    expect(calls).toHaveLength(0);
  });
});
