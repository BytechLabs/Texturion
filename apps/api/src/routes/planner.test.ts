import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { plannerRoutes } from "./planner";

vi.mock("../tasks/booking-alerts", () => ({ tellBooked: vi.fn(), upcomingBookings: vi.fn(() => Promise.resolve([])) }));
vi.mock("../tasks/follow-ups", () => ({ syncRemindersAfterWrite: vi.fn(() => Promise.resolve()) }));

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const TASK_ID = "77777777-0000-4000-8000-000000000001";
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

async function book(texts: string[], saved: object) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
  sb.on("POST", "/rest/v1/rpc/api_dispatch_read", () => planWith({ customer: "Ana", on: false }));
  sb.on("GET", "/rest/v1/task_assignees", () => []);
  sb.on("GET", "/rest/v1/conversations", () => [{ contact_phone_e164: "+14165550182", contacts: null }]);
  sb.on("POST", "/rest/v1/rpc/api_planner_save", () => ({ outcome: "ok", correction: null, ...saved }));
  stubFetch(jwksRoute(auth), sb.route);
  const response = await apiRequest(app, env, await auth.token(), "/v1/planner/bookings", {
    method: "PUT", companyId: COMPANY_ID,
    body: {
      day: "2027-01-07", days: 1, texts,
      save: [{ task_id: TASK_ID, assignee_id: MEMBER_ID, date: "2027-01-07", start: "09:00", end: "11:00" }],
    },
  });
  return { sent: sb.find("POST", "/rest/v1/rpc/api_planner_save")[0].body, answer: await response.json() };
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

  it("tells the customer when the form asks for it, and says when", async () => {
    const text = { recipient: "Ana", send_at: "2027-01-05T17:10:00+00:00" };
    const { sent, answer } = await book([TASK_ID], { text, stopped_texts: [] });
    expect(sent).toMatchObject({ p_texts: [{ task_id: TASK_ID, send_at: "2027-01-05T17:10:00.000Z" }] });
    expect(answer).toMatchObject({ text, undo: { texts: [], reminders: [{ task_id: TASK_ID, on: false }] } });
  });

  it("tells nobody otherwise, and Undo asks again for a text this stopped", async () => {
    const { sent, answer } = await book([], { text: null, stopped_texts: [TASK_ID] });
    expect(sent).toMatchObject({ p_texts: [] });
    expect(answer).toMatchObject({ text: null, undo: { texts: [TASK_ID] } });
  });
});
