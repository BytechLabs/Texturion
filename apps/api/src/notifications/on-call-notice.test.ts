import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { deliverPush } from "./deliver";
import { notifyOnCallJob, tellOnCallChanged } from "./on-call-notice";

vi.mock(import("./deliver"), () => ({ deliverPush: vi.fn(async () => undefined) }));

const env = completeEnv();
const NOW = new Date("2027-01-05T20:00:00Z");
const started = (user_id: string, fields: object = {}) => ({
  id: `${user_id}-shift`, company_id: "company", user_id, ends_at: "2027-01-06T13:00:00Z", timezone: "America/Toronto", ...fields,
});
const tonight = { id: "night", user_id: "dana", starts_at: "2027-01-05T23:00:00Z", ends_at: "2027-01-06T13:00:00Z" };
const begun = { ...tonight, starts_at: "2027-01-05T19:00:00Z" };

function world(claimed: object[], after: object[] = []) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/claim_on_call_starts", () => claimed);
  sb.on("POST", "/rest/v1/rpc/api_on_call_rota", () => after);
  sb.on("GET", "/rest/v1/companies", () => [{ timezone: "America/Toronto" }]);
  stubFetch(sb.route);
  return sb;
}

const sent = () => vi.mocked(deliverPush).mock.calls.map(([_env, _db, push]) => ({ to: push.userIds, tag: push.collapseKey, en: push.web("en"), fr: push.web("fr-CA") }));
const changedFrom = (...before: (typeof tonight)[]) =>
  tellOnCallChanged(env, getDb(env), { companyId: "company", actorId: "sam", before });

describe("telling whoever is on call", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    vi.mocked(deliverPush).mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("says it is theirs now, and until when", async () => {
    const sb = world([started("dana")]);
    await notifyOnCallJob(env, NOW);
    expect(sb.calls[0].body).toEqual({ p_now: NOW.toISOString(), p_company_id: null });
    expect(sent()).toMatchObject([{
      to: ["dana"], tag: "on-call:dana-shift",
      en: { title: "You're on call now", body: "Until Wed, Jan 6, 8:00 AM", url: "https://app.loonext.com/settings/business-hours#on-call" },
      fr: { title: "Vous êtes maintenant de garde", body: "Jusqu'au mer. 6 janv., 8 h 00" },
    }]);
  });

  it("goes on when one notice fails, and says so", async () => {
    world([started("dana"), started("mia")]);
    vi.mocked(deliverPush).mockRejectedValueOnce(new Error("push is down"));
    await expect(notifyOnCallJob(env, NOW)).rejects.toThrow("1 notice(s) failed");
    expect(sent()).toHaveLength(2);
  });

  it("says from when, for a shift that is still to come", async () => {
    world([], [tonight]);
    await changedFrom();
    expect(sent()).toMatchObject([{
      to: ["dana"], tag: "on-call:night",
      en: { title: "You'll be on call", body: "Tue, Jan 5, 6:00 PM to Wed, Jan 6, 8:00 AM" },
      fr: { title: "Vous serez de garde", body: "Du mar. 5 janv., 18 h 00 au mer. 6 janv., 8 h 00" },
    }]);
  });

  it("says one thing about a shift that begins at once", async () => {
    world([started("dana", { id: "night" })], [begun]);
    await changedFrom();
    expect(sent()).toMatchObject([{ en: { title: "You're on call now" } }]);
  });

  it("tells the one taken off, and the one whose phone it is again", async () => {
    world([started("lee")], [{ ...begun, id: "week", user_id: "lee" }]);
    await changedFrom(begun, { ...tonight, id: "week", user_id: "lee" });
    expect(sent()).toMatchObject([
      { to: ["lee"], en: { title: "You're on call now" } },
      { to: ["dana"], en: { title: "You're no longer on call", body: "Your shift was ended early." } },
    ]);
  });

  it("doesn't say they are off when their own week goes on", async () => {
    world([started("dana", { id: "week" })], [{ ...begun, id: "week" }]);
    await changedFrom(begun);
    expect(sent()).toMatchObject([{ tag: "on-call:week", en: { title: "You're on call now" } }]);
  });

  it("says which hours went, for somebody who is on call now by another shift", async () => {
    // Their week goes from tomorrow morning on. Tonight stays theirs.
    world([], [begun]);
    await changedFrom(begun, { id: "week", user_id: "dana", starts_at: begun.ends_at, ends_at: "2027-01-08T13:00:00Z" });
    expect(sent()).toMatchObject([{
      tag: "on-call:week", en: { title: "Your on-call shift was removed", body: "Wed, Jan 6, 8:00 AM to Fri, Jan 8, 8:00 AM" },
    }]);
  });

  it("tells somebody whose whole night was given to another, and not when it was given to them again", async () => {
    world([], [{ ...tonight, id: "lees", user_id: "lee" }]);
    await changedFrom(tonight);
    expect(sent()).toMatchObject([
      { to: ["lee"], en: { title: "You'll be on call" } },
      { to: ["dana"], en: { title: "Your on-call shift was removed" } },
    ]);
    vi.mocked(deliverPush).mockClear();
    world([], [{ ...tonight, id: "weekend", ends_at: "2027-01-08T13:00:00Z" }]);
    await changedFrom(tonight);
    expect(sent()).toMatchObject([{ tag: "on-call:weekend", en: { title: "You'll be on call" } }]);
  });

  it("says nothing to whoever did it themselves, or about a shift that is over", async () => {
    world([started("sam")], [{ ...begun, user_id: "sam" }, { ...tonight, id: "later", user_id: "sam" }]);
    await changedFrom({ ...begun, id: "over", ends_at: "2027-01-05T19:30:00Z" }, { ...tonight, id: "own", user_id: "sam", starts_at: "2027-01-05T18:00:00Z" });
    expect(sent()).toEqual([]);
  });
});
