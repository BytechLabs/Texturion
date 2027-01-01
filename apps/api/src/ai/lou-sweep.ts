/**
 * What Lou proposed does not outstay its use (D267, D324).
 *
 * A proposal can hold words that are a customer's. The database says what may
 * go: a proposal a month after it was written. It also removes a workspace's
 * proposals by itself when a customer is erased or the workspace closes. The
 * server only asks for the sweep, once a day, and holds no grant on the table
 * behind it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { getDb } from "../db";
import type { Env } from "../env";

/**
 * How often one run asks again. The database removes at most 5,000 proposals
 * for each ask, so that no ask is too long to finish; a run that still removed
 * something asks again, and what twenty asks leave waits for the next run.
 */
export const LOU_SWEEP_ASKS = 20;

/** Proposals written more than a month ago. Once a day. */
export async function sweepLouProposals(env: Env, _now: Date = new Date(), db: SupabaseClient = getDb(env)): Promise<number> {
  let gone = 0;
  try {
    for (let asked = 0; asked < LOU_SWEEP_ASKS; asked += 1) {
      const { data, error } = await db.rpc("api_lou_sweep_proposals");
      if (error) throw new Error(`api_lou_sweep_proposals failed: ${error.message}`);
      // Anything but a count is a database this server does not know.
      if (!Number.isInteger(data) || (data as number) < 0) throw new Error("api_lou_sweep_proposals answered something that is no count");
      if (data === 0) break;
      gone += data as number;
    }
  } finally {
    // Also when a later ask failed: what the earlier ones removed is gone.
    if (gone > 0) console.log(`[lou] api_lou_sweep_proposals: ${gone} rows removed`);
  }
  return gone;
}
