/**
 * How many questions Lou answers at once (D267).
 *
 * A question holds the most it could cost out of the workspace's purse until it
 * ends, and reads through a handful of connections that every workspace shares.
 * So a person has a few questions running at most, and a workspace a few more.
 * The database counts them (lou_private.asking), since two questions can reach
 * two different servers. A question that cannot be counted is not run.
 */
import type { getDb } from "../db";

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

/** The question ended, however it ended. One that cannot say so stops counting by itself after two minutes. */
export async function louEnd(db: Db, id: string): Promise<void> {
  try {
    await db.rpc("api_lou_asking_end", { p_id: id });
  } catch {
    // It stops counting by itself.
  }
}
