import type { SupabaseClient } from "@supabase/supabase-js";

import { UNIT_COST_CENTS } from "../billing/costs";
import { DAILY_CALL_BUDGET_CENTS } from "../billing/plans";
import type { PlanId } from "../billing/plans";
import { sendLedgered, usageAlertLedger } from "../billing/send-ledgered";
import { getDb } from "../db";
import type { Env } from "../env";
import { opsNotice, reportHandledFailure } from "../observability/capture";
import { TELNYX_DAILY_SPEND_LIMIT_USD } from "../telnyx/spend-limits";

/**
 * What outbound calls may cost in one UTC day.
 *
 * Every workspace dials through one carrier profile with one daily spending
 * limit, and the carrier refuses everybody's calls once it is used up. So each
 * workspace has its own smaller budget, and the team hears before the shared
 * limit is reached. Priced from the cost table: a fee per dial plus talk time.
 */
const SHARED_LIMIT_CENTS = TELNYX_DAILY_SPEND_LIMIT_USD * 100;
const SHARED_NOTICE_PERCENTS = [80, 50] as const;

interface CallTotals {
  company_calls: number;
  company_seconds: number;
  all_calls: number;
  all_seconds: number;
}

function utcDayStart(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export function callCostCents(calls: number, seconds: number): number {
  return (
    calls * UNIT_COST_CENTS.voiceTransfer +
    (seconds / 60) * UNIT_COST_CENTS.voiceMinute
  );
}

async function todaysCalls(
  db: SupabaseClient,
  now: Date,
  companyId: string | null,
): Promise<CallTotals> {
  const { data, error } = await db.rpc("api_outbound_calls_since", {
    p_since: utcDayStart(now).toISOString(),
    p_company_id: companyId,
  });
  if (error) throw new Error(`daily call total failed: ${error.message}`);
  const row = (data as CallTotals[] | null)?.[0];
  if (!row) throw new Error("daily call total returned no row");
  return {
    company_calls: Number(row.company_calls),
    company_seconds: Number(row.company_seconds),
    all_calls: Number(row.all_calls),
    all_seconds: Number(row.all_seconds),
  };
}

async function noticeSharedSpend(env: Env, cents: number): Promise<void> {
  const reached = SHARED_NOTICE_PERCENTS.find(
    (percent) => cents >= (SHARED_LIMIT_CENTS * percent) / 100,
  );
  if (!reached) return;
  await opsNotice(env, {
    key: "daily-call-spend",
    level: reached >= 80 ? "error" : "warning",
    summary: `Outbound calls have used ${reached}% of the carrier's daily spending limit`,
    detail: `About $${(cents / 100).toFixed(2)} of $${TELNYX_DAILY_SPEND_LIMIT_USD} so far today (UTC).`,
    action:
      "Check today's calls by workspace. If the traffic is real, raise daily_spend_limit on the outbound voice profile.",
  });
}

/**
 * True when one more call would take this workspace past today's budget. A
 * failed count lets the call through: refusing a customer's call over a broken
 * query is worse than the fee, and the carrier's own limit still stands.
 */
export async function companyOverDailyCallBudget(
  env: Env,
  db: SupabaseClient,
  input: { companyId: string; plan: PlanId; liveSeconds: number },
  now: Date = new Date(),
): Promise<boolean> {
  const { companyId, plan, liveSeconds } = input;
  try {
    const totals = await todaysCalls(db, now, companyId);
    const shared = callCostCents(totals.all_calls, totals.all_seconds);
    const dial = callCostCents(1, 0);
    const crossed = SHARED_NOTICE_PERCENTS.some((percent) => {
      const line = (SHARED_LIMIT_CENTS * percent) / 100;
      return shared < line && shared + dial >= line;
    });
    if (crossed) await noticeSharedSpend(env, shared + dial);

    const spent = callCostCents(
      totals.company_calls,
      totals.company_seconds + liveSeconds,
    );
    if (spent + dial <= DAILY_CALL_BUDGET_CENTS[plan]) return false;
    await noticeBudgetReached(env, db, companyId, plan, now);
    return true;
  } catch (error) {
    void reportHandledFailure(env, "daily-call-budget", error, {
      ids: { companyId },
    });
    return false;
  }
}

/** Once per workspace per day. Never decides whether the call is refused. */
async function noticeBudgetReached(
  env: Env,
  db: SupabaseClient,
  companyId: string,
  plan: PlanId,
  now: Date,
): Promise<void> {
  try {
    await sendLedgered({
      ...usageAlertLedger(db, {
        company_id: companyId,
        period_start: utcDayStart(now).toISOString(),
        metric: "voice_daily",
        threshold: 100,
      }),
      send: async () => {
        await opsNotice(env, {
          key: "workspace-call-budget",
          summary: "A workspace reached its daily call budget",
          detail: `Workspace ${companyId} on ${plan}: calling out is refused until midnight UTC.`,
          action: "Look at its calls today. If they are real, the plan's daily budget is too low.",
        });
        return true;
      },
    });
  } catch (error) {
    void reportHandledFailure(env, "daily-call-budget-notice", error, {
      ids: { companyId },
    });
  }
}

/** Hourly: tell the team while the shared limit is at or past 50% or 80%. */
export async function runDailyCallSpendJob(
  env: Env,
  now: Date = new Date(),
): Promise<void> {
  const totals = await todaysCalls(getDb(env), now, null);
  await noticeSharedSpend(env, callCostCents(totals.all_calls, totals.all_seconds));
}

export function hoursUntilBudgetResets(now: Date = new Date()): number {
  const next = utcDayStart(now).getTime() + 24 * 60 * 60 * 1000;
  return Math.max(1, Math.ceil((next - now.getTime()) / (60 * 60 * 1000)));
}
