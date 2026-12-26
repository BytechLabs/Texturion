/**
 * GET /v1/usage (SPEC §2, §7, §9; D30): included/used/overage/cap/projection
 * from usage_events + plan, plus the D30 `storage` arm (per-company stored
 * bytes for generic attachments and MMS media, via api_storage_usage).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, countResponse, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { TestAuth } from '../test/support';
import { usageRoutes } from "./usage";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";

let auth: TestAuth;
const app = buildTestApp(usageRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const HISTORY = [
  { month: "2026-02", segments: 0 },
  { month: "2026-03", segments: 120 },
  { month: "2026-04", segments: 340 },
  { month: "2026-05", segments: 280 },
  { month: "2026-06", segments: 510 },
  { month: "2026-07", segments: 90 },
];

/** D30 storage arm the api_storage_usage RPC stub reports. */
const STORAGE = { attachments_bytes: 123_456, mms_bytes: 78_900 };

/** #12: inbound-volume the api_period_inbound_segments RPC stub reports. */
const INBOUND_USED = 200;

/** #12/D36: forwarded seconds the api_period_forward_seconds RPC stub reports (3660 = 61 min). */
const VOICE_SECONDS = 3660;


function usageStub(
  company: Record<string, unknown>,
  used: number,
  storage: Record<string, unknown> = STORAGE,
  inbound: number = INBOUND_USED,
  role = "owner",
): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    // #515: the money half of this payload needs `billing.manage`. These
    // assertions are about the FIGURES, so they run as the role that may see
    // them; the member's redacted view is asserted separately below.
    membershipResponder(MEMBER_ID, role),
  );
  sb.on("GET", "/rest/v1/companies", () => [company]);
  // #304: the screen and the bookkeeper's export ask ONE question now.
  sb.on("POST", "/rest/v1/rpc/api_usage_window", () => [
    {
      outbound_segments: used,
      inbound_segments: inbound,
      forward_seconds: VOICE_SECONDS,
      reported_segments: used,
      unreported_segments: 0,
    },
  ]);
  sb.on("POST", "/rest/v1/rpc/api_period_segments", () => used);
  // #400/D107: null = no prepaid year. A year zeroes the licensed line, so
  // the projection asks before counting the list price as revenue.
  sb.on("POST", "/rest/v1/rpc/open_prepayment", () => null);
  // #426: the carrier-reported delivery read. Empty by default — the
  // delivery card simply does not render, which is what every existing
  // assertion here expects.
  sb.on("POST", "/rest/v1/rpc/api_delivery_totals_by_area_code", () => []);
  sb.on("POST", "/rest/v1/rpc/api_period_inbound_segments", () => inbound);
  sb.on("POST", "/rest/v1/rpc/api_usage_history", () => HISTORY);
  sb.on("POST", "/rest/v1/rpc/api_storage_usage", () => storage);
  sb.on("POST", "/rest/v1/rpc/api_period_forward_seconds", () => VOICE_SECONDS);
  sb.on("POST", "/rest/v1/rpc/api_period_forwarded_calls", () => 0);
  // The AI section reads the workspace's opt-ins and its monthly counters.
  sb.on("GET", "/rest/v1/company_ai_settings", () => []);
  // #431: spend and outcomes are columns on the SAME ledger row, so one row
  // carries both. Only reply drafting has been used here — the other two
  // features stay unmeasured on purpose, because "no outcomes yet" and "nobody
  // liked it" must not render the same way.
  sb.on("GET", "/rest/v1/company_ai_usage", () => [
    {
      feature: "suggest_reply",
      request_count: 40,
      outcome_used_count: 12,
      outcome_edited_count: 5,
      outcome_discarded_count: 3,
    },
  ]);
  // #85/#93: decideOverage's revenue read still consults company_modules
  // (the #121 storage retirement removed the BUDGET read, not this one).
  // #134/D42: the route itself reads NO voice module state anymore.
  sb.on("GET", "/rest/v1/company_modules", () => []);
  // #85/#93: decideOverage also reads egress + the non-released number count.
  sb.on("POST", "/rest/v1/rpc/api_period_egress_bytes", () => 0);
  // #216: actual telecom cost RPC (USD dollars); 0 → projection keeps the estimate.
  sb.on("POST", "/rest/v1/rpc/api_period_provider_cost", () => 0);
  sb.on("HEAD", "/rest/v1/phone_numbers", () => countResponse(1));
  return sb;
}

const starterCompany = {
  plan: "starter",
  current_period_start: "2026-06-15T00:00:00+00:00",
  current_period_end: "2026-07-15T00:00:00+00:00",
  overage_cap_multiplier: 3,
  paid_extra_numbers: 0,
  us_texting_enabled: true,
};

describe("GET /v1/usage", () => {
  it("returns localized Lou labels for the viewer, with a workspace fallback", async () => {
    const sb = usageStub({ ...starterCompany, locale: "fr-CA" }, 620);
    stubFetch(jwksRoute(auth), sb.route);
    const token = await auth.token();

    const french = await apiRequest(app, env, token, "/v1/usage", { companyId: COMPANY_ID });
    await expect(french.json()).resolves.toMatchObject({
      ai: expect.arrayContaining([
        {
          key: "suggest_reply",
          label: "Brouillons de réponse",
          used: 40,
          cap: 1500,
          enabled: true,
          outcomes: [
            { label: "envoyé tel quel", count: 12 },
            { label: "envoyé après modification", count: 5 },
            { label: "non utilisé", count: 3 },
          ],
          outcomesRecorded: 20,
        },
      ]),
    });

    const english = await apiRequest(app, env, token, "/v1/usage?lang=en", { companyId: COMPANY_ID });
    await expect(english.json()).resolves.toMatchObject({
      ai: expect.arrayContaining([expect.objectContaining({ label: "reply drafting" })]),
    });
  });

  it("starter with overage: 620 used → 120 over, cap 1500, 360¢ projected", async () => {
    const sb = usageStub(starterCompany, 620);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      // 620 is far from the 1350 cap-approach line; pacing depends on the
      // wall-clock position in the period (pinned deterministically below).
      status: expect.stringMatching(/^(quiet|pacing)$/),
      period_start: "2026-06-15T00:00:00+00:00",
      period_end: "2026-07-15T00:00:00+00:00",
      // #522: the currency every *_cents figure here is quoted in. A company row
      // with no billing_currency resolves to USD, which is what every workspace
      // is actually charged today.
      currency: "usd",
      included_segments: 500,
      used_segments: 620,
      inbound_segments: INBOUND_USED,
      overage_segments: 120,
      cap_segments: 1500,
      sending_capped: false,
      calling_capped: false,
      projected_overage_cents: 360,
      // 500 segments at 3¢ and 2,500 minutes at 1¢.
      allowance_overage_cents: 4000,
      // Extrapolated end-of-period projection (exact value depends on the
      // wall-clock position in the period; the math is pinned in
      // overage-projection.test.ts, so here we assert only the shape).
      overage_projection: {
        trending_over: expect.any(Boolean),
        projected_overage_cents: expect.any(Number),
      },
      history: HISTORY,
      storage: {
        attachments_bytes: 123_456,
        mms_bytes: 78_900,
        // The per-kind breakdown arrives with migration 20260724100000; an RPC
        // predating it reports only the two sums, so these default and
        // total_bytes falls back to their sum (never smaller than its parts).
        received_media_bytes: 0,
        sent_media_bytes: 0,
        voicemail_bytes: 0,
        other_bytes: 0,
        total_bytes: 202_356,
        // #121 one-release shim: storage is free — the budgets no longer
        // exist, and the fields are pinned to 0 so pre-#121 web bundles hide
        // their meters (nearLimit(x, 0) is false) instead of crashing.
      },
      // D36: voice mirrors the segment shape — allowance, spending cap
      // (2,500 × 3.00 = 7,500 min), and overage-so-far at 1¢/min.
      // Every AI cost centre gets a line, used or not: a feature nobody has
      // touched yet still has to say where it stands.
      ai: [
        {
          key: "ask",
          label: "question",
          used: 0,
          cap: 500,
          enabled: true,
          outcomes: [],
          outcomesRecorded: 0,
        },
        {
          key: "suggest_reply",
          label: "reply drafting",
          used: 40,
          cap: 1500,
          enabled: true,
          // #431 ask 3: value beside cost, in this feature's own words, ordered
          // best-case first. 20 outcomes against 40 requests is the honest
          // shape — half the drafts were offered and never looked at — which is
          // why `outcomesRecorded` is reported instead of a rate.
          outcomes: [
            { label: "sent as written", count: 12 },
            { label: "sent after changes", count: 5 },
            { label: "not used", count: 3 },
          ],
          outcomesRecorded: 20,
        },
        {
          // #247: beside drafting, because they are the two halves of the same
          // thread — one reads it, the other answers it. The cap is a THIRD of
          // drafting's and the screen shows both, which is the point: a crew
          // comparing them should see that the catch-up is rationed harder, and
          // why (largest input in the product, least proven surface).
          key: "thread_summary",
          label: "thread catch-up",
          used: 0,
          cap: 500,
          enabled: true,
          outcomes: [],
          outcomesRecorded: 0,
        },
        {
          key: "enrich",
          label: "task enrichment",
          used: 0,
          cap: 1000,
          enabled: true,
          // No outcomes recorded: an EMPTY list, never three zeroes. A feature
          // used forty times with nothing recorded is an instrumentation gap,
          // and rendering it as "0 kept as filled in" would report that gap as
          // a quality result.
          outcomes: [],
          outcomesRecorded: 0,
        },
        {
          key: "voicemail_transcript",
          label: "voicemail transcript",
          used: 0,
          cap: 500,
          enabled: true,
          outcomes: [],
          outcomesRecorded: 0,
        },
        {
          key: "voicemail_intake",
          label: "voicemail intake",
          used: 0,
          cap: 500,
          // #367/D89: the line still appears for a workspace that has not
          // turned it on — a feature with no row looks like a feature that does
          // not exist, and `enabled: false` is what tells the screen to say so.
          enabled: false,
          outcomes: [],
          outcomesRecorded: 0,
        },
        {
          // #507: the crew wrap-up, last because it is the newest cost centre.
          key: "call_wrapup",
          label: "call wrap-up dictation",
          used: 0,
          cap: 1500,
          enabled: true,
          outcomes: [],
          outcomesRecorded: 0,
        },
      ],
      voice: {
        used_minutes: 61,
        included_minutes: 2500,
        cap_minutes: 7500,
        overage_minutes: 0,
        projected_overage_cents: 0,
        overage_billed: true,
      },
      // #103 one-release shim for pre-#103 bundles (zeros — no meter, no crash).
      mms: { used_messages: 0, included_messages: 0 },
      // #426: carrier-reported delivery. Nothing sent in this fixture, so the
      // clients render no card at all rather than a reassuring 100%.
      delivery: { by_country: [], delivered: 0, failed: 0, pending: 0 },
    });

    // #304: the window is asked for by BOTH bounds. `p_to: null` is the load-
    // bearing half — it means "this period is still running", and a `now()`
    // here instead would trim the period by whichever clock answered and quietly
    // drop the sends that happened in the gap.
    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_usage_window");
    expect(rpc.body).toEqual({
      p_company_id: COMPANY_ID,
      p_from: "2026-06-15T00:00:00+00:00",
      p_to: null,
    });
    // DESIGN G8: 6-month history bars ride along on the same response.
    const [historyRpc] = sb.find("POST", "/rest/v1/rpc/api_usage_history");
    expect(historyRpc.body).toEqual({
      p_company_id: COMPANY_ID,
      p_months: 6,
    });
    // D30: the storage arm rides along too, from the exact-sum RPC.
    const [storageRpc] = sb.find("POST", "/rest/v1/rpc/api_storage_usage");
    expect(storageRpc.body).toEqual({ p_company_id: COMPANY_ID });
  });

  it("coerces bigint-as-string sums from the storage RPC to numbers (D30)", async () => {
    const sb = usageStub(starterCompany, 0, {
      attachments_bytes: "5368709120",
      mms_bytes: "42",
    });
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    await expect(res.json()).resolves.toMatchObject({
      storage: { attachments_bytes: 5_368_709_120, mms_bytes: 42 },
    });
  });

  it("pro fractional overage rounds to whole cents (2 segments → 5¢)", async () => {
    const sb = usageStub(
      { ...starterCompany, plan: "pro", overage_cap_multiplier: null },
      2502,
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    await expect(res.json()).resolves.toMatchObject({
      included_segments: 2500,
      used_segments: 2502,
      overage_segments: 2,
      cap_segments: null, // null multiplier = no cap (owner removed it)
      projected_overage_cents: 5,
    });
  });

  it("under quota: zero overage, zero projection", async () => {
    const sb = usageStub(starterCompany, 137);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    await expect(res.json()).resolves.toMatchObject({
      used_segments: 137,
      overage_segments: 0,
      projected_overage_cents: 0,
    });
  });

  it("exposes the extrapolated overage projection (=so-far once the period is complete)", async () => {
    // A period entirely in the past: elapsed >> length, so the extrapolation
    // multiplier clamps to 1 (the stale-period fail-safe) and the projected
    // end-of-period overage equals the overage so far — deterministic without
    // faking the clock. 620 used - 500 included = 120 over * 3c = 360c.
    const sb = usageStub(
      {
        ...starterCompany,
        current_period_start: "2020-06-15T00:00:00+00:00",
        current_period_end: "2020-07-15T00:00:00+00:00",
      },
      620,
    );
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    await expect(res.json()).resolves.toMatchObject({
      // #178: not near the cap and not trending over → the quiet default.
      status: "quiet",
      projected_overage_cents: 360,
      overage_projection: { trending_over: false, projected_overage_cents: 360 },
    });
  });

  it("#178 status: approaching the spending cap reads 'capped' (90% line)", async () => {
    // 1400 of the 1500-segment cap (500 included × 3.0) crosses 0.9 × 1500 =
    // 1350. Past period so the projection arm is deterministic; capped wins
    // regardless of pacing.
    const sb = usageStub(
      {
        ...starterCompany,
        current_period_start: "2020-06-15T00:00:00+00:00",
        current_period_end: "2020-07-15T00:00:00+00:00",
      },
      1400,
    );
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    await expect(res.json()).resolves.toMatchObject({ status: "capped" });
  });

  it("#178 status: trending over reads 'pacing'", async () => {
    // Billed outbound largely pays for itself, so the deterministic way to
    // out-cost revenue is UNBILLED volume: a flood of inbound segments in a
    // completed period (multiplier clamps to 1). No cap so 'capped' can't
    // shortcut the pacing read.
    const sb = usageStub(
      {
        ...starterCompany,
        overage_cap_multiplier: null,
        current_period_start: "2020-06-15T00:00:00+00:00",
        current_period_end: "2020-07-15T00:00:00+00:00",
      },
      137,
      STORAGE,
      1_000_000,
    );
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    await expect(res.json()).resolves.toMatchObject({
      status: "pacing",
      overage_projection: { trending_over: true, projected_overage_cents: expect.any(Number) },
    });
  });

  it("never-subscribed company (plan null) reads as zeros without querying usage", async () => {
    const sb = usageStub(
      {
        plan: null,
        current_period_start: null,
        current_period_end: null,
        overage_cap_multiplier: 3,
      },
      0,
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    await expect(res.json()).resolves.toEqual({
      status: "quiet",
      currency: "usd",
      period_start: null,
      period_end: null,
      included_segments: 0,
      used_segments: 0,
      inbound_segments: 0,
      overage_segments: 0,
      cap_segments: null,
      sending_capped: false,
      calling_capped: false,
      projected_overage_cents: 0,
      allowance_overage_cents: null,
      overage_projection: { trending_over: false, projected_overage_cents: 0 },
      history: [],
      storage: {
        attachments_bytes: 0,
        mms_bytes: 0,
        received_media_bytes: 0,
        sent_media_bytes: 0,
        voicemail_bytes: 0,
        other_bytes: 0,
        total_bytes: 0,
      },
      voice: {
        used_minutes: 0,
        included_minutes: 0,
        cap_minutes: null,
        overage_minutes: 0,
        projected_overage_cents: 0,
        overage_billed: true,
      },
      mms: { used_messages: 0, included_messages: 0 },
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_period_segments")).toHaveLength(0);
    expect(
      sb.find("POST", "/rest/v1/rpc/api_period_inbound_segments"),
    ).toHaveLength(0);
    expect(sb.find("POST", "/rest/v1/rpc/api_usage_history")).toHaveLength(0);
    // Pre-checkout companies can't own files/media — zeros without querying.
    expect(sb.find("POST", "/rest/v1/rpc/api_storage_usage")).toHaveLength(0);
    expect(
      sb.find("POST", "/rest/v1/rpc/api_period_forward_seconds"),
    ).toHaveLength(0);
  });

  it("#277: a PAUSED workspace is projected against its holding fee, not its plan", async () => {
    /**
     * The behavioural half of the pair below, and the one that matters: the
     * SELECT can be right while the row never reaches the projection, which is
     * exactly what happened here — the handler builds an explicit object for
     * `decideOverage`, so a field left out of THAT literal is as invisible as
     * one left out of the query.
     *
     * A completed period (multiplier clamps to 1) with modest inbound volume:
     * comfortably profitable at $29, underwater on a $5 holding fee. Same usage
     * in both runs, so the only thing that moved is what we believe the
     * workspace pays.
     */
    const period = {
      overage_cap_multiplier: null,
      current_period_start: "2020-06-15T00:00:00+00:00",
      current_period_end: "2020-07-15T00:00:00+00:00",
    };
    const quiet = usageStub({ ...starterCompany, ...period }, 137, STORAGE, 100);
    stubFetch(jwksRoute(auth), quiet.route);
    await expect((
        await apiRequest(app, env, await auth.token(), "/v1/usage", {
          companyId: COMPANY_ID,
        })
      ).json()).resolves.toMatchObject({ overage_projection: { trending_over: false } });

    const paused = usageStub(
      {
        ...starterCompany,
        ...period,
        paused_at: "2020-06-20T00:00:00+00:00",
        paused_price_cents: 500,
      },
      137,
      STORAGE,
      100,
    );
    stubFetch(jwksRoute(auth), paused.route);
    await expect((
        await apiRequest(app, env, await auth.token(), "/v1/usage", {
          companyId: COMPANY_ID,
        })
      ).json()).resolves.toMatchObject({
      status: "pacing",
      overage_projection: { trending_over: true },
    });
  });

  it("#277: asks the database for paused_at, not only for the pause fee", async () => {
    /**
     * The projection behind this payload values a PAUSED workspace at its
     * holding fee, and it decides that on `paused_at` — the fact — counting an
     * unreadable fee as zero rather than handing back the plan's list price.
     *
     * Asserted on the SELECT because nothing behavioural can see this one go
     * wrong: `supabaseStub` returns whatever the fixture holds regardless of
     * what was projected, so a select that stops asking for `paused_at` keeps
     * every figure assertion green while production reads undefined for every
     * paused workspace and quietly re-values them all at $29 or $79.
     */
    const sb = usageStub(starterCompany, 137);
    stubFetch(jwksRoute(auth), sb.route);
    await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    const select =
      sb.find("GET", "/rest/v1/companies")[0]?.url.searchParams.get("select") ??
      "";
    expect(select).toContain("paused_at");
    expect(select).toContain("paused_price_cents");
  });
});

/**
 * #515 — the money half of this payload is billing data.
 *
 * The endpoint stays open to `workspace.access` because it is not only the
 * usage screen: the getting-started card reads it to know whether a first
 * reply has been sent, and the composer reads it before a send. Both are
 * member surfaces and both need the COUNTS.
 *
 * What a member must not receive is the commercial picture. Asserted here
 * rather than trusted, because the previous version of these tests ran as a
 * member and asserted the money WAS present — a test can pin a leak just as
 * easily as it can catch one.
 */
describe("GET /v1/usage — what a member may not see (#515)", () => {
  it("withholds the money and keeps the counts", async () => {
    const sb = usageStub(starterCompany, 620, STORAGE, INBOUND_USED, "member");
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<Record<string, unknown>>();

    expect(res.status).toBe(200);
    // The commercial picture: gone.
    expect(body.projected_overage_cents).toBeNull();
    expect(body.cap_segments).toBeNull();
    expect(body.allowance_overage_cents).toBeNull();
    expect(body.overage_projection).toBeNull();
    expect(body.period_start).toBeNull();
    expect(body.period_end).toBeNull();
    // The counts the member surfaces actually need: intact. Withholding these
    // would break the getting-started card and the composer's pre-send check
    // for every member in the workspace.
    expect(body.used_segments).toBe(620);
    expect(body.included_segments).toBe(500);
  });

  it("shows a member both cap states without exposing billing figures", async () => {
    const company = { ...starterCompany, overage_cap_multiplier: 0.02 };
    const sb = usageStub(company, 10, STORAGE, INBOUND_USED, "member");
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<{ voice: object }>();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      sending_capped: true,
      calling_capped: true,
      cap_segments: null,
      voice: { cap_minutes: null },
    });
    expect(body.voice).not.toHaveProperty("projected_overage_cents");
  });

  it("gives the bookkeeper the money, because the books are their whole role", async () => {
    const sb = usageStub(starterCompany, 620, STORAGE, INBOUND_USED, "bookkeeper");
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<Record<string, unknown>>();

    // The positive control. Without it, "member sees null" would pass even if
    // the field had been deleted outright.
    expect(body.projected_overage_cents).not.toBeNull();
    expect(body.period_end).not.toBeNull();
  });
});

/**
 * #522 — the largest divergence the currency audit found.
 *
 * Every figure on this screen was priced at the USD rate book while
 * `packages/shared` already held the CAD one and `stripe-setup` filed exactly
 * those amounts. A Canadian Starter 120 segments over read "$3.60" for an
 * overage its card is charged CA$4.80 for — a wrong number about money, on the
 * screen a customer opens *because* they are worried about money.
 *
 * The rates are 3¢/2.5¢ USD against 4¢/3.5¢ CAD, so the two are never equal and
 * a test that fixes the currency cannot pass by accident.
 */
describe("GET /v1/usage prices in the workspace's own currency (#522)", () => {
  it("quotes a CAD workspace the CAD segment rate, not the USD one", async () => {
    const sb = usageStub({ ...starterCompany, billing_currency: "cad" }, 620);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<{
      currency: string;
      projected_overage_cents: number;
      allowance_overage_cents: number;
    }>();

    expect(body.currency).toBe("cad");
    // 120 over × 4¢ CAD = 480. At the USD rate it would read 360, which is the
    // exact figure the issue reported.
    expect(body.projected_overage_cents).toBe(480);
    // 500 segments at 4¢ and 2,500 minutes at 1.5¢.
    expect(body.allowance_overage_cents).toBe(5750);
  });

  it("still quotes a USD workspace the USD rate", async () => {
    const sb = usageStub({ ...starterCompany, billing_currency: "usd" }, 620);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<{
      currency: string;
      projected_overage_cents: number;
    }>();

    expect(body.currency).toBe("usd");
    expect(body.projected_overage_cents).toBe(360); // 120 × 3¢
  });

  it("reads a missing currency as USD rather than refusing to price", async () => {
    // A row read before the column existed. Answering "unknown" on a usage
    // screen would be worse than answering USD, which is what every workspace
    // was actually charged then.
    const sb = usageStub(starterCompany, 620);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<{
      currency: string;
      projected_overage_cents: number;
    }>();

    expect(body.currency).toBe("usd");
    expect(body.projected_overage_cents).toBe(360);
  });

  it("prices the month-end projection in the same currency as the rest", async () => {
    // The subtle one. `projectedOverageChargesCents` is USD BY DESIGN — it is
    // subtracted from our USD provider costs in the margin model — so reading it
    // straight onto this payload would put two currencies on one screen. The
    // route prices the projected VOLUMES instead.
    const cad = usageStub({ ...starterCompany, billing_currency: "cad" }, 900);
    stubFetch(jwksRoute(auth), cad.route);
    const cadRes = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    const cadBody = await cadRes.json<{
      overage_projection: { projected_overage_cents: number };
    }>();

    const usd = usageStub({ ...starterCompany, billing_currency: "usd" }, 900);
    stubFetch(jwksRoute(auth), usd.route);
    const usdRes = await apiRequest(app, env, await auth.token(), "/v1/usage", {
      companyId: COMPANY_ID,
    });
    const usdBody = await usdRes.json<{
      overage_projection: { projected_overage_cents: number };
    }>();

    // Both are the same volume extrapolated the same way; only the price book
    // differs, and CAD is dearer on every tier. Asserted as a RATIO rather than
    // a literal because the extrapolation depends on the wall clock.
    expect(usdBody.overage_projection.projected_overage_cents).toBeGreaterThan(0);
    expect(cadBody.overage_projection.projected_overage_cents).toBeGreaterThan(
      usdBody.overage_projection.projected_overage_cents,
    );
  });
});
