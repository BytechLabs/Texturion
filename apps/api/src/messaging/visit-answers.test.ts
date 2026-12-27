import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { completeEnv, stubFetch } from "../test/support";
import { messageReceivedEvent, restMatch, rpcMatch, stubRoute } from "../test/messaging-support";
import type { Stub } from "../test/messaging-support";
import { resetFlagCache } from "../flags/evaluate";
import { handleInboundMessage } from "./inbound";

const env = completeEnv();
const COMPANY = "cccccccc-0000-4000-8000-00000000000c";
const MESSAGE = "99999999-0000-4000-8000-000000000099";
const CONVERSATION = "bbbbbbbb-0000-4000-8000-00000000000b";
const TASK = "66666666-0000-4000-8000-000000000066";
const STARTS = "2027-01-06T18:00:00Z";
const OWNER = "10000000-aaaa-4000-8000-000000000001";
const SAM = "10000000-aaaa-4000-8000-000000000002";
const answered = (outcome: string, more: Record<string, unknown> = {}) => ({
  outcome, offer_id: "88888888-0000-4000-8000-000000000088", task_id: TASK, title: "Water heater", starts_at: STARTS,
  offered_by: OWNER, told: false, clash: false, nobody: false, ...more,
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  resetFlagCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function harness(options: {
  answer?: Record<string, unknown>;
  fails?: boolean;
  isOff?: boolean;
  threaded?: Record<string, unknown>;
  assigned?: string;
} = {}) {
  let state = "pending";
  const rpc = (name: string, answer: () => unknown) => stubRoute(rpcMatch(env, name), answer);
  const pick = rpc("api_pick_visit_time", () => options.fails
    ? Response.json({ message: "database trouble" }, { status: 500 })
    : options.answer ?? { outcome: "not_asked" });
  const rating = rpc("api_record_job_rating", () => ({ outcome: "nothing_asked" }));
  const emails = stubRoute((url, request) => request.method === "POST" && url.href.startsWith("https://api.resend.com/emails"), () => ({ id: "email", data: [{ id: "email" }, { id: "email" }] }));
  const away = stubRoute(restMatch(env, "GET", "conversations", (url) =>
    url.searchParams.get("select")?.includes("phone_numbers(number_e164") ?? false), () => []);
  const told = stubRoute(restMatch(env, "PATCH", "visit_offers"), () => [{ id: "offer" }]);
  const stubs: Stub[] = [
    pick, rating, emails, away,
    stubRoute(restMatch(env, "GET", "phone_numbers"), () => [{
      id: "dddddddd-0000-4000-8000-00000000000d", company_id: COMPANY, status: "active",
      companies: { timezone: "America/Toronto", locale: "en", name: "Northline" },
    }]),
    rpc("thread_inbound_message", () => ({
      message_id: MESSAGE, conversation_id: CONVERSATION, created: true, opted_out: false, notify: true, crew_notify_state: state,
      crew_notify_verdict: { allow_email: true, allow_push: false, notify_reason: "new", emergency: false, media_count: 0 },
      ...options.threaded,
    })),
    rpc("api_mark_inbound_notify_attempted", () => {
      state = "attempted";
      return true;
    }),
    rpc("api_evaluate_flags", () => ({ "kill:visit-answers": !options.isOff })),
    rpc("qualify_referral", () => ({ outcome: "noop" })),
    stubRoute(restMatch(env, "GET", "conversations"), () => [{
      id: CONVERSATION, assigned_user_id: options.assigned ?? null, is_spam: false, contacts: { name: "Maria", phone_e164: "+16135551000" },
    }]),
    stubRoute(restMatch(env, "GET", "company_members"), () => [{ user_id: OWNER, role: "owner" }, { user_id: SAM, role: "owner" }]),
    stubRoute((url) => url.pathname.endsWith(`/auth/v1/admin/users/${OWNER}`), () => ({ id: OWNER, email: "owner@team.example" })),
    stubRoute((url) => url.pathname.endsWith(`/auth/v1/admin/users/${SAM}`), () => ({ id: SAM, email: "sam@team.example" })),
    told,
    stubRoute((url, request) => request.method === "GET" && url.pathname.startsWith("/rest/v1/"), () => []),
    stubRoute((url, request) => request.method !== "GET" && url.pathname.startsWith("/rest/v1/"), () => []),
  ];
  stubFetch(...stubs.map((stub) => stub.route));
  return {
    pick, rating, away, told,
    receive: (text: string, extra: Parameters<typeof messageReceivedEvent>[0] = {}) =>
      handleInboundMessage(env, messageReceivedEvent({ text, ...extra })),
    alerts: () => JSON.stringify(emails.calls.map((call) => call.body)),
  };
}

describe("a customer answers with a number", () => {
  it("books the time, tells the crew what it stands for and sends no away reply", async () => {
    const { pick, rating, away, receive, alerts } = harness({ answer: answered("booked") });
    await receive(" 2 ");
    expect(pick.calls[0].body).toMatchObject({
      p_company_id: COMPANY, p_conversation_id: CONVERSATION, p_message_id: MESSAGE, p_number: 2, p_book: true,
    });
    expect(alerts()).toContain("2: Wed, Jan 6, 1:00 PM. Booked.");
    expect([rating.calls, away.calls]).toEqual([[], []]);
  });

  it.each([
    ["somebody who goes isn't free", { clash: true }, "Booked, but somebody isn't free then."],
    ["nobody goes yet", { nobody: true }, "Booked, but nobody is going yet."],
  ])("says when %s", async (_, more, words) => {
    const { receive, alerts } = harness({ answer: answered("booked", more) });
    await receive("2");
    expect(alerts()).toContain(words);
  });

  it("alerts right after another alert too, once, and whoever offered the times", async () => {
    const quiet = { notify: false, crew_notify_state: "none", crew_notify_verdict: null };
    const first = harness({ answer: answered("look"), threaded: quiet, assigned: SAM });
    await first.receive("2");
    expect(first.alerts()).toContain("Not booked yet.");
    expect(first.alerts()).toContain("owner@team.example");
    expect(first.alerts()).toContain("sam@team.example");
    expect(first.told.calls).toHaveLength(1);
    const later = harness({ answer: answered("look", { told: true, again: true }), threaded: { ...quiet, created: false } });
    await later.receive("2");
    expect(later.alerts()).toBe("[]");
    expect(later.told.calls).toEqual([]);
    // Often enough: the 15 minutes count again.
    const often = harness({ answer: answered("already", { told: true }), threaded: quiet });
    await often.receive("2");
    expect(often.alerts()).toBe("[]");
    // It stopped before the crew heard.
    const replayed = harness({ answer: answered("booked", { again: true }), threaded: { ...quiet, created: false } });
    await replayed.receive("2");
    expect(replayed.alerts()).toContain("Booked.");
  });

  it.each([
    ["look", "2: Wed, Jan 6, 1:00 PM? Not booked yet."],
    ["already", "2: Wed, Jan 6, 1:00 PM? Another time is booked."],
    ["nothing", "2: Wed, Jan 6, 1:00 PM? Nothing is booked."],
  ])("leaves it to the crew: %s", async (outcome, words) => {
    const { rating, away, receive, alerts } = harness({ answer: answered(outcome) });
    await receive("2");
    expect(alerts()).toContain(words);
    expect(rating.calls).toEqual([]);
    // Nobody has answered them yet.
    expect(away.calls).toHaveLength(1);
  });

  it("never takes a number that isn't one of the times for a rating", async () => {
    const { rating, receive } = harness({ answer: { outcome: "not_offered" } });
    await receive("5");
    expect(rating.calls).toEqual([]);
  });

  it("is a rating when no times were offered", async () => {
    const { rating, receive } = harness();
    await receive("5");
    expect(rating.calls).toHaveLength(1);
  });

  it("alerts the crew and tries again when the database is in trouble", async () => {
    const { rating, receive, alerts } = harness({ fails: true });
    await expect(receive("2")).rejects.toThrow("database trouble");
    expect(alerts()).toContain("Maria");
    expect(rating.calls).toEqual([]);
  });

  it("reads it again when a delivery is replayed", async () => {
    const { pick, receive } = harness({ threaded: { created: false }, answer: answered("booked", { again: true, told: true }) });
    await receive("2");
    expect(pick.calls).toHaveLength(1);
  });

  it("books nothing by itself while that is switched off", async () => {
    const { pick, receive } = harness({ isOff: true, answer: answered("look") });
    await receive("2");
    expect(pick.calls[0].body).toMatchObject({ p_book: false });
  });

  it.each([
    ["words around it", "2 bathrooms", {}, {}],
    ["a photo with it", "2", { media: [{ url: "https://media.telnyx.com/a", content_type: "image/jpeg" }] }, {}],
    ["somebody who opted out", "2", {}, { opted_out: true }],
  ])("leaves %s to a person", async (_, text, extra, threaded) => {
    const { pick, receive } = harness({ threaded });
    await receive(text, extra).catch(() => {});
    expect(pick.calls).toEqual([]);
  });
});
