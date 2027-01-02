import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { getSendGates } from "../telnyx/registration";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { loadOnMyWay } from "./on-my-way";

const env = completeEnv();
const SAM = "sam";
const NOW = new Date("2027-01-05T16:30:00Z");
/** 9 AM in Los Angeles, half an hour from now. */
const AT_NINE = { id: "nine", starts_at: "2027-01-05T17:00:00Z", assignee_ids: [SAM] };

function world({ texts = [], moved = false, sending = false, locale = null, optedOut = false }: {
  texts?: unknown[];
  /** The visit got a later time after those texts. */
  moved?: boolean;
  /** Somebody pressed Send on the text about it a moment ago. */
  sending?: boolean;
  locale?: string | null;
  optedOut?: boolean;
} = {}) {
  const sb = supabaseStub(env);
  sb.on("GET", "/rest/v1/companies", () => [{ locale: "en", timezone: "America/Los_Angeles" }]);
  sb.on("GET", "/rest/v1/conversations", () => [{ contact_phone_e164: "+16045550182", contacts: { locale } }]);
  sb.on("GET", "/rest/v1/messages", () => texts);
  sb.on("GET", "/rest/v1/task_schedule_blocks", () => (moved ? [{ id: "nine" }] : []));
  sb.on("GET", "/rest/v1/scheduled_messages", () => (sending ? [{ id: "going" }] : []));
  sb.on("GET", "/rest/v1/opt_outs", () => (optedOut ? [{ id: "stop" }] : []));
  stubFetch(sb.route);
  return sb;
}

const ask = (over: Partial<Parameters<typeof loadOnMyWay>[2]> = {}) =>
  loadOnMyWay(env, getDb(env), {
    companyId: "company", userId: SAM, task: { id: "task", conversation_id: "thread" }, conversationId: "thread", canText: true, visits: [AT_NINE], now: NOW, ...over,
  });

const text = (body: string, created_at: string, status = "delivered") =>
  ({ direction: "outbound", body, created_at, sent_by_user_id: SAM, status });

describe("\"On my way\" from the task", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gives whoever goes there today the words, in the customer's language", async () => {
    world({ locale: "fr-CA" });
    const answer = await ask();
    expect(answer?.choices.map(({ minutes }) => minutes)).toEqual([10, 20, 30, 45]);
    expect(answer?.choices[1]?.text).toBe("En route - environ 20 minutes.");
    expect(answer).toMatchObject({ coming: null, failed: false, late: true, conversation_id: "thread" });
  });

  it("offers it on a visit nobody is chosen for, and not on somebody else's", async () => {
    world();
    const nobody = await ask({ visits: [{ ...AT_NINE, assignee_ids: [] }] });
    expect(nobody?.choices).toHaveLength(4);
    // It isn't theirs to be late for.
    expect(nobody?.late).toBe(false);
    await expect(ask({ visits: [{ ...AT_NINE, assignee_ids: ["dana"] }] })).resolves.toBeNull();
  });

  it("offers it on the day itself, on the clock of the business, until the work has begun", async () => {
    world();
    // It is still Monday evening in Los Angeles, though Tuesday in London.
    await expect(ask({ now: new Date("2027-01-05T06:00:00Z") })).resolves.toBeNull();
    expect((await ask({ now: new Date("2027-01-05T17:29:00Z") }))?.choices).toHaveLength(4);
    await expect(ask({ now: new Date("2027-01-05T17:30:00Z") })).resolves.toBeNull();
  });

  it("reads nothing when nobody goes there about now", async () => {
    const sb = world();
    await expect(ask({ visits: [{ ...AT_NINE, starts_at: "2027-01-08T17:00:00Z" }] })).resolves.toBeNull();
    await expect(ask({ conversationId: null })).resolves.toBeNull();
    expect(sb.find("GET", "/rest/v1/messages")).toHaveLength(0);
  });

  it("offers nothing that would be refused", async () => {
    world({ optedOut: true });
    await expect(ask()).resolves.toBeNull();
    world();
    await expect(ask({ canText: false })).resolves.toBeNull();
    vi.mocked(getSendGates).mockResolvedValueOnce({
      aupEnforcement: "none", paused: false, isLocked: false, subscriptionActive: false, usApproved: true, caAllowed: true,
    });
    await expect(ask()).resolves.toBeNull();
  });

  it("says who is coming to everybody who can read it, and stops offering it", async () => {
    world({ texts: [text("On my way - about 20 minutes.", "2027-01-05T16:21:00Z")] });
    const coming = { by: SAM, there_at: "2027-01-05T16:40:00Z" };
    // Stuck on the road they can still push it back, and only they.
    await expect(ask()).resolves.toEqual({ coming, expected: null, failed: false, sending: false, tell: false, choices: [], late: true, conversation_id: "thread" });
    await expect(ask({ userId: "dana" })).resolves.toMatchObject({ coming, late: false });
    await expect(ask({ canText: false })).resolves.toMatchObject({ coming, late: false });
    // They have been there for a while, so nobody is on the road.
    await expect(ask({ now: new Date("2027-01-05T17:05:00Z") })).resolves.toBeNull();
  });

  it("lets somebody who left late still run late, though the visit should have begun", async () => {
    // Nine o'clock has passed by three quarters of an hour, and they said that they'd be there at ten to ten.
    const now = new Date("2027-01-05T17:45:00Z");
    const way = text("On my way - about 20 minutes.", "2027-01-05T17:31:00Z");
    world({ texts: [way] });
    await expect(ask({ now })).resolves.toMatchObject({ coming: { there_at: "2027-01-05T17:50:00Z" }, late: true });
    await expect(ask({ now, userId: "dana" })).resolves.toMatchObject({ late: false });
    await expect(ask({ now: new Date("2027-01-05T18:10:00Z") })).resolves.toBeNull();
  });

  it("forgets when they said they'd be there once the customer was told that it gets later", async () => {
    world({ texts: [
      text("Hale HVAC is running late, sorry. Your appointment is now at about 9:30 AM. Reply here if you need a different time.", "2027-01-05T16:35:00Z"),
      text("On my way - about 20 minutes.", "2027-01-05T16:21:00Z"),
    ] });
    await expect(ask()).resolves.toMatchObject({ coming: null, late: true, choices: [{ minutes: 10 }, { minutes: 20 }, { minutes: 30 }, { minutes: 45 }] });
  });

  it("says that they still expect somebody once the visit got a later time, until somebody writes to them", async () => {
    const way = text("On my way - about 20 minutes.", "2027-01-05T16:21:00Z");
    const expected = { by: SAM, there_at: "2027-01-05T16:40:00Z" };
    const sb = world({ moved: true, texts: [way] });
    const answer = await ask();
    expect(answer).toMatchObject({ coming: null, expected, failed: false, sending: false, tell: true, late: true });
    expect(answer?.choices).toHaveLength(4);
    const [read] = sb.find("GET", "/rest/v1/task_schedule_blocks");
    expect(read.url.searchParams.get("booked_at")).toBe("gt.2027-01-05T16:21:00Z");
    // "About 8:40" still holds for ten minutes more.
    expect(read.url.searchParams.get("starts_at")).toBe("gt.2027-01-05T16:50:00.000Z");
    // The office reads it too, and can tell them.
    await expect(ask({ userId: "dana" })).resolves.toMatchObject({ expected, tell: true, choices: [], late: false });
    await expect(ask({ canText: false })).resolves.toMatchObject({ expected, tell: false, choices: [] });
    // With no conversation of its own no text can name its time, and once that time has come none helps.
    await expect(ask({ task: { id: "task", conversation_id: null } })).resolves.toMatchObject({ expected, tell: false });
    await expect(ask({ now: new Date("2027-01-05T17:05:00Z") })).resolves.toMatchObject({ expected, tell: false });

    world({ moved: true, texts: [text("It will be 9:45, sorry.", "2027-01-05T16:25:00Z"), way] });
    await expect(ask()).resolves.toMatchObject({ coming: null, expected: null, late: true });
    world({ moved: true, sending: true, texts: [way] });
    await expect(ask()).resolves.toMatchObject({ coming: null, expected, sending: true, tell: false, late: true });
    // One that never arrived told them nothing.
    world({ moved: true, texts: [text("It will be 9:45, sorry.", "2027-01-05T16:25:00Z", "failed"), way] });
    await expect(ask()).resolves.toMatchObject({ expected });
  });

  it("says that the text never arrived, and offers it again", async () => {
    world({ texts: [text("On my way - about 20 minutes.", "2027-01-05T16:21:00Z", "failed")] });
    const answer = await ask();
    expect(answer?.failed).toBe(true);
    expect(answer?.choices).toHaveLength(4);
    // The office hears it too, and can call.
    await expect(ask({ userId: "dana" })).resolves.toEqual({ coming: null, expected: null, failed: true, sending: false, tell: false, choices: [], late: false, conversation_id: "thread" });
  });
});
