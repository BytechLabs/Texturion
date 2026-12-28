/**
 * What connected apps leave behind is removed (D275).
 *
 * The database says what may go: a token some time after it ended, an Allow
 * request nobody answered, a count two days after its day. The server only
 * calls the two functions. It holds no grant on the tables behind them, so it
 * can remove nothing else.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { getDb } from "../db";
import type { Env } from "../env";

/**
 * How often one run asks again. The database removes at most 5,000 rows of a
 * kind for each ask, so that no ask is too long to finish; a run that still
 * removed something asks again, and what twenty asks leave waits for the next
 * run.
 */
export const APP_SWEEP_ASKS = 20;

async function sweep(db: SupabaseClient, name: "app_tokens_sweep" | "app_counts_sweep"): Promise<number> {
  let gone = 0;
  try {
    for (let asked = 0; asked < APP_SWEEP_ASKS; asked += 1) {
      const { data, error } = await db.rpc(name);
      if (error) throw new Error(`${name} failed: ${error.message}`);
      // Anything but a count is a database this server does not know.
      if (!Number.isInteger(data) || (data as number) < 0) throw new Error(`${name} answered something that is no count`);
      if (data === 0) break;
      gone += data as number;
    }
  } finally {
    // Also when a later ask failed: what the earlier ones removed is gone.
    if (gone > 0) console.log(`[connected apps] ${name}: ${gone} rows removed`);
  }
  return gone;
}

/** Ended tokens, the tokens of a disconnected app and unanswered Allow requests. Every hour. */
export function sweepAppTokens(env: Env, _now: Date = new Date(), db: SupabaseClient = getDb(env)): Promise<number> {
  return sweep(db, "app_tokens_sweep");
}

/** Counts whose day or hour ended two days ago. Once a day. */
export function sweepAppCounts(env: Env, _now: Date = new Date(), db: SupabaseClient = getDb(env)): Promise<number> {
  return sweep(db, "app_counts_sweep");
}
