/**
 * The job that fills Lou's search index.
 *
 * The database keeps a queue of rows whose words are new or changed, only for
 * workspaces where Lou is on. One run takes some of them, has their words read
 * into numbers, and hands the numbers back. The database decides what stays: a
 * row that is gone, in the Trash or in a workspace that switched Lou off
 * meanwhile gets no entry, whatever this job hands it.
 *
 * This is the server's own work with the server's own access, never a person's
 * and never the model's. Nothing it reads leaves except to the embedding model,
 * and nothing it reads is written to a log.
 */
import type { getDb } from "../db";
import type { Env } from "../env";
import { LOU_EMBED_MODEL, louEmbedTexts, louEmbedWorstTextCents } from "./lou-embed";
import type { LouEmbedRun } from "./lou-embed";

type Db = ReturnType<typeof getDb>;

/** One run takes at most this many rows. The database allows no more than 200. */
export const LOU_INDEX_ROWS = 200;

/** One run's time for reading words into numbers. */
export const LOU_INDEX_MS = 20_000;

/**
 * The most the job may spend in a day, for every workspace together, in cents.
 * The database keeps the count and hands out no row past it. A usual text costs
 * about a hundred-thousandth of a cent to read, so this is room for millions.
 */
export const LOU_INDEX_DAY_CENTS = 100;

const KINDS = new Set(["message", "task", "contact", "call", "task_comment"]);
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface Waiting {
  readonly company_id: string;
  readonly kind: string;
  readonly source_id: string;
  /** What this run holds the row by. The database writes nothing for a claim that no longer stands. */
  readonly claim: string;
  readonly words: string | null;
}

function waiting(raw: unknown): Waiting | null {
  const row = raw as Partial<Record<keyof Waiting, unknown>> | null;
  if (typeof row?.company_id !== "string" || !ID.test(row.company_id)) return null;
  if (typeof row.source_id !== "string" || !ID.test(row.source_id)) return null;
  if (typeof row.kind !== "string" || !KINDS.has(row.kind)) return null;
  if (typeof row.claim !== "string" || !ID.test(row.claim)) return null;
  const words = typeof row.words === "string" && row.words.trim().length > 0 ? row.words : null;
  return { company_id: row.company_id, kind: row.kind, source_id: row.source_id, claim: row.claim, words };
}

export interface LouIndexRun {
  /** Rows taken from the queue. */
  readonly taken: number;
  /** Rows that have an entry now. */
  readonly kept: number;
  /** Rows with nothing to find them by, whose entry is gone. */
  readonly cleared: number;
  /** Rows left in the queue for a later run. They come back after five minutes. */
  readonly waiting: number;
  readonly tokens: number;
  readonly cents: number;
  /** Why rows are waiting or nothing ran, when so. */
  readonly problem: LouEmbedRun["stopped"] | "database" | null;
}

export interface LouIndexOptions {
  readonly rows?: number;
  readonly totalMs?: number;
  /** The day's ceiling in cents. It can only be lowered from {@link LOU_INDEX_DAY_CENTS}. */
  readonly dayCents?: number;
  /** Tests swap the model out here. */
  readonly embed?: typeof louEmbedTexts;
}

/** Not given: the ceiling. Given: it can only lower it, and not an amount above zero is nothing. */
function dayCeiling(given: number | undefined): number {
  if (given === undefined) return LOU_INDEX_DAY_CENTS;
  return Number.isFinite(given) && given > 0 ? Math.min(given, LOU_INDEX_DAY_CENTS) : 0;
}

const NOTHING: LouIndexRun = { taken: 0, kept: 0, cleared: 0, waiting: 0, tokens: 0, cents: 0, problem: null };

/** One run. Never throws for a busy model or database: it says so and the rows wait. */
export async function louIndexOnce(env: Env, db: Db, options: LouIndexOptions = {}): Promise<LouIndexRun> {
  const rows = options.rows === undefined ? LOU_INDEX_ROWS : Math.trunc(options.rows);
  if (!Number.isFinite(rows) || rows <= 0) return NOTHING;
  const dayCents = dayCeiling(options.dayCents);
  if (dayCents <= 0) return NOTHING;
  // The database counts this much for every row it hands out, before anything is read.
  const rowCents = louEmbedWorstTextCents();
  const next = await db.rpc("api_lou_search_next", {
    p_limit: Math.min(rows, LOU_INDEX_ROWS),
    p_day_limit: dayCents,
    p_row_cents: rowCents,
  });
  if (next.error) return { ...NOTHING, problem: "database" };
  const handed = Array.isArray(next.data) ? next.data : [];
  if (handed.length === 0) return NOTHING;
  const paid = handed.length * rowCents;
  const taken = handed.map((row) => waiting(row)).filter((row) => row !== null);

  const worded = taken.filter((row) => row.words !== null);
  const read = await (options.embed ?? louEmbedTexts)(
    env,
    worded.map((row) => row.words ?? ""),
    { totalMs: options.totalMs ?? LOU_INDEX_MS },
  );

  const put: { company_id: string; kind: string; source_id: string; claim: string; embedding: readonly number[] | null }[] = [];
  const handBack = (row: Waiting, embedding: readonly number[] | null) =>
    put.push({ company_id: row.company_id, kind: row.kind, source_id: row.source_id, claim: row.claim, embedding });
  for (const row of taken) {
    if (row.words === null) handBack(row, null);
  }
  let kept = 0;
  for (const [index, row] of worded.entries()) {
    const result = read.results[index] ?? "later";
    if (result === "later") continue;
    const embedding = result === "refused" ? null : result;
    if (embedding !== null) kept += 1;
    handBack(row, embedding);
  }

  const spent = { tokens: read.tokens, cents: read.cents };
  // What was paid for and not used goes back with the write, also when there is nothing to write.
  const unspent = Math.max(paid - read.cents, 0);
  const written = await db.rpc("api_lou_search_put", { p_model: LOU_EMBED_MODEL, p_rows: put, p_unspent_cents: unspent });
  if (put.length === 0) {
    return {
      taken: taken.length,
      kept: 0,
      cleared: 0,
      waiting: taken.length,
      ...spent,
      problem: written.error ? "database" : read.stopped,
    };
  }
  if (written.error) {
    return { taken: taken.length, kept: 0, cleared: 0, waiting: taken.length, ...spent, problem: "database" };
  }
  // The database's own count of what it kept: a row that went while it was read is not one.
  const stayed = typeof written.data === "number" && written.data >= 0 ? Math.min(written.data, kept) : 0;
  return {
    taken: taken.length,
    kept: stayed,
    cleared: put.length - stayed,
    waiting: taken.length - put.length,
    ...spent,
    problem: read.stopped,
  };
}
