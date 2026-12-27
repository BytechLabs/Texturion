/**
 * Lou's purse: what a workspace may spend on Lou in a day and in a month (D267).
 *
 * Nobody sees credits. A workspace has one purse that everybody in it shares, so
 * one person can use all of it on a day the others use none. The ceilings are in
 * real cost, which is what makes the bill knowable: a workspace cannot cost more
 * in a month than its plan's ceiling, whatever anybody asks Lou.
 *
 * Before a request runs, the most it could cost is taken from the purse, and
 * afterwards what it did not use is put back. Anything that goes wrong on the way
 * to the purse means no: a request that cannot be counted is not run.
 */
import type { PlanId } from "../billing/plans";
import type { getDb } from "../db";

type Db = ReturnType<typeof getDb>;

/** The most one request may cost, in cents. A usual one costs about a fifth of a cent. */
export const LOU_REQUEST_CENTS = 3;

export interface LouCeiling {
  readonly dayCents: number;
  readonly monthCents: number;
}

/** What a workspace on each plan may spend on Lou. The month is the promise, the day stops a runaway. */
export const LOU_CEILINGS: Readonly<Record<PlanId, LouCeiling>> = {
  starter: { dayCents: 75, monthCents: 500 },
  pro: { dayCents: 250, monthCents: 1500 },
};

export type LouTaken =
  /** `day`: the day in UTC it was counted on, as the database said it. The same day is settled. */
  | { readonly allowed: true; readonly takenCents: number; readonly day: string }
  /** `day` or `month`: which ceiling is reached. `unknown`: the purse could not be asked. */
  | { readonly allowed: false; readonly why: "day" | "month" | "unknown" };

/** What was taken for one request, and the day it was counted on. */
export interface LouTook {
  readonly takenCents: number;
  readonly day: string;
}

/**
 * Where a request's take is kept while it runs. A request can be cut off before it
 * settles: the person closes the screen and the server is stopped. What is kept here
 * lets whoever clears the request away put back what it cannot have spent. With this,
 * the purse is settled through it and nowhere else, so a request is settled once.
 * Neither call throws.
 */
export interface LouHolding {
  /** Before each turn of the model: the most the request can have cost if it is cut off from here on. */
  readonly holds: (taken: LouTook, heldCents: number) => Promise<void>;
  /** The request ended and cost this. False when the purse could not be told. */
  readonly ended: (taken: LouTook, spentCents: number) => Promise<boolean>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function amount(value: unknown): number | null {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= 0 ? number : null;
}

/** Take the most one request could cost. Says no when it does not fit, or when the purse cannot be asked. */
export async function louTake(db: Db, companyId: string, plan: PlanId, cents: number = LOU_REQUEST_CENTS): Promise<LouTaken> {
  const ceiling = Object.hasOwn(LOU_CEILINGS, plan) ? LOU_CEILINGS[plan] : undefined;
  if (ceiling === undefined || !Number.isFinite(cents) || cents <= 0) return { allowed: false, why: "unknown" };
  let answer;
  try {
    answer = await db.rpc("api_lou_spend_take", {
      p_company_id: companyId,
      p_cents: cents,
      p_day_limit: ceiling.dayCents,
      p_month_limit: ceiling.monthCents,
    });
  } catch {
    return { allowed: false, why: "unknown" };
  }
  if (answer.error) return { allowed: false, why: "unknown" };
  const row = (Array.isArray(answer.data) ? answer.data[0] : answer.data) as
    | { allowed?: unknown; day_cents?: unknown; month_cents?: unknown; taken_on?: unknown }
    | null
    | undefined;
  if (row?.allowed === true) {
    // Taken, but with no day to settle it on: all of it stays counted, and nothing is asked of the model.
    if (typeof row.taken_on !== "string" || !DAY.test(row.taken_on)) return { allowed: false, why: "unknown" };
    return { allowed: true, takenCents: cents, day: row.taken_on };
  }
  if (row?.allowed !== false) return { allowed: false, why: "unknown" };
  const month = amount(row.month_cents);
  // The month is named when it is the one in the way, since it lasts longer.
  return { allowed: false, why: month !== null && month + cents > ceiling.monthCents ? "month" : "day" };
}

/**
 * After the request: put back what was taken and not spent, or count what it cost
 * beyond that, on the day it was taken. Returns false when the purse could not be
 * told, in which case the whole of what was taken stays counted, which is the safe
 * way to be wrong.
 */
export async function louSettle(
  db: Db,
  companyId: string,
  taken: { readonly takenCents: number; readonly day: string },
  spentCents: number,
): Promise<boolean> {
  const spent = Number.isFinite(spentCents) && spentCents >= 0 ? spentCents : taken.takenCents;
  const change = spent - taken.takenCents;
  if (change === 0) return true;
  try {
    const answer = await db.rpc("api_lou_spend_settle", { p_company_id: companyId, p_cents: change, p_day: taken.day });
    return !answer.error;
  } catch {
    return false;
  }
}
