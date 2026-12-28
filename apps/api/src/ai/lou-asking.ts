/**
 * How many questions Lou answers at once (D267).
 *
 * A question holds the most it could cost out of the workspace's purse until it
 * ends, and reads through a handful of connections that every workspace shares.
 * So a person has a few questions running at most, and a workspace a few more.
 * The database counts them (lou_private.asking), since two questions can reach
 * two different servers. A question that cannot be counted is not run.
 *
 * The same row keeps what was taken from the purse for the question while it
 * runs. A person who closes the screen can stop the server half way, before it
 * puts back what it did not spend. The row then says the most the question can
 * have cost, and whoever clears it away puts the rest back. A question's purse
 * is settled by whoever takes its row away, so it is settled once.
 */
import type { getDb } from "../db";
import type { LouHolding, LouTook } from "./lou-spend";

type Db = ReturnType<typeof getDb>;

/** One person's questions at once: a second one asked before the first is back, or from a second screen. */
export const LOU_AT_ONCE_PERSON = 2;

/** A workspace's questions at once. With what one may cost, this is the most of a day's purse ever held by questions still running. */
export const LOU_AT_ONCE_WORKSPACE = 4;

export type LouLetIn =
  /** `id`: what the question is ended with. */
  | { readonly allowed: true; readonly id: string }
  /** `busy`: no room right now. `unknown`: the count could not be asked. */
  | { readonly allowed: false; readonly why: "busy" | "unknown" };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Let one question in, if this person and this workspace both have room. */
export async function louBegin(db: Db, companyId: string, userId: string): Promise<LouLetIn> {
  let answer;
  try {
    answer = await db.rpc("api_lou_asking_begin", {
      p_company_id: companyId,
      p_user_id: userId,
      p_person_limit: LOU_AT_ONCE_PERSON,
      p_workspace_limit: LOU_AT_ONCE_WORKSPACE,
    });
  } catch {
    return { allowed: false, why: "unknown" };
  }
  if (answer.error) return { allowed: false, why: "unknown" };
  const id: unknown = answer.data;
  if (id === null) return { allowed: false, why: "busy" };
  return typeof id === "string" && ID.test(id) ? { allowed: true, id } : { allowed: false, why: "unknown" };
}

/**
 * The question ended, however it ended. With `settled`, the purse is told in the same
 * step what it cost, if the question's row is still there. False when it could not be
 * said: the question then stops counting by itself after two minutes, and what it
 * cannot have spent is put back then.
 */
export async function louEnd(db: Db, id: string, settled?: { readonly taken: LouTook; readonly spentCents: number }): Promise<boolean> {
  // A cost nobody knows is all of what was taken.
  const known = settled !== undefined && Number.isFinite(settled.spentCents) && settled.spentCents >= 0;
  const change = settled === undefined ? null : (known ? settled.spentCents : settled.taken.takenCents) - settled.taken.takenCents;
  try {
    const answer = await db.rpc("api_lou_asking_end", { p_id: id, p_cents: change, p_day: settled?.taken.day ?? null });
    return !answer.error;
  } catch {
    return false;
  }
}

/** What one question keeps of its take, and how it is closed. */
export interface LouAsking extends LouHolding {
  /**
   * The last thing done for a question, whatever happened to it. One that took nothing
   * is ended. One that could not tell the purse what it cost tries once more. One of
   * which only a take is known is left as it is, to be cleared away and settled later.
   */
  readonly close: () => Promise<void>;
}

/** Keeps one question's take on its row while it runs. */
export function louHolding(db: Db, id: string): LouAsking {
  let took = false;
  let last: { readonly taken: LouTook; readonly spentCents: number } | null = null;
  let done = false;
  return {
    holds: async (taken, heldCents) => {
      took = true;
      // What cannot be an amount holds everything that was taken.
      const held = Number.isFinite(heldCents) && heldCents >= 0 ? Math.min(heldCents, taken.takenCents) : taken.takenCents;
      try {
        await db.rpc("api_lou_asking_holds", { p_id: id, p_taken: taken.takenCents, p_day: taken.day, p_held: held });
      } catch {
        // Then nothing is known of it, and all that was taken stays counted.
      }
    },
    ended: async (taken, spentCents) => {
      last = { taken, spentCents };
      done = await louEnd(db, id, last);
      return done;
    },
    close: async () => {
      if (done) return;
      if (last !== null) done = await louEnd(db, id, last);
      else if (!took) done = await louEnd(db, id);
    },
  };
}
