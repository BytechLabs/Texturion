import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { registrationRoutes } from "./registration";
import type { AppEnv, MemberRole } from "../context";
import type { RateLimiter } from "../env";
import { ApiError, errorResponse } from "../http/errors";
import { emailRoute, FakeRest, telnyxError, TelnyxMock } from '../telnyx/test-support';
import type { SentEmailCapture } from '../telnyx/test-support';
import { completeEnv, stubFetch } from '../test/support';
import type { FetchRoute } from '../test/support';

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";

const REGISTRATION_DEFAULTS = {
  status: "draft",
  sole_proprietor: false,
  telnyx_id: null,
  data: {},
  rejection_reason: null,
  submission_count: 0,
  reactivation_count: 0,
  submitted_at: null,
  approved_at: null,
  rejected_at: null,
  deactivated_at: null,
  otp_nudged_at: null,
  otp_resend_count: 0,
};

const BRAND_BODY = {
  displayName: "Acme Plumbing",
  companyName: "Acme Plumbing LLC",
  ein: "12-3456789",
  email: "owner@acme.example",
  phone: "+12125550100",
  vertical: "PROFESSIONAL",
  street: "1 Main St",
  city: "New York",
  state: "NY",
  postalCode: "10001",
  country: "US",
  website: "https://acme.example",
};

const SOLE_PROP_BODY = {
  displayName: "Pat's Plumbing",
  firstName: "Pat",
  lastName: "Doe",
  mobilePhone: "+12125550111",
  email: "pat@acme.example",
  phone: "+12125550100",
  vertical: "PROFESSIONAL",
  street: "1 Main St",
  city: "New York",
  state: "NY",
  postalCode: "10001",
  country: "US",
};

const CAMPAIGN_BODY = {
  messageFlow:
    "Customers text our business number first, or ask us in person / by phone to text them. We never send marketing blasts.",
  sample1:
    "Hi, this is Acme Plumbing — we can come Tuesday at 3pm, does that work for you?",
  sample2:
    "Your appointment is confirmed for tomorrow at 9am. Reply STOP to opt out.",
};

/**
 * The /v1 middleware chain (JWT + X-Company-Id) has its own foundation suite;
 * these tests synthesize its output variables and exercise the REAL route
 * handlers + requireRole gates + real supabase-js/Telnyx/Stripe HTTP against
 * the stubbed network edge.
 */
function buildHarness(companyOverrides: Record<string, unknown> = {}) {
  const env = completeEnv();
  const rest = new FakeRest(env);
  rest.table("companies");
  rest.table("messaging_registrations", REGISTRATION_DEFAULTS);
  rest.table("phone_numbers", { status: "active" });
  rest.table("company_members");
  rest.user(OWNER_ID, "owner@acme.example");
  rest.insert("companies", {
    id: COMPANY_ID,
    name: "Acme Plumbing",
    country: "US",
    us_texting_enabled: true,
    subscription_status: "active",
    stripe_customer_id: "cus_1",
    registration_fee_paid_at: "2026-07-01T00:00:00.000Z",
    ...companyOverrides,
  });
  rest.insert("company_members", {
    company_id: COMPANY_ID,
    user_id: OWNER_ID,
    role: "owner",
    deactivated_at: null,
  });
  // Faithful double of bump_registration_otp_counter (#38 — the SQL itself is
  // covered by supabase/tests/route_limits.test.sql): guarded increment of the
  // brand row's lifetime OTP-resend budget, driven by the same FakeRest rows.
  rest.rpc("bump_registration_otp_counter", (args) => {
    const row = rest
      .rows("messaging_registrations")
      .find(
        (r) =>
          r.id === args.p_registration_id &&
          r.company_id === args.p_company_id &&
          r.kind === "brand",
      );
    if (!row || Number(row.otp_resend_count ?? 0) >= Number(args.p_cap)) {
      return { allowed: false };
    }
    row.otp_resend_count = Number(row.otp_resend_count ?? 0) + 1;
    return { allowed: true, count: row.otp_resend_count };
  });
  // Faithful double of bump_registration_counter (#40 — the SQL itself is
  // covered by supabase/tests/registration_caps.test.sql): guarded increment
  // of the campaign row's lifetime submission/reactivation budgets.
  rest.rpc("bump_registration_counter", (args) => {
    const counter = args.p_counter as string;
    const row = rest
      .rows("messaging_registrations")
      .find(
        (r) => r.id === args.p_row_id && r.company_id === args.p_company_id,
      );
    if (!row || Number(row[counter] ?? 0) >= Number(args.p_cap)) {
      return { allowed: false };
    }
    row[counter] = Number(row[counter] ?? 0) + 1;
    return { allowed: true, count: row[counter] };
  });

  const telnyx = new TelnyxMock();
  const emails: SentEmailCapture[] = [];
  const state = { role: "admin" as MemberRole };

  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("userId", OWNER_ID);
    c.set("companyId", COMPANY_ID);
    c.set("role", state.role);
    c.set("memberId", "m-1");
    await next();
  });
  app.route("/v1/registration", registrationRoutes);
  app.onError((error, c) => {
    if (error instanceof ApiError) {
      return errorResponse(c, error.code, error.message, error.reference);
    }
    return c.json(
      { error: { code: "internal_error", message: String(error) } },
      500,
    );
  });

  const extraRoutes: FetchRoute[] = [];
  const stub = () =>
    stubFetch(rest.route(), telnyx.route(), emailRoute(emails), ...extraRoutes);
  stub();

  return {
    env,
    rest,
    telnyx,
    emails,
    state,
    addRoute: (route: FetchRoute) => {
      extraRoutes.push(route);
      stub();
    },
    request: (path: string, init?: RequestInit) =>
      app.request(path, init, env),
  };
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /v1/registration", () => {
  it("returns brand + campaign rows; wizard data only for owner/admin", async () => {
    const harness = buildHarness();
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "brand",
      status: "pending",
      telnyx_id: "brand-1",
      data: BRAND_BODY,
    });

    const adminRes = await harness.request("/v1/registration");
    expect(adminRes.status).toBe(200);
    const adminBody = await adminRes.json<{
      brand: Record<string, unknown>;
      campaign: unknown;
    }>();
    expect(adminBody.brand.status).toBe("pending");
    expect(adminBody.brand.data).toMatchObject({ ein: "12-3456789" });
    expect(adminBody.campaign).toBeNull();
    // Vendor id never leaves the server.
    expect(adminBody.brand.telnyx_id).toBeUndefined();

    harness.state.role = "member";
    const memberRes = await harness.request("/v1/registration");
    const memberBody = await memberRes.json<{
      brand: Record<string, unknown>;
    }>();
    expect(memberBody.brand.status).toBe("pending");
    expect(memberBody.brand.data).toBeUndefined();
  });
});

describe("GET /v1/registration allowed actions (#722)", () => {
  it("offers edit and submit on a draft or rejected row, nothing while under review", async () => {
    const harness = buildHarness();
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "brand",
      status: "rejected",
      telnyx_id: "brand-1",
      data: BRAND_BODY,
    });
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "campaign",
      status: "pending",
      data: CAMPAIGN_BODY,
    });
    const body = await (await harness.request("/v1/registration")).json<{
      brand: { allowed_actions: string[] };
      campaign: { allowed_actions: string[] };
    }>();
    expect(body.brand.allowed_actions).toEqual(["edit", "submit"]);
    expect(body.campaign.allowed_actions).toEqual([]);

    harness.state.role = "member";
    const member = await (await harness.request("/v1/registration")).json<{
      brand: { allowed_actions: string[] };
    }>();
    expect(member.brand.allowed_actions).toEqual([]);
  });
});

describe("PUT /v1/registration", () => {
  it("is owner/admin only", async () => {
    const harness = buildHarness();
    harness.state.role = "member";
    const res = await harness.request(
      "/v1/registration",
      jsonInit("PUT", { brand: BRAND_BODY }),
    );
    expect(res.status).toBe(403);
  });

  it.each(["incomplete", "incomplete_expired"])("blocks all registration writes before checkout (%s)", async (status) => {
    const harness = buildHarness({ subscription_status: status, registration_fee_paid_at: null });
    for (const body of [{ brand: BRAND_BODY }, { campaign: CAMPAIGN_BODY }, { brand: BRAND_BODY, campaign: CAMPAIGN_BODY }]) {
      const response = await harness.request("/v1/registration", jsonInit("PUT", body));
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({
        error: { message_key: "apiRefusals.registrationCheckoutRequired" },
      });
    }
    expect(harness.rest.rows("messaging_registrations")).toEqual([]);
  });

  it("submits a paid workspace's brand only after both drafts are saved", async () => {
    const harness = buildHarness();
    harness.telnyx.on("GET", /^\/v2\/10dlc\/brand$/, () => ({ records: [] }));
    harness.telnyx.on("POST", /^\/v2\/10dlc\/brand$/, () => ({ data: { brandId: "brand-1" } }));
    const brand = await harness.request("/v1/registration", jsonInit("PUT", { brand: BRAND_BODY }));
    expect(brand.status).toBe(200);
    await expect(brand.json()).resolves.toMatchObject({ brand: { status: "draft" }, campaign: null });
    expect(harness.telnyx.callsTo("POST", /\/v2\/10dlc\/brand$/)).toHaveLength(0);

    const campaign = await harness.request("/v1/registration", jsonInit("PUT", { campaign: CAMPAIGN_BODY }));
    expect(campaign.status).toBe(200);
    await expect(campaign.json()).resolves.toMatchObject({ brand: { status: "submitted" } });
    expect(harness.telnyx.callsTo("POST", /\/v2\/10dlc\/brand$/)).toHaveLength(1);
  });

  it("submits a paid workspace's brand after the owner saves its business details", async () => {
    const harness = buildHarness();
    harness.rest.insert("messaging_registrations", { company_id: COMPANY_ID, kind: "campaign", data: CAMPAIGN_BODY });
    harness.telnyx.on("GET", /^\/v2\/10dlc\/brand$/, () => ({ records: [] }));
    harness.telnyx.on("POST", /^\/v2\/10dlc\/brand$/, () => ({ data: { brandId: "brand-1" } }));
    const res = await harness.request("/v1/registration", jsonInit("PUT", { brand: BRAND_BODY }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ brand: { status: "submitted" } });
    expect(harness.telnyx.callsTo("POST", /\/v2\/10dlc\/brand$/)).toHaveLength(1);
  });

  it("saves nothing carriers would turn down, and says which detail it is", async () => {
    const harness = buildHarness();
    const res = await harness.request("/v1/registration", jsonInit("PUT", { brand: { ...BRAND_BODY, postalCode: "1000" } }));
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({ error: { message_key: "apiRefusals.registrationZip" } });
    expect(harness.rest.rows("messaging_registrations")).toEqual([]);
  });

  it("upserts brand + campaign drafts (EIN branch)", async () => {
    const harness = buildHarness();
    const res = await harness.request(
      "/v1/registration",
      jsonInit("PUT", { brand: BRAND_BODY, campaign: CAMPAIGN_BODY }),
    );
    expect(res.status).toBe(200);
    const rows = harness.rest.rows("messaging_registrations");
    expect(rows).toHaveLength(2);
    const brand = rows.find((row) => row.kind === "brand");
    expect(brand?.status).toBe("draft");
    expect(brand?.sole_proprietor).toBe(false);
    expect(brand?.data).toMatchObject({ companyName: "Acme Plumbing LLC" });
  });

  it("accepts the EIN branch with no website — website is optional (G7)", async () => {
    const harness = buildHarness();
    const noWebsite: Record<string, unknown> = { ...BRAND_BODY };
    delete noWebsite.website;
    const res = await harness.request(
      "/v1/registration",
      jsonInit("PUT", { brand: noWebsite, campaign: CAMPAIGN_BODY }),
    );
    expect(res.status).toBe(200);
    const brand = harness.rest
      .rows("messaging_registrations")
      .find((row) => row.kind === "brand");
    expect(brand?.status).toBe("draft");
    expect(brand?.data).not.toHaveProperty("website");
  });

  it("treats an empty-string website as absent on the EIN branch (G7)", async () => {
    const harness = buildHarness();
    const res = await harness.request(
      "/v1/registration",
      jsonInit("PUT", { brand: { ...BRAND_BODY, website: "  " }, campaign: CAMPAIGN_BODY }),
    );
    expect(res.status).toBe(200);
  });

  it.each([SOLE_PROP_BODY, { ...SOLE_PROP_BODY, ein: "1234" }])(
    "upserts sole-prop drafts without saving an identifier",
    async (brand) => {
      const harness = buildHarness();
      const res = await harness.request(
        "/v1/registration",
        jsonInit("PUT", { brand, campaign: CAMPAIGN_BODY }),
      );
      expect(res.status).toBe(200);
      for (const row of harness.rest.rows("messaging_registrations")) {
        expect(row.sole_proprietor).toBe(true);
        expect(row.data).not.toHaveProperty("ein");
      }
    },
  );

  it("rejects a payload mixing the EIN and sole-prop branches (422)", async () => {
    const harness = buildHarness();
    const res = await harness.request(
      "/v1/registration",
      jsonInit("PUT", {
        brand: { ...BRAND_BODY, firstName: "Pat", mobilePhone: "+12125550111" },
      }),
    );
    expect(res.status).toBe(422);
    const body = await res.json<{ error: { code: string } }>();
    expect(body.error.code).toBe("validation_failed");
  });

  it("rejects a sole-prop last-4 that is not exactly 4 digits (SPEC §10: never a full SSN)", async () => {
    const harness = buildHarness();
    const res = await harness.request(
      "/v1/registration",
      jsonInit("PUT", { brand: { ...SOLE_PROP_BODY, ein: "123456789" } }),
    );
    expect(res.status).toBe(422);
  });

  it("409s once the row is submitted (immutable outside draft/rejected)", async () => {
    const harness = buildHarness();
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "brand",
      status: "submitted",
      telnyx_id: "brand-1",
      data: BRAND_BODY,
    });
    const res = await harness.request(
      "/v1/registration",
      jsonInit("PUT", { brand: BRAND_BODY }),
    );
    expect(res.status).toBe(409);
  });

  it("allows editing a rejected row (fix-and-resubmit, §4.4 R4)", async () => {
    const harness = buildHarness();
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "brand",
      status: "rejected",
      telnyx_id: "brand-1",
      rejection_reason: "bad EIN",
      data: BRAND_BODY,
    });
    const res = await harness.request(
      "/v1/registration",
      jsonInit("PUT", { brand: { ...BRAND_BODY, ein: "98-7654321" } }),
    );
    expect(res.status).toBe(200);
    const brand = harness.rest
      .rows("messaging_registrations")
      .find((row) => row.kind === "brand");
    expect(brand?.data).toMatchObject({ ein: "98-7654321" });
    expect(brand?.status).toBe("rejected"); // submit flips it, not PUT
  });
});

describe("POST /v1/registration/submit", () => {
  it("409s when the fee has not been paid", async () => {
    const harness = buildHarness({ registration_fee_paid_at: null });
    const res = await harness.request("/v1/registration/submit", {
      method: "POST",
    });
    expect(res.status).toBe(409);
  });

  it("409s for CA companies without us_texting_enabled", async () => {
    const harness = buildHarness({
      country: "CA",
      us_texting_enabled: false,
    });
    const res = await harness.request("/v1/registration/submit", {
      method: "POST",
    });
    expect(res.status).toBe(409);
  });

  it("submits a complete draft (R1) and reports the action", async () => {
    const harness = buildHarness();
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "brand",
      data: BRAND_BODY,
    });
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "campaign",
      data: CAMPAIGN_BODY,
    });
    // #51: the brand-create path first checks for an adoptable orphan brand.
    harness.telnyx.on("GET", /^\/v2\/10dlc\/brand$/, () => ({ records: [] }));
    harness.telnyx.on("POST", /^\/v2\/10dlc\/brand$/, () => ({
      data: { brandId: "brand-1" },
    }));

    const res = await harness.request("/v1/registration/submit", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const body = await res.json<{
      action: string;
      brand: { status: string };
    }>();
    expect(body.action).toBe("brand_submitted");
    expect(body.brand.status).toBe("submitted");
  });

  it("409s (with the reason) when the details are missing", async () => {
    const harness = buildHarness();
    const res = await harness.request("/v1/registration/submit", {
      method: "POST",
    });
    expect(res.status).toBe(409);
  });

  it("answers with the registration when saving the fix already sent it", async () => {
    const harness = buildHarness();
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "brand",
      status: "rejected",
      telnyx_id: "brand-1",
      data: BRAND_BODY,
    });
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "campaign",
      data: CAMPAIGN_BODY,
    });
    harness.telnyx.on("PUT", /^\/v2\/10dlc\/brand\/brand-1$/, () => ({
      data: { brandId: "brand-1" },
    }));

    const saved = await harness.request("/v1/registration", {
      method: "PUT",
      body: JSON.stringify({ brand: BRAND_BODY }),
    });
    expect(saved.status).toBe(200);

    const res = await harness.request("/v1/registration/submit", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      action: "already_submitted",
      brand: { status: "submitted" },
    });
    expect(harness.telnyx.callsTo("PUT", /^\/v2\/10dlc\/brand\/brand-1$/)).toHaveLength(1);
  });
});

describe("POST /v1/registration/otp and /otp/resend", () => {
  function seedSoleProp(harness: ReturnType<typeof buildHarness>) {
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "brand",
      status: "submitted",
      sole_proprietor: true,
      telnyx_id: "brand-sp",
      data: SOLE_PROP_BODY,
    });
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "campaign",
      sole_proprietor: true,
      data: CAMPAIGN_BODY,
    });
  }

  it("verifies the PIN via PUT smsOtp and applies the VERIFIED transition (R2 follows)", async () => {
    const harness = buildHarness();
    seedSoleProp(harness);
    harness.telnyx.on(
      "PUT",
      /^\/v2\/10dlc\/brand\/brand-sp\/smsOtp$/,
      (call) => {
        expect(call.body).toEqual({ otpPin: "123456" });
        return {};
      },
    );
    harness.telnyx.on("GET", /^\/v2\/10dlc\/brand\/brand-sp$/, () => ({
      data: { brandId: "brand-sp", identityStatus: "VERIFIED" },
    }));
    harness.telnyx.on("POST", /^\/v2\/10dlc\/campaignBuilder$/, () => ({
      data: { campaignId: "camp-1" },
    }));

    const res = await harness.request(
      "/v1/registration/otp",
      jsonInit("POST", { code: "123456" }),
    );
    expect(res.status).toBe(200);
    const body = await res.json<{
      brand: { status: string };
      campaign: { status: string };
    }>();
    expect(body.brand.status).toBe("approved");
    expect(body.campaign.status).toBe("submitted");
  });

  it("maps a wrong/expired PIN to 422 validation_failed (§7)", async () => {
    const harness = buildHarness();
    seedSoleProp(harness);
    harness.telnyx.on("PUT", /^\/v2\/10dlc\/brand\/brand-sp\/smsOtp$/, () =>
      telnyxError(422, "10015", "OTP mismatch"),
    );
    const res = await harness.request(
      "/v1/registration/otp",
      jsonInit("POST", { code: "000000" }),
    );
    expect(res.status).toBe(422);
    const body = await res.json<{ error: { code: string } }>();
    expect(body.error.code).toBe("validation_failed");
  });

  it("validates the code shape before calling Telnyx", async () => {
    const harness = buildHarness();
    seedSoleProp(harness);
    const res = await harness.request(
      "/v1/registration/otp",
      jsonInit("POST", { code: "12" }),
    );
    expect(res.status).toBe(422);
    expect(harness.telnyx.calls).toHaveLength(0);
  });

  it("409s when there is no submitted sole-prop brand", async () => {
    const harness = buildHarness();
    const res = await harness.request(
      "/v1/registration/otp",
      jsonInit("POST", { code: "123456" }),
    );
    expect(res.status).toBe(409);
  });

  it("resends the OTP (fresh PIN) via POST smsOtp and spends one unit of the lifetime budget (#38)", async () => {
    const harness = buildHarness();
    seedSoleProp(harness);
    harness.telnyx.on(
      "POST",
      /^\/v2\/10dlc\/brand\/brand-sp\/smsOtp$/,
      () => ({}),
    );
    const res = await harness.request("/v1/registration/otp/resend", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(harness.telnyx.callsTo("POST", /smsOtp$/)).toHaveLength(1);
    const brand = harness.rest
      .rows("messaging_registrations")
      .find((row) => row.kind === "brand");
    expect(brand?.otp_resend_count).toBe(1);
  });

  it("#38: 409s the resend once the lifetime budget is spent — Telnyx is never called", async () => {
    const harness = buildHarness();
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "brand",
      status: "submitted",
      sole_proprietor: true,
      telnyx_id: "brand-sp",
      data: SOLE_PROP_BODY,
      otp_resend_count: 10, // MAX_OTP_RESENDS already consumed
    });
    const res = await harness.request("/v1/registration/otp/resend", {
      method: "POST",
    });
    expect(res.status).toBe(409);
    const body = await res.json<{ error: { code: string } }>();
    expect(body.error.code).toBe("conflict");
    expect(harness.telnyx.calls).toHaveLength(0);
  });

  it("#38: 429s a rate-limited resend keyed on the OTP target mobile, burning no budget", async () => {
    const harness = buildHarness();
    seedSoleProp(harness);
    const limiter: RateLimiter & { limit: ReturnType<typeof vi.fn> } = {
      limit: vi.fn(async (_options: { key: string }) => ({ success: false })),
    };
    harness.env.VERIFY_RATE_LIMITER = limiter;

    const res = await harness.request("/v1/registration/otp/resend", {
      method: "POST",
    });
    expect(res.status).toBe(429);
    const body = await res.json<{ error: { code: string } }>();
    expect(body.error.code).toBe("rate_limited");
    // Keyed on the sole-prop mobile the PIN is delivered to (SOLE_PROP_BODY),
    // never the brand/company id — cancel-and-recreate can't reset it.
    expect(limiter.limit).toHaveBeenCalledExactlyOnceWith({
      key: "brand-otp-resend:+12125550111",
    });
    // A 429'd request never burns the durable budget or reaches Telnyx.
    const brand = harness.rest
      .rows("messaging_registrations")
      .find((row) => row.kind === "brand");
    expect(brand?.otp_resend_count).toBe(0);
    expect(harness.telnyx.calls).toHaveLength(0);
  });

  it("429s a rate-limited VERIFY keyed on the OTP target, guessing no PIN", async () => {
    const harness = buildHarness();
    seedSoleProp(harness);
    const limiter: RateLimiter & { limit: ReturnType<typeof vi.fn> } = {
      limit: vi.fn(async (_options: { key: string }) => ({ success: false })),
    };
    harness.env.VERIFY_RATE_LIMITER = limiter;

    const res = await harness.request(
      "/v1/registration/otp",
      jsonInit("POST", { code: "000000" }),
    );
    expect(res.status).toBe(429);
    const body = await res.json<{ error: { code: string } }>();
    expect(body.error.code).toBe("rate_limited");
    // Same TARGET key as resend, but a DISTINCT action prefix: a 6-digit PIN
    // is 10^6 guesses, and the send/check budgets must not consume each other.
    expect(limiter.limit).toHaveBeenCalledExactlyOnceWith({
      key: "brand-otp-verify:+12125550111",
    });
    // A 429'd attempt never reaches Telnyx — no guess is spent.
    expect(harness.telnyx.calls).toHaveLength(0);
  });

  it("an allowed verify passes the rate limiter through to Telnyx", async () => {
    const harness = buildHarness();
    seedSoleProp(harness);
    harness.env.VERIFY_RATE_LIMITER = {
      limit: async () => ({ success: true }),
    };
    harness.telnyx.on("PUT", /^\/v2\/10dlc\/brand\/brand-sp\/smsOtp$/, () => ({}));
    harness.telnyx.on("GET", /^\/v2\/10dlc\/brand\/brand-sp$/, () => ({
      data: { brandId: "brand-sp", identityStatus: "VERIFIED" },
    }));
    harness.telnyx.on("POST", /^\/v2\/10dlc\/campaignBuilder$/, () => ({
      data: { campaignId: "camp-1" },
    }));

    const res = await harness.request(
      "/v1/registration/otp",
      jsonInit("POST", { code: "123456" }),
    );
    expect(res.status).toBe(200);
    expect(harness.telnyx.callsTo("PUT", /smsOtp$/)).toHaveLength(1);
  });

  it("#38: an allowed resend passes the rate limiter through to Telnyx", async () => {
    const harness = buildHarness();
    seedSoleProp(harness);
    harness.env.VERIFY_RATE_LIMITER = {
      limit: async () => ({ success: true }),
    };
    harness.telnyx.on(
      "POST",
      /^\/v2\/10dlc\/brand\/brand-sp\/smsOtp$/,
      () => ({}),
    );
    const res = await harness.request("/v1/registration/otp/resend", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(harness.telnyx.callsTo("POST", /smsOtp$/)).toHaveLength(1);
  });
});

describe("POST /v1/registration/enable-us", () => {
  type StripeCall = { path: string; body: URLSearchParams; headers: Headers };
  function stripeRoute(calls: StripeCall[]): FetchRoute {
    return async (url, request) => {
      if (url.origin !== "https://api.stripe.com") return undefined;
      const body = new URLSearchParams(await request.clone().text());
      calls.push({
        path: url.pathname,
        body,
        headers: new Headers(request.headers),
      });
      if (url.pathname === "/v1/invoices" && request.method === "POST") {
        return Response.json({ id: "in_1", object: "invoice", status: "draft" });
      }
      if (url.pathname === "/v1/invoiceitems" && request.method === "POST") {
        return Response.json({ id: "ii_1", object: "invoiceitem" });
      }
      if (url.pathname === "/v1/invoices/in_1/finalize") {
        return Response.json({ id: "in_1", object: "invoice", status: "open" });
      }
      return Response.json(
        { error: { message: `unexpected ${url.pathname}` } },
        { status: 500 },
      );
    };
  }

  function seedCompleteWizard(harness: ReturnType<typeof buildHarness>) {
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "brand",
      data: BRAND_BODY,
    });
    harness.rest.insert("messaging_registrations", {
      company_id: COMPANY_ID,
      kind: "campaign",
      data: CAMPAIGN_BODY,
    });
  }

  it("is owner-only (§10 role matrix)", async () => {
    const harness = buildHarness({ country: "CA", us_texting_enabled: false });
    harness.state.role = "admin";
    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(403);
  });

  it("409s for US companies", async () => {
    const harness = buildHarness();
    harness.state.role = "owner";
    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(409);
  });

  it("409s when US texting is already enabled", async () => {
    const harness = buildHarness({ country: "CA", us_texting_enabled: true });
    harness.state.role = "owner";
    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(409);
  });

  it("409s while the wizard is incomplete (mirrors the checkout gate)", async () => {
    const harness = buildHarness({
      country: "CA",
      us_texting_enabled: false,
      registration_fee_paid_at: null,
    });
    harness.state.role = "owner";
    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(409);
  });

  it("creates the $29 invoice with metadata purpose=us_registration (§4.2)", async () => {
    const harness = buildHarness({
      country: "CA",
      us_texting_enabled: false,
      registration_fee_paid_at: null,
    });
    harness.state.role = "owner";
    seedCompleteWizard(harness);
    const stripeCalls: StripeCall[] = [];
    harness.addRoute(stripeRoute(stripeCalls));

    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const body = await res.json<{
      us_texting_enabled: boolean;
      invoice_id: string;
    }>();
    expect(body.us_texting_enabled).toBe(true);
    expect(body.invoice_id).toBe("in_1");

    // §2 double-charge fail-safe: an Idempotency-Key scoped to THIS attempt, so
    // a request that crashes between the claim and the POSTs replays its own
    // invoice rather than creating a second. It carries the claim timestamp,
    // which is stable for exactly that span: a key stable per COMPANY outlived
    // the attempt, so a re-attempt after a decline replayed the first response
    // and never charged at all.
    const startedAt = harness.rest.rows("companies")[0]
      .registration_fee_charge_started_at as string;
    // The charge was claimed atomically before invoicing (the marker is set).
    expect(startedAt).toEqual(expect.any(String));
    const invoiceHeaderKey = stripeCalls
      .find((call) => call.path === "/v1/invoices")
      ?.headers.get("Idempotency-Key");
    expect(invoiceHeaderKey).toBe(
      `${COMPANY_ID}:us_registration_fee:${startedAt}`,
    );

    expect(harness.rest.rows("companies")[0].us_texting_enabled).toBe(true);

    const invoiceCreate = stripeCalls.find((call) => call.path === "/v1/invoices");
    expect(invoiceCreate?.body.get("metadata[purpose]")).toBe("us_registration");
    expect(invoiceCreate?.body.get("metadata[company_id]")).toBe(COMPANY_ID);
    expect(invoiceCreate?.body.get("collection_method")).toBe(
      "charge_automatically",
    );

    const itemCreate = stripeCalls.find((call) => call.path === "/v1/invoiceitems");
    expect(itemCreate?.body.get("invoice")).toBe("in_1");
    expect(itemCreate?.body.get("pricing[price]")).toBe(
      harness.env.STRIPE_US_FEE_PRICE_ID,
    );

    expect(
      stripeCalls.some((call) => call.path === "/v1/invoices/in_1/finalize"),
    ).toBe(true);
    // Submission happens on invoice.paid (§9), never here.
    expect(harness.telnyx.calls).toHaveLength(0);
  });

  // #259: the rollback deliberately re-opens enable-us so the owner can retry,
  // and the retry mints a NEW idempotency key (scoped to the attempt's
  // timestamp). So an invoice left behind by a mid-sequence failure is collected
  // by Stripe on its own — auto_advance finalizes a draft after about an hour —
  // while the retry creates a SECOND one. Both take $29, and the later one
  // reconciles to nothing because registration_fee_paid_at is already stamped.
  function failingAfterCreate(
    calls: StripeCall[],
    failAt: "/v1/invoiceitems" | "/v1/invoices/in_1/finalize",
  ): FetchRoute {
    return async (url, request) => {
      if (url.origin !== "https://api.stripe.com") return undefined;
      const body = new URLSearchParams(await request.clone().text());
      calls.push({ path: url.pathname, body, headers: new Headers(request.headers) });
      if (url.pathname === "/v1/invoices" && request.method === "POST") {
        return Response.json({ id: "in_1", object: "invoice", status: "draft" });
      }
      if (url.pathname === failAt) {
        return Response.json({ error: { message: "boom" } }, { status: 500 });
      }
      // The withdrawal attempts: void first (legal for a finalized invoice),
      // then delete (the draft case).
      if (url.pathname === "/v1/invoices/in_1/void") {
        return Response.json({ id: "in_1", object: "invoice", status: "void" });
      }
      if (url.pathname === "/v1/invoices/in_1" && request.method === "DELETE") {
        return Response.json({ id: "in_1", deleted: true });
      }
      return Response.json({ error: { message: `unexpected ${url.pathname}` } }, { status: 500 });
    };
  }

  it("withdraws the invoice when the line item fails, before re-opening retry", async () => {
    const harness = buildHarness({
      country: "CA",
      us_texting_enabled: false,
      registration_fee_paid_at: null,
    });
    harness.state.role = "owner";
    seedCompleteWizard(harness);
    const stripeCalls: StripeCall[] = [];
    harness.addRoute(failingAfterCreate(stripeCalls, "/v1/invoiceitems"));

    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(500);

    // The invoice this attempt created must not be left collectable.
    expect(
      stripeCalls.some((call) => call.path === "/v1/invoices/in_1/void"),
    ).toBe(true);

    // And the rollback still happened, so the owner is not wedged.
    const [company] = harness.rest.rows("companies");
    expect(company.us_texting_enabled).toBe(false);
    expect(company.registration_fee_charge_started_at).toBeNull();
  });

  it("withdraws the invoice when finalize fails too", async () => {
    const harness = buildHarness({
      country: "CA",
      us_texting_enabled: false,
      registration_fee_paid_at: null,
    });
    harness.state.role = "owner";
    seedCompleteWizard(harness);
    const stripeCalls: StripeCall[] = [];
    harness.addRoute(
      failingAfterCreate(stripeCalls, "/v1/invoices/in_1/finalize"),
    );

    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(500);
    expect(
      stripeCalls.some((call) => call.path === "/v1/invoices/in_1/void"),
    ).toBe(true);
    expect(harness.rest.rows("companies")[0].us_texting_enabled).toBe(false);
  });

  it("rolls back without a withdrawal when the invoice was never created", async () => {
    // Nothing to withdraw, and a spurious void would be a confusing Stripe call
    // against an id that does not exist.
    const harness = buildHarness({
      country: "CA",
      us_texting_enabled: false,
      registration_fee_paid_at: null,
    });
    harness.state.role = "owner";
    seedCompleteWizard(harness);
    const stripeCalls: StripeCall[] = [];
    harness.addRoute(async (url, request) => {
      if (url.origin !== "https://api.stripe.com") return undefined;
      stripeCalls.push({
        path: url.pathname,
        body: new URLSearchParams(await request.clone().text()),
        headers: new Headers(request.headers),
      });
      return Response.json({ error: { message: "down" } }, { status: 500 });
    });

    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(500);
    // Only invoice-create attempts (the Stripe SDK retries a 5xx under the same
    // idempotency key, so the count is not the assertion) — and crucially NO
    // withdrawal, because there is nothing to withdraw.
    expect(
      stripeCalls.every((call) => call.path === "/v1/invoices"),
    ).toBe(true);
    expect(
      stripeCalls.some((call) => call.path.includes("void")),
    ).toBe(false);
    expect(harness.rest.rows("companies")[0].us_texting_enabled).toBe(false);
  });

  it("skips the invoice and submits immediately when the fee was already paid (§2)", async () => {
    const harness = buildHarness({
      country: "CA",
      us_texting_enabled: false,
      registration_fee_paid_at: "2026-01-01T00:00:00.000Z",
    });
    harness.state.role = "owner";
    seedCompleteWizard(harness);
    // #51: the brand-create path first checks for an adoptable orphan brand.
    harness.telnyx.on("GET", /^\/v2\/10dlc\/brand$/, () => ({ records: [] }));
    harness.telnyx.on("POST", /^\/v2\/10dlc\/brand$/, () => ({
      data: { brandId: "brand-1" },
    }));

    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ action: string; invoice_id: null }>();
    expect(body.invoice_id).toBeNull();
    expect(body.action).toBe("brand_submitted");
    expect(harness.telnyx.callsTo("POST", /^\/v2\/10dlc\/brand$/)).toHaveLength(1);
  });

  it("never invoices the $29 twice: a concurrent call with the charge already started is a no-op (§2)", async () => {
    // The race: registration_fee_paid_at is stamped only later (invoice.paid),
    // so the marker is what stops a second concurrent enable-us from invoicing.
    const harness = buildHarness({
      country: "CA",
      us_texting_enabled: false,
      registration_fee_paid_at: null,
      // The first request already claimed the charge (marker set).
      registration_fee_charge_started_at: "2026-07-09T00:00:00.000Z",
    });
    harness.state.role = "owner";
    seedCompleteWizard(harness);
    const stripeCalls: StripeCall[] = [];
    harness.addRoute(stripeRoute(stripeCalls));

    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ action: string; invoice_id: null }>();
    expect(body.action).toBe("charge_in_progress");
    expect(body.invoice_id).toBeNull();
    // The whole point: NO second invoice was created.
    expect(stripeCalls.filter((call) => call.path === "/v1/invoices")).toHaveLength(0);
  });

  // #525 — a PAUSED workspace may buy US registration, and this is the only
  // place that says so in code.
  //
  // The decision is allow-disclose-account, and the "allow" half is the half
  // with nothing holding it: `fetchCompanyRow` does not select `paused_at`, so
  // the route is pause-blind by OMISSION rather than by intent. Omissions do not
  // survive — the obvious future reading of "a paused workspace cannot send" is
  // "so do not let it buy a sending capability", and that reading is wrong here
  // for a reason no reader of the route can see: carrier review takes days to
  // weeks, so a quiet winter is exactly when the wait is free, and the $29 is
  // charged once per workspace ever (`registration_fee_paid_at`), so waiting
  // until spring buys the same thing later and worse.
  //
  // Both cases below were verified to FAIL against a `paused_at` refusal added
  // to this route: without them the whole shipped suite passes with every
  // paused workspace 409'd, because no other test on any layer sets `paused_at`
  // on this path.
  const PAUSED_AT = "2026-11-04T00:00:00.000Z";

  it("#525: a paused workspace is still charged and enabled — never refused", async () => {
    const harness = buildHarness({
      country: "CA",
      us_texting_enabled: false,
      registration_fee_paid_at: null,
      paused_at: PAUSED_AT,
    });
    harness.state.role = "owner";
    seedCompleteWizard(harness);
    const stripeCalls: StripeCall[] = [];
    harness.addRoute(stripeRoute(stripeCalls));

    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(
      res.status,
      "a paused workspace must not be refused — #525 rule 1",
    ).toBe(200);
    const body = await res.json<{
      us_texting_enabled: boolean;
      invoice_id: string;
    }>();
    expect(body.us_texting_enabled).toBe(true);
    expect(body.invoice_id).toBe("in_1");
    // The money half: the $29 is not merely permitted, it is actually
    // collected — invoiced, itemised and finalized — so the disclosure the
    // clients show a paused buyer describes a charge that really happens.
    expect(
      stripeCalls.map((call) => call.path),
      "the $29 must still be invoiced and finalized while paused",
    ).toEqual([
      "/v1/invoices",
      "/v1/invoiceitems",
      "/v1/invoices/in_1/finalize",
    ]);
  });

  it("#525: a paused workspace whose fee is already paid submits to the carrier", async () => {
    // The delivery half. `registration_fee_paid_at` set means no invoice, so
    // this is the path where the only observable effect is the SUBMISSION —
    // and it proves the thing the $29 buys actually leaves the building while
    // the plan is paused, rather than queueing until resume.
    const harness = buildHarness({
      country: "CA",
      us_texting_enabled: false,
      registration_fee_paid_at: "2026-01-01T00:00:00.000Z",
      paused_at: PAUSED_AT,
    });
    harness.state.role = "owner";
    seedCompleteWizard(harness);
    harness.telnyx.on("GET", /^\/v2\/10dlc\/brand$/, () => ({ records: [] }));
    harness.telnyx.on("POST", /^\/v2\/10dlc\/brand$/, () => ({
      data: { brandId: "brand-1" },
    }));

    const res = await harness.request("/v1/registration/enable-us", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ action: string }>();
    expect(body.action).toBe("brand_submitted");
    expect(
      harness.telnyx.callsTo("POST", /^\/v2\/10dlc\/brand$/),
      "the brand submission must reach the carrier while paused",
    ).toHaveLength(1);
  });
});
