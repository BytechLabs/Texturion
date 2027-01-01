import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { firstToEmail, whoHears } from "./reach";

const env = completeEnv();
const COMPANY = "10000000-cccc-4000-8000-000000000001";
const [ANA, BEN, CAL, DEE] = ["a", "b", "c", "d"].map((letter) => `10000000-${letter.repeat(4)}-4000-8000-000000000002`);

afterEach(() => vi.unstubAllGlobals());

function world(options: {
  browsers?: string[]; phones?: string[]; pushOff?: string[]; emailOff?: string[]; off?: boolean; fails?: boolean;
} = {}) {
  const sb = supabaseStub(env);
  const rows = (ids: string[] = []) => ids.map((user_id) => ({ user_id }));
  sb.on("GET", "/rest/v1/notification_prefs", ({ url }) =>
    url.searchParams.has("push_enabled") ? rows(options.pushOff) : rows(options.emailOff));
  sb.on("GET", "/rest/v1/push_subscriptions", () =>
    options.fails ? Response.json({ message: "boom" }, { status: 500 }) : rows(options.browsers));
  sb.on("GET", "/rest/v1/device_push_tokens", () => rows(options.phones));
  sb.on("GET", "/rest/v1/companies", () => [{ timezone: "America/Vancouver" }]);
  sb.on("GET", "/rest/v1/member_time_off", () => options.off ? [{ id: "off-1" }] : []);
  stubFetch(sb.route);
  return sb;
}

const viewers = [ANA, BEN].map((user_id) => ({ user_id, role: "member" as const, numberLevel: "text" }));
const ask = (over: Partial<Parameters<typeof whoHears>[1]> = {}) =>
  whoHears(getDb(env), { companyId: COMPANY, assigneeId: BEN, viewers, emailToo: true, ...over });

describe(whoHears, () => {
  it("tells only the person it is assigned to when an alert or an email reaches them", async () => {
    world({ phones: [BEN] });
    await expect(ask({ emailToo: false })).resolves.toEqual([BEN]);
    world();
    await expect(ask()).resolves.toEqual([BEN]);
  });

  it.each([
    ["is off today", { phones: [BEN], off: true }, {}],
    ["turned alerts off", { phones: [BEN], pushOff: [BEN] }, { emailToo: false }],
    ["has no phone that hears alerts", {}, { emailToo: false }],
    ["has no phone and turned emails off", { emailOff: [BEN] }, {}],
    ["can't be looked up", { fails: true }, {}],
  ])("tells everybody when that person %s", async (_, options, over) => {
    world(options);
    await expect(ask(over)).resolves.toEqual([ANA, BEN]);
  });

  it("tells everybody when that person can't answer from this number, or isn't there", async () => {
    const sb = world({ phones: [BEN] });
    await expect(ask({ viewers: [viewers[0], { ...viewers[1], numberLevel: "note" }] })).resolves.toEqual([ANA, BEN]);
    await expect(ask({ assigneeId: CAL })).resolves.toEqual([ANA, BEN]);
    await expect(ask({ assigneeId: null })).resolves.toEqual([ANA, BEN]);
    expect(sb.calls).toHaveLength(0);
  });
});

describe(firstToEmail, () => {
  it("emails the ones no alert reaches first", async () => {
    world({ phones: [ANA], browsers: [BEN], pushOff: [BEN] });
    await expect(firstToEmail(getDb(env), COMPANY, [ANA, BEN, CAL, DEE])).resolves.toEqual([BEN, CAL, DEE]);
  });

  it("keeps the crew's order when that can't be looked up, and asks nothing for a small crew", async () => {
    const failing = world({ fails: true });
    await expect(firstToEmail(getDb(env), COMPANY, [ANA, BEN, CAL, DEE])).resolves.toEqual([ANA, BEN, CAL]);
    const before = failing.calls.length;
    await expect(firstToEmail(getDb(env), COMPANY, [CAL, DEE])).resolves.toEqual([CAL, DEE]);
    expect(failing.calls).toHaveLength(before);
  });
});
