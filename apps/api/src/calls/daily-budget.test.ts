import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UNIT_COST_CENTS } from "../billing/costs";
import { DAILY_CALL_BUDGET_CENTS } from "../billing/plans";
import { getDb } from "../db";
import { opsNotice } from "../observability/capture";
import type * as Capture from "../observability/capture";
import { FakeRest } from "../telnyx/test-support";
import { TELNYX_DAILY_SPEND_LIMIT_USD } from "../telnyx/spend-limits";
import { completeEnv, stubFetch } from "../test/support";
import {
  callCostCents,
  companyOverDailyCallBudget,
  hoursUntilBudgetResets,
  runDailyCallSpendJob,
} from "./daily-budget";

vi.mock("../observability/capture", async (original) => ({
  ...(await original<typeof Capture>()),
  opsNotice: vi.fn(async () => {}),
}));

const COMPANY = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-28T15:00:00Z");

function world(totals: Partial<Record<"company" | "all", [number, number]>>) {
  const env = completeEnv();
  const rest = new FakeRest(env);
  rest.table("usage_alerts", {}, [["company_id", "period_start", "metric", "threshold"]]);
  const asked: Record<string, unknown>[] = [];
  rest.rpc("api_outbound_calls_since", (args) => {
    asked.push(args);
    const [companyCalls, companySeconds] = totals.company ?? [0, 0];
    const [allCalls, allSeconds] = totals.all ?? [companyCalls, companySeconds];
    return [
      {
        company_calls: companyCalls,
        company_seconds: companySeconds,
        all_calls: allCalls,
        all_seconds: allSeconds,
      },
    ];
  });
  stubFetch(rest.route());
  const over = (plan: "starter" | "pro" = "starter", liveSeconds = 0) =>
    companyOverDailyCallBudget(env, getDb(env), { companyId: COMPANY, plan, liveSeconds }, NOW);
  return { env, rest, asked, over };
}

beforeEach(() => {
  vi.mocked(opsNotice).mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the daily call budget", () => {
  it("keeps every plan well under the carrier's shared limit", () => {
    for (const cents of Object.values(DAILY_CALL_BUDGET_CENTS)) {
      expect(cents).toBeLessThanOrEqual(TELNYX_DAILY_SPEND_LIMIT_USD * 100 * 0.4);
      // Room for a busy day by hand: 40 two-minute calls.
      expect(cents).toBeGreaterThan(callCostCents(40, 40 * 120));
    }
    expect(callCostCents(1, 60)).toBe(UNIT_COST_CENTS.voiceTransfer + UNIT_COST_CENTS.voiceMinute);
  });

  it("counts from midnight UTC", async () => {
    const w = world({ company: [3, 300] });
    await expect(w.over()).resolves.toBe(false);
    expect(w.asked[0]).toEqual({
      p_since: "2026-12-28T00:00:00.000Z",
      p_company_id: COMPANY,
    });
    expect(hoursUntilBudgetResets(NOW)).toBe(9);
  });

  it("refuses the call that would pass it, and tells the team once", async () => {
    const w = world({ company: [60, 0] });
    await expect(w.over("starter")).resolves.toBe(true);
    await expect(w.over("starter")).resolves.toBe(true);
    await expect(w.over("pro")).resolves.toBe(false);
    expect(opsNotice).toHaveBeenCalledTimes(1);
  });

  it("leaves room for calls still going on", async () => {
    const w = world({ company: [59, 0] });
    await expect(w.over()).resolves.toBe(false);
    await expect(w.over("starter", 120)).resolves.toBe(true);
  });

  it("lets the call through when the count fails", async () => {
    const env = completeEnv();
    stubFetch((url) =>
      url.pathname.startsWith("/rest/v1/")
        ? Response.json({ message: "down" }, { status: 500 })
        : undefined,
    );
    await expect(
      companyOverDailyCallBudget(env, getDb(env), {
        companyId: COMPANY,
        plan: "starter",
        liveSeconds: 0,
      }),
    ).resolves.toBe(false);
  });

  it("tells the team when a call takes everybody past half the shared limit", async () => {
    await world({ company: [1, 0], all: [123, 0] }).over();
    expect(opsNotice).not.toHaveBeenCalled();
    await world({ company: [1, 0], all: [124, 0] }).over();
    expect(opsNotice).toHaveBeenCalledTimes(1);
  });

  it.each([
    [100, 0],
    [130, 1],
    [220, 1],
  ])("the hourly job reports %i calls %i times", async (calls, notices) => {
    await runDailyCallSpendJob(world({ all: [calls, 0] }).env, NOW);
    expect(opsNotice).toHaveBeenCalledTimes(notices);
  });
});
