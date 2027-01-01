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

function world({ texts = [], locale = null, optedOut = false }: {
  texts?: unknown[];
  locale?: string | null;
  optedOut?: boolean;
} = {}) {
  const sb = supabaseStub(env);
  sb.on("GET", "/rest/v1/companies", () => [{ locale: "en", timezone: "America/Los_Angeles" }]);
  sb.on("GET", "/rest/v1/conversations", () => [{ contact_phone_e164: "+16045550182", contacts: { locale } }]);
  sb.on("GET", "/rest/v1/messages", () => texts);
  sb.on("GET", "/rest/v1/opt_outs", () => (optedOut ? [{ id: "stop" }] : []));
  stubFetch(sb.route);
  return sb;
}

const ask = (over: Partial<Parameters<typeof loadOnMyWay>[2]> = {}) =>
  loadOnMyWay(env, getDb(env), {
    companyId: "company", userId: SAM, conversationId: "thread", canText: true, visits: [AT_NINE], now: NOW, ...over,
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
    await expect(ask()).resolves.toEqual({ coming, failed: false, choices: [], late: false, conversation_id: "thread" });
    await expect(ask({ userId: "dana", canText: false })).resolves.toMatchObject({ coming });
    // They have been there for a while, so nobody is on the road.
    await expect(ask({ now: new Date("2027-01-05T17:05:00Z") })).resolves.toBeNull();
  });

  it("says that the text never arrived, and offers it again", async () => {
    world({ texts: [text("On my way - about 20 minutes.", "2027-01-05T16:21:00Z", "failed")] });
    const answer = await ask();
    expect(answer?.failed).toBe(true);
    expect(answer?.choices).toHaveLength(4);
    // The office hears it too, and can call.
    await expect(ask({ userId: "dana" })).resolves.toEqual({ coming: null, failed: true, choices: [], late: false, conversation_id: "thread" });
  });
});
