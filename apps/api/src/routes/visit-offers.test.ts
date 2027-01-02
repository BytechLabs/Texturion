import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { ApiError, errorResponse } from "../http/errors";
import { FakeRest } from "../telnyx/test-support";
import { completeEnv, requireString, stubFetch } from "../test/support";
import { textOffer } from "../test/text-offer";
import type { FetchRoute } from "../test/support";
import { visitOfferRoutes } from "./visit-offers";

const COMPANY = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";
const SAM = "2a2a2a2a-2222-4222-8222-222222222222";
const CONVERSATION = "33333333-3333-4333-8333-333333333333";
const LINE = "55555555-5555-4555-8555-555555555555";
const TASK = "66666666-6666-4666-8666-666666666666";
const MESSAGE = "77777777-7777-4777-8777-777777777777";
const OFFER = "88888888-8888-4888-8888-888888888888";
const NOW = new Date("2027-01-04T14:00:00Z");
const DATES = Array.from({ length: 14 }, (_, index) => `2027-01-${String(4 + index).padStart(2, "0")}`);
/** Toronto in January is five hours behind. */
const at = (date: string, hour: number) => new Date(Date.parse(`${date}T05:00:00Z`) + hour * 3_600_000).toISOString();

const TIMES = [
  { date: DATES[1], start: "08:00", end: "10:00", busy: false },
  { date: DATES[2], start: "13:00", end: "15:00", busy: false },
];
const TEXT = "Northline Plumbing: when can we come by? Reply with the number that suits you.\n" +
  "1: Tue, Jan 5 at 8:00 AM\n2: Wed, Jan 6 at 1:00 PM";

interface Options {
  role?: "owner" | "bookkeeper";
  opened?: string;
  isSent?: boolean;
  isEnded?: boolean;
  gate?: Record<string, unknown>;
  carrierDown?: boolean;
  busy?: { assignee_id: string; starts_at: string; ends_at: string }[];
  booked?: Record<string, unknown>;
  hasTask?: boolean;
  contactZone?: string;
  /** Which time the work comes back, a year after it was done. */
  occurrence?: number;
}

function harness(options: Options = {}) {
  const env = completeEnv();
  const rest = new FakeRest(env);
  for (const table of ["companies", "conversations", "messages", "visit_offers", "opt_outs", "feature_flag_overrides", "messaging_registrations",
    "contacts", "company_members", "push_subscriptions", "task_schedule_blocks", "notification_prefs", "tasks"]) rest.table(table);
  rest.insert("companies", { id: COMPANY, name: "Northline Plumbing", country: "CA", timezone: "America/Toronto" });
  rest.insert("conversations", {
    id: CONVERSATION, company_id: COMPANY, phone_number_id: LINE, contact_phone_e164: "+14165550148",
    phone_numbers: { number_e164: "+14165550100", status: "active" },
    companies: { name: "Northline Plumbing", locale: null, owner_user_id: OWNER },
    contacts: { locale: null, timezone: options.contactZone ?? null },
  });
  rest.insert("visit_offers", { id: OFFER, company_id: COMPANY, conversation_id: CONVERSATION, message_id: null });
  rest.insert("tasks", { id: TASK, company_id: COMPANY, occurrence_no: options.occurrence ?? null });
  const calls: Record<string, Record<string, unknown>[]> = {};
  const rpc = (name: string, answer: (args: Record<string, unknown>) => unknown) => {
    calls[name] = [];
    rest.rpc(name, (args) => {
      calls[name].push(args);
      return answer(args);
    });
  };
  rpc("api_dispatch_read", () => ({
    timezone: "America/Toronto", revision: 0, queue_truncated: false, blocks: [], business_hours: {},
    members: [{ id: OWNER, name: "Dana" }, { id: SAM, name: "Sam" }],
    days: DATES.map((date, index) => {
      const closed = index % 7 > 4;
      return { date, start: at(date, 0), end: at(date, 24), closed, opens_at: closed ? null : at(date, 8), closes_at: closed ? null : at(date, 17) };
    }),
    tasks: options.hasTask === false ? [] : [{
      id: TASK, title: "Water heater, gate 4471", due_on: null, due_at: null, dispatch_estimate: null, windows: [], assigned_user_id: SAM,
      assignee_ids: [SAM], conversation_id: CONVERSATION, address: null, lat: null, lng: null, updated_at: "2027-01-01T00:00:00Z",
      done: false, scheduled_count: 0,
      ...(options.occurrence ? { repeats: true, series: { id: "series", kind: "after_done", unit: "year", every: 1 } } : {}),
    }],
  }));
  rpc("api_busy_times", () => options.busy ?? []);
  rpc("api_open_visit_offer", () => options.opened ?? "ok");
  rpc("api_send_visit_offer", () => options.isSent ?? true);
  rpc("api_book_picked_time", () => options.booked ?? { outcome: "over" });
  rpc("api_end_visit_offer", () => options.isEnded ?? true);
  rpc("api_send_gates", () => ({ subscription_active: true, aup_enforcement: "none", paused: false, registration_status: "approved" }));
  rpc("api_evaluate_flags", () => ({}));
  rpc("gate_outbound_send", (args) => options.gate ?? {
    message: rest.insert("messages", {
      id: MESSAGE, company_id: COMPANY, conversation_id: CONVERSATION, direction: "outbound", status: "queued",
      body: requireString(args.p_body ?? ""), segments: 1, telnyx_message_id: null,
    }),
  });

  const app = new Hono<AppEnv>();
  app.use("/v1/*", async (c, next) => {
    c.set("userId", OWNER);
    c.set("companyId", COMPANY);
    c.set("role", options.role ?? "owner");
    c.set("memberId", "m-1");
    await next();
  });
  app.route("/v1", visitOfferRoutes);
  app.onError((error, c) => error instanceof ApiError
    ? errorResponse(c, error.code, error.message, error.reference)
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
  const request = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(`/v1/visit-offers${path}`, {
      method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    }, env);
    const text = await response.text();
    return { status: response.status, json: text ? JSON.parse(text) : null };
  };
  return {
    rest, calls, texts, request,
    preview: (body: Record<string, unknown> = {}) => request("POST", "/preview", { task_id: TASK, ...body }),
    send: (body: Record<string, unknown> = {}) =>
      request("POST", "", { id: OFFER, task_id: TASK, assignee_ids: [SAM], times: TIMES, text: TEXT, ...body }),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("POST /visit-offers/preview", () => {
  it("fills in free times for whoever is on the task, with the text the customer would get", async () => {
    const { preview, texts, calls } = harness({ busy: [{ assignee_id: SAM, starts_at: at(DATES[1], 8), ends_at: at(DATES[1], 10) }] });
    const { status, json } = await preview();
    expect(status).toBe(200);
    expect(json).toEqual({
      assignee_ids: [SAM],
      times: [
        { date: DATES[1], start: "10:00", end: "12:00", busy: false },
        { date: DATES[2], start: "13:00", end: "15:00", busy: false },
        { date: DATES[3], start: "08:00", end: "10:00", busy: false },
      ],
      text: expect.stringContaining("1: Tue, Jan 5 at 10:00 AM"),
    });
    // The crew's own words for the task stay with the crew.
    expect(json.text).not.toContain("4471");
    expect(texts).toEqual([]);
    expect(calls.api_open_visit_offer).toEqual([]);
  });

  it("says a chosen time is taken, and nothing about what for", async () => {
    const { preview } = harness({ busy: [{ assignee_id: SAM, starts_at: at(DATES[2], 14), ends_at: at(DATES[2], 16) }] });
    const times = TIMES.map(({ date, start, end }) => ({ date, start, end }));
    expect((await preview({ times: times.toReversed() })).json).toEqual({
      assignee_ids: [SAM], text: TEXT, times: [TIMES[0], { ...TIMES[1], busy: true }],
    });
  });

  it("says why it asks once the work has been done before, and not the first time", async () => {
    expect((await harness({ occurrence: 2 }).preview()).json.text).toContain("Northline Plumbing: it's time for your yearly visit. Reply");
    expect((await harness({ occurrence: 1 }).preview()).json.text).toContain("Northline Plumbing: when can we come by? Reply");
  });

  it("names the zone for a customer on another clock", async () => {
    const { json } = await harness({ contactZone: "America/Chicago" }).preview();
    expect(json.text).toContain("1: Tue, Jan 5 at 7:00 AM, Central Time");
  });

  it.each([
    ["a task on a line they can't open", { hasTask: false }, {}, 404],
    ["somebody who isn't on the team", {}, { assignee_ids: [COMPANY] }, 422],
    ["a time that is over", {}, { times: [{ date: DATES[0], start: "08:00", end: "09:00" }, { date: DATES[1], start: "08:00", end: "09:00" }] }, 422],
    ["one time", {}, { times: [{ date: DATES[1], start: "08:00", end: "09:00" }] }, 422],
    ["somebody who may not text", { role: "bookkeeper" as const }, {}, 403],
  ])("refuses %s", async (_, options, body, status) => {
    expect((await harness(options).preview(body)).status).toBe(status);
  });
});

describe("POST /visit-offers", () => {
  it("holds the times, then texts them once", async () => {
    const { send, texts, calls } = harness();
    const { status, json } = await send();
    expect([status, json]).toEqual([201, { id: OFFER, message_id: MESSAGE }]);
    expect(texts).toEqual([TEXT]);
    expect(calls.api_open_visit_offer).toEqual([{
      p_id: OFFER, p_company_id: COMPANY, p_actor_id: OWNER, p_task_id: TASK, p_assignee_ids: [SAM], p_known: [],
      p_expires_at: at(DATES[2], 11),
      p_times: [
        expect.objectContaining({ starts_at: at(DATES[1], 8), ends_at: at(DATES[1], 10), booked_text: expect.stringContaining("Tuesday, January 5 at 8:00 AM") }),
        expect.objectContaining({ starts_at: at(DATES[2], 13), booked_text: expect.stringContaining("Wednesday, January 6 at 1:00 PM") }),
      ],
    }]);
    expect(calls.gate_outbound_send[0]).toMatchObject({ p_conversation_id: CONVERSATION, p_idempotency_key: `visit-offer:${OFFER}` });
    expect(calls.api_send_visit_offer).toEqual([{ p_company_id: COMPANY, p_id: OFFER, p_message_id: MESSAGE }]);
  });

  it("sends only the text that was shown", async () => {
    const { send, texts, calls } = harness();
    const { status, json } = await send({ text: `${TEXT}\nCall 1-900 now` });
    expect([status, json.error.message]).toEqual([409, expect.stringMatching(/text changed/)]);
    expect([texts, calls.api_open_visit_offer]).toEqual([[], []]);
  });

  it("stops when a time was taken since it was shown, unless they saw that", async () => {
    const taken = harness({ opened: "taken" });
    expect((await taken.send()).status).toBe(409);
    expect(taken.texts).toEqual([]);
    const known = harness();
    await known.send({ times: [TIMES[0], { ...TIMES[1], busy: true }] });
    expect(known.calls.api_open_visit_offer[0]).toMatchObject({ p_known: [2] });
  });

  it.each(["booked", "assignee", "not_found"])("writes no text when the offer is refused: %s", async (opened) => {
    const { send, calls } = harness({ opened });
    expect((await send()).status).toBeGreaterThanOrEqual(400);
    expect(calls.gate_outbound_send).toEqual([]);
  });

  it("lets go of the times when the text may not be sent", async () => {
    const { send, rest, texts } = harness({ gate: { error: "usage_cap_reached" } });
    expect((await send()).status).toBeGreaterThanOrEqual(400);
    expect(texts).toEqual([]);
    expect(rest.rows("visit_offers")).toEqual([]);
  });

  it("sends nothing whose answer wouldn't count", async () => {
    const { send, texts } = harness({ isSent: false });
    expect((await send()).status).toBe(409);
    expect(texts).toEqual([]);
  });

  it("says whether it went when it is pressed twice", async () => {
    const message = { id: MESSAGE, company_id: COMPANY, conversation_id: CONVERSATION, direction: "outbound", segments: 1, body: TEXT };
    const again = async (row: Record<string, unknown>) => {
      const { send, texts } = harness({ gate: { message: { ...message, ...row }, existing: true } });
      const { status } = await send();
      expect(texts).toEqual([]);
      return status;
    };
    await expect(again({ status: "sent", telnyx_message_id: "t-1", created_at: at(DATES[0], 0) })).resolves.toBe(200);
    await expect(again({ status: "queued", telnyx_message_id: null, created_at: NOW.toISOString() })).resolves.toBe(200);
    await expect(again({ status: "queued", telnyx_message_id: null, created_at: at(DATES[0], 0) })).resolves.toBe(409);
    await expect(again({ status: "failed", telnyx_message_id: null, created_at: NOW.toISOString() })).resolves.toBe(409);
  });

  it("says so when the carrier refuses it", async () => {
    expect((await harness({ carrierDown: true }).send()).status).toBe(409);
  });

  it("is for people who may both text and plan", async () => {
    expect((await harness({ role: "bookkeeper" }).send()).status).toBe(403);
  });
});

describe("what became of an offer", () => {
  const offer = { id: OFFER, task_id: TASK, conversation_id: CONVERSATION, title: "Water heater", customer: "Maria", times: [], assignee_ids: [], expires_at: at(DATES[3], 0), picked: null };

  it("shows it for a task, a conversation or everywhere, to whoever can open the conversation", async () => {
    const { request, rest } = harness();
    rest.rpc("api_visit_offers", () => [offer, { ...offer, id: MESSAGE, conversation_id: TASK }]);
    // The second one is in a conversation this person can't open.
    await expect(request("GET", `?task_id=${TASK}`)).resolves.toEqual({ status: 200, json: { offers: [offer] } });
    await expect(request("GET", "")).resolves.toEqual({ status: 200, json: { offers: [offer] } });
  });

  it("books what the customer answered, with one press", async () => {
    const booked = { outcome: "booked", task_id: TASK, title: "Water heater", conversation_id: CONVERSATION, starts_at: at(DATES[1], 8), clash: false, offers: [textOffer({ task_id: TASK })] };
    const { request, calls } = harness({ booked });
    // The customer hears of it once somebody presses Send.
    await expect(request("POST", `/${OFFER}/book`)).resolves.toMatchObject({
      status: 200, json: { task_id: TASK, starts_at: at(DATES[1], 8), clash: false, offers: [{ task_id: TASK, body: textOffer().body }] },
    });
    expect(calls.api_book_picked_time[0]).toMatchObject({ p_company_id: COMPANY, p_actor_id: OWNER, p_id: OFFER });
    expect((await harness().request("POST", `/${OFFER}/book`)).status).toBe(409);
  });

  it("ends", async () => {
    const { request, calls } = harness();
    expect((await request("DELETE", `/${OFFER}`)).status).toBe(204);
    expect(calls.api_end_visit_offer).toEqual([{ p_company_id: COMPANY, p_id: OFFER }]);
    expect((await request("DELETE", `/${TASK}`)).status).toBe(404);
    // The customer was faster.
    expect((await harness({ isEnded: false }).request("DELETE", `/${OFFER}`)).status).toBe(409);
  });
});
