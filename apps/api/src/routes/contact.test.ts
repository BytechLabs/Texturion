/**
 * PUBLIC POST /contact suite: strict body validation, the four-layer abuse
 * posture (honeypot silent drop, per-IP rate limit, optional Turnstile,
 * global daily guarded-claim cap), the store-then-forward-then-ack email
 * flow (Reply-To = submitter; ack is best-effort), HTML escaping of
 * submitter-controlled fields, and the exact-origin CORS. Real product code
 * end to end; only global fetch is stubbed (D13).
 */
import { INTERNAL_ERROR_CODE, INTERNAL_ERROR_STATUS } from "@loonext/shared";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ABUSE_DAILY_CAP,
  ABUSE_DAILY_CAP_PER_NETWORK,
  CONTACT_DAILY_CAP,
  CONTACT_DAILY_CAP_PER_NETWORK,
  CONTACT_INBOX,
  contactRoutes,
} from "./contact";
import type { AppEnv } from "../context";
import type { Env } from "../env";
import { ApiError, errorResponse } from "../http/errors";
import { supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, stubFetch } from '../test/support';
import type { FetchRoute } from '../test/support';

const IP = "203.0.113.7";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The contact route as index.ts mounts it, with the same onError hook. */
function buildApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.route("/", contactRoutes);
  app.onError((error, c) => {
    if (error instanceof ApiError) {
      return errorResponse(c, error.code, error.message);
    }
    return c.json(
      { error: { code: INTERNAL_ERROR_CODE, message: "Something went wrong." } },
      INTERNAL_ERROR_STATUS,
    );
  });
  return app;
}

function validBody(): Record<string, unknown> {
  return {
    name: "Dana Smith",
    email: "dana@example.com",
    message: "Do you support teams of five sending from one number?",
  };
}

interface World {
  sb: SupabaseStub;
  resend: { calls: Record<string, unknown>[] };
  turnstile: { calls: URLSearchParams[] };
  routes: FetchRoute[];
}

function buildWorld(
  env: Env,
  options: {
    claimAllowed?: boolean;
    /** HTTP status per Resend call, in order (defaults to all 200). */
    resendStatuses?: number[];
    turnstileSuccess?: boolean;
  } = {},
): World {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_claim_contact_message", () =>
    options.claimAllowed === false
      ? { allowed: false }
      : { allowed: true, id: "3a7c1d2e-1111-4222-8333-444455556666" },
  );

  const resendCalls: Record<string, unknown>[] = [];
  const resendRoute: FetchRoute = async (url, request) => {
    if (url.href !== "https://api.resend.com/emails") return undefined;
    const index = resendCalls.length;
    resendCalls.push(await request.clone().json<Record<string, unknown>>());
    const status = options.resendStatuses?.[index] ?? 200;
    return status >= 400
      ? Response.json({ message: "boom" }, { status })
      : Response.json({ id: `email_${index + 1}` });
  };

  const turnstileCalls: URLSearchParams[] = [];
  const turnstileRoute: FetchRoute = async (url, request) => {
    if (
      url.href !==
      "https://challenges.cloudflare.com/turnstile/v0/siteverify"
    ) {
      return undefined;
    }
    turnstileCalls.push(new URLSearchParams(await request.clone().text()));
    return Response.json({
      success: options.turnstileSuccess ?? true,
      action: "contact",
      hostname: new URL(env.APP_ORIGIN).hostname,
    });
  };

  return {
    sb,
    resend: { calls: resendCalls },
    turnstile: { calls: turnstileCalls },
    routes: [sb.route, resendRoute, turnstileRoute],
  };
}

async function post(
  app: Hono<AppEnv>,
  env: Env,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return app.request(
    "/contact",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": IP,
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
    env,
  );
}

describe("POST /contact — happy path", () => {
  it("stores via the guarded claim, forwards to support with Reply-To = submitter, acks the submitter, 201", async () => {
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, validBody());
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ ok: true });

    // Guarded claim carried the full submission + the cap + the caller IP.
    const claims = world.sb.find(
      "POST",
      "/rest/v1/rpc/api_claim_contact_message",
    );
    expect(claims).toHaveLength(1);
    expect(claims[0].body).toEqual({
      p_name: "Dana Smith",
      p_email: "dana@example.com",
      p_company: null,
      p_message: "Do you support teams of five sending from one number?",
      p_ip: IP,
      p_cap: CONTACT_DAILY_CAP,
      // #303: a submission that does not say what it is means a general one,
      // and is budgeted against the general cap.
      p_kind: "general",
      p_ip_cap: CONTACT_DAILY_CAP_PER_NETWORK,
    });

    // Two sends: support forward (reply_to = submitter), then the ack.
    expect(world.resend.calls).toHaveLength(2);
    const [support] = world.resend.calls;
    expect(support.to).toEqual([CONTACT_INBOX]);
    expect(support.reply_to).toBe("dana@example.com");
    expect(support.subject).toBe("Contact form: Dana Smith");
    expect(support.text).toContain(
      "Do you support teams of five sending from one number?",
    );

    const [, ack] = world.resend.calls;
    expect(ack.to).toEqual(["dana@example.com"]);
    expect(ack.subject).toBe("We received your message");
    expect(ack.text).toContain("will reply to this address.");
    // The ack never echoes the (attacker-writable) message body — this
    // endpoint must not be usable as a spam relay to arbitrary inboxes.
    expect(ack.text).not.toContain("teams of five");
  });

  it("escapes submitter-controlled fields in the support email HTML", async () => {
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, {
      ...validBody(),
      name: "Smith & Sons <Plumbing>",
      message: '<script>alert("x")</script> quote please',
    });
    expect(res.status).toBe(201);
    const html = world.resend.calls[0].html as string;
    expect(html).toContain("Smith &amp; Sons &lt;Plumbing&gt;");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<Plumbing>");
  });

  it("passes company through when present", async () => {
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    await post(buildApp(), env, { ...validBody(), company: "Acme Plumbing" });
    const [claim] = world.sb.find(
      "POST",
      "/rest/v1/rpc/api_claim_contact_message",
    );
    expect((claim.body as { p_company: string }).p_company).toBe(
      "Acme Plumbing",
    );
    expect(world.resend.calls[0].text).toContain("Company: Acme Plumbing");
  });

  it("an ack-email failure never fails the stored-and-forwarded submission", async () => {
    const env = completeEnv();
    const world = buildWorld(env, { resendStatuses: [200, 500] });
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, validBody());
    expect(res.status).toBe(201);
    expect(world.resend.calls).toHaveLength(2); // ack attempted, failed, swallowed
  });

  it("a support-forward failure is a 500 (the row is already stored for recovery)", async () => {
    const env = completeEnv();
    const world = buildWorld(env, { resendStatuses: [500] });
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, validBody());
    expect(res.status).toBe(500);
    // The guarded claim landed before the send — nothing is lost.
    expect(
      world.sb.find("POST", "/rest/v1/rpc/api_claim_contact_message"),
    ).toHaveLength(1);
  });
});

describe("POST /contact — validation", () => {
  it.each([
    ["non-JSON body", "not json"],
    ["missing name", { ...validBody(), name: undefined }],
    ["name too long", { ...validBody(), name: "x".repeat(101) }],
    ["invalid email", { ...validBody(), email: "not-an-email" }],
    ["message too short", { ...validBody(), message: "hi" }],
    ["message too long", { ...validBody(), message: "x".repeat(4001) }],
    ["company too long", { ...validBody(), company: "x".repeat(121) }],
  ])("%s → 422 validation_failed", async (_label, body) => {
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, body);
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toEqual({
      error: { code: "validation_failed", message: expect.any(String) },
    });
    expect(world.sb.calls).toHaveLength(0);
    expect(world.resend.calls).toHaveLength(0);
  });
});

describe("POST /contact — abuse layers", () => {
  it("honeypot filled: 201 with NOTHING stored or sent (silent drop)", async () => {
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, {
      ...validBody(),
      website: "https://spam.example",
    });
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ ok: true });
    expect(world.sb.calls).toHaveLength(0);
    expect(world.resend.calls).toHaveLength(0);
  });

  it("an empty honeypot value is treated as unfilled", async () => {
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, { ...validBody(), website: "" });
    expect(res.status).toBe(201);
    expect(world.resend.calls).toHaveLength(2);
  });

  it("rate limiter over budget: 429, keyed contact:<ip>, nothing stored", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const env: Env = { ...completeEnv(), VERIFY_RATE_LIMITER: { limit } };
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, validBody());
    expect(res.status).toBe(429);
    await expect(res.json()).resolves.toEqual({
      error: { code: "rate_limited", message: expect.any(String) },
    });
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: `contact:${IP}` });
    expect(world.sb.calls).toHaveLength(0);
    expect(world.resend.calls).toHaveLength(0);
  });

  it("rate limiter under budget: request proceeds", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const env: Env = { ...completeEnv(), VERIFY_RATE_LIMITER: { limit } };
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, validBody());
    expect(res.status).toBe(201);
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: `contact:${IP}` });
  });

  it("counts every address of one IPv6 network together", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const env: Env = { ...completeEnv(), VERIFY_RATE_LIMITER: { limit } };
    const world = buildWorld(env);
    stubFetch(...world.routes);

    await post(buildApp(), env, validBody(), { "CF-Connecting-IP": "2001:db8:1:2:a:b:c:d" });
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: "contact:2001:db8:1:2::/64" });
    const [claim] = world.sb.find("POST", "/rest/v1/rpc/api_claim_contact_message");
    expect(claim.body).toMatchObject({ p_ip: "2001:db8:1:2::/64" });
  });

  it("daily cap exhausted (claim not allowed): 429, no email spent", async () => {
    const env = completeEnv();
    const world = buildWorld(env, { claimAllowed: false });
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, validBody());
    expect(res.status).toBe(429);
    await expect(res.json()).resolves.toEqual({
      error: { code: "rate_limited", message: expect.stringContaining(CONTACT_INBOX) },
    });
    expect(world.resend.calls).toHaveLength(0);
  });
});

describe("POST /contact — Turnstile (only when TURNSTILE_SECRET_KEY is set)", () => {
  const SECRET = "0x4AAAAAAASecret0123456789";

  it("no secret configured: no token required, siteverify never called", async () => {
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, validBody());
    expect(res.status).toBe(201);
    expect(world.turnstile.calls).toHaveLength(0);
  });

  it("secret set + no token: 422 validation_failed", async () => {
    const env: Env = { ...completeEnv(), TURNSTILE_SECRET_KEY: SECRET };
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, validBody());
    expect(res.status).toBe(422);
    expect(world.sb.calls).toHaveLength(0);
  });

  it("secret set + failing verification: 403 forbidden, nothing stored", async () => {
    const env: Env = { ...completeEnv(), TURNSTILE_SECRET_KEY: SECRET };
    const world = buildWorld(env, { turnstileSuccess: false });
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, {
      ...validBody(),
      turnstileToken: "tok_bot",
    });
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({
      error: { code: "forbidden", message: expect.any(String) },
    });
    expect(world.sb.calls).toHaveLength(0);
    expect(world.resend.calls).toHaveLength(0);
  });

  it("secret set + passing verification: siteverify got secret/token/ip, 201", async () => {
    const env: Env = { ...completeEnv(), TURNSTILE_SECRET_KEY: SECRET };
    const world = buildWorld(env, { turnstileSuccess: true });
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, {
      ...validBody(),
      turnstileToken: "tok_human",
    });
    expect(res.status).toBe(201);
    expect(world.turnstile.calls).toHaveLength(1);
    const [form] = world.turnstile.calls;
    expect(form.get("secret")).toBe(SECRET);
    expect(form.get("response")).toBe("tok_human");
    expect(form.get("remoteip")).toBe(IP);
  });
});

describe("POST /contact — CORS (exact APP_ORIGIN, no wildcard)", () => {
  it("answers a preflight for the exact APP_ORIGIN", async () => {
    const env = completeEnv();
    stubFetch(); // preflight touches no backend
    const res = await buildApp().request(
      "/contact",
      {
        method: "OPTIONS",
        headers: {
          Origin: env.APP_ORIGIN,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type",
        },
      },
      env,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(env.APP_ORIGIN);
    expect(res.headers.get("access-control-allow-methods")).toContain("POST");
  });

  it("answers a preflight for the marketing SITE_ORIGIN when set (D27 host split)", async () => {
    // The contact form is served from the marketing origin, which under the
    // host split is a different origin than APP_ORIGIN. Without this the real
    // form would be CORS-blocked.
    const env = { ...completeEnv(), SITE_ORIGIN: "https://loonext.com" };
    stubFetch();
    const res = await buildApp().request(
      "/contact",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://loonext.com",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type",
        },
      },
      env,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(
      "https://loonext.com",
    );
  });

  it("refuses any other origin (no echo), even with SITE_ORIGIN set", async () => {
    const env = { ...completeEnv(), SITE_ORIGIN: "https://loonext.com" };
    stubFetch();
    const res = await buildApp().request(
      "/contact",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://evil.example",
          "Access-Control-Request-Method": "POST",
        },
      },
      env,
    );
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

/**
 * #303 — the abuse intake.
 *
 * AI-2 is the reason this exists as more than a label. The daily cap is there
 * because each stored submission sends two emails and an uncapped public form
 * is a bot army running up the bill — but counting a carrier's abuse report
 * against the same twenty as a sales enquiry means an ordinary Tuesday
 * silently drops the one message that protects every customer's
 * deliverability. Separate budgets, not a bigger shared one.
 */
describe("POST /contact — abuse reports (#303)", () => {
  it("AI-1: an abuse report is stored and budgeted as one", async () => {
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, {
      ...validBody(),
      name: "Carrier Abuse Desk",
      email: "abuse@carrier.example",
      message: "Number +14155550101 is sending unsolicited marketing.",
      kind: "abuse",
    });
    expect(res.status).toBe(201);

    const [claim] = world.sb.find("POST", "/rest/v1/rpc/api_claim_contact_message");
    expect((claim.body as Record<string, unknown>).p_kind).toBe("abuse");
    expect((claim.body as Record<string, unknown>).p_cap).toBe(ABUSE_DAILY_CAP);
    expect((claim.body as Record<string, unknown>).p_ip_cap).toBe(ABUSE_DAILY_CAP_PER_NETWORK);
  });

  it("AI-2: the abuse budget is separate from the general one, and larger", () => {
    // A shared pool with a raised ceiling still lets ordinary traffic consume
    // whatever a report needs. Only a separate counter makes "a carrier can
    // always reach us" true regardless of what else happened today — and the
    // asymmetry is real: a dropped enquiry loses a lead, a dropped report
    // loses the sending pool.
    expect(ABUSE_DAILY_CAP).toBeGreaterThan(CONTACT_DAILY_CAP);
  });

  it("AI-3: it is findable in an inbox at a glance", async () => {
    // A subject reading "Contact form" buries the one message that needs
    // answering today under the ones that can wait.
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    await post(buildApp(), env, {
      ...validBody(),
      name: "Carrier Abuse Desk",
      email: "abuse@carrier.example",
      message: "Number +14155550101 is sending unsolicited marketing.",
      kind: "abuse",
    });

    const support = world.resend.calls[0] as { subject: string };
    expect(support.subject).toMatch(/^ABUSE REPORT:/);
  });

  it("AI-4: an unknown kind is refused rather than silently downgraded", async () => {
    // Accepting it as "general" would file a report under the budget that can
    // run out, which is the failure this whole change exists to remove.
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, { ...validBody(), kind: "urgent" });
    expect(res.status).toBe(422);
    expect(world.sb.find("POST", "/rest/v1/rpc/api_claim_contact_message")).toHaveLength(0);
  });
});

/**
 * #581 — the ack goes to an address nobody verified, so it may carry nothing
 * the submitter wrote. The message body was already excluded for that reason;
 * the greeting was not, and the ack renders through `renderEmailHtml`, which
 * linkifies bare URLs.
 */
describe("POST /contact — the ack carries nothing the submitter wrote (#581)", () => {
  it("does not repeat the submitted name back at the submitter", async () => {
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    await post(buildApp(), env, validBody());

    const ack = world.resend.calls[1] as { text: string; html: string };
    expect(ack.text).not.toContain("Dana Smith");
    expect(ack.html).not.toContain("Dana Smith");
    // Still a greeting, and still identifies itself as ours.
    expect(ack.text).toContain("Hi there,");
    expect(ack.text).toContain("Loonext");
  });

  it("cannot be made to send a branded clickable link to a chosen address", async () => {
    const env = completeEnv();
    const world = buildWorld(env);
    stubFetch(...world.routes);

    const res = await post(buildApp(), env, {
      ...validBody(),
      name: "https://evil.example/invoice",
      email: "victim@example.com",
    });
    expect(res.status).toBe(201);

    const ack = world.resend.calls[1] as {
      to: string[];
      text: string;
      html: string;
    };
    // The recipient IS submitter-chosen — that is what an acknowledgment is,
    // and it is the whole reason the content has to be ours.
    expect(ack.to).toEqual(["victim@example.com"]);
    // The anchor specifically: linkifyUrls used to turn the greeting into
    // `<a href="https://evil.example/invoice,">` inside the Loonext layout.
    expect(ack.html).not.toContain('<a href="https://evil.example');
    expect(ack.text).not.toContain("evil.example");
    expect(ack.html).not.toContain("evil.example");

    // The support forward still shows the founder exactly what was submitted;
    // that one goes to a fixed inbox, not an address the submitter picked.
    const support = world.resend.calls[0] as { to: string[]; subject: string };
    expect(support.to).toEqual([CONTACT_INBOX]);
    expect(support.subject).toBe("Contact form: https://evil.example/invoice");
  });
});
