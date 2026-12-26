/**
 * Usage-alert job suite (SPEC §2, §9, §11): the 80/100% percent arms
 * (segments, voice, egress) computed against real usage sums, plus the #121
 * storage_abuse arm (absolute GB tiers over TOTAL stored bytes: a customer
 * email, storage never blocks). One email and one `usage_threshold_crossed`
 * event per (company, period, metric, threshold) via the usage_alerts ledger.
 * Real product code with only global fetch stubbed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { recordSpendingCapRefusal, runUsageAlertsJob } from "./usage-alerts";
import { endpoint, makeHarness } from '../test/billing-support';
import type { Harness, StubEndpoint } from '../test/billing-support';
import { completeEnv, stubFetch } from "../test/support";
import { eventsCaptured, resetCaptures } from "../test/capture-mock";

vi.mock(import("../observability/capture"), async () =>
  (await import("../test/capture-mock")).captureModuleMock(),
);

/** The `usage_threshold_crossed` events for one metric, as `[threshold, properties]`. */
function crossings(metric: string): [unknown, Record<string, unknown>][] {
  return eventsCaptured("usage_threshold_crossed")
    .filter((event) => event.properties.metric === metric)
    .map((event) => [event.properties.threshold, event.properties]);
}

const env = completeEnv();
const COMPANY_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const PERIOD_START = "2026-06-15T00:00:00.000Z";
/** #449: midpoint between the 60-day and 30-day probes, for telling them apart. */
const RECENT_PROBE_BOUNDARY = "2026-06-01T00:00:00.000Z";
/** Fixed job clock: 30d back is 2026-06-16, 60d back is 2026-05-17. */
const NOW = "2026-07-16T00:00:00.000Z";

interface UsageState {
  /** Sum api_period_segments reports for the company. */
  used: number;
  /** Ledger keys already present, `${metric}:${threshold}` (e.g. "segments:80"). */
  ledger: Set<string>;
  plan?: "starter" | "pro";
  /**
   * api_storage_usage bytes — the #121 storage_abuse arm SUMS both figures
   * against the absolute tiers (default 0 → no storage alert).
   */
  mmsBytes?: number;
  attachmentBytes?: number;
  /** api_period_forward_seconds (D36 — default 0 → no voice alerts). */
  voiceSeconds?: number;
  /** api_period_egress_bytes (default 0 → no egress alerts). */
  egressBytes?: number;
  /** #448 api_period_forwarded_calls (default 0 → no dial alert). */
  dials?: number;
  /** #448: the cap the dial ceilings scale with (default 3x). */
  capMultiplier?: number;
  /** #449 api_period_inbound_segments (default 0 → no inbound alert). */
  inboundSegments?: number;
  /** #449: what the trailing-baseline probes report, oldest window first. */
  inboundTrailing?: [number, number];
}

function usageEndpoints(state: UsageState): StubEndpoint[] {
  return [
    endpoint("GET", /\/rest\/v1\/companies/, () => [
      {
        id: COMPANY_ID,
        name: "Acme Plumbing",
        plan: state.plan ?? "starter",
        current_period_start: PERIOD_START,
        overage_cap_multiplier: state.capMultiplier ?? 3,
      },
    ]),
    // #304: the three period sums are now ONE window read.
    endpoint("POST", /\/rest\/v1\/rpc\/api_usage_window/, () => [
      {
        outbound_segments: state.used,
        inbound_segments: state.inboundSegments ?? 0,
        forward_seconds: state.voiceSeconds ?? 0,
        reported_segments: state.used,
        unreported_segments: 0,
      },
    ]),
    endpoint("POST", /\/rest\/v1\/rpc\/api_period_segments/, () => state.used),
    endpoint("POST", /\/rest\/v1\/rpc\/api_storage_usage/, () => ({
      attachments_bytes: state.attachmentBytes ?? 0,
      mms_bytes: state.mmsBytes ?? 0,
    })),
    endpoint(
      "POST",
      /\/rest\/v1\/rpc\/api_period_forward_seconds/,
      () => state.voiceSeconds ?? 0,
    ),
    endpoint(
      "POST",
      /\/rest\/v1\/rpc\/api_period_egress_bytes/,
      () => state.egressBytes ?? 0,
    ),
    endpoint(
      "POST",
      /\/rest\/v1\/rpc\/api_period_forwarded_calls/,
      () => state.dials ?? 0,
    ),
    // #449: the period sum and the two trailing-baseline probes all hit the
    // same RPC; they are told apart by p_since (the period start vs a rolling
    // window), which is also what the production code relies on.
    endpoint("POST", /\/rest\/v1\/rpc\/api_period_inbound_segments/, (call) => {
      const body = call.json() as { p_since: string };
      if (body.p_since === PERIOD_START) return state.inboundSegments ?? 0;
      const [older, recent] = state.inboundTrailing ?? [0, 0];
      // The 60-day probe is the earlier timestamp of the two.
      return body.p_since < RECENT_PROBE_BOUNDARY ? older : recent;
    }),
    // #134/D42: NO company_modules stub — the voice arm reads plan allowances
    // for everyone now (a module read would fail loudly as unstubbed).
    endpoint("POST", /\/rest\/v1\/usage_alerts/, (call) => {
      const row = call.json() as { metric: string; threshold: number };
      const key = `${row.metric}:${row.threshold}`;
      if (state.ledger.has(key)) return [];
      state.ledger.add(key);
      return [{ company_id: COMPANY_ID }];
    }),
    endpoint("GET", /\/rest\/v1\/push_subscriptions/, () => []),
    endpoint("GET", /\/rest\/v1\/company_members/, () => [
      { user_id: "11111111-1111-4111-8111-111111111111" },
    ]),
    endpoint("GET", /\/rest\/v1\/profiles/, () => []),
    endpoint("GET", /\/auth\/v1\/admin\/users\//, () => ({
      id: "11111111-1111-4111-8111-111111111111",
      email: "owner@example.com",
    })),
    endpoint("POST", /\/rest\/v1\/email_ledger/, (call) => [call.json()]),
    endpoint("POST", /api\.resend\.com\/emails/, () => ({ id: "email_1" })),
  ];
}

/** Bytes per GB (the #121 abuse tiers and the egress pool are stated in GB). */
const GB = 1024 * 1024 * 1024;

function run(state: UsageState): { harness: Harness; done: Promise<void> } {
  const harness = makeHarness(usageEndpoints(state));
  stubFetch(harness.route);
  // #449: a fixed clock so the trailing-baseline probe windows are stable.
  return { harness, done: runUsageAlertsJob(env, new Date(NOW)) };
}

function sentEmails(
  harness: Harness,
): { subject: string; to: string[]; text: string }[] {
  return harness
    .callsTo("POST", /api\.resend\.com/)
    .map((call) => call.json() as { subject: string; to: string[]; text: string });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetCaptures();
});

describe("runUsageAlertsJob (SPEC §9 usage-alert check)", () => {
  it("below 80% of the included quota: no ledger writes, no email", async () => {
    const state: UsageState = { used: 399, ledger: new Set() }; // 500 included
    const { harness, done } = run(state);
    await done;
    expect(harness.callsTo("POST", /usage_alerts/)).toHaveLength(0);
    expect(sentEmails(harness)).toHaveLength(0);
  });

  it("crossing 80% (starter: 400 of 500) sends exactly the 80% alert", async () => {
    const state: UsageState = { used: 400, ledger: new Set() };
    const { harness, done } = run(state);
    await done;
    const emails = sentEmails(harness);
    expect(emails).toHaveLength(1);
    expect(emails[0].subject).toContain("80%");
    expect(emails[0].to).toEqual(["owner@example.com"]);
    expect(state.ledger).toEqual(new Set(["segments:80"]));
  });

  it("retries only the failed language when a bilingual usage alert partly delivers", async () => {
    const owner = "11111111-1111-4111-8111-111111111111";
    const admin = "22222222-2222-4222-8222-222222222222";
    const state: UsageState = { used: 400, ledger: new Set() };
    const delivered = new Set<string>();
    let failFrench = true;
    const harness = makeHarness([
      endpoint("GET", /\/rest\/v1\/company_members/, () => [{ user_id: owner }, { user_id: admin }]),
      endpoint("GET", /\/rest\/v1\/profiles/, () => [{ user_id: admin, locale: "fr-CA" }]),
      endpoint("GET", /\/auth\/v1\/admin\/users\//, ({ url }) => {
        const id = url.pathname.split("/").at(-1);
        return { id, email: id === owner ? "owner@example.com" : "admin@example.com" };
      }),
      endpoint("POST", /\/rest\/v1\/email_ledger/, (call) => {
        const row = call.json() as { email_key: string };
        if (delivered.has(row.email_key)) return [];
        delivered.add(row.email_key);
        return [row];
      }),
      endpoint("DELETE", /\/rest\/v1\/email_ledger/, ({ url }) => {
        delivered.delete(url.searchParams.get("email_key")?.slice(3) ?? "");
        return [];
      }),
      endpoint("DELETE", /\/rest\/v1\/usage_alerts/, () => {
        state.ledger.delete("segments:80");
        return [];
      }),
      endpoint("POST", /api\.resend\.com\/emails/, (call) => {
        const email = call.json() as { to: string[] };
        if (failFrench && email.to.includes("admin@example.com")) return new Response(null, { status: 500 });
        return { id: "sent" };
      }),
      ...usageEndpoints(state),
    ]);
    stubFetch(harness.route);
    await expect(runUsageAlertsJob(env, new Date(NOW))).rejects.toThrow("usage-alert job failed");
    failFrench = false;
    await runUsageAlertsJob(env, new Date(NOW));

    const emails = sentEmails(harness);
    expect(emails.filter(({ to }) => to.includes("owner@example.com"))).toHaveLength(1);
    expect(emails.filter(({ to }) => to.includes("admin@example.com"))).toHaveLength(2);
    expect(emails.at(-1)).toMatchObject({
      subject: expect.stringContaining("80 %"),
      text: expect.stringContaining("Consulter votre utilisation"),
      html: expect.stringContaining('<html lang="fr-CA">'),
    });
  });

  it("re-running with the 80% ledger row present sends nothing (PK idempotency)", async () => {
    const state: UsageState = { used: 450, ledger: new Set(["segments:80"]) };
    const { harness, done } = run(state);
    await done;
    expect(sentEmails(harness)).toHaveLength(0);
  });

  it("at 100% both thresholds are recorded and emailed once each", async () => {
    const state: UsageState = { used: 500, ledger: new Set() };
    const { harness, done } = run(state);
    await done;
    const subjects = sentEmails(harness).map((email) => email.subject);
    expect(subjects).toHaveLength(2);
    expect(subjects[0]).toContain("80%");
    expect(subjects[1]).toContain("all 500 included messages");
    expect(state.ledger).toEqual(new Set(["segments:80", "segments:100"]));

    // Converged: the next run is a pure no-op.
    const again = run(state);
    await again.done;
    expect(sentEmails(again.harness)).toHaveLength(0);
  });

  it("thresholds follow the plan quota (pro: 2000 of 2500 = 80%)", async () => {
    const state: UsageState = { used: 2000, ledger: new Set(), plan: "pro" };
    const { harness, done } = run(state);
    await done;
    expect(sentEmails(harness)).toHaveLength(1);
    expect(state.ledger).toEqual(new Set(["segments:80"]));
  });

  it("warns at 90% of the spending cap and alerts on the first refusal", async () => {
    const state: UsageState = { used: 1350, ledger: new Set() };
    const sweep = run(state);
    await sweep.done;
    expect(state.ledger.has("segments_cap:90")).toBe(true);
    expect(state.ledger.has("segments_cap:100")).toBe(false);
    expect(sentEmails(sweep.harness).map(({ subject }) => subject))
      .toContain("Texting is near the spending cap");

    const harness = makeHarness(usageEndpoints(state));
    stubFetch(harness.route);
    await recordSpendingCapRefusal(env, COMPANY_ID, "segments_cap");
    await recordSpendingCapRefusal(env, COMPANY_ID, "segments_cap");

    expect(state.ledger.has("segments_cap:100")).toBe(true);
    expect(sentEmails(harness).map(({ subject }) => subject)).toEqual(["Texting paused"]);
  });

  it("total stored bytes below the 25 GB abuse tier: no alert, and no budget resolution remains (#121)", async () => {
    // 20 GB attachments + 4 GB MMS = 24 GB total — under the first tier.
    // (Under the RETIRED per-budget arms this would already have alerted;
    // #121 replaced them with absolute tiers over the SUM.)
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      attachmentBytes: 20 * GB,
      mmsBytes: 4 * GB,
    };
    const { harness, done } = run(state);
    await done;
    expect(sentEmails(harness)).toHaveLength(0);
    expect(harness.callsTo("POST", /usage_alerts/)).toHaveLength(0);
  });

  it("crossing 25 GB (summed attachments + MMS) sends the friendly customer note and one event (#121)", async () => {
    // 15 GB files + 10 GB pictures = exactly 25 GB — at the tier counts as
    // crossed (>=), and it is the SUM that matters, not either pool alone.
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      attachmentBytes: 15 * GB,
      mmsBytes: 10 * GB,
    };
    const { harness, done } = run(state);
    await done;
    const emails = sentEmails(harness);
    expect(emails).toHaveLength(1);
    // Customer copy: friendly, and it names the plan's ceiling, to owner/admins.
    expect(emails[0].subject).toBe("A note about Acme Plumbing's storage");
    expect(emails[0].to).toEqual(["owner@example.com"]);
    expect(emails[0].text).toContain("nothing is ever deleted automatically");
    // The event rides the SAME ledger claim, under the workspace.
    expect(crossings("storage_abuse")).toEqual([
      [25, { metric: "storage_abuse", threshold: 25, stored_gb: 25 }],
    ]);
    expect(eventsCaptured("usage_threshold_crossed")[0].distinctId).toBe(COMPANY_ID);
    // ONE ledger row: metric storage_abuse, threshold = the GB tier.
    expect(state.ledger).toEqual(new Set(["storage_abuse:25"]));

    // Second run in the same period: the ledger row suppresses both.
    resetCaptures();
    const again = run(state);
    await again.done;
    expect(sentEmails(again.harness)).toHaveLength(0);
    expect(crossings("storage_abuse")).toEqual([]);
  });

  it("a runaway tenant crossing multiple tiers in one run records one row per tier (#121)", async () => {
    // 70 + 50 = 120 GB total: crosses 25, 50, and 100 — not 200/400.
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      attachmentBytes: 70 * GB,
      mmsBytes: 50 * GB,
    };
    const { harness, done } = run(state);
    await done;
    const emails = sentEmails(harness);
    // Three crossings, escalating tiers in order.
    expect(emails).toHaveLength(3);
    expect(crossings("storage_abuse").map(([threshold]) => threshold)).toEqual([25, 50, 100]);
    expect(state.ledger).toEqual(
      new Set(["storage_abuse:25", "storage_abuse:50", "storage_abuse:100"]),
    );

    // Converged: the next run in the same period is a pure no-op.
    const again = run(state);
    await again.done;
    expect(sentEmails(again.harness)).toHaveLength(0);
  });

  it("voice minutes at 100% (starter: 2,500 min) sends both forwarded-minute alerts (D36)", async () => {
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      voiceSeconds: 2500 * 60,
    };
    const { harness, done } = run(state);
    await done;
    const emails = sentEmails(harness);
    const subjects = emails.map((email) => email.subject);
    expect(subjects).toHaveLength(2);
    expect(subjects[0]).toContain("80% of its included calling minutes");
    expect(subjects[1]).toContain("all 2500 included calling minutes");
    // D36: the copy promises billed overage up to the cap — never a silent
    // pause at the allowance, and never a surprise bill.
    expect(emails[1].text).toContain("billed at 1¢ each");
    expect(emails[1].text).toContain("up to your spending cap");
    expect(state.ledger).toEqual(
      new Set(["voice_minutes:80", "voice_minutes:100"]),
    );
  });

  it("voice thresholds follow the plan allowance (pro: 4,800 of 6,000 = 80%)", async () => {
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      plan: "pro",
      voiceSeconds: 4800 * 60,
    };
    const { harness, done } = run(state);
    await done;
    const emails = sentEmails(harness);
    expect(emails).toHaveLength(1);
    expect(emails[0].subject).toContain("80% of its included calling minutes");
    expect(state.ledger).toEqual(new Set(["voice_minutes:80"]));
  });

  it("voice minutes below 80% sends nothing", async () => {
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      voiceSeconds: 1000 * 60, // 1,000 of 2,500 min (starter allowance)
    };
    const { harness, done } = run(state);
    await done;
    expect(sentEmails(harness)).toHaveLength(0);
  });

  it("#448: a dial run the minute cap cannot see still reaches PostHog with the money", async () => {
    // The whole point: near-zero minutes, real money. 300 dials on a starter
    // plan at 1x is $30 of per-dial fees while the voice arm reports the
    // tenant as using 1,000 of 2,500 allowance minutes — comfortably inside.
    const state: UsageState = {
      capMultiplier: 1,
      used: 0,
      ledger: new Set(),
      voiceSeconds: 1000 * 60,
      dials: 300,
    };
    const { harness, done } = run(state);
    await done;

    const emails = sentEmails(harness);
    // The event carries the money, because the per-dial fee is our cost and
    // never their bill.
    expect(crossings("voice_dials")).toEqual([
      [expect.any(Number), expect.objectContaining({ dials: 300, cost_cents: 3000, stop_at: 1500 })],
    ]);

    const customer = emails.find((e) => e.subject.includes("unusual call volume"));
    expect(customer?.subject).toContain("unusual call volume");
    // Never quote OUR cost at the customer — they are not billed for it.
    expect(customer?.text).not.toContain("$");
  });

  it("#448: below the dial line, and on a re-run, it says nothing", async () => {
    const quiet: UsageState = { used: 0, ledger: new Set(), dials: 299 };
    const first = run(quiet);
    await first.done;
    expect(sentEmails(first.harness)).toHaveLength(0);

    // Ledger already holds the row → the second pass sends nothing, the same
    // once-per-period guarantee every other arm has.
    const repeat: UsageState = {
      used: 0,
      ledger: new Set(["voice_dials:300"]),
      dials: 400,
    };
    const second = run(repeat);
    await second.done;
    expect(sentEmails(second.harness)).toHaveLength(0);
  });

  it("#103: never reads or alerts on a picture-message count (the cap is gone)", async () => {
    // Pictures meter as segments now — a heavy-MMS period surfaces through the
    // `segments` arm, never a phantom "picture-message limit" warning about a
    // cap that no longer exists. The endpoint list carries NO stub for the
    // dropped api_period_outbound_mms RPC, so a read of it would fail loudly.
    const state: UsageState = { used: 0, ledger: new Set() };
    const { harness, done } = run(state);
    await done;
    expect(sentEmails(harness)).toHaveLength(0);
    expect(
      harness.callsTo("POST", /api_period_outbound_mms/),
    ).toHaveLength(0);
  });

  it("egress at 100% (the fixed 200 GB pool) sends both download alerts (#16/#121)", async () => {
    // #121: the allowance is a FIXED 200 GB per period for every plan — no
    // longer 4× the (retired) storage budgets.
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      egressBytes: 200 * GB,
    };
    const { harness, done } = run(state);
    await done;
    const subjects = sentEmails(harness).map((email) => email.subject);
    expect(subjects).toHaveLength(2);
    expect(subjects[0]).toContain("nearing its file-download limit");
    expect(subjects[1]).toContain("used all its included file downloads");
    expect(state.ledger).toEqual(new Set(["egress:80", "egress:100"]));

    // Converged: the next run is a pure no-op.
    const again = run(state);
    await again.done;
    expect(sentEmails(again.harness)).toHaveLength(0);
  });

  it("egress at exactly 80% (160 of 200 GB) sends only the 80% download alert", async () => {
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      egressBytes: 160 * GB,
    };
    const { harness, done } = run(state);
    await done;
    const emails = sentEmails(harness);
    expect(emails).toHaveLength(1);
    expect(emails[0].subject).toContain("nearing its file-download limit");
    expect(state.ledger).toEqual(new Set(["egress:80"]));
  });

  it("egress below 80% sends nothing", async () => {
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      egressBytes: 159 * GB, // just under 80% of the fixed 200 GB pool
    };
    const { harness, done } = run(state);
    await done;
    expect(sentEmails(harness)).toHaveLength(0);
  });

  it("segment and storage metrics never collide at the same threshold", async () => {
    // Over on segments (100%) AND stored past the 100 GB tier: the ledger
    // carries BOTH a segments:100 and a storage_abuse:100 row — the metric
    // axis keeps the identical threshold number 100 apart (#121: the abuse
    // tier is a GB figure, but it shares the same threshold column).
    const state: UsageState = {
      used: 500,
      ledger: new Set(),
      attachmentBytes: 100 * GB,
    };
    const { harness, done } = run(state);
    await done;
    // 2 segment alerts + 3 crossed tiers = 5.
    expect(sentEmails(harness)).toHaveLength(5);
    expect(state.ledger).toEqual(
      new Set([
        "segments:80",
        "segments:100",
        "storage_abuse:25",
        "storage_abuse:50",
        "storage_abuse:100",
      ]),
    );
  });

  it("one broken tenant does not starve the rest; the run still fails loudly", async () => {
    const OTHER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
    const ledger = new Set<number>();
    const harness = makeHarness([
      endpoint("GET", /\/rest\/v1\/companies/, () => [
        {
          id: COMPANY_ID,
          name: "Broken Co",
          plan: "starter",
          current_period_start: PERIOD_START,
        },
        {
          id: OTHER_ID,
          name: "Fine Co",
          plan: "starter",
          current_period_start: PERIOD_START,
        },
      ]),
      endpoint("POST", /\/rest\/v1\/rpc\/api_period_segments/, (call) => {
        const body = call.json() as { p_company_id: string };
        if (body.p_company_id === COMPANY_ID) {
          return Response.json({ message: "boom" }, {
            status: 500,
          });
        }
        return 500; // Fine Co is at 100%
      }),
      endpoint("POST", /\/rest\/v1\/rpc\/api_storage_usage/, () => ({
        attachments_bytes: 0,
        mms_bytes: 0,
      })),
      endpoint("POST", /\/rest\/v1\/rpc\/api_period_forward_seconds/, () => 0),
      endpoint("POST", /\/rest\/v1\/rpc\/api_period_egress_bytes/, () => 0),
      endpoint("POST", /\/rest\/v1\/rpc\/api_period_forwarded_calls/, () => 0),
      endpoint("POST", /\/rest\/v1\/rpc\/api_period_inbound_segments/, () => 0),
      endpoint("POST", /\/rest\/v1\/usage_alerts/, (call) => {
        const row = call.json() as { threshold: number };
        ledger.add(row.threshold);
        return [{ company_id: OTHER_ID }];
      }),
      endpoint("GET", /\/rest\/v1\/company_members/, () => [
        { user_id: "11111111-1111-4111-8111-111111111111" },
      ]),
      endpoint("GET", /\/rest\/v1\/profiles/, () => []),
      endpoint("GET", /\/auth\/v1\/admin\/users\//, () => ({
        id: "11111111-1111-4111-8111-111111111111",
        email: "owner@example.com",
      })),
      endpoint("POST", /\/rest\/v1\/email_ledger/, (call) => [call.json()]),
      endpoint("POST", /api\.resend\.com\/emails/, () => ({ id: "email_1" })),
    ]);
    stubFetch(harness.route);

    await expect(runUsageAlertsJob(env)).rejects.toThrow(
      /failed for 1 company/,
    );
    // Fine Co still got both alerts despite Broken Co's failure.
    expect(ledger).toEqual(new Set([80, 100]));
    expect(sentEmails(harness)).toHaveLength(2);
  });
});

describe("#449 — inbound is uncapped, so it is at least visible", () => {
  it("tells the customer, and PostHog the cost, when inbound crosses an absolute tier", async () => {
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      inboundSegments: 10_000,
      // The RPC counts forward from a timestamp, so the 60-day figure INCLUDES
      // the last 30: 1,700 - 900 = 800 in the month before last.
      inboundTrailing: [1700, 900],
    };
    const { harness, done } = run(state);
    await done;

    const emails = sentEmails(harness);
    // 10,000 x 1.0c = $100 of our money, free to the customer (#445). The
    // trailing figure is what separates a freeze from an attack (#401).
    expect(crossings("inbound_volume").at(-1)).toEqual([
      10_000,
      expect.objectContaining({ inbound_segments: 10_000, cost_cents: 10_000, trailing_30_days: 800 }),
    ]);

    const [customer] = emails;
    expect(customer?.to).toEqual(["owner@example.com"]);
    // Incoming texts are free and always will be — the customer note must
    // never read as a bill or a threat.
    expect(customer?.text).toContain("free on every plan");
    expect(customer?.text).not.toContain("$");
  });

  it("records every tier crossed at once, like the storage arm", async () => {
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      inboundSegments: 26_000,
    };
    const { harness, done } = run(state);
    await done;
    // 2,500 / 5,000 / 10,000 / 25,000 crossed; 50,000 not.
    expect(state.ledger).toEqual(
      new Set([
        "inbound_volume:2500",
        "inbound_volume:5000",
        "inbound_volume:10000",
        "inbound_volume:25000",
      ]),
    );
    expect(sentEmails(harness).length).toBeGreaterThan(0);
  });

  it("stays quiet for an ordinary month, and on a re-run", async () => {
    const quiet: UsageState = {
      used: 0,
      ledger: new Set(),
      inboundSegments: 2499,
    };
    const first = run(quiet);
    await first.done;
    expect(sentEmails(first.harness)).toHaveLength(0);

    const repeat: UsageState = {
      used: 0,
      ledger: new Set(["inbound_volume:2500"]),
      inboundSegments: 3000,
    };
    const second = run(repeat);
    await second.done;
    expect(sentEmails(second.harness)).toHaveLength(0);
  });

  it("fires on the case the notification budget cannot see", async () => {
    // The whole reason this is its OWN metric: a flood into one already-active
    // conversation claims almost no notification budget (#343 counts NEW
    // conversations) while spending real money on segments. Zero outbound,
    // zero everything else — only inbound moved, and it still alerts.
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      inboundSegments: 50_000,
    };
    const { done } = run(state);
    await done;
    expect(crossings("inbound_volume").at(-1)?.[1]).toMatchObject({ cost_cents: 50_000 });
  });

  it("still alerts when the trailing baseline cannot be read", async () => {
    // Context is nice; the warning is the point. A baseline probe that fails
    // must never take the money signal down with it.
    const state: UsageState = {
      used: 0,
      ledger: new Set(),
      inboundSegments: 5000,
      inboundTrailing: [0, 0],
    };
    const { done } = run(state);
    await done;
    expect(crossings("inbound_volume")).not.toEqual([]);
  });
});
