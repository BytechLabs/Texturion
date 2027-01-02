import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { resetFlagCache } from "../flags/evaluate";
import { getSendGates } from "../telnyx/registration";
import { FakeRest } from "../telnyx/test-support";
import { completeEnv, requireString, stubFetch } from "../test/support";
import type { FetchRoute } from "../test/support";
import { frontDeskHears, runFrontDeskJob } from "./front-desk";

const COMPANY = "11111111-1111-4111-8111-111111111111";
const CONVERSATION = "33333333-3333-4333-8333-333333333333";
const RUN = "66666666-6666-4666-8666-666666666666";
const CUSTOMER = "+14165550199";
/** A Wednesday at nine in the evening in Toronto, and at noon. */
const NIGHT = new Date("2026-06-11T01:00:00.000Z");
const NOON = new Date("2026-06-10T16:00:00.000Z");
const WEEKDAY = { open: "08:00", close: "17:00" };
const HOURS = { mon: WEEKDAY, tue: WEEKDAY, wed: WEEKDAY, thu: WEEKDAY, fri: WEEKDAY };

const env = completeEnv();
const before = (now: Date, minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

interface Options {
  now?: Date;
  run?: Record<string, unknown>;
  company?: Record<string, unknown>;
  contact?: Record<string, unknown>;
  texts?: Record<string, unknown>[];
  claim?: Record<string, unknown>;
  isKilled?: boolean;
  carrierDown?: boolean;
}

function harness(options: Options = {}) {
  const now = options.now ?? NIGHT;
  vi.setSystemTime(now);
  const rest = new FakeRest(env);
  for (const table of ["companies", "conversations", "messages", "opt_outs", "feature_flag_overrides", "messaging_registrations",
    "company_members", "profiles", "conversation_events", "email_sends"]) rest.table(table);
  rest.insert("companies", {
    id: COMPANY, name: "Brightside Plumbing", country: "CA", locale: "en", plan: "starter", timezone: "America/Toronto", business_hours: HOURS,
    away_enabled: false, away_message: null, front_desk_enabled: true, ...options.company,
    front_desk_questions: options.company?.front_desk_questions ?? ["address", "photo", "name"].map((kind) => ({ kind, text: null })),
  });
  const contacts = { name: null, address: null, locale: null, ...options.contact };
  rest.insert("conversations", {
    id: CONVERSATION, company_id: COMPANY, contact_phone_e164: CUSTOMER, contacts,
    phone_numbers: { number_e164: "+14165550100", status: "active" },
  });
  const texts = options.texts ?? [{ direction: "inbound", body: "My shower valve is leaking", created_at: before(now, 2) }];
  for (const [index, text] of texts.entries()) {
    rest.insert("messages", {
      id: `99999999-0000-4000-8000-00000000000${index}`, company_id: COMPANY, conversation_id: CONVERSATION, automation: null,
      reaction_to_message_id: null, media_count: null, message_attachments: [], ...text,
    });
  }
  const calls: Record<string, Record<string, unknown>[]> = {};
  const rpc = (name: string, answer: (args: Record<string, unknown>) => unknown) =>
    rest.rpc(name, (args) => {
      (calls[name] ??= []).push(args);
      return answer(args);
    });
  rpc("api_evaluate_flags", () => ({ "kill:front-desk": !options.isKilled }));
  rpc("front_desk_hear", () => true);
  rpc("front_desk_wait", () => null);
  rpc("front_desk_end", () => null);
  rpc("front_desk_learn", () => true);
  rpc("api_claim_due_front_desk", () => [{
    id: RUN, company_id: COMPANY, conversation_id: CONVERSATION, phone_e164: CUSTOMER, heard_at: before(now, 2),
    position: 0, asked: 0, asked_kind: null, asked_at: null, ...options.run,
  }]);
  const write = (args: Record<string, unknown>) => rest.insert("messages", {
    id: "77777777-7777-4777-8777-777777777777", company_id: COMPANY, conversation_id: CONVERSATION, direction: "outbound",
    status: "queued", body: requireString(args.p_body), segments: 1,
  });
  rpc("claim_front_desk_text", (args) => options.claim ?? { message: write(args) });
  rpc("claim_auto_reply", (args) => ({ message: write(args) }));

  const sent: string[] = [];
  const telnyx: FetchRoute = async (url, request) => {
    if (url.origin !== "https://api.telnyx.com") return undefined;
    sent.push((await request.json<{ text: string }>()).text);
    return options.carrierDown
      ? Response.json({ errors: [{ code: "10015", title: "Bad request" }] }, { status: 400 })
      : Response.json({ data: { id: "telnyx-1", parts: 1 } });
  };
  stubFetch(telnyx, rest.route());
  return { rest, calls, sent, run: () => runFrontDeskJob(env, now) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  resetFlagCache();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const claims = (h: ReturnType<typeof harness>) => h.calls.claim_front_desk_text ?? [];
const ends = (h: ReturnType<typeof harness>) => (h.calls.front_desk_end ?? []).map((call) => call.p_because);

describe("the first question", () => {
  it("goes a minute after they stopped typing when it is closed", async () => {
    const h = harness();
    await expect(h.run()).resolves.toBe(1);
    expect(h.sent).toEqual(["What's the address?"]);
    expect(claims(h)[0]).toMatchObject({
      p_run_id: RUN, p_heard_at: before(NIGHT, 2), p_was_due: before(NIGHT, 1), p_position: 1, p_kind: "address", p_segments: 1,
    });
  });

  it("leaves a person ten minutes in opening hours", async () => {
    const early = harness({ now: NOON });
    await expect(early.run()).resolves.toBe(0);
    expect(early.sent).toEqual([]);
    expect(early.calls.front_desk_wait[0]).toMatchObject({ p_until: new Date(NOON.getTime() + 8 * 60_000).toISOString() });
    const later = harness({ now: NOON, run: { heard_at: before(NOON, 10) } });
    await expect(later.run()).resolves.toBe(1);
  });

  it("doesn't wait for somebody who answers the text after a missed call", async () => {
    const h = harness({
      now: NOON,
      texts: [
        { direction: "outbound", body: "Sorry we missed you", automation: "missed_call_text", created_at: before(NOON, 5) },
        { direction: "inbound", body: "Leaking shower", created_at: before(NOON, 2) },
      ],
    });
    await h.run();
    expect(h.sent).toEqual(["What's the address?"]);
  });

  it("is one text with the away reply", async () => {
    const h = harness({ company: { away_enabled: true, away_message: "We're back at 8. If it's urgent, reply URGENT." } });
    await h.run();
    expect(h.sent).toEqual(["We're back at 8. If it's urgent, reply URGENT.\n\nWhat's the address?"]);
    expect(h.calls.claim_auto_reply).toBeUndefined();
  });

  it("asks in the owner's words, or in the customer's language", async () => {
    const own = harness({ company: { front_desk_questions: [{ kind: "other", text: "Gas or electric?" }] } });
    await own.run();
    expect(own.sent).toEqual(["Gas or electric?"]);
    const french = harness({ contact: { locale: "fr-CA" } });
    await french.run();
    expect(french.sent).toEqual(["Quelle est votre adresse?"]);
  });

  it("skips what is known already", async () => {
    const said = harness({ texts: [{ direction: "inbound", body: "Leak at 12 Elm St", created_at: before(NIGHT, 2) }] });
    await said.run();
    expect(claims(said)[0]).toMatchObject({ p_kind: "photo", p_position: 2 });
    const shown = harness({
      contact: { address: "12 Elm St" }, texts: [{ direction: "inbound", body: "", media_count: 1, created_at: before(NIGHT, 2) }],
    });
    await shown.run();
    expect(claims(shown)[0]).toMatchObject({ p_kind: "name", p_position: 3 });
  });

  it("asks nothing when everything is known, and the away reply goes as before", async () => {
    const h = harness({
      company: { away_enabled: true, away_message: "We're back at 8." }, contact: { address: "12 Elm St", name: "Dana" },
      texts: [{ direction: "inbound", body: "", message_attachments: [{ id: "photo" }], created_at: before(NIGHT, 2) }],
    });
    await h.run();
    expect(h.sent).toEqual(["We're back at 8."]);
    expect(claims(h)).toEqual([]);
    expect(ends(h)).toEqual(["done"]);
  });
});

describe("the next ones", () => {
  const asked = { position: 1, asked: 1, asked_kind: "address", asked_at: before(NIGHT, 5) };
  const texts = (...answers: string[]) => [
    { direction: "inbound", body: "My shower valve is leaking", created_at: before(NIGHT, 8) },
    { direction: "outbound", body: "What's the address?", automation: "front_desk", created_at: before(NIGHT, 5) },
    ...answers.map((body) => ({ direction: "inbound", body, created_at: before(NIGHT, 2) })),
  ];

  it("saves a plain answer and goes on", async () => {
    const h = harness({ run: asked, texts: texts("It's 12 Elm St") });
    await h.run();
    expect(h.calls.front_desk_learn).toEqual([{ p_company_id: COMPANY, p_run_id: RUN, p_field: "address", p_value: "12 Elm St" }]);
    expect(h.sent).toEqual(["Could you send a photo of what needs doing?"]);
  });

  it.each([
    ["two texts", texts("12 Elm St", "ring twice")],
    ["something else", texts("I'll tell you tomorrow")],
  ])("saves nothing from %s, and still goes on", async (_, said) => {
    const h = harness({ run: asked, texts: said });
    await h.run();
    expect(h.calls.front_desk_learn).toBeUndefined();
    expect(h.sent).toHaveLength(1);
  });

  it("never changes what the contact says", async () => {
    const h = harness({ run: asked, texts: texts("12 Elm St"), contact: { address: "99 Oak Ave" } });
    await h.run();
    expect(h.calls.front_desk_learn).toBeUndefined();
  });

  it("thanks them after the last one, without the away reply", async () => {
    const h = harness({
      run: { position: 3, asked: 3, asked_kind: "name", asked_at: before(NIGHT, 5) }, texts: texts("Dana Lee"),
      company: { away_enabled: true, away_message: "We're back at 8." },
    });
    await h.run();
    expect(h.calls.front_desk_learn[0]).toMatchObject({ p_field: "name", p_value: "Dana Lee" });
    expect(h.sent).toEqual(["Thanks. Brightside Plumbing will get back to you."]);
    expect(claims(h)[0]).toMatchObject({ p_kind: null, p_position: 3 });
  });
});

describe("when it can't ask", () => {
  const away = { away_enabled: true, away_message: "We're back at 8." };

  it("sends the away reply instead once it is full or switched off", async () => {
    for (const options of [{ claim: { skipped: "full" } }, { isKilled: true }, { company: { front_desk_enabled: false } }]) {
      const h = harness({ ...options, company: { ...away, ...options.company } });
      await expect(h.run()).resolves.toBe(0);
      expect(h.sent).toEqual(["We're back at 8."]);
      resetFlagCache();
    }
  });

  it("says nothing when a person was first", async () => {
    const h = harness({ company: away, claim: { skipped: "person" } });
    await expect(h.run()).resolves.toBe(0);
    expect(h.sent).toEqual([]);
  });

  it("ends when the workspace can't text them", async () => {
    vi.mocked(getSendGates).mockResolvedValueOnce({
      subscriptionActive: false, paused: false, isLocked: false, aupEnforcement: "none", usApproved: true, caAllowed: true,
    });
    const h = harness();
    await expect(h.run()).resolves.toBe(0);
    expect(claims(h)).toEqual([]);
    expect(ends(h)).toEqual(["blocked"]);
  });

  it("ends when the carrier refuses, and doesn't try again", async () => {
    const h = harness({ carrierDown: true });
    await h.run();
    expect(h.sent).toHaveLength(1);
    expect(ends(h)).toEqual(["failed"]);
  });
});

describe("a text arrives", () => {
  const heard = {
    companyId: COMPANY, conversationId: CONVERSATION, messageId: "99999999-0000-4000-8000-000000000000", fromE164: CUSTOMER,
    body: "My shower valve is leaking", saidAt: before(NIGHT, 1), isForAPerson: false, mayAnswer: true,
  };
  async function hear(text: Partial<Parameters<typeof frontDeskHears>[2]>, options: Options = {}) {
    const h = harness(options);
    const isAsking = await frontDeskHears(env, getDb(env), { ...heard, ...text });
    return { isAsking, call: h.calls.front_desk_hear?.[0] };
  }

  it("may start with a new one", async () => {
    await expect(hear({})).resolves.toMatchObject({ isAsking: true, call: { p_leave: false, p_asks: false, p_may_start: true, p_phone: CUSTOMER } });
  });

  it.each([
    ["a short code", { fromE164: "72975" }], ["a toll-free number", { fromE164: "+18005550123" }], ["a number abroad", { fromE164: "+442079460000" }],
    ["one from an hour ago", { saidAt: before(NIGHT, 60) }], ["one without a time", { saidAt: null }], ["one nothing may answer", { mayAnswer: false }],
  ])("never starts with %s", async (_, text) => {
    expect((await hear(text)).call).toMatchObject({ p_may_start: false });
  });

  it.each([{ isForAPerson: true }, { body: "Basement flooding, URGENT" }, { body: "who is this" }, { body: "we need you ASAP", emergencyWords: ["ASAP"] }])(
    "leaves %o to a person", async (text) => {
      expect((await hear(text)).call).toMatchObject({ p_leave: true });
    });

  it("says when they ask something", async () => {
    expect((await hear({ body: "How much is it?" })).call).toMatchObject({ p_leave: false, p_asks: true });
  });

  it("does nothing while it is switched off for everybody", async () => {
    await expect(hear({}, { isKilled: true })).resolves.toEqual({ isAsking: false, call: undefined });
  });
});
