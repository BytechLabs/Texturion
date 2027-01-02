import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { textOffer } from "../test/text-offer";
import { tellBooked } from "../tasks/booking-alerts";
import { tellTimeOff } from "../tasks/time-off-alerts";
import { plannerRoutes } from "./planner";

vi.mock("../tasks/booking-alerts", () => ({ tellBooked: vi.fn(), upcomingBookings: vi.fn(() => Promise.resolve([])) }));
vi.mock("../tasks/time-off-alerts", () => ({ tellTimeOff: vi.fn(() => Promise.resolve()) }));
vi.mock("../tasks/follow-ups", () => ({ syncRemindersAfterWrite: vi.fn(() => Promise.resolve()) }));

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const TASK_ID = "77777777-0000-4000-8000-000000000001";
const LATER_SERIES = "77777777-0000-4000-8000-0000000000e1";
const app = buildTestApp(plannerRoutes);

let auth: TestAuth;

function planWith(customer_text: { customer: string; on: boolean } | null) {
  return {
    timezone: "America/Toronto", revision: 1, members: [{ id: MEMBER_ID, name: "Jo" }], blocks: [], queue_truncated: false,
    days: [{ date: "2027-01-07", start: "2027-01-07T05:00:00Z", end: "2027-01-08T05:00:00Z", closed: false }],
    tasks: [{
      id: TASK_ID, title: "Paint the hall", conversation_id: "thread", address: null, done: false, assignee_ids: [],
      scheduled_count: 0, windows: [], customer_text,
    }],
  };
}

function stubbed(offers: object[] = []) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_visit_offers", () => offers);
  return sb;
}

async function book(texts: string[], saved: object, asked?: object, there: object[] = []) {
  const sb = stubbed();
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
  sb.on("POST", "/rest/v1/rpc/api_dispatch_read", () => planWith({ customer: "Ana", on: false }));
  sb.on("GET", "/rest/v1/task_assignees", () => []);
  sb.on("GET", "/rest/v1/task_schedule_blocks", () => there);
  sb.on("GET", "/rest/v1/conversations", () => [{ contact_phone_e164: "+14165550182", contacts: null, companies: { timezone: "America/Toronto" } }]);
  sb.on("POST", "/rest/v1/rpc/api_planner_save_repeating", () => ({ outcome: "ok", ...saved }));
  stubFetch(jwksRoute(auth), sb.route);
  const response = await apiRequest(app, env, await auth.token(), "/v1/planner/bookings", {
    method: "PUT", companyId: COMPANY_ID,
    body: {
      day: "2027-01-07", days: 1, texts, ...asked,
      save: [{ task_id: TASK_ID, assignee_id: MEMBER_ID, date: "2027-01-07", start: "09:00", end: "11:00" }],
    },
  });
  return { sent: sb.find("POST", "/rest/v1/rpc/api_planner_save_repeating")[0].body, answer: await response.json() };
}

describe("booking a visit", () => {
  beforeAll(async () => {
    auth = await createTestAuth(env);
  });
  beforeEach(() => vi.setSystemTime("2027-01-05T17:00:00Z"));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("offers the customer's text when the form asks for it", async () => {
    const offer = textOffer({ task_id: TASK_ID });
    const { sent, answer } = await book([TASK_ID], { offers: [offer], stopped_texts: [] });
    expect(sent).toMatchObject({ p_texts: [{ task_id: TASK_ID, clock_timezone: "America/Toronto" }] });
    expect(answer).toMatchObject({
      offers: [{ id: offer.id, task_id: TASK_ID, recipient: "Ana", body: offer.body, sends_at: null }],
      undo: { texts: [], reminders: [{ task_id: TASK_ID, on: false }] },
    });
  });

  it("offers a text that says so when somebody runs late", async () => {
    const offer = textOffer({ task_id: TASK_ID });
    // Whoever opted out was named on their visit before this was saved.
    const stopped = textOffer({ id: "abababab-0000-4000-8000-000000000009", task_id: TASK_ID, opted_out: true });
    const { sent, answer } = await book([TASK_ID], { offers: [offer, stopped] }, { late: true });
    expect(sent).toMatchObject({ p_texts: [{ task_id: TASK_ID, late: true }] });
    expect(answer).toMatchObject({ offers: [{ id: offer.id }] });
  });

  it("offers nothing otherwise, and Undo offers again what this dropped", async () => {
    const { sent, answer } = await book([], { offers: [], stopped_texts: [TASK_ID] });
    expect(sent).toMatchObject({ p_texts: [] });
    expect(answer).toMatchObject({ offers: [], undo: { texts: [TASK_ID] } });
  });

  it("asks nothing new when a booking is undone", async () => {
    const { sent } = await book([], { offers: [], stopped_texts: [] }, { saved_at: "2027-01-05T17:00:00Z" });
    expect(sent).toMatchObject({ p_texts: [{ task_id: TASK_ID, off: true }] });
  });

  it("moves a booking to a day outside the week, keeps what it holds and can put it back", async () => {
    const id = "77777777-0000-4000-8000-0000000000b1";
    const sb = stubbed();
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("POST", "/rest/v1/rpc/api_dispatch_read", () => planWith(null));
    sb.on("GET", "/rest/v1/task_schedule_blocks", () => [
      { id, task_id: TASK_ID, assignee_id: MEMBER_ID, starts_at: "2027-02-01T14:00:00Z", ends_at: "2027-02-01T16:00:00Z", locked: true },
    ]);
    sb.on("GET", "/rest/v1/task_assignees", () => []);
    sb.on("GET", "/rest/v1/conversations", () => []);
    sb.on("POST", "/rest/v1/rpc/api_planner_save_repeating", () => ({ outcome: "ok" }));
    stubFetch(jwksRoute(auth), sb.route);
    const response = await apiRequest(app, env, await auth.token(), "/v1/planner/bookings", {
      method: "PUT", companyId: COMPANY_ID,
      body: {
        day: "2027-01-07", days: 1,
        save: [{ id, task_id: TASK_ID, assignee_id: MEMBER_ID, date: "2027-03-01", start: "09:00", end: "11:00" }],
      },
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_planner_save_repeating")[0].body).toMatchObject({ p_blocks: [{ id, locked: true }] });
    expect(sb.find("POST", "/rest/v1/rpc/api_dispatch_read").map(({ body }) => (body as { p_day: string }).p_day))
      .toEqual(["2027-01-07", "2027-01-07", "2027-03-01"]);
    await expect(response.json()).resolves.toMatchObject({
      warning: null, undo: { remove: [], save: [{ id, date: "2027-02-01", start: "09:00", end: "11:00" }] },
    });
  });

  it("books the later ones of a repeating task too, tells those people, and can put it all back", async () => {
    const LATER_ID = "77777777-0000-4000-8000-000000000002";
    const [gone, added] = ["77777777-0000-4000-8000-0000000000c1", "77777777-0000-4000-8000-0000000000c2"];
    vi.mocked(tellBooked).mockClear();
    const { sent, answer } = await book([], {
      repeated: true,
      later: {
        tasks: [{ id: LATER_ID, title: "Paint the hall", conversation_id: null, assignee_ids: [MEMBER_ID] }],
        removed: [{
          id: gone, task_id: LATER_ID, assignee_id: MEMBER_ID, starts_at: "2027-01-14T19:00:00Z", ends_at: "2027-01-14T21:00:00Z", locked: false,
        }],
        added: [added],
      },
    }, { later: true });
    expect(sent).toMatchObject({ p_later: true });
    const [{ id }] = (sent as { p_blocks: { id: string }[] }).p_blocks;
    expect(answer).toMatchObject({
      repeated: true,
      undo: {
        later: true, remove: [id, added], save: [{ id: gone, task_id: LATER_ID, date: "2027-01-14", start: "14:00", end: "16:00" }],
        assignees: [{ task_id: TASK_ID, assignee_ids: [] }, { task_id: LATER_ID, assignee_ids: [MEMBER_ID] }],
      },
    });
    expect(vi.mocked(tellBooked).mock.calls[0][2]).toMatchObject({
      before: [{ task_id: LATER_ID }], tasks: [{ id: TASK_ID }, { id: LATER_ID }],
    });
  });

  it("keeps the visit that is there when Book is pressed again after a lost answer, and Undo takes it away", async () => {
    const there = "77777777-0000-4000-8000-0000000000d1";
    const { sent, answer } = await book([], {}, undefined, [{
      id: there, task_id: TASK_ID, assignee_id: MEMBER_ID, starts_at: "2027-01-07T14:00:00+00:00", ends_at: "2027-01-07T16:00:00+00:00", locked: false,
    }]);
    expect((sent as { p_blocks: { id: string }[] }).p_blocks.map(({ id }) => id)).toEqual([there]);
    expect(answer).toMatchObject({ undo: { save: [], remove: [there] } });
    const longer = await book([], {}, undefined, [{
      id: there, task_id: TASK_ID, assignee_id: MEMBER_ID, starts_at: "2027-01-07T14:00:00+00:00", ends_at: "2027-01-07T19:00:00+00:00", locked: false,
    }]);
    expect((longer.sent as { p_blocks: { id: string }[] }).p_blocks[0].id).not.toBe(there);
  });

  it("tells nobody about an Undo that lands before they were told, and what a repeat said goes back", async () => {
    const series = [{ id: LATER_SERIES, visits: null, assignee_ids: [MEMBER_ID] }];
    vi.mocked(tellBooked).mockClear();
    const { answer } = await book([], { series });
    expect(answer).toMatchObject({ undo: { series, saved_at: "2027-01-05T17:00:00.000Z" } });
    expect(tellBooked).toHaveBeenCalledOnce();

    vi.setSystemTime("2027-01-05T17:00:04Z");
    // The phones leave empty values out.
    const { sent } = await book([], {}, { saved_at: "2027-01-05T17:00:00.000Z", series: [{ id: LATER_SERIES, assignee_ids: [MEMBER_ID] }] });
    expect(sent).toMatchObject({ p_series: series });
    expect(tellBooked).toHaveBeenCalledOnce();

    vi.setSystemTime("2027-01-05T17:00:09Z");
    await book([], {}, { saved_at: "2027-01-05T17:00:00.000Z" });
    expect(tellBooked).toHaveBeenCalledTimes(2);
  });

  it("makes the task repeat from the visit, and Undo takes that back too", async () => {
    const sb = stubbed();
    const repeat_undo = { task_id: TASK_ID, due_on: null, due_at: null };
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("POST", "/rest/v1/rpc/api_dispatch_read", () => planWith(null));
    sb.on("GET", "/rest/v1/task_assignees", () => []);
    sb.on("GET", "/rest/v1/task_schedule_blocks", () => []);
    sb.on("GET", "/rest/v1/conversations", () => []);
    sb.on("POST", "/rest/v1/rpc/api_planner_save_with_repeat", () => ({ outcome: "ok", repeated: true, repeat_undo }));
    stubFetch(jwksRoute(auth), sb.route);
    const token = await auth.token();
    const send = (repeat: object) => apiRequest(app, env, token, "/v1/planner/bookings", {
      method: "PUT", companyId: COMPANY_ID,
      body: {
        day: "2027-01-07", days: 1, repeat,
        save: [{ task_id: TASK_ID, assignee_id: MEMBER_ID, date: "2027-01-07", start: "09:00", end: "11:00" }],
      },
    });
    const saved = await send({ task_id: TASK_ID, unit: "week", every: 2 });
    await expect(saved.json()).resolves.toMatchObject({ repeated: true, undo: { later: false, repeat: repeat_undo } });
    expect(sb.find("POST", "/rest/v1/rpc/api_planner_save_with_repeat")[0].body)
      .toMatchObject({ p_repeat: { task_id: TASK_ID, unit: "week", every: 2 }, p_later: false });
    const unknown = await send({ task_id: MEMBER_ID, unit: "week" });
    expect(unknown.status).toBe(404);
  });

  it("shows where a day's visits would go, and refuses a day that has passed", async () => {
    const visit = "5e000000-0000-4000-8000-000000000001";
    // Somebody else may still pick an hour in the middle of where it goes.
    const sb = stubbed([{ task_id: "other", times: [{ starts_at: "2027-01-08T15:00:00Z", ends_at: "2027-01-08T17:00:00Z" }], assignee_ids: [MEMBER_ID], picked: null }]);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("POST", "/rest/v1/rpc/api_dispatch_read", () => {
      const plan = planWith(null);
      const next = { date: "2027-01-08", start: "2027-01-08T05:00:00Z", end: "2027-01-09T05:00:00Z", closed: false };
      return {
        ...plan, days: [...plan.days, next],
        blocks: [{ id: visit, task_id: TASK_ID, assignee_id: MEMBER_ID, starts_at: "2027-01-07T14:00:00Z", ends_at: "2027-01-07T16:00:00Z", locked: false }],
      };
    });
    stubFetch(jwksRoute(auth), sb.route);
    const token = await auth.token();
    const move = await apiRequest(app, env, token, "/v1/planner/move?from=2027-01-07", { companyId: COMPANY_ID });
    await expect(move.json()).resolves.toMatchObject({
      to: "2027-01-08", remove: [], save: [{ id: visit, assignee_id: MEMBER_ID, date: "2027-01-08", start: "09:00", end: "11:00" }],
      visits: [{ warning: { reason: "offered", customer: null } }],
    });
    // The two weeks on screen are read from their Monday.
    expect(sb.find("POST", "/rest/v1/rpc/api_dispatch_read").map(({ body }) => body)).toMatchObject([
      { p_day: "2027-01-04", p_days: 14 }, { p_day: "2027-01-07", p_days: 14 },
    ]);
    const stays = await Promise.all([visit, "nonsense"].map((kept) =>
      apiRequest(app, env, token, `/v1/planner/move?from=2027-01-07&keep=${TASK_ID},${kept}`, { companyId: COMPANY_ID })));
    await expect(stays[0].json()).resolves.toMatchObject({ visits: [], save: [], texts: [] });
    expect(stays[1].status).toBe(422);
    // With nobody else to go, somebody who can't come does it on their next day. Who usually goes is read from two weeks before.
    const shared = await apiRequest(app, env, token, `/v1/planner/move?from=2027-01-07&person=${MEMBER_ID}&share=true`, { companyId: COMPANY_ID });
    await expect(shared.json()).resolves.toMatchObject({ to: "2027-01-08", visits: [{ assignee_ids: [MEMBER_ID] }], remove: [] });
    expect(sb.find("POST", "/rest/v1/rpc/api_dispatch_read").at(-1)?.body).toMatchObject({ p_day: "2026-12-21", p_days: 14 });
    const whose = await apiRequest(app, env, token, "/v1/planner/move?from=2027-01-07&share=true", { companyId: COMPANY_ID });
    expect(whose.status).toBe(422);
    const past = await apiRequest(app, env, token, "/v1/planner/move?from=2027-01-04", { companyId: COMPANY_ID });
    expect(past.status).toBe(422);
  });

  it("shows where today's visits land when somebody runs late", async () => {
    vi.setSystemTime("2027-01-08T02:00:00Z");
    const sb = stubbed([{ task_id: "other", times: [{ starts_at: "2027-01-08T04:00:00Z", ends_at: "2027-01-08T05:00:00Z" }], assignee_ids: [MEMBER_ID], picked: null }]);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("POST", "/rest/v1/rpc/api_dispatch_read", () => ({
      ...planWith(null),
      blocks: [{ id: "b1", task_id: TASK_ID, assignee_id: MEMBER_ID, starts_at: "2027-01-08T02:30:00Z", ends_at: "2027-01-08T03:30:00Z" }],
    }));
    let texts: unknown[] = [];
    sb.on("GET", "/rest/v1/messages", () => texts);
    stubFetch(jwksRoute(auth), sb.route);
    const token = await auth.token();
    const ask = (query: string) => apiRequest(app, env, token, `/v1/planner/late?${query}`, { companyId: COMPANY_ID });
    // It is still the 7th in Toronto.
    await expect((await ask(`person=${MEMBER_ID}&by=60`)).json()).resolves.toMatchObject({
      to: "2027-01-07", visits: [{ start: "22:30", was: { start: "21:30", end: "22:30" }, warning: { reason: "offered" } }], save: [{ id: "b1", date: "2027-01-07", start: "22:30", end: "23:30" }],
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_dispatch_read")[0].body).toMatchObject({ p_day: "2027-01-07", p_days: 4 });
    // The customer was told 21:50, twenty minutes after the visit was to begin.
    texts = [{ direction: "outbound", body: "On my way - about 45 minutes.", created_at: "2027-01-08T02:05:00Z", sent_by_user_id: MEMBER_ID, status: "delivered" }];
    await expect((await ask(`person=${MEMBER_ID}&by=60`)).json()).resolves.toMatchObject({ visits: [{ start: "22:50", was: { start: "21:50" } }] });
    const refused = await Promise.all([ask(`person=${TASK_ID}&by=60`), ask(`person=${MEMBER_ID}&by=7`), ask("by=30")]);
    expect(refused.map(({ status }) => status)).toEqual([404, 422, 422]);
  });

  it("books what waits on paper, and refuses a day that has passed or somebody it doesn't know", async () => {
    const sb = stubbed();
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("POST", "/rest/v1/rpc/api_dispatch_read", () => planWith(null));
    stubFetch(jwksRoute(auth), sb.route);
    const token = await auth.token();
    const ask = (query: string) => apiRequest(app, env, token, `/v1/planner/fill?${query}`, { companyId: COMPANY_ID });

    const filled = await ask(`from=2027-01-07&people=${MEMBER_ID}`);
    await expect(filled.json()).resolves.toMatchObject({
      people: [MEMBER_ID], left: 0, visits: [{ task_id: TASK_ID, date: "2027-01-07", assignee_ids: [MEMBER_ID] }],
      save: [{ task_id: TASK_ID, assignee_id: MEMBER_ID, date: "2027-01-07" }],
    });
    const refused = await Promise.all([ask("from=2027-01-04"), ask(`from=2027-01-07&people=${TASK_ID}`)]);
    expect(refused.map(({ status }) => status)).toEqual([422, 404]);
  });

  it("says whose customer is picking a time, and books nothing for them", async () => {
    const times = [{ starts_at: "2027-01-07T14:00:00Z", ends_at: "2027-01-07T16:00:00Z" }, { starts_at: "2027-01-07T18:00:00Z", ends_at: "2027-01-07T20:00:00Z" }];
    const sb = stubbed([{ task_id: TASK_ID, times, assignee_ids: [MEMBER_ID], picked: null }]);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("POST", "/rest/v1/rpc/api_dispatch_read", () => planWith(null));
    stubFetch(jwksRoute(auth), sb.route);
    const token = await auth.token();
    const ask = async (path: string) => {
      const response = await apiRequest(app, env, token, path, { companyId: COMPANY_ID });
      return response.json();
    };
    await expect(ask("/v1/planner?day=2027-01-07&days=1")).resolves.toMatchObject({ tasks: [{ id: TASK_ID, offer: { picked_at: null } }] });
    await expect(ask("/v1/planner/fill?from=2027-01-07")).resolves.toMatchObject({ visits: [], save: [], left: 0 });
  });

  it("saves days off, says what is still booked, and tells whoever plans the work", async () => {
    vi.mocked(tellTimeOff).mockClear();
    const OFF_ID = "99999999-0000-4000-8000-000000000001";
    const sb = stubbed();
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("POST", "/rest/v1/rpc/api_time_off_add", () => ({ outcome: "ok", id: OFF_ID, visits: 1, first_visit: "2027-01-07" }));
    sb.on("POST", "/rest/v1/rpc/api_time_off_remove", () => ({ outcome: "ok", assignee_id: MEMBER_ID, from: "2027-01-07", to: "2027-01-08" }));
    sb.on("POST", "/rest/v1/rpc/api_dispatch_read", () => {
      const plan = planWith(null);
      return { ...plan, members: [{ id: MEMBER_ID, name: "Jo", time_off: [{ id: OFF_ID, from: "2027-01-07", to: "2027-01-08" }] }] };
    });
    stubFetch(jwksRoute(auth), sb.route);
    const token = await auth.token();
    const ask = { day: "2027-01-07", days: 1, assignee_id: MEMBER_ID, from: "2027-01-07", to: "2027-01-08" };
    const send = (body: object) => apiRequest(app, env, token, "/v1/planner/time-off", { method: "POST", companyId: COMPANY_ID, body });

    const saved = await send(ask);
    await expect(saved.json()).resolves.toMatchObject({
      id: OFF_ID, visits: 1, first_visit: "2027-01-07", week: { people: [{ time_off: [{ id: OFF_ID, from: "2027-01-07" }] }] },
    });
    expect(tellTimeOff).toHaveBeenCalledOnce();
    const backwards = await send({ ...ask, to: "2027-01-06" });
    expect(backwards.status).toBe(422);

    const undo = `/v1/planner/time-off/${OFF_ID}?day=2027-01-07&days=1&undo=true`;
    const removed = await apiRequest(app, env, token, undo, { method: "DELETE", companyId: COMPANY_ID });
    expect(removed.status).toBe(200);
    expect(tellTimeOff).toHaveBeenCalledOnce();
  });
});
