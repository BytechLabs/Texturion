/**
 * The limits of connected apps that are counted where the request arrives (D275).
 *
 * A counter there takes its number when the Worker is deployed, so there is one
 * counter for each step in `EDGE_STEPS_PER_MINUTE`, and a limit uses the one
 * with its number. The number is the limit's, from
 * packages/shared/data/app-limits.json: nothing here knows any limit by name.
 *
 * Nothing calls this yet.
 */
import { appLimit, effectiveAppLimit } from "@loonext/shared";
import type { AppLimitId, EDGE_STEPS_PER_MINUTE } from "@loonext/shared";

import type { Env } from "../env";
import { requiresAppRequestCounters } from "../environments/policy";

type Step = (typeof EDGE_STEPS_PER_MINUTE)[number];

/** The counter for each step. A step without one here does not compile. */
export const APP_COUNTER_OF_STEP = Object.freeze({
  10: "APP_COUNT_10_PER_MINUTE",
  60: "APP_COUNT_60_PER_MINUTE",
  300: "APP_COUNT_300_PER_MINUTE",
  600: "APP_COUNT_600_PER_MINUTE",
} as const satisfies Record<Step, keyof Env>);

/** The minute every one of these is counted over, which is the period wrangler.jsonc gives the counters. */
export const APP_EDGE_WINDOW_SECONDS = 60;

export type AppEdgeTake =
  | { readonly allowed: true }
  /** The counter says only yes or no, so this is the whole minute: the longest wait, never too short. */
  | { readonly allowed: false; readonly retryAfterSeconds: number };

const ALLOWED: AppEdgeTake = Object.freeze({ allowed: true });
const REFUSED: AppEdgeTake = Object.freeze({ allowed: false, retryAfterSeconds: APP_EDGE_WINDOW_SECONDS });

/**
 * Count one request against one limit, for one holder of it.
 *
 * `whose` is what the limit is counted for: a token's hash, a connection's id, a
 * workspace's id. `row` is the number a row in the database sets for it, when
 * there is one; it is held to the limit's own highest number here, never trusted.
 *
 * A row of zero means none, here as in the database, and refuses without a
 * count. Any other row that is not a step is not believed, and the limit's own
 * number holds.
 *
 * Anything that is our own mistake throws: a limit that is not counted here by
 * the minute, a number with no counter, and anywhere but a laptop a counter that
 * is not bound. A request that cannot be counted is not answered.
 */
export async function appEdgeTake(env: Env, id: AppLimitId, whose: string, row: unknown = null): Promise<AppEdgeTake> {
  const limit = appLimit(id);
  if (limit.counted_in !== "edge" || limit.per !== "minute") {
    throw new Error(`${limit.id} is not counted where the request arrives, by the minute`);
  }
  if (typeof whose !== "string" || !/^[\w-]{1,100}$/.test(whose)) {
    throw new TypeError(`${limit.id} is counted for somebody, and this names nobody`);
  }

  if (row === 0) return REFUSED;

  // Whether a workspace is in its first 14 days is not known here, so a limit
  // with a lower number for those days would get the lower one.
  const { value } = effectiveAppLimit(limit.id, row, { inFirst14Days: true });
  if (!Object.hasOwn(APP_COUNTER_OF_STEP, value)) throw new Error(`${limit.id} has a number with no counter: ${value}`);
  const name = APP_COUNTER_OF_STEP[value as Step];

  const counter = env[name];
  if (!counter) {
    if (requiresAppRequestCounters(env)) throw new Error(`${name} is not bound`);
    return ALLOWED;
  }
  // Only a plain yes is a yes, whatever the counter is typed to answer.
  const answer: unknown = await counter.limit({ key: `${limit.id}:${whose}` });
  return (answer as { success?: unknown } | null)?.success === true ? ALLOWED : REFUSED;
}
