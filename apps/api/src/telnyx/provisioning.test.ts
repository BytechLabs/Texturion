import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeOutDeadProvisioning, MAX_PROVISION_ATTEMPTS, provisionCompanyNumber, reconcileNumbers, releaseCompanyNumbers, releaseKeptNumbers, releaseNumberRow, resumeProvisioning, suspendCompanyNumbers, sweepStuckProvisioning, TelnyxPartitionRefusal } from './provisioning';
import type { PhoneNumberRow } from './provisioning';
import { emailRoute, FakeRest, registerProvisioningRpcs, telnyxError, TelnyxMock } from './test-support';
import type { SentEmailCapture } from './test-support';
import { getDb } from "../db";
import {
  exceptionsCaptured,
  noticesCaptured,
  resetCaptures,
} from "../test/capture-mock";
import { completeEnv, stubFetch, withoutRetryWaits } from '../test/support';
import type { FetchRoute } from '../test/support';

/**
 * #526: the close-out is best-effort at all three of its call sites, so a
 * failure produces no throw, no email and no retry: the reported exception
 * is the entire record that it happened. Guarding "never silent" needs it
 * observable.
 */
vi.mock("../observability/capture", async () =>
  (await import("../test/capture-mock")).captureModuleMock(),
);

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";
const CHECKOUT = "cs_test_0001";

const NUMBER_DEFAULTS = {
  status: "provisioning",
  source: "provisioned",
  requested_area_code: null,
  number_e164: null,
  telnyx_phone_number_id: null,
  telnyx_order_id: null,
  provision_attempts: 0,
  last_provision_error: null,
  suspended_at: null,
  released_at: null,
};

function setup(companyOverrides: Record<string, unknown> = {}) {
  const env = completeEnv();
  const rest = new FakeRest(env);
  rest.table("companies");
  rest.table("phone_numbers", NUMBER_DEFAULTS);
  rest.table("company_members");
  rest.table("messaging_registrations");
  // reconcileNumbers now excludes in-flight ports from the orphan scan
  // (PORTING.md §5.2) — the table must exist for the query even when empty.
  rest.table("port_requests");
  // §4.3 double-order fail-safe: the saga claims a per-row lease + a per-order
  // idempotency key via these RPCs on every run.
  registerProvisioningRpcs(rest);
  rest.user(OWNER_ID, "owner@acme.example");
  rest.insert("companies", {
    id: COMPANY_ID,
    name: "Acme Plumbing",
    country: "US",
    requested_area_code: "212",
    telnyx_messaging_profile_id: null,
    subscription_status: "active",
    us_texting_enabled: true,
    ...companyOverrides,
  });
  rest.insert("company_members", {
    company_id: COMPANY_ID,
    user_id: OWNER_ID,
    role: "owner",
    deactivated_at: null,
  });

  const telnyx = new TelnyxMock();
  const emails: SentEmailCapture[] = [];
  stubFetch(rest.route(), telnyx.route(), emailRoute(emails));
  return { env, rest, telnyx, emails };
}

/** Handlers for the full happy-path saga: profile, search, order, lookup. */
function happyPathTelnyx(telnyx: TelnyxMock, e164 = "+12125550123") {
  telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({
    data: { id: "profile-1" },
  }));
  telnyx.on("GET", /^\/v2\/available_phone_numbers$/, () => ({
    data: [{ phone_number: e164 }],
  }));
  telnyx.on("POST", /^\/v2\/number_orders$/, () => ({
    data: { id: "order-1", status: "success", phone_numbers: [{ phone_number: e164 }] },
  }));
  telnyx.on("GET", /^\/v2\/phone_numbers$/, (call) => {
    if (call.query.get("filter[phone_number]") === e164) {
      return { data: [{ id: "pn-1", phone_number: e164 }] };
    }
    return { data: [], meta: { total_pages: 1 } };
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("provisionCompanyNumber — §4.3 saga happy path", () => {
  it("creates profile, searches by NDC, orders, and activates the row", async () => {
    const { env, rest, telnyx } = setup();
    happyPathTelnyx(telnyx);

    const row = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });

    expect(row).not.toBeNull();
    expect(row?.status).toBe("active");
    expect(row?.number_e164).toBe("+12125550123");
    expect(row?.telnyx_phone_number_id).toBe("pn-1");
    expect(row?.telnyx_order_id).toBe("order-1");
    expect(row?.provisioning_key).toBe(CHECKOUT);
    expect(row?.requested_area_code).toBe("212");

    // S1: messaging profile per SPEC — webhook URLs + US/CA geo-permissions.
    const [profile] = telnyx.callsTo("POST", /messaging_profiles/);
    expect(profile.body).toEqual({
      name: COMPANY_ID,
      webhook_url: "https://api.loonext.com/webhooks/telnyx",
      webhook_failover_url: "https://api.loonext.com/webhooks/telnyx",
      whitelisted_destinations: ["US", "CA"],
      // #642: the vendor-side daily cap is set when the profile is made.
      daily_spend_limit: "25.00",
      daily_spend_limit_enabled: true,
    });
    expect(
      rest.rows("companies")[0].telnyx_messaging_profile_id,
    ).toBe("profile-1");

    // S2: search filters exactly as SPEC names them.
    const [search] = telnyx.callsTo("GET", /available_phone_numbers/);
    expect(search.query.get("filter[country_code]")).toBe("US");
    expect(search.query.get("filter[features]")).toBe("sms");
    expect(search.query.get("filter[phone_number_type]")).toBe("local");
    expect(search.query.get("filter[national_destination_code]")).toBe("212");

    // S3: order carries messaging_profile_id + customer_reference.
    const [order] = telnyx.callsTo("POST", /number_orders/);
    expect(order.body).toEqual({
      phone_numbers: [{ phone_number: "+12125550123" }],
      messaging_profile_id: "profile-1",
      customer_reference: COMPANY_ID,
    });
  });

  it("skips S1 when the company already has a messaging profile", async () => {
    const { env, telnyx } = setup({ telnyx_messaging_profile_id: "profile-9" });
    happyPathTelnyx(telnyx);
    await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    expect(telnyx.callsTo("POST", /messaging_profiles/)).toHaveLength(0);
    const [order] = telnyx.callsTo("POST", /number_orders/);
    expect((order.body as { messaging_profile_id: string }).messaging_profile_id).toBe(
      "profile-9",
    );
  });

  it("leaves the row provisioning (order id persisted) when the order is still pending", async () => {
    const { env, rest, telnyx } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    telnyx.on("GET", /^\/v2\/available_phone_numbers$/, () => ({
      data: [{ phone_number: "+12125550123" }],
    }));
    telnyx.on("POST", /^\/v2\/number_orders$/, () => ({
      data: { id: "order-1", status: "pending", phone_numbers: [] },
    }));
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({ data: [] }));

    const row = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    expect(row?.status).toBe("provisioning");
    expect(row?.telnyx_order_id).toBe("order-1");
    expect(rest.rows("phone_numbers")[0].telnyx_order_id).toBe("order-1");
  });
});

describe("provisionCompanyNumber — idempotency (§4.3, §9)", () => {
  it("no-ops on a duplicate provisioning key (duplicate webhook delivery)", async () => {
    const { env, rest, telnyx } = setup();
    happyPathTelnyx(telnyx);
    const first = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    const second = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    expect(second?.id).toBe(first?.id);
    expect(second?.status).toBe("active");
    // Never ordered twice.
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(1);
    expect(rest.rows("phone_numbers")).toHaveLength(1);
  });

  it("skips entirely when a non-released number exists under another key (resubscribe-within-grace)", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: "cs_previous",
      country: "US",
      number_e164: "+12125550999",
      telnyx_phone_number_id: "pn-old",
    });

    const result = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: "cs_new",
    });
    expect(result).toBeNull();
    expect(rest.rows("phone_numbers")).toHaveLength(1);
    expect(telnyx.calls).toHaveLength(0);
  });

  it("still skips a NORMAL call when the company's pending port row exists (webhook regression)", async () => {
    // The paid-checkout webhook relies on exactly this: a port-only signup has
    // a source='ported' row at webhook time, and the plain (non-bridge) call
    // must NOT buy a number over it.
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      source: "ported",
      provisioning_key: "port-idempotency-key",
      country: "US",
    });

    const result = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: "cs_paid",
    });
    expect(result).toBeNull();
    expect(rest.rows("phone_numbers")).toHaveLength(1);
    expect(telnyx.calls).toHaveLength(0);
  });
});

describe("provisionCompanyNumber — bridge number (PORTING.md D16 opt-in)", () => {
  const PORT_KEY = "port-idempotency-key";
  const BRIDGE_KEY = "cs_paid:bridge:port-1";

  function seedPortRow(rest: ReturnType<typeof setup>["rest"]) {
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      source: "ported",
      provisioning_key: PORT_KEY,
      country: "US",
    });
  }

  it("provisions the bridge even though the port's own ported row exists", async () => {
    const { env, rest, telnyx } = setup();
    seedPortRow(rest);
    happyPathTelnyx(telnyx);

    const row = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: BRIDGE_KEY,
      bridge: true,
    });

    expect(row).not.toBeNull();
    expect(row?.status).toBe("active");
    expect(row?.number_e164).toBe("+12125550123");
    expect(row?.provisioning_key).toBe(BRIDGE_KEY);
    expect(row?.source).toBe("provisioned"); // a bridge is a NORMAL bought number

    // The port row is untouched — its saga still owns it.
    const rows = rest.rows("phone_numbers");
    expect(rows).toHaveLength(2);
    const ported = rows.find((r) => r.source === "ported");
    expect(ported?.status).toBe("provisioning");
    expect(ported?.number_e164 ?? null).toBeNull();
  });

  it("duplicate bridge deliveries converge on ONE bridge row (provisioning_key idempotency)", async () => {
    const { env, rest, telnyx } = setup();
    seedPortRow(rest);
    happyPathTelnyx(telnyx);

    const first = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: BRIDGE_KEY,
      bridge: true,
    });
    const second = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: BRIDGE_KEY,
      bridge: true,
    });

    expect(second?.id).toBe(first?.id);
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(1);
    expect(rest.rows("phone_numbers")).toHaveLength(2); // ported + ONE bridge
  });

  it("a bridge call still skips when a foreign PROVISIONED number exists (§9 guard kept)", async () => {
    // Resubscribe-within-grace shape: the company already holds a live bought
    // number under a previous key — it can already text, so buying a bridge
    // would be a silent cost leak.
    const { env, rest, telnyx } = setup();
    seedPortRow(rest);
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: "cs_previous",
      country: "US",
      number_e164: "+12125550999",
      telnyx_phone_number_id: "pn-old",
    });

    const result = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: BRIDGE_KEY,
      bridge: true,
    });
    expect(result).toBeNull();
    expect(rest.rows("phone_numbers")).toHaveLength(2); // nothing new inserted
    expect(telnyx.calls).toHaveLength(0);
  });
});

describe("S2 region fallback (§4.3)", () => {
  it("falls back to the NANP region when the area code has no inventory", async () => {
    const { env, telnyx } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    telnyx.on("GET", /^\/v2\/available_phone_numbers$/, (call) => {
      if (call.query.get("filter[national_destination_code]") === "212") {
        return { data: [] };
      }
      if (call.query.get("filter[administrative_area]") === "NY") {
        return { data: [{ phone_number: "+13475550123" }] };
      }
      return { data: [] };
    });
    telnyx.on("POST", /^\/v2\/number_orders$/, () => ({
      data: {
        id: "order-2",
        status: "success",
        phone_numbers: [{ phone_number: "+13475550123" }],
      },
    }));
    telnyx.on("GET", /^\/v2\/phone_numbers$/, (call) => {
      // The orphan-adoption pre-step (customer_reference listing) sees no
      // orphan; the post-order id lookup resolves the purchased number.
      if (call.query.get("filter[phone_number]") === "+13475550123") {
        return { data: [{ id: "pn-2", phone_number: "+13475550123" }] };
      }
      return { data: [] };
    });

    const row = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    expect(row?.status).toBe("active");
    expect(row?.number_e164).toBe("+13475550123");

    const searches = telnyx.callsTo("GET", /available_phone_numbers/);
    expect(searches).toHaveLength(2);
    // 212 is New York — the shared NANP table drives the fallback region.
    expect(searches[1].query.get("filter[administrative_area]")).toBe("NY");
    expect(searches[1].query.get("filter[national_destination_code]")).toBeNull();
  });
});

describe("S2 no-inventory 400 (Telnyx code 10031) is not fatal", () => {
  // Telnyx answers an unsatisfiable filter with a 400 (code 10031), NOT an
  // empty 200 — the real failure that stranded a paid company on an exhausted
  // area code (416 Toronto). The saga must fall through, not abort.
  it("falls back to the region when the NDC search 400s with no inventory", async () => {
    const { env, telnyx } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    telnyx.on("GET", /^\/v2\/available_phone_numbers$/, (call) => {
      if (call.query.get("filter[national_destination_code]") === "212") {
        return telnyxError(400, "10031");
      }
      if (call.query.get("filter[administrative_area]") === "NY") {
        return { data: [{ phone_number: "+13475550123" }] };
      }
      return { data: [] };
    });
    telnyx.on("POST", /^\/v2\/number_orders$/, () => ({
      data: { id: "order-2", status: "success", phone_numbers: [{ phone_number: "+13475550123" }] },
    }));
    telnyx.on("GET", /^\/v2\/phone_numbers$/, (call) =>
      call.query.get("filter[phone_number]") === "+13475550123"
        ? { data: [{ id: "pn-2", phone_number: "+13475550123" }] }
        : { data: [] },
    );

    const row = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    expect(row?.status).toBe("active");
    expect(row?.number_e164).toBe("+13475550123");
    expect(telnyx.callsTo("GET", /available_phone_numbers/)).toHaveLength(2);
  });

  it("does NOT fall back country-wide when NDC and region both 400 (issue #75)", async () => {
    const { env, telnyx } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    telnyx.on("GET", /^\/v2\/available_phone_numbers$/, (call) => {
      if (
        call.query.get("filter[national_destination_code]") ||
        call.query.get("filter[administrative_area]")
      ) {
        return telnyxError(400, "10031");
      }
      // A geography-free "any number in the country" search would match HERE.
      // It must never run — assigning a random far-region number is exactly the
      // automatic assignment #75 forbids.
      return { data: [{ phone_number: "+16045550111" }] };
    });
    telnyx.on("POST", /^\/v2\/number_orders$/, () => ({
      data: { id: "order-3", status: "success", phone_numbers: [{ phone_number: "+16045550111" }] },
    }));
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({ data: [] }));

    const row = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    // Dry area code + region → provision_failed(no_inventory), which opens the
    // self-service "Choose a number" remediation — never a random country buy.
    expect(row?.status).toBe("provision_failed");
    expect(row?.provision_failure_reason).toBe("no_inventory");
    expect(row?.last_provision_error).toContain("no US inventory");
    // NDC + region only — no country-wide third search, no order placed.
    expect(telnyx.callsTo("GET", /available_phone_numbers/)).toHaveLength(2);
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(0);
  });

  it("records provision_failed when NDC and region searches both 400 with no inventory", async () => {
    const { env, telnyx } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    telnyx.on("GET", /^\/v2\/available_phone_numbers$/, () => telnyxError(400, "10031"));
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({ data: [] }));

    const row = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    expect(row?.status).toBe("provision_failed");
    expect(row?.last_provision_error).toContain("no US inventory");
    expect(telnyx.callsTo("GET", /available_phone_numbers/)).toHaveLength(2);
  });

  it("propagates a non-inventory error (503) instead of falling through", async () => {
    const { env, telnyx } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    telnyx.on("GET", /^\/v2\/available_phone_numbers$/, () =>
      telnyxError(503, "service_unavailable"),
    );
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({ data: [] }));

    const row = await withoutRetryWaits(() =>
      provisionCompanyNumber(env, { companyId: COMPANY_ID, checkoutSessionId: CHECKOUT }),
    );
    // A transient 503 aborts the saga (the §11 cron retries) — it must NOT be
    // swallowed as "no inventory", so only the first (NDC) search runs.
    expect(row?.status).toBe("provision_failed");
    const searches = telnyx.callsTo("GET", /available_phone_numbers/);
    expect(new Set(searches.map((call) => call.query.toString())).size).toBe(1);
  });
});

describe("chosen-number ordering (choose-your-number)", () => {
  it("orders the EXACT chosen number and skips the inventory search", async () => {
    const { env, rest, telnyx } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    // Deliberately NO available_phone_numbers handler: if the saga searches,
    // the mock 404s and the test fails — proving the chosen number is ordered
    // directly.
    telnyx.on("POST", /^\/v2\/number_orders$/, () => ({
      data: {
        id: "order-c",
        status: "success",
        phone_numbers: [{ phone_number: "+12125550188" }],
      },
    }));
    telnyx.on("GET", /^\/v2\/phone_numbers$/, (call) =>
      call.query.get("filter[phone_number]") === "+12125550188"
        ? { data: [{ id: "pn-c", phone_number: "+12125550188" }] }
        : { data: [] },
    );
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: "cs_choose",
      country: "US",
      requested_area_code: "212",
      chosen_number_e164: "+12125550188",
    });
    const row = rest.rows("phone_numbers").at(-1) as unknown as PhoneNumberRow;

    const result = await resumeProvisioning(env, row);
    expect(result.status).toBe("active");
    expect(result.number_e164).toBe("+12125550188");
    const [order] = telnyx.callsTo("POST", /number_orders/);
    expect(order.body).toMatchObject({
      phone_numbers: [{ phone_number: "+12125550188" }],
    });
    expect(telnyx.callsTo("GET", /available_phone_numbers/)).toHaveLength(0);
    // The pick is consumed on success.
    expect(result.chosen_number_e164).toBeNull();
  });

  it("falls back to an in-region search when the chosen number is taken (4xx), never double-buying", async () => {
    const { env, rest, telnyx } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    telnyx.on("POST", /^\/v2\/number_orders$/, (call) => {
      const num = (call.body as { phone_numbers: { phone_number: string }[] })
        .phone_numbers[0].phone_number;
      // The chosen number was taken in the seconds since the pick.
      if (num === "+12125550188") return telnyxError(422, "10015");
      return {
        data: { id: "order-f", status: "success", phone_numbers: [{ phone_number: num }] },
      };
    });
    telnyx.on("GET", /^\/v2\/available_phone_numbers$/, (call) =>
      call.query.get("filter[national_destination_code]") === "212"
        ? { data: [{ phone_number: "+12125550200" }] }
        : { data: [] },
    );
    telnyx.on("GET", /^\/v2\/phone_numbers$/, (call) =>
      call.query.get("filter[phone_number]") === "+12125550200"
        ? { data: [{ id: "pn-f", phone_number: "+12125550200" }] }
        : { data: [] },
    );
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: "cs_taken",
      country: "US",
      requested_area_code: "212",
      chosen_number_e164: "+12125550188",
    });
    const row = rest.rows("phone_numbers").at(-1) as unknown as PhoneNumberRow;

    const result = await resumeProvisioning(env, row);
    expect(result.status).toBe("active");
    // A nearby local number in the SAME area code the user picked from.
    expect(result.number_e164).toBe("+12125550200");
    // Exactly two order attempts: the taken pick, then the fallback — never a
    // duplicate of a successful order.
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(2);
    const [search] = telnyx.callsTo("GET", /available_phone_numbers/);
    expect(search.query.get("filter[national_destination_code]")).toBe("212");
  });
});

describe("masked inventory (numbers not orderable at this Telnyx account level)", () => {
  it("never orders a masked number — fails honestly instead of looping on 10027", async () => {
    const { env, telnyx } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    // Telnyx MASKS un-orderable inventory (as it does for Canada): "+18253------".
    telnyx.on("GET", /^\/v2\/available_phone_numbers$/, () => ({
      data: [
        { phone_number: "+18253------" },
        { phone_number: "+18253------" },
      ],
    }));
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({ data: [] }));

    const row = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    expect(row?.status).toBe("provision_failed");
    // The masked number is NEVER ordered — no 10027 loop, no false "still setting up".
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(0);
    expect(row?.provision_failure_reason).toBe("no_inventory");
    expect(row?.last_provision_error).toContain("masked");
  });
});

describe("failure handling (§4.3)", () => {
  it("records provision_failed + emails the owner on the first failure", async () => {
    const { env, rest, telnyx, emails } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    telnyx.on("GET", /^\/v2\/available_phone_numbers$/, () => ({ data: [] }));
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({ data: [] }));

    const row = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    expect(row?.status).toBe("provision_failed");
    expect(row?.provision_attempts).toBe(1);
    expect(row?.last_provision_error).toContain("no US inventory");
    // Classified into a coarse, customer-safe reason for the honest-status UI.
    expect(row?.provision_failure_reason).toBe("no_inventory");

    expect(emails).toHaveLength(1);
    expect(emails[0].to).toContain("owner@acme.example");
    expect(emails[0].subject).toContain("still setting up");
    expect(emails[0].text).toContain("You don't need to do anything");

    // A later failure does NOT email again.
    const stored = rest.rows("phone_numbers")[0] as unknown as PhoneNumberRow;
    await resumeProvisioning(env, stored);
    expect(emails).toHaveLength(1);
  });

  it("preserves telnyx_order_id on a transient order-GET failure (no double purchase)", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: CHECKOUT,
      requested_area_code: "212",
      country: "US",
      telnyx_order_id: "order-inflight",
    });
    // The order may still be PENDING at Telnyx; the recovery GET fails transiently.
    telnyx.on("GET", /^\/v2\/number_orders\/order-inflight$/, () =>
      telnyxError(503, "service_unavailable"),
    );

    const stored = rest.rows("phone_numbers")[0] as unknown as PhoneNumberRow;
    const row = await withoutRetryWaits(() => resumeProvisioning(env, stored));

    // The failure is recorded, but the order id is KEPT so the next retry
    // re-GETs the SAME order — never orders a second number against a possibly
    // still-succeeding one.
    expect(row.status).toBe("provision_failed");
    expect(row.telnyx_order_id).toBe("order-inflight");
    expect(rest.rows("phone_numbers")[0].telnyx_order_id).toBe("order-inflight");
    // Crucially: no fresh number order was placed during this failed resume.
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(0);
  });

  it("clears telnyx_order_id when Telnyx authoritatively reports the order dead", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: CHECKOUT,
      requested_area_code: "212",
      country: "US",
      telnyx_order_id: "order-dead",
    });
    // Telnyx says the order failed — no live order to double-buy against.
    telnyx.on("GET", /^\/v2\/number_orders\/order-dead$/, () => ({
      data: { id: "order-dead", status: "failed", phone_numbers: [] },
    }));

    const stored = rest.rows("phone_numbers")[0] as unknown as PhoneNumberRow;
    const row = await resumeProvisioning(env, stored);

    // The dead order id is cleared so the retry path can order fresh.
    expect(row.telnyx_order_id).toBeNull();
    expect(rest.rows("phone_numbers")[0].telnyx_order_id).toBeNull();
  });
});

describe("reconcileNumbers — §11 crash-window recovery", () => {
  it("completes a row whose order id was persisted before a crash", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: CHECKOUT,
      requested_area_code: "212",
      country: "US",
      telnyx_order_id: "order-9",
      updated_at: new Date(Date.now() - 10 * 60_000).toISOString(),
    });
    telnyx.on("GET", /^\/v2\/number_orders\/order-9$/, () => ({
      data: {
        id: "order-9",
        status: "success",
        phone_numbers: [{ phone_number: "+12125550777" }],
      },
    }));
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
      data: [
        {
          id: "pn-9",
          phone_number: "+12125550777",
          customer_reference: COMPANY_ID,
        },
      ],
      meta: { total_pages: 1 },
    }));

    const summary = await reconcileNumbers(env);
    expect(summary.retried).toBe(1);
    expect(summary.activated).toBe(1);
    expect(summary.orphansFlagged).toBe(0);

    const [row] = rest.rows("phone_numbers");
    expect(row.status).toBe("active");
    expect(row.number_e164).toBe("+12125550777");
    expect(row.telnyx_phone_number_id).toBe("pn-9");
  });

  it("adopts a customer_reference orphan instead of ordering again", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: CHECKOUT,
      requested_area_code: "212",
      country: "US",
      updated_at: new Date(Date.now() - 10 * 60_000).toISOString(),
    });
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
      data: [
        {
          id: "pn-7",
          phone_number: "+12125550444",
          customer_reference: COMPANY_ID,
        },
      ],
      meta: { total_pages: 1 },
    }));

    const summary = await reconcileNumbers(env);
    expect(summary.activated).toBe(1);
    const [row] = rest.rows("phone_numbers");
    expect(row.status).toBe("active");
    expect(row.telnyx_phone_number_id).toBe("pn-7");
    // Adopted — never searched, never ordered.
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(0);
    expect(telnyx.callsTo("GET", /available_phone_numbers/)).toHaveLength(0);
  });

  it("respects the exponential backoff and the 5-attempt budget", async () => {
    const { env, rest, telnyx } = setup();
    // Fresh failure (attempts=3, updated seconds ago) → backoff not elapsed.
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provision_failed",
      provisioning_key: "key-a",
      country: "US",
      provision_attempts: 3,
    });
    // Budget exhausted → never retried.
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provision_failed",
      provisioning_key: "key-b",
      country: "US",
      provision_attempts: 5,
      updated_at: new Date(Date.now() - 86_400_000).toISOString(),
    });
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
      data: [],
      meta: { total_pages: 1 },
    }));

    const summary = await reconcileNumbers(env);
    expect(summary.retried).toBe(0);
  });

  it("skips canceled companies and flags unknown Telnyx-side numbers", async () => {
    const { env, rest, telnyx } = setup({ subscription_status: "canceled" });
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: CHECKOUT,
      country: "US",
      updated_at: new Date(Date.now() - 10 * 60_000).toISOString(),
    });
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
      data: [
        { id: "pn-mystery", phone_number: "+15555550123", customer_reference: null },
      ],
      meta: { total_pages: 1 },
    }));

    const summary = await reconcileNumbers(env);
    expect(summary.retried).toBe(0); // canceled → grace path owns it
    expect(summary.orphansFlagged).toBe(1);
  });

  it("never touches ported/hosted rows waiting on their own sagas", async () => {
    const { env, rest, telnyx } = setup();
    // A port sits at status='provisioning' for the whole multi-week transfer;
    // a hosted (text-enablement) row for the multi-day carrier review. The buy
    // saga running on either would ORDER A NEW NUMBER and overwrite the
    // owner's own number_e164 — the exact keep-your-number betrayal.
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      source: "ported",
      provisioning_key: "port-key",
      country: "US",
      number_e164: "+16135550100",
      updated_at: new Date(Date.now() - 86_400_000).toISOString(),
    });
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      source: "hosted",
      provisioning_key: "hosted-key",
      country: "US",
      number_e164: "+16135550200",
      updated_at: new Date(Date.now() - 86_400_000).toISOString(),
    });
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
      data: [],
      meta: { total_pages: 1 },
    }));

    const summary = await reconcileNumbers(env);
    expect(summary.retried).toBe(0);
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(0);
    expect(telnyx.callsTo("GET", /available_phone_numbers/)).toHaveLength(0);
    for (const row of rest.rows("phone_numbers")) {
      expect(row.status).toBe("provisioning"); // untouched
      expect(row.number_e164).toMatch(/^\+1613555/); // never overwritten
    }
  });
});

describe("double-order fail-safes (§4.3)", () => {
  it("the loser of a concurrent race orders NOTHING (per-row lease held)", async () => {
    // Simulate the PRIMARY race: thread A already holds the lease on the row.
    // Thread B (this resume) must return the row untouched and place NO order —
    // one paid slot, at most one number_order.
    const { env, rest, telnyx } = setup();
    happyPathTelnyx(telnyx);
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: CHECKOUT,
      requested_area_code: "212",
      country: "US",
      // A live lease held by the concurrent winner (3 minutes out).
      provisioning_lease_until: new Date(Date.now() + 180_000).toISOString(),
    });
    const row = rest.rows("phone_numbers")[0] as unknown as PhoneNumberRow;

    const result = await resumeProvisioning(env, row);

    expect(result.status).toBe("provisioning"); // untouched
    expect(result.number_e164 ?? null).toBeNull();
    // The whole point: the loser never searched, never ordered.
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(0);
    expect(telnyx.callsTo("GET", /available_phone_numbers/)).toHaveLength(0);
  });

  it("releases the lease on activation so a later resume can proceed", async () => {
    const { env, rest, telnyx } = setup();
    happyPathTelnyx(telnyx);
    const row = await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    expect(row?.status).toBe("active");
    // Lease cleared on the terminal success — nothing waits on it.
    expect(rest.rows("phone_numbers")[0].provisioning_lease_until).toBeNull();
  });

  it("sends a deterministic Idempotency-Key on the order POST, matching the persisted key", async () => {
    const { env, rest, telnyx } = setup();
    happyPathTelnyx(telnyx);
    await provisionCompanyNumber(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: CHECKOUT,
    });
    const [order] = telnyx.callsTo("POST", /number_orders/);
    const sentKey = order.headers.get("Idempotency-Key");
    expect(Boolean(sentKey)).toBe(true);
    // The exact key the row claimed BEFORE the POST — a crash-retry replays it.
    expect(sentKey).toBe(
      rest.rows("phone_numbers")[0].telnyx_order_idempotency_key,
    );
  });

  it("uses a FRESH idempotency key for the taken-fallback order (never deduped against the rejected pick)", async () => {
    const { env, rest, telnyx } = setup();
    telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
    telnyx.on("POST", /^\/v2\/number_orders$/, (call) => {
      const num = (call.body as { phone_numbers: { phone_number: string }[] })
        .phone_numbers[0].phone_number;
      if (num === "+12125550188") return telnyxError(422, "10015"); // chosen taken
      return {
        data: { id: "order-f", status: "success", phone_numbers: [{ phone_number: num }] },
      };
    });
    telnyx.on("GET", /^\/v2\/available_phone_numbers$/, () => ({
      data: [{ phone_number: "+12125550200" }],
    }));
    telnyx.on("GET", /^\/v2\/phone_numbers$/, (call) =>
      call.query.get("filter[phone_number]") === "+12125550200"
        ? { data: [{ id: "pn-f", phone_number: "+12125550200" }] }
        : { data: [] },
    );
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: "cs_taken",
      country: "US",
      requested_area_code: "212",
      chosen_number_e164: "+12125550188",
    });
    const row = rest.rows("phone_numbers").at(-1) as unknown as PhoneNumberRow;

    await resumeProvisioning(env, row);

    const orders = telnyx.callsTo("POST", /number_orders/);
    expect(orders).toHaveLength(2);
    const rejectedKey = orders[0].headers.get("Idempotency-Key");
    const fallbackKey = orders[1].headers.get("Idempotency-Key");
    expect(Boolean(rejectedKey)).toBe(true);
    expect(Boolean(fallbackKey)).toBe(true);
    // Distinct keys: the fallback is a genuinely new order, not a replay.
    expect(fallbackKey).not.toBe(rejectedKey);
  });

  it("clears the idempotency key when the order is authoritatively dead (fresh key on reorder)", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: CHECKOUT,
      requested_area_code: "212",
      country: "US",
      telnyx_order_id: "order-dead",
      telnyx_order_idempotency_key: "key-dead",
    });
    telnyx.on("GET", /^\/v2\/number_orders\/order-dead$/, () => ({
      data: { id: "order-dead", status: "failed", phone_numbers: [] },
    }));

    const stored = rest.rows("phone_numbers")[0] as unknown as PhoneNumberRow;
    await resumeProvisioning(env, stored);

    // Both the dead order id AND its key are cleared, so the retry orders fresh
    // instead of replaying (and re-reading) the failed order.
    expect(rest.rows("phone_numbers")[0].telnyx_order_id).toBeNull();
    expect(rest.rows("phone_numbers")[0].telnyx_order_idempotency_key).toBeNull();
  });

  it("reclaims a double-buy orphan owned by a SETTLED company with nothing in flight", async () => {
    const { env, rest, telnyx } = setup();
    // The company already holds its live number (settled) and has no provisioning
    // row — yet Telnyx reports an EXTRA number tagged to it: a pre-lease double-buy.
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: CHECKOUT,
      country: "US",
      number_e164: "+12125550001",
      telnyx_phone_number_id: "pn-live",
    });
    let deleted: string | null = null;
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
      data: [
        { id: "pn-live", phone_number: "+12125550001", customer_reference: COMPANY_ID },
        { id: "pn-orphan", phone_number: "+12125550999", customer_reference: COMPANY_ID },
      ],
      meta: { total_pages: 1 },
    }));
    telnyx.on("DELETE", /^\/v2\/phone_numbers\/pn-orphan$/, () => {
      deleted = "pn-orphan";
      return new Response(null, { status: 204 });
    });

    const summary = await reconcileNumbers(env);
    expect(summary.orphansReleased).toBe(1);
    expect(summary.orphansFlagged).toBe(0);
    expect(deleted).toBe("pn-orphan"); // the extra number was reclaimed
  });

  it("leaves a number alone that somebody gave up and can still take back", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "released",
      provisioning_key: CHECKOUT,
      country: "US",
      number_e164: "+12125550001",
      telnyx_phone_number_id: "pn-kept",
      kept_until: "2027-01-27T12:00:00.000Z",
    });
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
      data: [{ id: "pn-kept", phone_number: "+12125550001", customer_reference: COMPANY_ID }],
      meta: { total_pages: 1 },
    }));

    await reconcileNumbers(env);
    expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
  });

  it("leaves a number alone while a hosted order is waiting for it", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: "cs_live",
      country: "US",
      number_e164: "+12125550001",
      telnyx_phone_number_id: "pn-live",
    });
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      source: "hosted",
      provisioning_key: "te-1",
      country: "US",
      requested_number_e164: "+12125550999",
    });
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
      data: [{ id: "pn-hosted", phone_number: "+12125550999", customer_reference: COMPANY_ID }],
      meta: { total_pages: 1 },
    }));

    const summary = await reconcileNumbers(env);
    expect(summary.orphansReleased).toBe(0);
    expect(summary.orphansFlagged).toBe(0);
    expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
  });

  it("NEVER deletes an orphan while the company still has a row provisioning", async () => {
    const { env, rest, telnyx } = setup();
    // The company is BOTH settled (a live number) AND mid-provisioning a second
    // one (Pro). The unknown number may be exactly what the provisioning row is
    // about to adopt — deleting it would be catastrophic, so only flag it. This
    // exercises the in-flight guard specifically (settled alone would reclaim).
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: "cs_live",
      country: "US",
      number_e164: "+12125550001",
      telnyx_phone_number_id: "pn-live",
    });
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: CHECKOUT,
      country: "US",
      updated_at: new Date().toISOString(), // fresh → retry loop skips (backoff)
      provision_attempts: 1,
    });
    telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
      data: [
        { id: "pn-live", phone_number: "+12125550001", customer_reference: COMPANY_ID },
        { id: "pn-maybe", phone_number: "+12125550999", customer_reference: COMPANY_ID },
      ],
      meta: { total_pages: 1 },
    }));

    const summary = await reconcileNumbers(env);
    expect(summary.orphansReleased).toBe(0);
    expect(summary.orphansFlagged).toBe(1); // pn-maybe flagged, pn-live known
    expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
  });
});

describe("stuck-pending provisioning → provision_failed (§4.3 honest status)", () => {
  function seedPendingOrder(
    rest: ReturnType<typeof setup>["rest"],
    createdAt: string | null,
    key = "cs_pending",
  ): PhoneNumberRow {
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: key,
      requested_area_code: "212",
      country: "US",
      telnyx_order_id: "order-pending",
      created_at: createdAt,
    });
    return rest.rows("phone_numbers").at(-1) as unknown as PhoneNumberRow;
  }

  it("waits while a pending order is still within the dwell window", async () => {
    const { env, rest, telnyx } = setup();
    telnyx.on("GET", /^\/v2\/number_orders\/order-pending$/, () => ({
      data: { id: "order-pending", status: "pending", phone_numbers: [] },
    }));
    const now = new Date();
    const row = seedPendingOrder(
      rest,
      new Date(now.getTime() - 5 * 60_000).toISOString(),
    );

    const result = await resumeProvisioning(env, row, now);

    expect(result.status).toBe("provisioning"); // still setting up
    expect(rest.rows("phone_numbers")[0].telnyx_order_id).toBe("order-pending");
    expect(
      rest.rows("phone_numbers")[0].provision_failure_reason ?? null,
    ).toBeNull();
  });

  it("flips a perpetually-pending order to provision_failed past the dwell", async () => {
    const { env, rest, telnyx } = setup();
    telnyx.on("GET", /^\/v2\/number_orders\/order-pending$/, () => ({
      data: { id: "order-pending", status: "pending", phone_numbers: [] },
    }));
    const now = new Date();
    const row = seedPendingOrder(
      rest,
      new Date(now.getTime() - 11 * 60_000).toISOString(),
    );

    const result = await resumeProvisioning(env, row, now);

    expect(result.status).toBe("provision_failed");
    expect(result.provision_failure_reason).toBe("timeout");
    expect(result.provision_attempts).toBe(MAX_PROVISION_ATTEMPTS);
    const [stored] = rest.rows("phone_numbers");
    // Order id + key cleared so a remediation orders fresh; lease released.
    expect(stored.telnyx_order_id).toBeNull();
    expect(stored.telnyx_order_idempotency_key ?? null).toBeNull();
    expect(stored.provisioning_lease_until ?? null).toBeNull();
    // Never ordered a replacement in the same pass.
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(0);
  });

  it("keeps waiting when created_at is missing (never a false abandon)", async () => {
    const { env, rest, telnyx } = setup();
    telnyx.on("GET", /^\/v2\/number_orders\/order-pending$/, () => ({
      data: { id: "order-pending", status: "pending", phone_numbers: [] },
    }));
    const row = seedPendingOrder(rest, null);

    const result = await resumeProvisioning(env, row, new Date());
    expect(result.status).toBe("provisioning");
  });

  it("refuses to auto-order a second number for a MAX'd provision_failed row (duplicate-checkout guard)", async () => {
    const { env, rest, telnyx } = setup();
    happyPathTelnyx(telnyx);
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provision_failed",
      provisioning_key: CHECKOUT,
      country: "US",
      requested_area_code: "212",
      provision_attempts: MAX_PROVISION_ATTEMPTS,
      provision_failure_reason: "timeout",
    });
    const row = rest.rows("phone_numbers")[0] as unknown as PhoneNumberRow;

    const result = await resumeProvisioning(env, row);

    expect(result.status).toBe("provision_failed"); // untouched
    expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(0);
    expect(telnyx.callsTo("GET", /available_phone_numbers/)).toHaveLength(0);
    expect(rest.rows("phone_numbers")[0].provisioning_lease_until ?? null).toBeNull();
  });

  it("sweepStuckProvisioning flips a stuck row and leaves a fresh one alone", async () => {
    const { env, rest, telnyx } = setup();
    telnyx.on("GET", /^\/v2\/number_orders\/order-old$/, () => ({
      data: { id: "order-old", status: "pending", phone_numbers: [] },
    }));
    const now = new Date();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: "k-old",
      country: "US",
      requested_area_code: "212",
      telnyx_order_id: "order-old",
      created_at: new Date(now.getTime() - 11 * 60_000).toISOString(),
    });
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: "k-fresh",
      country: "US",
      telnyx_order_id: "order-fresh",
      created_at: new Date(now.getTime() - 30_000).toISOString(),
    });

    const summary = await sweepStuckProvisioning(env, now);

    expect(summary.swept).toBe(1);
    const old = rest.rows("phone_numbers").find((r) => r.provisioning_key === "k-old");
    expect(old?.status).toBe("provision_failed");
    expect(old?.provision_failure_reason).toBe("timeout");
    // The fresh row was never selected → never touched, never GET'd.
    const fresh = rest.rows("phone_numbers").find((r) => r.provisioning_key === "k-fresh");
    expect(fresh?.status).toBe("provisioning");
    expect(telnyx.callsTo("GET", /order-fresh/)).toHaveLength(0);
  });

  it("sweepStuckProvisioning skips canceled-subscription companies", async () => {
    const { env, rest, telnyx } = setup({ subscription_status: "canceled" });
    telnyx.on("GET", /^\/v2\/number_orders\/order-old$/, () => ({
      data: { id: "order-old", status: "pending", phone_numbers: [] },
    }));
    const now = new Date();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: "k-old",
      country: "US",
      telnyx_order_id: "order-old",
      created_at: new Date(now.getTime() - 11 * 60_000).toISOString(),
    });

    const summary = await sweepStuckProvisioning(env, now);

    expect(summary.swept).toBe(0);
    expect(rest.rows("phone_numbers")[0].status).toBe("provisioning"); // grace path owns it
    expect(telnyx.callsTo("GET", /order-old/)).toHaveLength(0);
  });
});

describe("resumeProvisioning — source guard", () => {
  it("refuses to run the buy saga on a non-provisioned row", async () => {
    const { env, telnyx } = setup();
    const hosted = {
      id: "33333333-3333-4333-8333-333333333333",
      company_id: COMPANY_ID,
      status: "provisioning",
      source: "hosted",
      provisioning_key: "hosted-key",
      requested_area_code: null,
      country: "US",
      number_e164: "+16135550200",
      telnyx_phone_number_id: null,
      telnyx_order_id: null,
      provision_attempts: 0,
      last_provision_error: null,
    } as unknown as PhoneNumberRow;

    const row = await resumeProvisioning(env, hosted);
    expect(row).toEqual(hosted); // returned untouched
    expect(telnyx.calls).toHaveLength(0); // no Telnyx traffic at all
  });
});

describe("suspend / release", () => {
  it("suspends active numbers app-side (no Telnyx call)", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: CHECKOUT,
      country: "US",
      number_e164: "+12125550123",
      telnyx_phone_number_id: "pn-1",
    });

    const suspended = await suspendCompanyNumbers(env, COMPANY_ID);
    expect(suspended).toHaveLength(1);
    expect(rest.rows("phone_numbers")[0].status).toBe("suspended");
    expect(Boolean(rest.rows("phone_numbers")[0].suspended_at)).toBe(true);
    expect(telnyx.calls).toHaveLength(0);
  });

  it("#523/#526 closes out every row that never became a number, and holds the one that did", async () => {
    // The proved defect: a `provision_failed` row with no number in it survived
    // cancellation in its own status, and every slot claim counts anything that
    // is not `released`. A Starter workspace resubscribing with one of these
    // and one real number on hold had its whole allowance filled by the row
    // with no phone number, and its only working number stayed held.
    //
    // #526 widened it to the two shapes that walked past the first version: a
    // row keeping a possibly-live order id (recordProvisionFailure keeps it on
    // purpose) and a row whose saga lease expired days ago.
    const { env, rest, telnyx } = setup({ subscription_status: "canceled" });
    const real = rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: "k-real",
      country: "US",
      number_e164: "+12125550123",
      telnyx_phone_number_id: "pn-1",
    });
    const ghost = rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provision_failed",
      provisioning_key: "k-ghost",
      country: "US",
      last_provision_error: "no_inventory",
    });
    const withOrder = rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provision_failed",
      provisioning_key: "k-order",
      country: "US",
      telnyx_order_id: "order-still-maybe",
    });
    const staleLease = rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provisioning",
      provisioning_key: "k-stale",
      country: "US",
      provisioning_lease_until: new Date(Date.now() - 60_000).toISOString(),
    });

    const suspended = await suspendCompanyNumbers(env, COMPANY_ID);

    // The real number is HELD, not released — that part is untouched.
    expect(suspended).toHaveLength(1);
    const rows = rest.rows("phone_numbers");
    expect(rows.find((r) => r.id === real.id)?.status).toBe("suspended");
    // The rows that are not numbers are closed out. Nothing was handed back to
    // a carrier: the two columns that could name a number are null on each.
    for (const dead of [ghost, withOrder, staleLease]) {
      const closed = rows.find((r) => r.id === dead.id);
      expect(closed?.status).toBe("released");
      expect(Boolean(closed?.released_at)).toBe(true);
    }
    // The order that might still land keeps its pointer. It is what
    // adoptOrphanNumber matches on if the number arrives after all.
    expect(rows.find((r) => r.id === withOrder.id)?.telnyx_order_id).toBe(
      "order-still-maybe",
    );
    expect(telnyx.calls).toHaveLength(0);
  });

  it("#526 the close-out is the database's decision — this module writes no release of its own", async () => {
    // What the predicate lets through is proved against a real database, one
    // clause at a time, in supabase/tests/dead_provisioning.test.sql. What is
    // pinned HERE is that there is only one predicate: a second one, spelled in
    // PostgREST filters on this side, is exactly what #526 R2 found — six
    // filters of which every single one could be deleted with the suite green.
    const { env, rest } = setup({ subscription_status: "canceled" });
    const writes: { method: string; body: unknown }[] = [];
    const recorder: FetchRoute = async (url, request) => {
      if (url.pathname === "/rest/v1/phone_numbers" && request.method !== "GET") {
        writes.push({
          method: request.method,
          body: await request.clone().json().catch(() => undefined),
        });
      }
      return undefined; // record only — FakeRest still answers
    };
    stubFetch(recorder, rest.route());
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: "k-real",
      country: "US",
      number_e164: "+12125550123",
      telnyx_phone_number_id: "pn-1",
    });
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "provision_failed",
      provisioning_key: "k-ghost",
      country: "US",
    });

    await suspendCompanyNumbers(env, COMPANY_ID);

    // Exactly one direct write to the table, and it is the suspend.
    expect(writes).toHaveLength(1);
    expect(writes[0].method).toBe("PATCH");
    expect(writes[0].body).toMatchObject({ status: "suspended" });
  });

  it("#526 a close-out that fails is recorded and swallowed — never the caller's problem", async () => {
    // Three callers run this: the cancellation webhook, the paid checkout and
    // the daily grace job. For each of them the thing it would take down is
    // worth more than the tidy-up — the day-1 notice, a returning customer's
    // number, the day-27 final warning — and the next daily pass asks again.
    // Silent it is not: the exception is on the record.
    const { env, rest } = setup({ subscription_status: "canceled" });
    const downstream: FetchRoute = (url) =>
      url.pathname === "/rest/v1/rpc/close_out_dead_provisioning"
        ? Response.json({ message: "db down" }, { status: 500 })
        : undefined;
    stubFetch(downstream, rest.route());
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: "k-real",
      country: "US",
      number_e164: "+12125550123",
      telnyx_phone_number_id: "pn-1",
    });

    // Cleared HERE rather than in a beforeEach: `toHaveBeenCalled` on a mock
    // this file never resets is satisfied by any earlier test in it, which is
    // how this very assertion survived its own mutation on the first attempt.
    resetCaptures();

    const suspended = await suspendCompanyNumbers(env, COMPANY_ID);

    // The consequential half happened anyway.
    expect(suspended).toHaveLength(1);
    expect(rest.rows("phone_numbers")[0].status).toBe("suspended");
    expect(exceptionsCaptured()).toHaveLength(1);
  });

  it("releases every non-released number, tolerating Telnyx 404", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: "k1",
      country: "US",
      number_e164: "+12125550001",
      telnyx_phone_number_id: "pn-1",
    });
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "suspended",
      provisioning_key: "k2",
      country: "US",
      number_e164: "+12125550002",
      telnyx_phone_number_id: "pn-2",
    });
    // D142: each release reads the number first; both are ungrouped (ours).
    telnyx.on("GET", /^\/v2\/phone_numbers\/(pn-[12])$/, (_call, match) => ({
      data: { id: match[1], billing_group_id: null },
    }));
    telnyx.on("DELETE", /^\/v2\/phone_numbers\/pn-1$/, () => new Response(null, { status: 204 }));
    telnyx.on("DELETE", /^\/v2\/phone_numbers\/pn-2$/, () => telnyxError(404, "10005"));

    const released = await releaseCompanyNumbers(env, COMPANY_ID);
    expect(released).toHaveLength(2);
    for (const row of rest.rows("phone_numbers")) {
      expect(row.status).toBe("released");
      expect(Boolean(row.released_at)).toBe(true);
    }
  });

  it("keeps a row un-released when the Telnyx release genuinely fails", async () => {
    const { env, rest, telnyx } = setup();
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: "k1",
      country: "US",
      number_e164: "+12125550001",
      telnyx_phone_number_id: "pn-1",
    });
    telnyx.on("GET", /^\/v2\/phone_numbers\/pn-1$/, () => ({
      data: { id: "pn-1", billing_group_id: null },
    }));
    telnyx.on("DELETE", /^\/v2\/phone_numbers\/pn-1$/, () => telnyxError(500, "10000"));

    await expect(releaseCompanyNumbers(env, COMPANY_ID)).rejects.toThrow(
      /release failed/,
    );
    expect(rest.rows("phone_numbers")[0].status).toBe("active");
  });

  it("#526 a database that predates the function is loud, not empty", async () => {
    // The shape check is the deploy-window guard: a Worker talking to a
    // database without `close_out_dead_provisioning` gets PostgREST's own
    // error shape back, and coercing that to `{eligible: false, closed: []}`
    // reads as "nothing to close out" forever - the silent shape of the exact
    // defect the function exists to end.
    //
    // Replacing the throw with that literal survived all 3804 tests, so the
    // guard was protecting a property nothing measured.
    const { env, rest } = setup({ subscription_status: "canceled" });
    const downstream: FetchRoute = (url) =>
      url.pathname === "/rest/v1/rpc/close_out_dead_provisioning"
        ? // A stale schema cache can return 200 with an incompatible body.
          Response.json({ hint: "no such function" }, {
            status: 200,
            headers: { "content-type": "application/json" },
          })
        : undefined;
    stubFetch(downstream, rest.route());

    await expect(closeOutDeadProvisioning(getDb(env), COMPANY_ID)).rejects.toThrow(
      /unexpected shape/,
    );
  });
});

/**
 * D142 — production and the rig share one Telnyx account, and every path below
 * sees the whole of it. Each environment may act only on its own partition:
 * production on numbers with NO billing group, the rig on its own group. A
 * number outside it is counted and left alone — never flagged, deleted or
 * adopted — and pages only when this environment has evidence it is its own
 * (tagged to one of OUR companies, or claimed by one of our rows), which is
 * what a customer's number gaining a billing group looks like.
 */
describe("D142 — the shared-account partition", () => {
  const RIG_GROUP = "bg-nonprod";
  /** A company only the OTHER environment's database knows. */
  const STRANGER_COMPANY = "33333333-3333-4333-8333-333333333333";

  beforeEach(() => {
    resetCaptures();
  });

  /** The orphan scan's own warnings ("flagged" / "reclaimed"), not ops notices. */
  const orphanWarnings = () =>
    exceptionsCaptured().filter(
      (c) => typeof c.error === "string" && c.error.startsWith("reconcile:"),
    );

  const mismatchAlerts = () => noticesCaptured("telnyx-ownership-mismatch");

  /** A SETTLED company with nothing in flight: an unknown number tagged to it is reclaimed. */
  function insertSettled(rest: FakeRest) {
    rest.insert("phone_numbers", {
      company_id: COMPANY_ID,
      status: "active",
      provisioning_key: CHECKOUT,
      country: "US",
      number_e164: "+12125550001",
      telnyx_phone_number_id: "pn-live",
    });
  }

  describe("the reconcile sweep", () => {
    it("production counts a rig number and does nothing else: no warning, no DELETE, no alert", async () => {
      const { env, rest, telnyx } = setup();
      insertSettled(rest);
      telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
        data: [
          { id: "pn-live", phone_number: "+12125550001", customer_reference: COMPANY_ID, billing_group_id: null },
          { id: "pn-rig", phone_number: "+12125550998", customer_reference: STRANGER_COMPANY, billing_group_id: RIG_GROUP },
          { id: "pn-rig-untagged", phone_number: "+12125550997", customer_reference: null, billing_group_id: RIG_GROUP },
        ],
        meta: { total_pages: 1 },
      }));
      telnyx.on("DELETE", /^\/v2\/phone_numbers\//, () => new Response(null, { status: 204 }));

      const log = vi.spyOn(console, "log").mockReturnValue(undefined);
      let logged: string;
      let summary: Awaited<ReturnType<typeof reconcileNumbers>>;
      try {
        summary = await reconcileNumbers(env);
        logged = log.mock.calls.flat().join("\n");
      } finally {
        log.mockRestore();
      }

      expect(summary.foreign).toBe(2);
      expect(summary.mismatched).toBe(0);
      expect(summary.orphansFlagged).toBe(0);
      expect(summary.orphansReleased).toBe(0);
      expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
      expect(orphanWarnings()).toEqual([]);
      // Tagged to nobody production knows: the rig's own business, not a page.
      expect(mismatchAlerts()).toEqual([]);
      // The sweep's one line of output is where an operator sees the count:
      // the cron runner discards the returned summary.
      expect(logged).toContain("2 Telnyx number(s) belong to another partition");
    });

    it("never DELETEs a grouped number even where an ungrouped one would be reclaimed", async () => {
      // The exact shape the double-buy net reclaims — settled company, nothing
      // in flight, unknown id tagged to it — except for the billing group. If
      // the rule ran after the reclaim branch, this is the number it deletes.
      const { env, rest, telnyx } = setup();
      insertSettled(rest);
      telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
        data: [
          { id: "pn-live", phone_number: "+12125550001", customer_reference: COMPANY_ID, billing_group_id: null },
          { id: "pn-grouped", phone_number: "+12125550999", customer_reference: COMPANY_ID, billing_group_id: "bg-oops" },
        ],
        meta: { total_pages: 1 },
      }));
      telnyx.on("DELETE", /^\/v2\/phone_numbers\//, () => new Response(null, { status: 204 }));

      const summary = await reconcileNumbers(env);

      expect(summary.foreign).toBe(1);
      expect(summary.orphansReleased).toBe(0);
      expect(summary.orphansFlagged).toBe(0);
      expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
      expect(orphanWarnings()).toEqual([]);
    });

    it("pages exactly when a foreign number's customer_reference names one of OUR companies", async () => {
      const { env, rest, telnyx } = setup();
      insertSettled(rest);
      telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
        data: [
          // A customer's number that gained a group: production stops managing
          // it, so without the page it would be orphaned in silence. Known to
          // phone_numbers, which is why ownership is decided before that skip.
          { id: "pn-live", phone_number: "+12125550001", customer_reference: COMPANY_ID, billing_group_id: "bg-oops" },
          { id: "pn-rig", phone_number: "+12125550998", customer_reference: STRANGER_COMPANY, billing_group_id: RIG_GROUP },
          { id: "pn-rig-untagged", phone_number: "+12125550997", customer_reference: null, billing_group_id: RIG_GROUP },
        ],
        meta: { total_pages: 1 },
      }));

      const summary = await reconcileNumbers(env);

      expect(summary.foreign).toBe(3);
      expect(summary.mismatched).toBe(1);
      const alerts = mismatchAlerts();
      expect(alerts).toHaveLength(1);
      expect(alerts[0].key).toBe("telnyx-ownership-mismatch");
      expect(alerts[0].level).toBe("error");
      expect(alerts[0].summary).toContain("pn-live");
      expect(alerts[0].summary).toContain(COMPANY_ID);
      // IDs only: phone numbers stay out of telemetry.
      expect(JSON.stringify(alerts[0])).not.toContain("+1212555");
    });

    it("reports a standing mismatch on every sweep that finds it, and leaves grouping to PostHog", async () => {
      const { env, rest, telnyx } = setup();
      insertSettled(rest);
      telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
        data: [
          { id: "pn-live", phone_number: "+12125550001", customer_reference: COMPANY_ID, billing_group_id: "bg-oops" },
        ],
        meta: { total_pages: 1 },
      }));

      for (let sweep = 0; sweep < 3; sweep += 1) {
        const summary = await reconcileNumbers(env);
        expect(summary.mismatched).toBe(1);
      }
      expect(mismatchAlerts()).toHaveLength(3);
    });

    it("pages for a number one of our rows claims by id or E.164, with no customer_reference at all", async () => {
      // A ported number never gets our customer_reference; the row's own id
      // and E.164 are the evidence it is ours.
      const { env, rest, telnyx } = setup();
      insertSettled(rest);
      rest.insert("phone_numbers", {
        company_id: COMPANY_ID,
        status: "active",
        source: "ported",
        provisioning_key: "port-1",
        country: "US",
        number_e164: "+12125550002",
        telnyx_phone_number_id: null,
      });
      telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
        data: [
          // Matched by id alone.
          { id: "pn-live", customer_reference: null, billing_group_id: "bg-oops" },
          // Matched by E.164 alone.
          { id: "pn-ported", phone_number: "+12125550002", customer_reference: null, billing_group_id: "bg-oops" },
          // Neither: the rig's.
          { id: "pn-rig", phone_number: "+12125550998", customer_reference: null, billing_group_id: RIG_GROUP },
        ],
        meta: { total_pages: 1 },
      }));

      const summary = await reconcileNumbers(env);

      expect(summary.foreign).toBe(3);
      expect(summary.mismatched).toBe(2);
      const alerts = mismatchAlerts();
      // One page for the batch, not one per number.
      expect(alerts).toHaveLength(1);
      expect(alerts[0].summary).toContain("2 Telnyx numbers");
      const detail = String(alerts[0].detail);
      expect(detail).toContain("pn-live");
      expect(detail).toContain("pn-ported");
      expect(detail).not.toContain("pn-rig");
      expect(JSON.stringify(alerts[0])).not.toContain("+1212555");
    });

    it("pages for a company that holds no live number yet (an open port)", async () => {
      // Recognised by customer_reference alone: the company is neither settled
      // nor mid-provisioning, so only the full set of known companies sees it.
      const { env, rest, telnyx } = setup();
      rest.insert("phone_numbers", {
        company_id: COMPANY_ID,
        status: "provisioning",
        source: "ported",
        provisioning_key: "port-1",
        country: "US",
        number_e164: null,
        telnyx_phone_number_id: null,
      });
      telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
        data: [
          { id: "pn-port", phone_number: "+12125550777", customer_reference: COMPANY_ID, billing_group_id: "bg-oops" },
        ],
        meta: { total_pages: 1 },
      }));

      const summary = await reconcileNumbers(env);

      expect(summary.mismatched).toBe(1);
      expect(mismatchAlerts()).toHaveLength(1);
      expect(mismatchAlerts()[0].summary).toContain("pn-port");
    });

    it("the rig reclaims an orphan in its OWN group and leaves production's numbers alone", async () => {
      const { env: base, rest, telnyx } = setup();
      const env = { ...base, TELNYX_BILLING_GROUP_ID: RIG_GROUP };
      // The rig's own database: one settled company whose live number is in
      // the rig's group.
      insertSettled(rest);
      telnyx.on("GET", /^\/v2\/phone_numbers$/, () => ({
        data: [
          { id: "pn-live", phone_number: "+12125550001", customer_reference: COMPANY_ID, billing_group_id: RIG_GROUP },
          // Production's customer: ungrouped, tagged to a company the rig has never seen.
          { id: "pn-prod", phone_number: "+12125550500", customer_reference: STRANGER_COMPANY, billing_group_id: null },
          // Ungrouped but tagged to a RIG company — the reclaim shape. Ownership
          // must stop it before the DELETE, and it pages.
          { id: "pn-prod-shaped", phone_number: "+12125550501", customer_reference: COMPANY_ID, billing_group_id: null },
          // The rig's own double-buy orphan: reclaimed as production would its own.
          { id: "pn-rig-orphan", phone_number: "+12125550999", customer_reference: COMPANY_ID, billing_group_id: RIG_GROUP },
        ],
        meta: { total_pages: 1 },
      }));
      telnyx.on("DELETE", /^\/v2\/phone_numbers\//, () => new Response(null, { status: 204 }));

      const summary = await reconcileNumbers(env);

      expect(summary.foreign).toBe(2);
      expect(summary.mismatched).toBe(1);
      expect(summary.orphansReleased).toBe(1);
      expect(summary.orphansFlagged).toBe(0);
      expect(
        telnyx.callsTo("DELETE", /phone_numbers/).map((call) => call.path),
      ).toEqual(["/v2/phone_numbers/pn-rig-orphan"]);
      expect(mismatchAlerts()).toHaveLength(1);
      expect(mismatchAlerts()[0].summary).toContain("pn-prod-shaped");
    });
  });

  describe("orphan adoption", () => {
    function orderingTelnyx(
      telnyx: TelnyxMock,
      tagged: Record<string, unknown>,
    ) {
      telnyx.on("POST", /^\/v2\/messaging_profiles$/, () => ({ data: { id: "profile-1" } }));
      telnyx.on("GET", /^\/v2\/available_phone_numbers$/, () => ({
        data: [{ phone_number: "+12125550123" }],
      }));
      telnyx.on("POST", /^\/v2\/number_orders$/, () => ({
        data: { id: "order-1", status: "success", phone_numbers: [{ phone_number: "+12125550123" }] },
      }));
      telnyx.on("GET", /^\/v2\/phone_numbers$/, (call) => {
        if (call.query.get("filter[customer_reference]") === COMPANY_ID) {
          return { data: [tagged] };
        }
        if (call.query.get("filter[phone_number]") === "+12125550123") {
          return { data: [{ id: "pn-1", phone_number: "+12125550123", billing_group_id: null }] };
        }
        return { data: [], meta: { total_pages: 1 } };
      });
    }

    it("never adopts a number outside the partition, even one tagged to this company", async () => {
      const { env, rest, telnyx } = setup();
      orderingTelnyx(telnyx, {
        id: "pn-grouped",
        phone_number: "+12125550999",
        customer_reference: COMPANY_ID,
        billing_group_id: RIG_GROUP,
      });

      const row = await provisionCompanyNumber(env, {
        companyId: COMPANY_ID,
        checkoutSessionId: CHECKOUT,
      });

      expect(row?.status).toBe("active");
      // Ordered its own number instead of taking the foreign one.
      expect(row?.telnyx_phone_number_id).toBe("pn-1");
      expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(1);
      expect(rest.rows("phone_numbers").map((r) => r.telnyx_phone_number_id)).not.toContain(
        "pn-grouped",
      );
    });

    it("buys a new number rather than adopting the one the company gave up", async () => {
      const { env, rest, telnyx } = setup();
      rest.insert("phone_numbers", {
        company_id: COMPANY_ID,
        status: "released",
        provisioning_key: "k-kept",
        country: "US",
        number_e164: "+12125550999",
        telnyx_phone_number_id: "pn-kept",
        kept_until: "2027-01-27T12:00:00.000Z",
      });
      orderingTelnyx(telnyx, {
        id: "pn-kept",
        phone_number: "+12125550999",
        customer_reference: COMPANY_ID,
        billing_group_id: null,
      });

      const row = await provisionCompanyNumber(env, {
        companyId: COMPANY_ID,
        checkoutSessionId: CHECKOUT,
      });

      expect(row?.telnyx_phone_number_id).toBe("pn-1");
      expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(1);
    });

    it("the rig adopts an orphan in its own group", async () => {
      const { env: base, telnyx } = setup();
      const env = { ...base, TELNYX_BILLING_GROUP_ID: RIG_GROUP };
      orderingTelnyx(telnyx, {
        id: "pn-rig",
        phone_number: "+12125550999",
        customer_reference: COMPANY_ID,
        billing_group_id: RIG_GROUP,
      });

      const row = await provisionCompanyNumber(env, {
        companyId: COMPANY_ID,
        checkoutSessionId: CHECKOUT,
      });

      expect(row?.telnyx_phone_number_id).toBe("pn-rig");
      expect(telnyx.callsTo("POST", /number_orders/)).toHaveLength(0);
    });
  });

  describe("number orders", () => {
    it("production's order body is unchanged: no billing_group_id key at all", async () => {
      const { env, telnyx } = setup();
      happyPathTelnyx(telnyx);
      await provisionCompanyNumber(env, { companyId: COMPANY_ID, checkoutSessionId: CHECKOUT });

      const [order] = telnyx.callsTo("POST", /number_orders/);
      expect(order.body).toEqual({
        phone_numbers: [{ phone_number: "+12125550123" }],
        messaging_profile_id: "profile-1",
        customer_reference: COMPANY_ID,
      });
      expect(order.body).not.toHaveProperty("billing_group_id");
    });

    it("the rig's order carries its billing group", async () => {
      const { env: base, telnyx } = setup();
      const env = { ...base, TELNYX_BILLING_GROUP_ID: RIG_GROUP };
      happyPathTelnyx(telnyx);
      await provisionCompanyNumber(env, { companyId: COMPANY_ID, checkoutSessionId: CHECKOUT });

      const [order] = telnyx.callsTo("POST", /number_orders/);
      expect(order.body).toEqual({
        phone_numbers: [{ phone_number: "+12125550123" }],
        messaging_profile_id: "profile-1",
        customer_reference: COMPANY_ID,
        billing_group_id: RIG_GROUP,
      });
    });
  });

  describe("release (GET-then-check)", () => {
    function insertHeld(rest: FakeRest, telnyxId = "pn-1", e164 = "+12125550001") {
      return rest.insert("phone_numbers", {
        company_id: COMPANY_ID,
        status: "suspended",
        provisioning_key: `k-${telnyxId}`,
        country: "US",
        number_e164: e164,
        telnyx_phone_number_id: telnyxId,
      });
    }

    it("reads the number before deleting it, and deletes one that is ours", async () => {
      const { env, rest, telnyx } = setup();
      insertHeld(rest);
      telnyx.on("GET", /^\/v2\/phone_numbers\/pn-1$/, () => ({
        data: { id: "pn-1", customer_reference: COMPANY_ID, billing_group_id: null },
      }));
      telnyx.on("DELETE", /^\/v2\/phone_numbers\/pn-1$/, () => new Response(null, { status: 204 }));

      await releaseCompanyNumbers(env, COMPANY_ID);

      expect(telnyx.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
        "GET /v2/phone_numbers/pn-1",
        "DELETE /v2/phone_numbers/pn-1",
      ]);
      expect(rest.rows("phone_numbers")[0].status).toBe("released");
    });

    it("hands back the numbers whose month is over, and goes on after one that fails", async () => {
      const { env, rest, telnyx } = setup();
      const now = new Date("2027-01-27T14:00:00.000Z");
      for (const [id, keptUntil] of [
        ["pn-1", "2027-01-27T12:00:00.000Z"],
        ["pn-2", "2027-01-27T12:00:00.000Z"],
        // Within the hour, in which somebody may just be taking it back.
        ["pn-3", "2027-01-27T13:30:00.000Z"],
      ]) {
        Object.assign(insertHeld(rest, id, `+1212555000${id.at(-1)}`), { status: "released", kept_until: keptUntil });
        telnyx.on("GET", new RegExp(`^/v2/phone_numbers/${id}$`), () => ({ data: { id, billing_group_id: null } }));
      }
      telnyx.on("DELETE", /^\/v2\/phone_numbers\/pn-1$/, () => telnyxError(500, "10000"));
      telnyx.on("DELETE", /^\/v2\/phone_numbers\/pn-2$/, () => new Response(null, { status: 204 }));

      await expect(releaseKeptNumbers(env, now)).rejects.toThrow("1 kept numbers");

      expect(rest.rows("phone_numbers").map((row) => row.kept_until)).toEqual([
        "2027-01-27T12:00:00.000Z",
        null,
        "2027-01-27T13:30:00.000Z",
      ]);
      expect(telnyx.callsTo("DELETE", /pn-3/)).toHaveLength(0);
    });

    it("never cuts a line another number runs on by now", async () => {
      const { env, rest, telnyx } = setup();
      Object.assign(insertHeld(rest), { status: "released", kept_until: "2027-01-01T00:00:00.000Z" });
      Object.assign(insertHeld(rest), { status: "active", company_id: "99999999-9999-4999-8999-999999999999" });

      await releaseKeptNumbers(env, new Date("2027-01-27T14:00:00.000Z"));

      expect(telnyx.calls).toHaveLength(0);
      expect(rest.rows("phone_numbers")[0].kept_until).toBeNull();
    });

    it("hands back all of a workspace's when it is erased", async () => {
      const { env, rest, telnyx } = setup();
      Object.assign(insertHeld(rest), { status: "released", kept_until: "2099-01-01T00:00:00.000Z" });
      telnyx.on("GET", /^\/v2\/phone_numbers\/pn-1$/, () => ({ data: { id: "pn-1", billing_group_id: null } }));
      telnyx.on("DELETE", /^\/v2\/phone_numbers\/pn-1$/, () => new Response(null, { status: 204 }));

      await releaseKeptNumbers(env, { companyId: COMPANY_ID });

      expect(telnyx.callsTo("DELETE", /pn-1/)).toHaveLength(1);
      expect(rest.rows("phone_numbers")[0].kept_until).toBeNull();
    });

    it("NEVER DELETEs a number outside the partition, keeps the row, and pages", async () => {
      const { env, rest, telnyx } = setup();
      const row = insertHeld(rest) as unknown as PhoneNumberRow;
      telnyx.on("GET", /^\/v2\/phone_numbers\/pn-1$/, () => ({
        data: { id: "pn-1", customer_reference: COMPANY_ID, billing_group_id: "bg-oops" },
      }));
      telnyx.on("DELETE", /^\/v2\/phone_numbers\//, () => new Response(null, { status: 204 }));

      // The single release (the owner's DELETE /v1/numbers/:id) fails loudly...
      await expect(releaseNumberRow(env, row)).rejects.toBeInstanceOf(
        TelnyxPartitionRefusal,
      );

      expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
      // "released" would claim a number we did not give up.
      expect(rest.rows("phone_numbers")[0].status).toBe("suspended");
      expect(mismatchAlerts()).toHaveLength(1);
      expect(mismatchAlerts()[0].level).toBe("error");
      expect(mismatchAlerts()[0].summary).toContain("pn-1");
    });

    it("a refusal does not fail the grace batch: no retry can fix it, and the company's other numbers are still released", async () => {
      // A failed batch would block the grace job's campaign deactivation until
      // someone edits the portal.
      const { env, rest, telnyx } = setup();
      insertHeld(rest, "pn-1", "+12125550001");
      insertHeld(rest, "pn-2", "+12125550002");
      telnyx.on("GET", /^\/v2\/phone_numbers\/pn-1$/, () => ({
        data: { id: "pn-1", customer_reference: COMPANY_ID, billing_group_id: "bg-oops" },
      }));
      telnyx.on("GET", /^\/v2\/phone_numbers\/pn-2$/, () => ({
        data: { id: "pn-2", customer_reference: COMPANY_ID, billing_group_id: null },
      }));
      telnyx.on("DELETE", /^\/v2\/phone_numbers\//, () => new Response(null, { status: 204 }));

      const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
      let released: PhoneNumberRow[];
      try {
        released = await releaseCompanyNumbers(env, COMPANY_ID);
      } finally {
        warn.mockRestore();
      }

      expect(released.map((row) => row.telnyx_phone_number_id)).toEqual(["pn-2"]);
      expect(
        telnyx.callsTo("DELETE", /phone_numbers/).map((call) => call.path),
      ).toEqual(["/v2/phone_numbers/pn-2"]);
      const status = Object.fromEntries(
        rest.rows("phone_numbers").map((row) => [row.telnyx_phone_number_id, row.status]),
      );
      expect(status).toEqual({ "pn-1": "suspended", "pn-2": "released" });
      expect(mismatchAlerts()).toHaveLength(1);
    });

    it("pages whatever the customer_reference says: our own row claiming the id is the evidence", async () => {
      const { env, rest, telnyx } = setup();
      const row = insertHeld(rest) as unknown as PhoneNumberRow;
      telnyx.on("GET", /^\/v2\/phone_numbers\/pn-1$/, () => ({
        data: { id: "pn-1", customer_reference: null, billing_group_id: "bg-oops" },
      }));

      await expect(releaseNumberRow(env, row)).rejects.toBeInstanceOf(
        TelnyxPartitionRefusal,
      );

      expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
      expect(mismatchAlerts()).toHaveLength(1);
    });

    it("the rig never DELETEs a production number its own row points at, and pages", async () => {
      const { env: base, rest, telnyx } = setup();
      const env = { ...base, TELNYX_BILLING_GROUP_ID: RIG_GROUP };
      const row = insertHeld(rest) as unknown as PhoneNumberRow;
      telnyx.on("GET", /^\/v2\/phone_numbers\/pn-1$/, () => ({
        data: { id: "pn-1", customer_reference: STRANGER_COMPANY, billing_group_id: null },
      }));
      telnyx.on("DELETE", /^\/v2\/phone_numbers\//, () => new Response(null, { status: 204 }));

      await expect(releaseNumberRow(env, row)).rejects.toBeInstanceOf(
        TelnyxPartitionRefusal,
      );

      expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
      expect(rest.rows("phone_numbers")[0].status).toBe("suspended");
      expect(mismatchAlerts()).toHaveLength(1);
    });

    it("converges without a DELETE when Telnyx says the number is already gone", async () => {
      const { env, rest, telnyx } = setup();
      insertHeld(rest);
      telnyx.on("GET", /^\/v2\/phone_numbers\/pn-1$/, () => telnyxError(404, "10005"));

      await releaseCompanyNumbers(env, COMPANY_ID);

      expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
      expect(rest.rows("phone_numbers")[0].status).toBe("released");
    });

    it("keeps the row un-released when the read itself fails", async () => {
      const { env, rest, telnyx } = setup();
      insertHeld(rest);
      telnyx.on("GET", /^\/v2\/phone_numbers\/pn-1$/, () => telnyxError(500, "10000"));

      await expect(withoutRetryWaits(() => releaseCompanyNumbers(env, COMPANY_ID))).rejects.toThrow(/release failed/);

      expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
      expect(rest.rows("phone_numbers")[0].status).toBe("suspended");
    });

    // Production's partition is "no billing group", so any read that does not
    // positively state the group would otherwise count as production's own
    // number and be DELETEd.
    it.each([
      ["a number that does not state its billing group", () => ({ data: { id: "pn-1" } })],
      ["data: null", () => ({ data: null })],
      ["an empty 204", () => new Response(null, { status: 204 })],
      ["a different number", () => ({ data: { id: "pn-other", billing_group_id: null } })],
    ])("fails closed on %s: no DELETE, the row is kept", async (_label, reply) => {
      const { env, rest, telnyx } = setup();
      insertHeld(rest);
      telnyx.on("GET", /^\/v2\/phone_numbers\/pn-1$/, reply);
      telnyx.on("DELETE", /^\/v2\/phone_numbers\//, () => new Response(null, { status: 204 }));

      await expect(releaseCompanyNumbers(env, COMPANY_ID)).rejects.toThrow(/release failed/);

      expect(telnyx.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
      expect(rest.rows("phone_numbers")[0].status).toBe("suspended");
    });
  });
});
