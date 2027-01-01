/**
 * What is true right now, which the events alone can't say: how much the files weigh, and
 * the calls the record still shows open. Once an hour, totals only, so PostHog never needs
 * a way into the database.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { getDb } from "../db";
import type { Env } from "../env";
import { captureEvent, SYSTEM_DISTINCT_ID } from "./capture";

export async function sendOpsSnapshot(
  env: Env,
  _now: Date = new Date(),
  db: SupabaseClient = getDb(env),
): Promise<void> {
  const { data, error } = await db.rpc("api_ops_snapshot");
  if (error) throw new Error(`ops snapshot read failed: ${error.message}`);
  const { files, file_bytes, calls_open, calls_stuck } = data as Record<string, number>;
  await captureEvent(env, "ops_snapshot", SYSTEM_DISTINCT_ID, {
    files,
    file_bytes,
    calls_open,
    calls_stuck,
  });
}
