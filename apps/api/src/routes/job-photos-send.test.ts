import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { ApiError, errorResponse } from "../http/errors";
import { FakeRest } from "../telnyx/test-support";
import { completeEnv, requireString, stubFetch } from "../test/support";
import type { FetchRoute } from "../test/support";
import { jobPhotoShareRoutes } from "./job-photos";

/** D222: the customer gets their photos as a text, and each visit says before or after. */

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";
const CONVERSATION_ID = "33333333-3333-4333-8333-333333333333";
const CONTACT_ID = "44444444-4444-4444-8444-444444444444";
const NUMBER_ID = "55555555-5555-4555-8555-555555555555";
const TASK_ID = "66666666-6666-4666-8666-666666666666";
const NOTE_ID = "77777777-7777-4777-8777-777777777777";
const COMMENT_ID = "88888888-8888-4888-8888-888888888888";

function setUp(options: { optedOut?: boolean; carrierDown?: boolean; alone?: boolean } = {}) {
  const env = completeEnv();
  const rest = new FakeRest(env);
  for (const table of [
    "contacts", "conversations", "tasks", "public_links", "messages", "conversation_events", "audit_log", "opt_outs",
    "feature_flag_overrides", "messaging_registrations", "task_comments", "companies", "phone_numbers",
  ]) rest.table(table);
  const number = { id: NUMBER_ID, number_e164: "+14155550100", status: "active" };
  const company = { id: COMPANY_ID, name: "Northline Plumbing", locale: "en", country: "US" };
  rest.insert("companies", company);
  rest.insert("phone_numbers", number);
  rest.insert("conversations", {
    id: CONVERSATION_ID,
    company_id: COMPANY_ID,
    contact_id: CONTACT_ID,
    phone_number_id: NUMBER_ID,
    contact_phone_e164: "+14155550199",
    deleted_at: null,
    // FakeRest does not resolve embeds, so the joined shapes are seeded on the row.
    phone_numbers: number,
    companies: company,
    contacts: { id: CONTACT_ID, name: "Maria", address: null, timezone: null, locale: "fr-CA" },
  });
  rest.insert("tasks", {
    id: TASK_ID,
    company_id: COMPANY_ID,
    conversation_id: options.alone ? null : CONVERSATION_ID,
    deleted_at: null,
  });
  rest.insert("messages", {
    id: NOTE_ID, company_id: COMPANY_ID, task_id: TASK_ID, direction: "note", deleted_at: null, work_phase: null,
  });
  rest.insert("task_comments", {
    id: COMMENT_ID, company_id: COMPANY_ID, task_id: TASK_ID, deleted_at: null, work_phase: null,
  });

  const revokes: unknown[] = [];
  rest.rpc("api_send_gates", () => ({
    subscription_active: true, aup_enforcement: "none", paused: false, registration_status: "approved",
  }));
  rest.rpc("api_evaluate_flags", () => ({}));
  rest.rpc("member_number_levels", () => []);
  rest.rpc("api_mint_public_link", () => "link-1");
  rest.rpc("api_revoke_public_link", (args) => {
    revokes.push(args.p_link_id);
    return null;
  });
  rest.rpc("api_gate_public_link_send", (args) => options.optedOut
    ? { outcome: "opted_out" }
    : {
        outcome: "queued",
        message: rest.insert("messages", {
          id: "99999999-9999-4999-8999-999999999999",
          company_id: COMPANY_ID,
          conversation_id: CONVERSATION_ID,
          direction: "outbound",
          status: "queued",
          body: requireString(args.p_body ?? ""),
          segments: 1,
        }),
      });

  const app = new Hono<AppEnv>();
  app.use("/v1/*", async (c, next) => {
    c.set("userId", OWNER_ID);
    c.set("companyId", COMPANY_ID);
    c.set("role", "owner");
    c.set("memberId", "m-1");
    await next();
  });
  app.route("/v1", jobPhotoShareRoutes);
  app.onError((error, c) => error instanceof ApiError
    ? errorResponse(c, error.code, error.message)
    : c.json({ error: { code: "internal_error", message: String(error) } }, 500));

  const texts: string[] = [];
  const telnyx: FetchRoute = async (url, request) => {
    if (url.origin !== "https://api.telnyx.com") return undefined;
    texts.push((await request.json<{ text: string }>()).text);
    return options.carrierDown
      ? Response.json({ errors: [{ code: "10015", title: "Bad request" }] }, { status: 400 })
      : Response.json({ data: { id: "telnyx-1", parts: 1 } });
  };
  stubFetch(telnyx, rest.route());

  const call = (method: string, path: string, body?: unknown) => app.request(
    `/v1/tasks/${TASK_ID}/photos/${path}`,
    { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) },
    env,
  );
  return { rest, texts, revokes, call };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("texting a customer their photos", () => {
  it("sends the link in the customer's language and says until when it opens", async () => {
    const { call, texts, rest } = setUp();
    const response = await call("POST", "send");
    expect(response.status).toBe(200);
    expect(Object.keys(await response.json<Record<string, unknown>>())).toEqual(["expires_at"]);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(/^Northline Plumbing : voici les photos des travaux\.\nhttps:\/\/\S+\/photos\/[\w-]{43}$/);
    const sent = rest.rows("messages").find((row) => row.direction === "outbound");
    expect(sent?.body).toContain("/photos/[private link]");
  });

  it("leaves no link open when the text is refused", async () => {
    const { call, texts, revokes } = setUp({ optedOut: true });
    expect((await call("POST", "send")).status).toBeGreaterThanOrEqual(400);
    expect(texts).toHaveLength(0);
    // Only that one. The customer may hold an earlier link.
    expect(revokes).toEqual(["link-1"]);
  });

  it("keeps the link when the carrier fails, so the retry in the conversation opens it", async () => {
    const { call, revokes } = setUp({ carrierDown: true });
    expect((await call("POST", "send")).status).toBe(409);
    expect(revokes).toEqual([]);
  });

  it("has nowhere to text from a task without a conversation", async () => {
    const { call, texts, revokes } = setUp({ alone: true });
    expect((await call("POST", "send")).status).toBe(409);
    expect([texts, revokes]).toEqual([[], []]);
  });
});

describe("before and after", () => {
  it.each([["messages", NOTE_ID], ["task_comments", COMMENT_ID]])("labels a visit kept in %s, and takes it back", async (table, id) => {
    const { call, rest } = setUp();
    const phase = () => rest.rows(table).find((row) => row.id === id)?.work_phase;
    expect((await call("PATCH", id, { work_phase: "before" })).status).toBe(200);
    expect(phase()).toBe("before");
    expect((await call("PATCH", id, { work_phase: null })).status).toBe(200);
    expect(phase()).toBeNull();
  });

  it("refuses photos that aren't on this task, and a label that isn't one", async () => {
    const { call } = setUp();
    expect((await call("PATCH", CONTACT_ID, { work_phase: "after" })).status).toBe(404);
    expect((await call("PATCH", NOTE_ID, { work_phase: "during" })).status).toBe(422);
  });
});
