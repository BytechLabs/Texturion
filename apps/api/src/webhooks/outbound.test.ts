/**
 * #243 — the outbound webhook path, from enqueue to signature to backoff.
 *
 * Only the network edge is stubbed, as everywhere else in this suite, so these
 * go through real supabase-js encoding and real WebCrypto: a column renamed in
 * the migration and not here shows up as a wrong request body rather than a
 * passing mock, and the signature assertions verify an HMAC that was actually
 * computed rather than one that was described.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import type { Env } from "../env";
import { restMatch, rpcMatch, stubRoute } from "../test/messaging-support";
import { completeEnv, stubFetch } from "../test/support";
import { deliverOutboundWebhooks, deliverWebhookBatch } from "./outbound-deliver";
import { enqueueWebhookEvent } from "./outbound";
import { openSigningSecret, sealSigningSecret, sealStoredSecrets } from "./signing-secret";
import type { StoredSigningSecret } from "./signing-secret";

const COMPANY = "11111111-1111-4111-8111-111111111111";
const ENDPOINT = "22222222-2222-4222-8222-222222222222";
const DELIVERY = "33333333-3333-4333-8333-333333333333";
const SECRET = "whsec_test_secret";
const URL_OK = "https://hooks.example.com/loonext";

let env: Env;

beforeEach(() => {
  env = completeEnv();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Recompute the signature the way a receiver would, and compare. */
async function verifySignature(
  header: string,
  body: string,
  secret: string,
): Promise<boolean> {
  const match = /t=(\d+),v1=([0-9a-f]+)/.exec(header);
  if (!match) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${match[1]}.${body}`),
  );
  const hex = [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return hex === match[2];
}

describe(enqueueWebhookEvent, () => {
  it("writes one delivery per subscribed endpoint, and the envelope carries the row's own id", async () => {
    const select = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [
      { id: ENDPOINT },
      { id: "44444444-4444-4444-8444-444444444444" },
    ]);
    const insert = stubRoute(restMatch(env, "POST", "webhook_deliveries"), () => []);
    stubFetch(select.route, insert.route);

    const written = await enqueueWebhookEvent(getDb(env), {
      companyId: COMPANY,
      type: "message.received",
      data: { message_id: "m1" },
    });

    expect(written).toBe(2);
    const rows = insert.calls[0]?.body as {
      id: string;
      company_id: string;
      endpoint_id: string;
      event_type: string;
      payload: { id: string; type: string; company_id: string; data: unknown };
    }[];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      // The property that gives every integrator deduplication for free: the
      // id a receiver reads out of the body is the id of the row that will be
      // retried, so the same event arriving twice is recognisably the same.
      expect(row.payload.id).toBe(row.id);
      expect(row.company_id).toBe(COMPANY);
      expect(row.event_type).toBe("message.received");
      expect(row.payload.type).toBe("message.received");
      expect(row.payload.data).toEqual({ message_id: "m1" });
    }
    expect(new Set(rows.map((r) => r.endpoint_id)).size).toBe(2);
  });

  it("asks only for active endpoints subscribed to this event, scoped to the workspace", async () => {
    const select = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => []);
    stubFetch(select.route);

    await enqueueWebhookEvent(getDb(env), {
      companyId: COMPANY,
      type: "task.completed",
      data: {},
    });

    const query = select.calls[0]?.url.searchParams;
    expect(query?.get("company_id")).toBe(`eq.${COMPANY}`);
    expect(query?.get("active")).toBe("eq.true");
    // `cs` is PostgREST's `@>`. Asking for `eq` here would match only an
    // endpoint subscribed to exactly one event, which is the shape of bug that
    // passes every unit test written against a mock.
    expect(query?.get("events")).toBe("cs.{task.completed}");
  });

  it("writes nothing, and never throws, when nobody is listening", async () => {
    const select = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => []);
    const insert = stubRoute(restMatch(env, "POST", "webhook_deliveries"), () => []);
    stubFetch(select.route, insert.route);

    await expect(
      enqueueWebhookEvent(getDb(env), {
        companyId: COMPANY,
        type: "contact.created",
        data: {},
      }),
    ).resolves.toBe(0);
    // A closed workspace's number is still held, and its texts go to nobody.
    expect(select.calls[0].url.searchParams.get("companies.deleted_at")).toBe("is.null");
    expect(insert.calls).toHaveLength(0);
  });
});

/** One claimed delivery, with the knobs a test wants to turn. */
function claimed(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: DELIVERY,
    company_id: COMPANY,
    endpoint_id: ENDPOINT,
    event_type: "message.received",
    payload: { id: DELIVERY, type: "message.received", data: { message_id: "m1" } },
    attempts: 1,
    ...overrides,
  };
}

function endpointRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: ENDPOINT,
    company_id: COMPANY,
    url: URL_OK,
    secret: SECRET,
    secret_ciphertext: null,
    secret_iv: null,
    secret_key_version: null,
    active: true,
    ...overrides,
  };
}

describe(deliverWebhookBatch, () => {
  it("reports a failed claim", async () => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () =>
      Response.json({ message: "database unavailable" }, { status: 503 }),
    );
    stubFetch(claim.route);

    await expect(deliverWebhookBatch(getDb(env), env)).rejects.toThrow("webhook delivery claim failed");
  });

  it("leaves claimed deliveries untouched when the endpoint lookup fails", async () => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () =>
      Response.json({ message: "endpoint query failed" }, { status: 400 }),
    );
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    stubFetch(claim.route, endpoints.route, update.route);

    await expect(deliverWebhookBatch(getDb(env), env)).rejects.toThrow("webhook endpoint lookup failed");
    expect(update.calls).toHaveLength(0);
  });

  it("delivers to another endpoint while the first receiver is waiting", async () => {
    const secondEndpoint = "22222222-2222-4222-8222-222222222223";
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [
      claimed(),
      claimed({ id: "33333333-3333-4333-8333-333333333334", endpoint_id: secondEndpoint }),
    ]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [
      endpointRow(),
      endpointRow({ id: secondEndpoint, url: "https://hooks.example.com/second" }),
    ]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    const outcome = stubRoute(rpcMatch(env, "api_record_webhook_delivery_outcome"), () => false);
    let secondReceiverArrived: (() => void) | undefined;
    const secondReceiver = new Promise<void>((resolve) => {
      secondReceiverArrived = resolve;
    });
    const receiver = stubRoute(
      (url) => url.origin === "https://hooks.example.com",
      async ({ url }) => {
        if (url.pathname === "/second") secondReceiverArrived?.();
        await secondReceiver;
        return new Response(null, { status: 204 });
      },
    );
    stubFetch(claim.route, endpoints.route, update.route, outcome.route, receiver.route);

    await expect(deliverWebhookBatch(getDb(env), env)).resolves.toMatchObject({ delivered: 2 });
    expect(outcome.calls).toHaveLength(2);
  });

  it("signs the exact bytes it sends, with the timestamp inside the signature", async () => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [endpointRow()]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    const outcome = stubRoute(rpcMatch(env, "api_record_webhook_delivery_outcome"), () => false);
    let sent: { body: string; signature: string; event: string; delivery: string } | null = null;
    const receiver = stubRoute(
      (url) => url.origin === "https://hooks.example.com",
      () => new Response("ok", { status: 200 }),
    );
    const capturing = async (url: URL, request: Request) => {
      if (url.origin !== "https://hooks.example.com") return undefined;
      sent = {
        body: await request.clone().text(),
        signature: request.headers.get("loonext-signature") ?? "",
        event: request.headers.get("loonext-event") ?? "",
        delivery: request.headers.get("loonext-delivery") ?? "",
      };
      return receiver.route(url, request);
    };
    stubFetch(claim.route, endpoints.route, update.route, outcome.route, capturing);

    const result = await deliverWebhookBatch(getDb(env), env);

    expect(result).toMatchObject({ claimed: 1, delivered: 1, failed: 0 });
    expect(sent).not.toBeNull();
    const request = sent as unknown as { body: string; signature: string; event: string; delivery: string };
    expect(request.event).toBe("message.received");
    expect(request.delivery).toBe(DELIVERY);
    await expect(verifySignature(request.signature, request.body, SECRET)).resolves.toBe(true);
    // A different secret must NOT verify — otherwise the assertion above would
    // pass against any implementation that emitted a well-formed header.
    await expect(verifySignature(request.signature, request.body, "wrong")).resolves.toBe(false);
    // And the body is the stored payload verbatim, because that is what a
    // redelivery has to be able to reproduce.
    expect(JSON.parse(request.body)).toEqual(claimed().payload);
  });

  it("marks a 2xx succeeded and clears the endpoint's failure streak", async () => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [
      endpointRow({ consecutive_failures: 7 }),
    ]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    const outcome = stubRoute(rpcMatch(env, "api_record_webhook_delivery_outcome"), () => false);
    const receiver = stubRoute(
      (url) => url.origin === "https://hooks.example.com",
      // `null`, not `""` — a 204 is a null-body status and constructing one
      // with any body at all throws, which is a stub bug that reads exactly
      // like a delivery bug.
      () => new Response(null, { status: 204 }),
    );
    stubFetch(claim.route, endpoints.route, update.route, outcome.route, receiver.route);

    await deliverWebhookBatch(getDb(env), env);

    expect(update.calls[0]?.body).toMatchObject({ status: "succeeded", response_status: 204 });
    // An endpoint that is up but rejected one event is not a dead endpoint.
    expect(outcome.calls[0]?.body).toMatchObject({ p_succeeded: true, p_failed: 0 });
  });

  it("puts a failure back on the queue at the scheduled gap, not immediately", async () => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [
      claimed({ attempts: 1 }),
    ]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [endpointRow()]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    const outcome = stubRoute(rpcMatch(env, "api_record_webhook_delivery_outcome"), () => false);
    const receiver = stubRoute(
      (url) => url.origin === "https://hooks.example.com",
      () => new Response("boom", { status: 500 }),
    );
    stubFetch(claim.route, endpoints.route, update.route, outcome.route, receiver.route);

    const before = Date.now();
    await deliverWebhookBatch(getDb(env), env);

    const body = update.calls[0]?.body as {
      status: string;
      response_status: number;
      last_error: string;
      next_attempt_at: string;
    };
    expect(body.status).toBe("pending");
    expect(body.response_status).toBe(500);
    // The status code, and nothing the receiver wrote.
    expect(body.last_error).toBe("HTTP 500");
    const gap = new Date(body.next_attempt_at).getTime() - before;
    expect(gap).toBeGreaterThanOrEqual(29_000);
    expect(gap).toBeLessThan(45_000);
  });

  it("stops retrying once the schedule is exhausted", async () => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [
      // Six attempts is the whole schedule; there is no seventh gap.
      claimed({ attempts: 6 }),
    ]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [endpointRow()]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    const outcome = stubRoute(rpcMatch(env, "api_record_webhook_delivery_outcome"), () => false);
    const receiver = stubRoute(
      (url) => url.origin === "https://hooks.example.com",
      () => new Response("nope", { status: 502 }),
    );
    stubFetch(claim.route, endpoints.route, update.route, outcome.route, receiver.route);

    await deliverWebhookBatch(getDb(env), env);

    const body = update.calls[0]?.body as { status: string; next_attempt_at?: string };
    expect(body.status).toBe("failed");
    expect(body.next_attempt_at).toBeUndefined();
  });

  it.each([false, true])("counts an endpoint disable only when the outcome reports %s", async (disabled) => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [endpointRow()]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    const outcome = stubRoute(rpcMatch(env, "api_record_webhook_delivery_outcome"), () => disabled);
    const receiver = stubRoute(
      (url) => url.origin === "https://hooks.example.com",
      () => new Response("gone", { status: 410 }),
    );
    stubFetch(claim.route, endpoints.route, update.route, outcome.route, receiver.route);

    const result = await deliverWebhookBatch(getDb(env), env);

    expect(result.disabled).toBe(disabled ? 1 : 0);
    expect(outcome.calls[0]?.body).toMatchObject({
      p_endpoint_id: ENDPOINT,
      p_succeeded: false,
      p_failed: 1,
      p_disable_after: 20,
    });
  });

  it("fails a delivery whose endpoint was removed between enqueue and now", async () => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => []);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    let posted = 0;
    const receiver = stubRoute((url) => {
      if (url.origin === "https://hooks.example.com") posted += 1;
      return url.origin === "https://hooks.example.com";
    }, () => new Response("", { status: 200 }));
    stubFetch(claim.route, endpoints.route, update.route, receiver.route);

    const result = await deliverWebhookBatch(getDb(env), env);

    expect(posted).toBe(0);
    expect(result).toMatchObject({ delivered: 0, failed: 1 });
    expect(update.calls[0]?.body).toMatchObject({
      status: "failed",
      last_error: "endpoint removed",
    });
  });

  it("does nothing at all when the queue is empty", async () => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => []);
    stubFetch(claim.route);

    await expect(deliverWebhookBatch(getDb(env), env)).resolves.toEqual({
      claimed: 0,
      delivered: 0,
      failed: 0,
      disabled: 0,
    });
  });
});

/**
 * #581 — pausing an endpoint stops deliveries that are already queued.
 *
 * Enqueue has always filtered on `active`, so nothing NEW queues after the
 * switch. What kept flowing was everything already in flight: the retry ladder
 * runs 30s, 2m, 10m, 1h, 6h, so up to about seven hours of a workspace's events
 * stayed deliverable to an endpoint its owner had just turned off — and were
 * delivered in full the moment that endpoint answered 2xx.
 *
 * What makes it a defect rather than a nicety is that the product says
 * otherwise. The settings screen tells the customer, after the platform's own
 * auto-disable fires, "we stopped sending to it. Everything since then has been
 * missed." That was false: the events were not missed, they were pending.
 *
 * The near-miss in this file is worth naming. There was already a case for an
 * endpoint DELETED between enqueue and dispatch — so endpoint state at dispatch
 * time had been considered, and only one of the two states was covered.
 */
describe("#581 a paused endpoint receives nothing further", () => {
  it("fails a queued delivery whose endpoint was paused after it was enqueued", async () => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [
      endpointRow({ active: false }),
    ]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    let posted = 0;
    const receiver = stubRoute((url) => {
      if (url.origin === "https://hooks.example.com") posted += 1;
      return url.origin === "https://hooks.example.com";
    }, () => new Response("", { status: 200 }));
    stubFetch(claim.route, endpoints.route, update.route, receiver.route);

    const result = await deliverWebhookBatch(getDb(env), env);

    // THE ASSERTION. Nothing reached the endpoint the owner turned off.
    expect(posted).toBe(0);
    expect(result).toMatchObject({ delivered: 0, failed: 1 });
    // Terminal, not deferred: a paused endpoint has no scheduled return, so
    // holding the row would mean holding a workspace's events indefinitely.
    expect(update.calls[0]?.body).toMatchObject({
      status: "failed",
      last_error: "endpoint paused",
    });
  });

  it("still delivers to an endpoint that is active", async () => {
    // The other half — a check that stops everything is an outage.
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [
      endpointRow({ active: true }),
    ]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    const outcome = stubRoute(rpcMatch(env, "api_record_webhook_delivery_outcome"), () => false);
    let posted = 0;
    const receiver = stubRoute((url) => {
      if (url.origin === "https://hooks.example.com") posted += 1;
      return url.origin === "https://hooks.example.com";
    }, () => new Response("", { status: 200 }));
    stubFetch(claim.route, endpoints.route, update.route, outcome.route, receiver.route);

    const result = await deliverWebhookBatch(getDb(env), env);

    expect(posted).toBe(1);
    expect(result).toMatchObject({ delivered: 1 });
  });
});

describe("an address the rules no longer allow", () => {
  it.each([
    ["https://hooks.example.com:8443/loonext", "webhooks.urlError.otherPort"],
    ["https://edge.loonext.com/hook", "webhooks.urlError.ourOwnHost"],
    ["https://10.0.0.5/hook", "webhooks.urlError.privateHost"],
  ])("sends nothing to %s and stops with the reason", async (url, reason) => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [endpointRow({ url })]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    const stop = stubRoute(rpcMatch(env, "api_stop_webhook_endpoint"), () => true);
    const receiver = stubRoute((sent) => sent.href === url, () => new Response(null, { status: 204 }));
    stubFetch(claim.route, endpoints.route, update.route, stop.route, receiver.route);

    await expect(deliverWebhookBatch(getDb(env), env)).resolves.toMatchObject({
      delivered: 0, failed: 1, disabled: 1,
    });

    expect(receiver.calls).toHaveLength(0);
    expect(update.calls[0]?.body).toMatchObject({ status: "failed" });
    expect(stop.calls[0]?.body).toEqual({ p_endpoint_id: ENDPOINT, p_reason: reason });
  });

  it("stops an address on another port before its next event, and leaves :443 alone", async () => {
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [
      { id: ENDPOINT, url: "https://hooks.example.com:8443/loonext" },
      { id: DELIVERY, url: "https://hooks.example.com:443/loonext" },
    ]);
    const stop = stubRoute(rpcMatch(env, "api_stop_webhook_endpoint"), () => true);
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => []);
    stubFetch(endpoints.route, stop.route, claim.route);

    await expect(deliverOutboundWebhooks(env)).resolves.toBe(0);
    expect(endpoints.calls[0]?.url.searchParams.get("active")).toBe("eq.true");
    expect(stop.calls.map(({ body }) => body)).toEqual([
      { p_endpoint_id: ENDPOINT, p_reason: "webhooks.urlError.otherPort" },
    ]);
  });

  it("still delivers when that check fails", async () => {
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () =>
      Response.json({ code: "fixture" }, { status: 400 }));
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => []);
    stubFetch(endpoints.route, claim.route);
    await expect(deliverOutboundWebhooks(env)).resolves.toBe(0);
    expect(claim.calls[0]?.body).toMatchObject({ p_opens_sealed: true });
  });
});

describe("a sealed signing secret", () => {
  const sealedEnv: Env = {
    ...completeEnv(),
    CALENDAR_TOKEN_ENCRYPTION_KEYS: JSON.stringify({ v1: "A".repeat(43), v2: `${"B".repeat(42)}A` }),
    CALENDAR_TOKEN_ENCRYPTION_ACTIVE_KEY: "v2",
  };
  const owner = { companyId: COMPANY, endpointId: ENDPOINT };

  it("signs a delivery with the same secret the receiver was given", async () => {
    const sealed = await sealSigningSecret(sealedEnv, owner, SECRET);
    expect(sealed.secret).toBeNull();
    expect(JSON.stringify(sealed)).not.toContain(SECRET);

    const claim = stubRoute(rpcMatch(sealedEnv, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(sealedEnv, "GET", "webhook_endpoints"), () => [endpointRow({ ...sealed })]);
    const update = stubRoute(restMatch(sealedEnv, "PATCH", "webhook_deliveries"), () => []);
    const outcome = stubRoute(rpcMatch(sealedEnv, "api_record_webhook_delivery_outcome"), () => false);
    let isVerified = false;
    stubFetch(claim.route, endpoints.route, update.route, outcome.route, async (url, request) => {
      if (url.href !== URL_OK) return undefined;
      isVerified = await verifySignature(
        request.headers.get("loonext-signature") ?? "", await request.clone().text(), SECRET,
      );
      return new Response(null, { status: 204 });
    });

    await deliverWebhookBatch(getDb(sealedEnv), sealedEnv);
    expect(isVerified).toBe(true);
  });

  it("opens only for the endpoint it was sealed for", async () => {
    const sealed = await sealSigningSecret(sealedEnv, owner, SECRET);
    const row = { ...sealed, id: ENDPOINT, company_id: COMPANY };
    await expect(openSigningSecret(sealedEnv, row)).resolves.toBe(SECRET);
    await expect(openSigningSecret(sealedEnv, { ...row, id: DELIVERY })).rejects.toThrow("operation failed");
  });

  it("seals the secrets stored before there was a key, and moves the rest to the current key", async () => {
    const retired = await sealSigningSecret(
      { ...sealedEnv, CALENDAR_TOKEN_ENCRYPTION_ACTIVE_KEY: "v1" }, { ...owner, endpointId: DELIVERY }, "whsec_old",
    );
    const read = stubRoute(restMatch(sealedEnv, "GET", "webhook_endpoints"), ({ url }) =>
      url.searchParams.has("secret") ? [endpointRow()] : [endpointRow({ id: DELIVERY, ...retired })]);
    const write = stubRoute(restMatch(sealedEnv, "PATCH", "webhook_endpoints"), () => []);
    stubFetch(read.route, write.route);

    await expect(sealStoredSecrets(sealedEnv, getDb(sealedEnv))).resolves.toBe(2);

    const [plain, moved] = write.calls;
    // Only a row that still holds what was read is written, and no secret is in the address.
    expect(plain.url.searchParams.get("secret")).toBe("not.is.null");
    expect(moved.url.searchParams.get("secret_ciphertext")).toBe(`eq.${retired.secret_ciphertext}`);
    const written = plain.body as StoredSigningSecret;
    expect(written).toMatchObject({ secret: null, secret_key_version: "v2" });
    await expect(openSigningSecret(sealedEnv, { ...written, id: ENDPOINT, company_id: COMPANY })).resolves.toBe(SECRET);
    await expect(
      openSigningSecret(sealedEnv, { ...(moved.body as StoredSigningSecret), id: DELIVERY, company_id: COMPANY }),
    ).resolves.toBe("whsec_old");
  });

  it("seals the others when one secret's key is gone", async () => {
    const read = stubRoute(restMatch(sealedEnv, "GET", "webhook_endpoints"), ({ url }) => [
      url.searchParams.has("secret")
        ? endpointRow()
        : endpointRow({ id: DELIVERY, secret: null, secret_ciphertext: "x", secret_iv: "x", secret_key_version: "v0" }),
    ]);
    const write = stubRoute(restMatch(sealedEnv, "PATCH", "webhook_endpoints"), () => []);
    stubFetch(read.route, write.route);

    await expect(sealStoredSecrets(sealedEnv, getDb(sealedEnv))).rejects.toThrow("could not be sealed");
    expect(write.calls.map(({ url }) => url.searchParams.get("id"))).toEqual([`eq.${ENDPOINT}`]);
  });

  it("leaves everything as it is while there is no key", async () => {
    await expect(sealStoredSecrets(env, getDb(env))).resolves.toBe(0);
    await expect(sealSigningSecret(env, owner, SECRET)).resolves.toMatchObject({
      secret: SECRET, secret_ciphertext: null,
    });
  });
});

/**
 * #581 — a receiver cannot bounce our signed payload somewhere we never checked.
 *
 * The SSRF gate validates the URL a workspace REGISTERS. It cannot validate
 * wherever a 302 points, so following redirects would hand an attacker the
 * whole class back: register `https://evil.example.com` (which passes every
 * check — https, public host, no credentials), then answer the delivery with a
 * redirect to `http://169.254.169.254/` and read the metadata service from
 * inside our Worker, with our signature attached.
 *
 * `postOnce` passes `redirect: "manual"` for exactly this reason and says so in
 * a comment. This is the guard for it: the property was load-bearing and held
 * by prose alone, which is how a refactor drops it.
 *
 * ASSERTED ON THE REQUEST, not on where the traffic went. The first version of
 * this test served a 302 and checked that nothing reached the target — and it
 * passed with `redirect: "follow"` as well, because a stubbed fetch does not
 * follow anything either way. A test that cannot tell the two apart is not a
 * guard, however much it looks like one.
 */
describe("#581 a delivery is never redirected", () => {
  it("asks fetch not to follow redirects", async () => {
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [
      endpointRow({ active: true }),
    ]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    const outcome = stubRoute(rpcMatch(env, "api_record_webhook_delivery_outcome"), () => false);

    const modes: string[] = [];
    const receiver = stubRoute(
      (url, request) => {
        if (url.origin === "https://hooks.example.com") {
          modes.push(request.redirect);
          return true;
        }
        return false;
      },
      () => new Response("", { status: 200 }),
    );
    stubFetch(claim.route, endpoints.route, update.route, outcome.route, receiver.route);

    await deliverWebhookBatch(getDb(env), env);

    // THE ASSERTION, on the request the dispatcher actually built.
    expect(modes).toEqual(["manual"]);
  });

  it("does not count a 3xx as delivered", async () => {
    // The other half of the same property: with redirects unfollowed, a
    // receiver answering 302 has not received anything, and must not be
    // recorded as though it had.
    const claim = stubRoute(rpcMatch(env, "api_claim_webhook_deliveries"), () => [claimed()]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [
      endpointRow({ active: true }),
    ]);
    const update = stubRoute(restMatch(env, "PATCH", "webhook_deliveries"), () => []);
    const outcome = stubRoute(rpcMatch(env, "api_record_webhook_delivery_outcome"), () => false);
    const receiver = stubRoute(
      (url) => url.origin === "https://hooks.example.com",
      () =>
        new Response("", {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        }),
    );
    stubFetch(claim.route, endpoints.route, update.route, outcome.route, receiver.route);

    const result = await deliverWebhookBatch(getDb(env), env);

    expect(result.delivered).toBe(0);
  });
});
