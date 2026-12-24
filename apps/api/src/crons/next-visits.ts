import { getDb } from "../db";
import type { Env } from "../env";

/** Moves tasks whose visit is over on to the next one booked, so its reminder is planned. */
export async function startNextVisits(env: Env): Promise<void> {
  const { data, error } = await getDb(env).rpc("api_start_next_visits");
  if (error) throw new Error(`next visits failed: ${error.message}`);
  if (data > 0) console.log(`moved ${data} task(s) on to their next visit`);
}
