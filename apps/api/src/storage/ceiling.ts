import { getDb } from "../db";
import type { Env } from "../env";
import { reportHandledFailure } from "../observability/capture";

/** Early enough to look into it, or raise the ceiling, before uploads stop. */
const WARN_AT = 0.8;

/**
 * Counts again what the stored files add up to, and says so while there is still
 * room, for everybody and for each workspace (20261231230000).
 */
export async function settleStoredFilesTotal(env: Env): Promise<void> {
  const { data, error } = await getDb(env).rpc("settle_stored_files_total");
  if (error) throw new Error(`stored files total failed: ${error.message}`);
  const full = Number(data);
  if (full < WARN_AT) return;
  await reportHandledFailure(
    env,
    "stored-files-ceiling",
    new Error(`stored files are at ${Math.round(full * 100)}% of a ceiling where uploads stop`),
  );
}
