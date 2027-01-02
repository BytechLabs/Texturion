/**
 * #287 — the routes a homeowner reaches, which sit outside every gate that
 * protects `/v1`.
 *
 * The cases here are the ones where a plausible implementation leaks or binds
 * somebody to a price: a view token that can also accept, an accept that
 * honours a lapsed offer because the stored column still says `sent`, a
 * double tap that overwrites the first acceptance, and a failure page that
 * tells the holder which kind of failure it was.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { Hono } from "hono";

import type { AppEnv } from "../context";
import { supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, stubFetch } from "../test/support";
import { publicQuoteRoutes } from "./quotes-public";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const QUOTE_ID = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
/** #287: read on the accept path only, and never in the customer's response. */
const CONVERSATION_ID = "cccccccc-dddd-4eee-8fff-000000000000";
/** #287: the text that carried the quote, and the crew member who wrote it. */
const MESSAGE_ID = "dddddddd-eeee-4fff-8000-111111111111";
const AUTHOR_ID = "eeeeeeee-ffff-4000-8111-222222222222";
/** 43 characters of the token alphabet — the shape `resolvePublicLink` demands. */
const TOKEN = "a".repeat(43);

const DAY = 24 * 60 * 60 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();

/*
 * Mounted at the ROOT, exactly as index.ts does. buildTestApp puts everything
 * under /v1 behind auth, and testing these at a path production does not serve
 * would be a suite that passes while the real routes 404.
 */
const app = new Hono<AppEnv>();
app.route("/", publicQuoteRoutes);

const call = (path: string, init: RequestInit = {}) =>
  app.request(path, init, env);

function acceptRequest(name = "  Camille Martin  "): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: env.APP_ORIGIN },
    body: JSON.stringify({ name }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const quote = (over: Record<string, unknown> = {}) => ({
  id: QUOTE_ID,
  conversation_id: CONVERSATION_ID,
  message_id: MESSAGE_ID,
  created_by: AUTHOR_ID,
  amount_cents: 45_000,
  currency: "cad",
  description: "Replace the water heater",
  status: "sent",
  expires_at: inDays(7),
  viewed_at: null,
  decided_at: null,
  decision_version: 1,
  ...over,
});

/** A stub whose resolve answers `ok` for one purpose and refuses every other. */
function stubResolving(purpose: string, over: Record<string, unknown> = {}): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_resolve_public_link", (req) => {
    const body = req.body as { p_purpose: string };
    if (body.p_purpose !== purpose) return { ok: false, outcome: "wrong_purpose" };
    return {
      ok: true,
      outcome: "ok",
      link_id: "11111111-2222-4333-8444-555555555555",
      company_id: COMPANY_ID,
      subject_type: "quote",
      subject_id: QUOTE_ID,
      ...over,
    };
  });
  sb.on("GET", "/rest/v1/companies", () => [{ name: "Apex Plumbing", timezone: "America/Vancouver" }]);
  sb.on("GET", "/rest/v1/conversations", () => []);
  sb.on("POST", "/rest/v1/rpc/api_issue_quote_decision_link", () => "ready");
  return sb;
}

it.each(["accept", "decline"])("allows the app origin's %s preflight", async (decision) => {
  const headers = {
    Origin: env.APP_ORIGIN,
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "content-type",
  };
  const path = `/q/${TOKEN}/${decision}`;

  const allowed = await call(path, { method: "OPTIONS", headers });
  expect(allowed.status).toBe(204);
  expect(allowed.headers.get("access-control-allow-origin")).toBe(env.APP_ORIGIN);
  expect(allowed.headers.get("access-control-allow-methods")).toBe("POST");
  expect(allowed.headers.get("access-control-allow-headers")?.toLowerCase()).toBe("content-type");

  const other = await call(path, {
    method: "OPTIONS",
    headers: { ...headers, Origin: "https://unrelated.example" },
  });
  expect(other.headers.get("access-control-allow-origin")).toBeNull();
});

it.each([
  { method: "GET", path: `/q/${TOKEN}`, purpose: "quote_view" },
  { method: "POST", path: `/q/${TOKEN}/viewed`, purpose: "quote_view" },
  { method: "POST", path: `/q/${TOKEN}/accept`, purpose: "quote_accept" },
])("refuses to $purpose on a trashed conversation", async ({ method, path, purpose }) => {
  const sb = stubResolving(purpose);
  sb.on("GET", "/rest/v1/quotes", ({ url }) => {
    const filters = url.searchParams;
    return filters.get("conversations.deleted_at") === "is.null" &&
      filters.get("companies.deleted_at") === "is.null" &&
      filters.get("select")?.includes("conversations!inner(),companies!inner()")
      ? [] : [quote()];
  });
  stubFetch(sb.route);

  const response = await call(path, method === "POST" ? acceptRequest() : { method });

  expect(response.status).toBe(404);
  expect(sb.find("PATCH", "/rest/v1/quotes")).toHaveLength(0);
  expect(sb.find("POST", "/rest/v1/rpc/api_issue_quote_decision_link")).toHaveLength(0);
});

describe("GET /q/:token", () => {
  it("uses the contact language without returning the contact", async () => {
    const sb = stubResolving("quote_view");
    sb.on("GET", "/rest/v1/quotes", () => [quote({
      contact: { locale: "fr-CA" },
      status: "viewed",
    })]);
    stubFetch(sb.route);

    const response = await call(`/q/${TOKEN}`);
    expect(response.status).toBe(200);
    const body = await response.json<Record<string, unknown>>();
    expect(body.locale).toBe("fr-CA");
    expect(body).not.toHaveProperty("contact");
  });

  it("shows the business, the amount and the work, and nothing about the customer", async () => {
    // The disclosure rule the payment and photo pages already follow. This URL
    // lives in SMS logs and browser history; the customer's own name, address
    // and number are things they already know and we must not re-publish.
    const sb = stubResolving("quote_view");
    sb.on("GET", "/rest/v1/quotes", () => [quote()]);
    stubFetch(sb.route);

    const res = await call(`/q/${TOKEN}`);
    expect(res.status).toBe(200);
    const body = await res.json<Record<string, unknown>>();
    expect(body.business_name).toBe("Apex Plumbing");
    expect(body.amount_cents).toBe(45_000);
    expect(body.can_accept).toBe(true);
    // Nothing that identifies the person holding the link.
    expect(Object.keys(body)).not.toContain("contact_id");
    expect(Object.keys(body)).not.toContain("conversation_id");
  });

  it("reads a lapsed quote as expired even though the row says sent", async () => {
    // Nothing writes `expired`. A page that trusted the column would invite
    // somebody to accept a price the business withdrew last week.
    const sb = stubResolving("quote_view");
    sb.on("GET", "/rest/v1/quotes", () => [quote({ expires_at: inDays(-1) })]);
    stubFetch(sb.route);

    const res = await call(`/q/${TOKEN}`);
    const body = await res.json<Record<string, unknown>>();
    expect(body.status).toBe("expired");
    expect(body.can_accept).toBe(false);
  });

  it("shows the receipt on an accepted quote's view link", async () => {
    const sb = stubResolving("quote_view");
    sb.on("GET", "/rest/v1/quotes", () => [quote({ status: "accepted" })]);
    stubFetch(sb.route);

    const res = await call(`/q/${TOKEN}`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      status: "accepted",
      can_accept: false,
      accept_token: null,
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_issue_quote_decision_link")).toHaveLength(0);
  });

  it("D358: reading the quote marks nothing, because a link preview reads it too", async () => {
    const sb = stubResolving("quote_view");
    sb.on("GET", "/rest/v1/quotes", () => [quote()]);
    stubFetch(sb.route);

    await call(`/q/${TOKEN}`);
    expect(sb.find("PATCH", "/rest/v1/quotes")).toHaveLength(0);
  });

  it("the open page marks the first view, and never over a decision", async () => {
    const sb = stubResolving("quote_view");
    sb.on("GET", "/rest/v1/quotes", () => [{ id: QUOTE_ID }]);
    sb.on("PATCH", "/rest/v1/quotes", () => []);
    stubFetch(sb.route);

    const res = await call(`/q/${TOKEN}/viewed`, { method: "POST" });
    expect(res.status).toBe(204);
    const writes = sb.find("PATCH", "/rest/v1/quotes");
    expect(writes).toHaveLength(1);
    // Guarded on `status = sent` in the query, so a second look, or a quote
    // answered in between, is not walked backwards over.
    expect(writes[0].url.searchParams.get("status")).toBe("eq.sent");
    expect(writes[0].url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
  });

  it("marks nothing for a link that isn't the quote's own", async () => {
    const sb = stubResolving("photo_set");
    stubFetch(sb.route);

    const res = await call(`/q/${TOKEN}/viewed`, { method: "POST" });
    expect(res.status).toBe(404);
    expect(sb.find("PATCH", "/rest/v1/quotes")).toHaveLength(0);
  });

  it("says the last day as the business counts days", async () => {
    // Nine in the evening in Vancouver is the next day in UTC.
    const sb = stubResolving("quote_view");
    sb.on("GET", "/rest/v1/quotes", () => [quote({ status: "viewed", expires_at: "2099-08-24T04:00:00.000Z" })]);
    stubFetch(sb.route);

    await expect((await call(`/q/${TOKEN}`)).json()).resolves.toMatchObject({ expires_on: "August 23" });
  });

  it("answers a bad token the same way as a missing quote", async () => {
    // No oracle. A holder who can tell "expired" from "never existed" can
    // enumerate the difference.
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_resolve_public_link", () => ({
      ok: false,
      outcome: "expired",
    }));
    stubFetch(sb.route);
    const expired = await call(`/q/${TOKEN}`);

    const sb2 = stubResolving("quote_view");
    sb2.on("GET", "/rest/v1/quotes", () => []);
    stubFetch(sb2.route);
    const missing = await call(`/q/${TOKEN}`);

    expect(expired.status).toBe(missing.status);
    await expect(expired.text()).resolves.toBe(await missing.text());
  });

  it("shows a withdrawn quote in the contact’s language without offer details", async () => {
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_resolve_public_link", () => ({ ok: false, outcome: "revoked" }));
    sb.on("POST", "/rest/v1/rpc/api_public_quote_withdrawal", () => ({
      contact_locale: "fr-CA", company_locale: "en",
    }));
    stubFetch(sb.route);

    const response = await call(`/q/${TOKEN}`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ withdrawn: true, status: "withdrawn", replaced: false, locale: "fr-CA" });
    expect(sb.find("POST", "/rest/v1/rpc/api_issue_quote_decision_link")).toHaveLength(0);
  });
});

describe("POST /q/:token/accept", () => {
  it("refuses a token minted for something that is not a quote", async () => {
    /*
     * PURPOSE STILL MATTERS, just not the way this test used to claim.
     *
     * It asserted that a VIEW token could not accept — a separation that
     * protected nothing (the only channel to the customer is the text, so both
     * tokens travel in one link) and made accepting impossible, because the
     * page holds the view token and this route refused it.
     *
     * What purpose actually buys is this: a link minted for a PAYMENT, or a
     * photo, cannot be replayed against a quote. That is the property worth
     * keeping, and it is the one asserted here.
     */
    const sb = stubResolving("payment"); // not a quote link at all
    sb.on("GET", "/rest/v1/quotes", () => [quote()]);
    stubFetch(sb.route);

    const res = await call(`/q/${TOKEN}/accept`, acceptRequest());
    expect(res.status).toBe(404);
    expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")).toHaveLength(0);
  });

  it("accepts using the resolved credential and trimmed name", async () => {
    const sb = stubResolving("quote_accept");
    sb.on("GET", "/rest/v1/quotes", () => [quote()]);
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => true);
    stubFetch(sb.route);

    const res = await call(`/q/${TOKEN}/accept`, acceptRequest());
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(env.APP_ORIGIN);
    await expect(res.json()).resolves.toEqual({ accepted: true, status: "accepted" });
    const [write] = sb.find("POST", "/rest/v1/rpc/api_record_quote_decision");
    expect(write.body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_quote_id: QUOTE_ID,
      p_link_id: "11111111-2222-4333-8444-555555555555",
      p_actor: null,
      p_decision: "accepted",
      p_name: "Camille Martin",
    });
  });

  it.each(["  ", "x".repeat(121)])("requires a valid name before recording acceptance", async (name) => {
    const sb = stubResolving("quote_accept");
    sb.on("GET", "/rest/v1/quotes", () => [quote()]);
    stubFetch(sb.route);

    const response = await call(`/q/${TOKEN}/accept`, acceptRequest(name));

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { message_key: "quotes.acceptNameRequired" },
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_resolve_public_link")).toHaveLength(0);
    expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")).toHaveLength(0);
  });

  describe("D282: with several prices", () => {
    const options = [{ name: "Repair", amount_cents: 45_000 }, { name: "New heater", amount_cents: 210_000 }];
    async function answer(body: Record<string, unknown>) {
      const sb = stubResolving("quote_accept");
      sb.on("GET", "/rest/v1/quotes", () => [quote({ options })]);
      sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => true);
      sb.on("POST", "/rest/v1/rpc/create_task", () => ({ outcome: "created", task: { id: "t-1" } }));
      stubFetch(sb.route);
      const init = acceptRequest();
      const res = await call(`/q/${TOKEN}/accept`, { ...init, body: JSON.stringify({ name: "Camille", ...body }) });
      return { sb, res };
    }

    it("takes a yes to one of them, and books that one", async () => {
      const { sb, res } = await answer({ option: 1 });
      expect(res.status).toBe(200);
      expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")[0]?.body).toMatchObject({ p_option: 1 });
      expect(sb.find("POST", "/rest/v1/rpc/create_task")[0]?.body).toMatchObject({
        p_title: "Replace the water heater: New heater",
      });
    });

    it.each([[1, 200, true], [0, 409, false]])(
      "says yes again only when the price kept is the one they picked: %i",
      async (kept, code, accepted) => {
        const sb = stubResolving("quote_accept");
        sb.on("GET", "/rest/v1/quotes", ({ url }) => [
          quote(url.searchParams.get("select") === "status,expires_at,chosen_option"
            ? { status: "accepted", chosen_option: kept }
            : { options }),
        ]);
        sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => false);
        stubFetch(sb.route);
        const res = await call(`/q/${TOKEN}/accept`, {
          ...acceptRequest(), body: JSON.stringify({ name: "Camille", option: 1 }),
        });
        expect(res.status).toBe(code);
        await expect(res.json()).resolves.toEqual({ accepted, status: "accepted" });
      },
    );

    it.each([{}, { option: 2 }, { option: -1 }, { option: 0.5 }, { option: "1" }, { option: "length" }])(
      "binds nobody to a price they didn't pick: %j",
      async (body) => {
        const { sb, res } = await answer(body);
        expect(res.status).toBe(409);
        expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")).toHaveLength(0);
        expect(sb.find("POST", "/rest/v1/rpc/create_task")).toHaveLength(0);
      },
    );
  });

  it("records the country with the public decision", async () => {
    const sb = stubResolving("quote_accept");
    sb.on("GET", "/rest/v1/quotes", () => [quote()]);
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => true);
    stubFetch(sb.route);

    const request = new Request(`https://api.example.test/q/${TOKEN}/accept`, acceptRequest());
    Object.defineProperty(request, "cf", { value: { country: "CA" } });
    const res = await app.fetch(request, env);
    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")[0]?.body).toMatchObject({
      p_country: "CA", p_actor: null,
    });
  });

  it("turns the accepted quote into a job", async () => {
    /*
     * #287: "acceptance flows into the work rather than stopping at a status".
     * A won job that exists only as a status is one somebody has to notice and
     * re-type into the task list, which is where it gets forgotten between the
     * yes and the van.
     */
    const sb = stubResolving("quote_accept");
    sb.on("GET", "/rest/v1/quotes", () => [quote()]);
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => true);
    sb.on("POST", "/rest/v1/rpc/create_task", () => ({ outcome: "created" }));
    stubFetch(sb.route);

    expect((await call(`/q/${TOKEN}/accept`, acceptRequest())).status).toBe(200);

    const created = sb.find("POST", "/rest/v1/rpc/create_task");
    expect(created, "an accepted quote produced no job").toHaveLength(1);
    const args = created[0].body as Record<string, unknown>;
    // Hung off the TEXT that carried the quote: tasks promote a real message,
    // and that message is the artefact the job was agreed from.
    expect(args.p_message_id).toBe(MESSAGE_ID);
    // The scope, in the words the customer agreed to.
    expect(args.p_title).toBe("Replace the water heater");
    // The ACTOR is the quote's author. A customer is not a member and cannot
    // own a task; the person who wrote the price owns the work it became.
    expect(args.p_actor_user_id).toBe(AUTHOR_ID);
  });

  it("makes no job for a quote that predates the message link", async () => {
    // Rows sent before #287's send fix have no message to promote, and tasks
    // require one. Skipped quietly rather than failing the customer's accept.
    const sb = stubResolving("quote_accept");
    sb.on("GET", "/rest/v1/quotes", () => [quote({ message_id: null })]);
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => true);
    stubFetch(sb.route);

    expect((await call(`/q/${TOKEN}/accept`, acceptRequest())).status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/create_task")).toHaveLength(0);
  });

  it("skips acceptance follow-ups after the decision transaction fails", async () => {
    const sb = stubResolving("quote_accept");
    sb.on("GET", "/rest/v1/quotes", () => [quote()]);
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () =>
      Response.json({ message: "Timeline unavailable" }, { status: 500 }),
    );
    stubFetch(sb.route);

    const res = await call(`/q/${TOKEN}/accept`, acceptRequest());
    expect(res.status).toBe(500);
    expect(sb.find("GET", "/rest/v1/conversations")).toHaveLength(0);
    expect(sb.find("POST", "/rest/v1/rpc/create_task")).toHaveLength(0);
  });

  it("refuses to bind anybody to a price that has lapsed", async () => {
    // The row still says `sent`. Checking the stored column here would accept
    // an offer the business withdrew.
    const sb = stubResolving("quote_accept");
    sb.on("GET", "/rest/v1/quotes", () => [quote({ expires_at: inDays(-1) })]);
    stubFetch(sb.route);

    const res = await call(`/q/${TOKEN}/accept`, acceptRequest());
    expect(res.status).toBe(409);
    expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")).toHaveLength(0);
  });

  it("treats a lost double-tap race as accepted rather than as an error", async () => {
    /*
     * Two taps on a slow connection are two requests. The guard is in the
     * WHERE clause, so the second update matches nothing — and from the
     * customer's side the quote IS accepted, so telling them it failed would
     * be both wrong and alarming.
     */
    const sb = stubResolving("quote_accept");
    sb.on("GET", "/rest/v1/quotes", ({ url }) => [
      quote(url.searchParams.get("select") === "status,expires_at,chosen_option" ? { status: "accepted" } : {}),
    ]);
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => false);
    stubFetch(sb.route);

    const res = await call(`/q/${TOKEN}/accept`, acceptRequest());
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ accepted: true, status: "accepted" });
  });

  it("rejects acceptance when a concurrent withdrawal won", async () => {
    const sb = stubResolving("quote_accept");
    sb.on("GET", "/rest/v1/quotes", ({ url }) => [
      quote(url.searchParams.get("select") === "status,expires_at,chosen_option" ? { status: "withdrawn" } : {}),
    ]);
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => false);
    stubFetch(sb.route);

    const response = await call(`/q/${TOKEN}/accept`, acceptRequest());
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ accepted: false, status: "withdrawn" });
  });

  it("runs acceptance follow-ups only for the successful decision", async () => {
    const sb = stubResolving("quote_accept");
    sb.on("GET", "/rest/v1/quotes", ({ url }) => [
      quote(url.searchParams.get("select") === "status,expires_at,chosen_option" ? { status: "accepted" } : {}),
    ]);
    let moved = false;
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => {
      if (moved) return false;
      moved = true;
      return true;
    });
    stubFetch(sb.route);

    expect((await call(`/q/${TOKEN}/accept`, acceptRequest())).status).toBe(200);
    expect((await call(`/q/${TOKEN}/accept`, acceptRequest())).status).toBe(200);
    expect(sb.find("GET", "/rest/v1/conversations")).toHaveLength(1);
    expect(sb.find("POST", "/rest/v1/rpc/create_task")).toHaveLength(1);
  });

});

/**
 * The quote page issues a single-use credential for the customer's decision.
 * History and message webhooks omit the link that opens the page.
 *
 * ## Why nothing caught it
 *
 * `role-gate-lint.test.ts` justified the ungated write with "it is a SEPARATE
 * public_links purpose … so the URL in the customer's SMS cannot commit them to
 * a price". That justification stopped being true and the guard could not tell,
 * because it matches route strings rather than reading which purpose the route
 * resolves. A guard that cannot see the property it certifies is a comment.
 */
describe("#581 the view token is not the accept token", () => {
  it("refuses the token from the text message", async () => {
    // THE ATTACK, in one request: read `messages.body`, POST the URL in it.
    // The stub resolves ONLY the view purpose — exactly what a token lifted
    // from a text message is — so the accept route asking for `quote_accept`
    // must come away with nothing.
    const sb = stubResolving("quote_view");
    stubFetch(sb.route);

    const response = await call(`/q/${TOKEN}/accept`, acceptRequest());

    // The same answer every failed public link gives. A distinct one would
    // tell the holder their token is real but wrong-purposed.
    expect(response.status).toBe(404);

    // And asserted at the source rather than only through the status, so this
    // fails CLEANLY if the route ever asks for the view purpose again — a 404
    // can be reached several ways, and only one of them is this one.
    const [resolve] = sb.find("POST", "/rest/v1/rpc/api_resolve_public_link");
    expect(resolve?.body).toMatchObject({ p_purpose: "quote_accept" });
  });

  it("hands the accept credential to whoever opened the page", async () => {
    const sb = stubResolving("quote_view");
    sb.on("GET", "/rest/v1/quotes", () => [quote()]);
    stubFetch(sb.route);

    const response = await call(`/q/${TOKEN}`);
    const body = await response.json<{
      can_accept: boolean;
      accept_token: string | null;
    }>();

    expect(response.status).toBe(200);
    expect(body.can_accept).toBe(true);
    // The token is generated in the Worker and only its HASH is sent to the
    // database, so this asserts the property rather than a fixture string: a
    // real credential came back, and it is NOT the one in the URL.
    expect(body.accept_token).toBeTypeOf("string");
    expect(body.accept_token!.length).toBeGreaterThan(20);
    expect(body.accept_token).not.toBe(TOKEN);
  });

  it("reuses the same live accept credential when the customer opens the quote twice", async () => {
    const sb = stubResolving("quote_view");
    sb.on("GET", "/rest/v1/quotes", () => [quote()]);
    stubFetch(sb.route);

    const first = await (await call(`/q/${TOKEN}`)).json<{ accept_token: string }>();
    const second = await (await call(`/q/${TOKEN}`)).json<{ accept_token: string }>();
    expect(first.accept_token).toHaveLength(43);
    expect(second.accept_token).toBe(first.accept_token);

    const issues = sb.find("POST", "/rest/v1/rpc/api_issue_quote_decision_link");
    const accepts = issues.filter(({ body }) => (body as { p_purpose: string }).p_purpose === "quote_accept");
    expect(issues).toHaveLength(4);
    expect(accepts).toHaveLength(2);
    expect(accepts[0]?.body).toEqual(accepts[1]?.body);
    expect(accepts[0]?.body).toMatchObject({
      p_view_link_id: "11111111-2222-4333-8444-555555555555",
      p_token_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  });

  it("mints nothing for a quote nobody can accept", async () => {
    // No credential to press a button with, rather than a credential that
    // fails on use — the second leaks that the quote exists and was answered.
    const sb = stubResolving("quote_view");
    sb.on("GET", "/rest/v1/quotes", () => [
      quote({ status: "accepted", decided_at: "2026-08-01T00:00:00Z" }),
    ]);
    stubFetch(sb.route);

    const response = await call(`/q/${TOKEN}`);
    const body = await response.json<{
      can_accept: boolean;
      accept_token: string | null;
    }>();

    expect(body.can_accept).toBe(false);
    expect(body.accept_token).toBeNull();
    expect(sb.find("POST", "/rest/v1/rpc/api_issue_quote_decision_link")).toHaveLength(0);
  });
});

describe("POST /q/:token/decline", () => {
  it("requires a distinct decline credential", async () => {
    const sb = stubResolving("quote_accept");
    stubFetch(sb.route);

    const response = await call(`/q/${TOKEN}/decline`, { method: "POST" });

    expect(response.status).toBe(404);
    expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")).toHaveLength(0);
  });

  it("records a decline with no member actor", async () => {
    const sb = stubResolving("quote_decline");
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => true);
    sb.on("GET", "/rest/v1/quotes", () => [{ conversation_id: CONVERSATION_ID }]);
    stubFetch(sb.route);

    const response = await call(`/q/${TOKEN}/decline`, {
      method: "POST",
      headers: { Origin: env.APP_ORIGIN },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(env.APP_ORIGIN);
    expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")[0]?.body).toMatchObject({
      p_quote_id: QUOTE_ID, p_decision: "declined", p_actor: null,
    });
    // The crew's alert starts by asking who can see the conversation.
    expect(sb.find("GET", "/rest/v1/conversations")[0]?.url.searchParams.get("id")).toBe(`eq.${CONVERSATION_ID}`);
  });

  it("alerts nobody when the answer was not recorded", async () => {
    const sb = stubResolving("quote_decline");
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => false);
    stubFetch(sb.route);

    const response = await call(`/q/${TOKEN}/decline`, { method: "POST" });

    expect(response.status).toBe(409);
    expect(sb.find("GET", "/rest/v1/conversations")).toHaveLength(0);
  });
});
