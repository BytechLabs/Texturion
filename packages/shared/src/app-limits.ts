import { z } from "zod";

import rows from "../data/app-limits.json" with { type: "json" };

/**
 * D275: every limit on a connected app, as data.
 *
 * `data/app-limits.json` holds each limit's starting value and the highest
 * value a row in the database may set it to. A row can lower a limit or raise
 * it as far as `highest`, for everyone, a plan, a company or one app. Nothing
 * a row says can take a limit away: that part is this file, and a change here
 * is a code change with its own review.
 */

/**
 * A limit counted where the request arrives takes its number when the Worker
 * is deployed, so a row cannot pick any number. It picks one of these.
 */
export const EDGE_STEPS_PER_MINUTE = [10, 60, 300, 600] as const;

const limitSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
  unit: z.enum([
    "requests",
    "rows",
    "texts",
    "events",
    "seconds",
    "places",
    "percent",
    "connections",
    "apps",
    "addresses",
    "changes",
    "tries",
    "failures",
    "drafts",
    "records",
  ]),
  per: z.enum([
    "10_seconds",
    "minute",
    "hour",
    "day",
    "24_hours",
    "moment",
    "lookup",
    "run",
    "event",
    "try",
    "address",
    "company",
  ]),
  starts_at: z.number().int().positive(),
  /** A number, or "fixed" for a limit no row can change. */
  highest: z.union([z.number().int().positive(), z.literal("fixed")]),
  counted_for: z.string().regex(/^[a-z][a-z0-9_]*$/),
  /**
   * edge: the Worker's own counters, approximate and quick. database: counted
   * exactly at the moment of use. queue: counted in the line of outgoing
   * events. code: a bound on one call, with nothing to count.
   */
  counted_in: z.enum(["edge", "database", "queue", "code"]),
  /** The lower value for a company in its first 14 days. */
  first_14_days: z.number().int().positive().optional(),
});

export type AppLimit = z.infer<typeof limitSchema>;

const isStep = (value: number) =>
  (EDGE_STEPS_PER_MINUTE as readonly number[]).includes(value);

/**
 * What is wrong with a list of limits, as sentences. Empty means the list
 * keeps to the floor. The build runs this over `data/app-limits.json`.
 */
export function appLimitProblems(list: unknown): string[] {
  if (!Array.isArray(list) || list.length === 0) return ["the list of limits is empty or unreadable"];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of list.entries()) {
    const parsed = limitSchema.safeParse(entry);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "row"))];
      problems.push(`limit ${index + 1} is not a limit: ${fields.join(", ")}`);
      continue;
    }
    const limit = parsed.data;
    if (seen.has(limit.id)) problems.push(`${limit.id} is listed twice`);
    seen.add(limit.id);
    if (limit.highest !== "fixed" && limit.highest < limit.starts_at) {
      problems.push(`${limit.id} starts above its highest value`);
    }
    if (limit.first_14_days !== undefined && limit.first_14_days > limit.starts_at) {
      problems.push(`${limit.id} gives a new company more than an established one`);
    }
    if (limit.counted_in === "code" && limit.highest !== "fixed") {
      problems.push(`${limit.id} is a bound in code, so no row can change it`);
    }
    if (limit.counted_in === "edge" && limit.highest !== "fixed") {
      if (limit.per !== "minute") {
        problems.push(`${limit.id} is counted at the edge, where only a limit by the minute has steps`);
      } else if (!isStep(limit.starts_at) || !isStep(limit.highest)) {
        problems.push(`${limit.id} is counted at the edge and must start and end on a step`);
      }
    }
  }
  return problems;
}

/** Every limit, in the order of the file. */
export const APP_LIMITS: readonly AppLimit[] = rows as AppLimit[];

export type AppLimitId = string;

/** The limit with this id. An unknown id is a mistake in the caller, never "no limit". */
export function appLimit(id: AppLimitId): AppLimit {
  const limit = APP_LIMITS.find((entry) => entry.id === id);
  if (!limit) throw new Error(`no such limit: ${id}`);
  return limit;
}

export interface EffectiveAppLimit {
  value: number;
  /**
   * `cut_back`: the row asked for more than the highest value and got the
   * highest. `ignored`: the row could not be used and the starting value
   * stands. Both are reported by whoever read the row.
   */
  row: "none" | "used" | "cut_back" | "ignored";
}

/**
 * The number a limit has, given what a row in the database says.
 *
 * A missing row means the starting value. So does a row that cannot be read
 * as a whole number, one for a fixed limit, and one that is not a step where
 * steps are all there is. A row above the highest value gets the highest
 * value. A row may lower a limit as far as zero, which refuses everything.
 * There is no value of `row` for which this returns no limit.
 */
export function effectiveAppLimit(
  limit: AppLimit,
  row?: unknown,
  company?: { inFirst14Days: boolean },
): EffectiveAppLimit {
  let value = limit.starts_at;
  let outcome: EffectiveAppLimit["row"] = "none";

  if (row !== undefined && row !== null) {
    const usable =
      limit.highest !== "fixed" &&
      typeof row === "number" &&
      Number.isSafeInteger(row) &&
      row >= 0 &&
      (limit.counted_in !== "edge" || isStep(row));
    if (!usable) {
      outcome = "ignored";
    } else if (row > (limit.highest as number)) {
      value = limit.highest as number;
      outcome = "cut_back";
    } else {
      value = row;
      outcome = "used";
    }
  }

  if (company?.inFirst14Days === true && limit.first_14_days !== undefined) {
    value = Math.min(value, limit.first_14_days);
  }
  return { value, row: outcome };
}
