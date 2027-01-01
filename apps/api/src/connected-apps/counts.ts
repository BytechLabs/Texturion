/**
 * What a connected app has used today, counted in the database (D275).
 *
 * A limit by the day is counted exactly, and before the work: the app takes
 * its share in one short step of its own, and only then does what it asked
 * for. Nothing gives a share back, so a write that fails after its take is
 * counted and one that was never counted cannot happen. When the count
 * cannot be taken the answer is "busy", never "go ahead".
 */
import { appLimit } from "@loonext/shared";
import type { AppLimitId } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Where one limit stands after a take. */
export interface AppCountStanding {
  readonly limit: AppLimitId;
  readonly allowed: number;
  readonly used: number;
  /** When the count starts again. */
  readonly resetsAt: Date;
}

export type AppTake =
  | { readonly answer: "taken"; readonly standing: readonly AppCountStanding[] }
  /** Nothing was counted: each of `full` is full, or would be with this. */
  | { readonly answer: "full"; readonly full: readonly AppCountStanding[]; readonly standing: readonly AppCountStanding[] }
  /** The count could not be taken in time. Nothing is known, so nothing is let through. */
  | { readonly answer: "busy" };

/** Waiting for a lock ran out, and the statement ran out of time. */
const BUSY = new Set(["55P03", "57014"]);

function standingOf(row: unknown, asked: ReadonlySet<string>): { standing: AppCountStanding; refused: boolean } {
  const { limit_id: limit, allowed, used, resets_at: resetsAt, refused } = (row ?? {}) as Record<string, unknown>;
  const at = typeof resetsAt === "string" ? new Date(resetsAt) : null;
  const sound =
    typeof limit === "string" &&
    asked.has(limit) &&
    typeof allowed === "number" &&
    Number.isSafeInteger(allowed) &&
    allowed >= 0 &&
    typeof used === "number" &&
    Number.isSafeInteger(used) &&
    used >= 0 &&
    at !== null &&
    !Number.isNaN(at.getTime()) &&
    typeof refused === "boolean";
  if (!sound) throw new Error("app_count_take answered a row this server does not understand");
  return { standing: Object.freeze({ limit, allowed, used, resetsAt: at }), refused };
}

/**
 * Takes `amount` from every limit named, or from none of them.
 *
 * Each id is read from the list first, so a name that is not a limit throws
 * here and never reaches the database as "no limit". The answer must name
 * each limit asked for exactly once, or it is not an answer.
 */
export async function appCountTake(
  db: SupabaseClient,
  connectionId: string,
  limits: readonly AppLimitId[],
  amount = 1,
): Promise<AppTake> {
  const asked = new Set(limits.map((id) => appLimit(id).id));
  if (asked.size === 0 || asked.size !== limits.length) throw new Error("a take names each limit once");
  if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("a take is a whole number of at least one");

  const { data, error } = await db.rpc("app_count_take", {
    p_connection_id: connectionId,
    p_limit_ids: [...asked],
    p_amount: amount,
  });
  if (error) {
    if (BUSY.has((error as { code?: string }).code ?? "")) return { answer: "busy" };
    throw new Error(`app_count_take failed: ${error.message}`);
  }
  if (!Array.isArray(data)) throw new TypeError("app_count_take did not answer rows");
  const rows = data.map((row) => standingOf(row, asked));
  // Every row is one of the limits asked for, so as many rows as limits, all
  // different, is each of them once.
  if (rows.length !== asked.size || new Set(rows.map((row) => row.standing.limit)).size !== asked.size) {
    throw new Error("app_count_take did not answer every limit once");
  }

  // A take that was let through never stands above what is allowed.
  if (rows.some((row) => !row.refused && row.standing.used > row.standing.allowed)) {
    throw new Error("app_count_take let through more than a limit allows");
  }

  const standing = Object.freeze(rows.map((row) => row.standing));
  const full = Object.freeze(rows.filter((row) => row.refused).map((row) => row.standing));
  return full.length > 0 ? { answer: "full", full, standing } : { answer: "taken", standing };
}
