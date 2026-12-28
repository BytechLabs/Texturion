/**
 * The door for connected apps: who a token speaks for. Real supabase-js over a
 * stubbed fetch, and a list that holds the two sample apps, since the real list
 * registers nobody yet.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import { getDb } from "../db";
import { endpoint, makeHarness } from "../test/billing-support";
import type { StubEndpoint } from "../test/billing-support";
import { completeEnv, stubFetch } from "../test/support";
import { appAtTheDoor } from "./door";
import type { AppAudience } from "./door";
import { appTokenKeyring, mintAppToken } from "./token";
import type { AppTokenKind } from "./token";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  return {
    default: [
      structuredClone(sample.SAMPLE_PERSON_APP),
      structuredClone(sample.SAMPLE_BOT),
      {
        ...structuredClone(sample.SAMPLE_BOT),
        id: "sample_reader",
        name: "Sample Reader",
        client_id: "lnxapp_sample_reader",
        redirect_uris: ["https://reader.sample-automation.com/oauth/return"],
        largest_scopes: ["contacts:read", "contacts:write"],
        subscribes_webhooks: false,
        webhook_hosts: [],
      },
    ],
  };
});

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));

const settings = { APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(1) }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" };
const env = { ...completeEnv(), ...settings };
const keyring = appTokenKeyring(settings)!;

const CONNECTION = "c0000000-0000-4000-8000-00000000000c";
const COMPANY = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const PERSON = "11111111-0000-4000-8000-000000000011";
const MEMBER = "22222222-0000-4000-8000-000000000022";
const OWN_APP = "a0000000-0000-4000-8000-00000000000a";
const NUM_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const NUM_B = "bbbbbbbb-0000-4000-8000-00000000000b";

const HOLDER = /\/rest\/v1\/rpc\/app_token_holder/;
const AUTHORIZE = /\/rest\/v1\/rpc\/api_authorize_request/;

/** A person's app from the list, as `app_token_holder` answers it. */
const personRow = {
  connection_id: CONNECTION,
  company_id: COMPANY,
  registered_app: SAMPLE_PERSON_APP.id,
  company_app_id: null,
  person_id: PERSON,
  scopes: ["tasks:read", "conversations:read"],
  all_numbers: true,
  paused: false,
  switched_off: false,
  kind: "access",
  number_ids: null,
};
/** A bot from the list. */
const botRow = {
  ...personRow,
  registered_app: SAMPLE_BOT.id,
  person_id: null,
  scopes: ["messages:send", "contacts:read"],
  all_numbers: false,
  number_ids: [NUM_A],
};
/** A workspace's own app. */
const ownRow = { ...botRow, registered_app: null, company_app_id: OWN_APP, kind: "app" };
/** What a connection that is paused or switched off answers beside the word for it. */
const nothingBeside = { scopes: [], all_numbers: false, number_ids: [] };

const member = () => ({ member: { role: "member", member_id: MEMBER } });

afterEach(() => {
  vi.unstubAllGlobals();
});

async function ask(
  endpoints: StubEndpoint[],
  kind: AppTokenKind = "access",
  audience: AppAudience = "mcp",
  presented?: unknown,
) {
  const harness = makeHarness(endpoints);
  stubFetch(harness.route);
  const token = presented === undefined ? (await mintAppToken(keyring, kind)).token : presented;
  const answer = await appAtTheDoor(env, getDb(env), token, audience, { userAgent: "sample/1.0" });
  return { answer, harness };
}

describe("a token that never reaches the database", () => {
  it.each([
    ["nothing", null],
    ["no text", 5],
    ["an empty text", ""],
    ["one of today's keys", `lnx_${"a".repeat(43)}`],
    ["a token with one letter changed", "changed"],
  ])("is nobody's: %s", async (_name, presented) => {
    const token =
      presented === "changed"
        ? (await mintAppToken(keyring, "access")).token.replace(/.$/, (last) => (last === "a" ? "b" : "a"))
        : presented;
    const { answer, harness } = await ask([], "access", "mcp", token);
    expect(answer).toEqual({ answer: "nobody", why: "not_ours" });
    expect(harness.calls).toEqual([]);
  });

  it.each(["refresh", "code", "client_secret"] as const)("is a %s, which is never carried on a request", async (kind) => {
    const { answer, harness } = await ask([], kind);
    expect(answer).toEqual({ answer: "nobody", why: "not_for_requests" });
    expect(harness.calls).toEqual([]);
  });

  it("is anything at all while connected apps are not set up", async () => {
    const { token } = await mintAppToken(keyring, "access");
    const harness = makeHarness([]);
    stubFetch(harness.route);
    const off = { ...completeEnv(), APP_TOKEN_CHECK_KEYS: undefined, APP_TOKEN_CHECK_ACTIVE_KEY: undefined };
    await expect(appAtTheDoor(off, getDb(off), token, "mcp", { userAgent: null })).resolves.toEqual({
      answer: "nobody",
      why: "not_ours",
    });
    expect(harness.calls).toEqual([]);
  });

  it("is refused with a throw at a place that is not one of the two", async () => {
    stubFetch(makeHarness([]).route);
    await expect(
      appAtTheDoor(env, getDb(env), "x", "website" as AppAudience, { userAgent: null }),
    ).rejects.toThrow(/not a place/);
  });
});

describe("a token that is ours", () => {
  it("is looked up by its hash and the place it was presented at, and by nothing else", async () => {
    const minted = await mintAppToken(keyring, "access");
    const { harness } = await ask([endpoint("POST", HOLDER, () => [])], "access", "mcp", minted.token);
    const [call] = harness.callsTo("POST", HOLDER);
    expect(JSON.parse(String(call.body))).toEqual({ p_token_hash: minted.hash, p_audience: "mcp" });
    expect(harness.calls).toHaveLength(1);
  });

  it("with no row that stands is nobody's", async () => {
    const { answer } = await ask([endpoint("POST", HOLDER, () => [])]);
    expect(answer).toEqual({ answer: "nobody", why: "unknown" });
  });

  it("of a paused connection says paused and asks nothing more", async () => {
    const { answer, harness } = await ask([
      endpoint("POST", HOLDER, () => [{ ...personRow, ...nothingBeside, paused: true }]),
    ]);
    expect(answer).toEqual({ answer: "paused" });
    expect(harness.calls).toHaveLength(1);
  });

  it("of an app we switched off says off and asks nothing more", async () => {
    const { answer, harness } = await ask([
      endpoint("POST", HOLDER, () => [{ ...personRow, ...nothingBeside, switched_off: true }]),
    ]);
    expect(answer).toEqual({ answer: "off" });
    expect(harness.calls).toHaveLength(1);
  });

  it("says paused when a connection is both paused and switched off", async () => {
    const { answer } = await ask([
      endpoint("POST", HOLDER, () => [{ ...personRow, ...nothingBeside, paused: true, switched_off: true }]),
    ]);
    expect(answer).toEqual({ answer: "paused" });
  });

  it.each([
    ["paused", { paused: true }],
    ["switched off", { switched_off: true }],
  ])("of an app we took off the list is nobody's, and is not told it is %s", async (_name, change) => {
    const { answer } = await ask([
      endpoint("POST", HOLDER, () => [{ ...personRow, ...nothingBeside, ...change, registered_app: "sample_gone" }]),
    ]);
    expect(answer).toEqual({ answer: "nobody", why: "unlisted" });
  });

  it("throws when the database answers nothing at all", async () => {
    await expect(ask([endpoint("POST", HOLDER, () => null)])).rejects.toThrow(/did not answer rows/);
  });

  it("throws when the database fails, and never answers about the token", async () => {
    await expect(
      ask([endpoint("POST", HOLDER, () => Response.json({ message: "down" }, { status: 500 }))]),
    ).rejects.toThrow(/lookup failed/);
  });

  it("throws on two holders for one token", async () => {
    await expect(ask([endpoint("POST", HOLDER, () => [personRow, personRow])])).rejects.toThrow(/more than one/);
  });

  it.each([
    ["no connection", { connection_id: null }],
    ["a connection that is not an id", { connection_id: "1" }],
    ["no company", { company_id: undefined }],
    ["an app from the list and an own app at once", { company_app_id: OWN_APP }],
    ["neither kind of app", { registered_app: null }],
    ["an empty app id", { registered_app: "" }],
    ["a person that is not an id", { person_id: "somebody" }],
    ["permissions that are not a list", { scopes: "tasks:read" }],
    ["a permission that is not text", { scopes: ["tasks:read", 5] }],
    ["all numbers as text", { all_numbers: "true" }],
    ["no word on being paused", { paused: null }],
    ["no word on being switched off", { switched_off: undefined }],
    ["no kind of token", { kind: undefined }],
    ["a kind that is never carried on a request", { kind: "refresh" }],
    ["every number and a list of them", { number_ids: [NUM_A] }],
    ["every number and an empty list", { number_ids: [] }],
    ["some numbers and no list", { all_numbers: false, number_ids: null }],
    ["some numbers and no word of a list", { all_numbers: false, number_ids: undefined }],
    ["a list that is not one", { all_numbers: false, number_ids: NUM_A }],
    ["a number that is not an id", { all_numbers: false, number_ids: [NUM_A, "all"] }],
  ])("throws on a row with %s", async (_name, change) => {
    await expect(ask([endpoint("POST", HOLDER, () => [{ ...personRow, ...change }])])).rejects.toThrow(
      /does not understand/,
    );
  });
});

describe("a person's app", () => {
  const endpoints = (row: object = personRow, authorized: object | null = member()) => [
    endpoint("POST", HOLDER, () => [row]),
    endpoint("POST", AUTHORIZE, () => authorized),
  ];

  it("speaks for the person, with their membership as it stands now", async () => {
    const { answer, harness } = await ask(endpoints());
    expect(answer).toEqual({
      answer: "holder",
      holder: {
        connectionId: CONNECTION,
        companyId: COMPANY,
        registeredApp: SAMPLE_PERSON_APP.id,
        companyAppId: null,
        person: { userId: PERSON, role: "member", memberId: MEMBER },
        scopes: ["conversations:read", "tasks:read"],
        numbers: "all",
      },
    });
    const [call] = harness.callsTo("POST", AUTHORIZE);
    expect(JSON.parse(String(call.body))).toMatchObject({
      p_user_id: PERSON,
      p_company_id: COMPANY,
      p_session_id: null,
      p_client: "api",
    });
    expect(harness.calls).toHaveLength(2);
  });

  it("is frozen all the way down", async () => {
    const { answer } = await ask(endpoints());
    if (answer.answer !== "holder") throw new Error("no holder");
    expect(Object.isFrozen(answer)).toBe(true);
    expect(Object.isFrozen(answer.holder)).toBe(true);
    expect(Object.isFrozen(answer.holder.scopes)).toBe(true);
    expect(Object.isFrozen(answer.holder.person)).toBe(true);
  });

  it.each([
    ["no membership", { member: null }],
    ["nothing", null],
    ["a role that is not one", { member: { role: "superuser", member_id: MEMBER } }],
    ["no role", { member: { member_id: MEMBER } }],
    ["no member id", { member: { role: "member" } }],
    ["a member id that is not an id", { member: { role: "member", member_id: "x" } }],
  ])("is nobody's when the person's membership answers %s", async (_name, authorized) => {
    const { answer } = await ask(endpoints(personRow, authorized));
    expect(answer).toEqual({ answer: "nobody", why: "person_gone" });
  });

  it("throws when the membership cannot be read", async () => {
    await expect(
      ask([
        endpoint("POST", HOLDER, () => [personRow]),
        endpoint("POST", AUTHORIZE, () => Response.json({ message: "down" }, { status: 500 })),
      ]),
    ).rejects.toThrow(/authorization failed/);
  });

  it("holds no more than its entry on our list lets it, whatever its row holds", async () => {
    const { answer } = await ask(
      endpoints({ ...personRow, scopes: ["tasks:read", "contacts:read", "messages:send", "made:up", "drafts:write"] }),
    );
    if (answer.answer !== "holder") throw new Error("no holder");
    expect(answer.holder.scopes).toEqual(["tasks:read", "drafts:write"]);
  });

  it.each([
    ["without a person in its row", { person_id: null }],
    ["that is not on the list", { registered_app: "sample_assistant2" }],
    ["under a bot's entry", { registered_app: SAMPLE_BOT.id }],
  ])("is nobody's %s", async (_name, change) => {
    const { answer, harness } = await ask(endpoints({ ...personRow, ...change }));
    expect(answer).toEqual({ answer: "nobody", why: "unlisted" });
    expect(harness.callsTo("POST", AUTHORIZE)).toEqual([]);
  });

  it("is nobody's at the place its entry does not work at", async () => {
    const { answer } = await ask(endpoints(), "access", "public_api");
    expect(answer).toEqual({ answer: "nobody", why: "unlisted" });
  });

  it("is nobody's with the token of a workspace's own app", async () => {
    const { answer } = await ask(endpoints(), "app", "mcp");
    expect(answer).toEqual({ answer: "nobody", why: "unlisted" });
  });

  it("is nobody's when its row was kept as another kind of token than it carries", async () => {
    const { answer } = await ask(endpoints({ ...personRow, kind: "app" }));
    expect(answer).toEqual({ answer: "nobody", why: "unlisted" });
  });
});

describe("a token that is ours is counted", () => {
  const counter = (success: boolean) => ({ limit: vi.fn(async (_asked: { key: string }) => ({ success })) });
  const row = [endpoint("POST", HOLDER, () => [botRow])];

  async function askCounted(
    counters: Record<string, ReturnType<typeof counter>>,
    endpoints: StubEndpoint[] = row,
    audience: AppAudience = "public_api",
  ) {
    const harness = makeHarness(endpoints);
    stubFetch(harness.route);
    const minted = await mintAppToken(keyring, "access");
    const counted = { ...env, ...counters };
    const answer = await appAtTheDoor(counted, getDb(counted), minted.token, audience, { userAgent: null });
    return { answer, harness, minted };
  }

  it("before it is looked up, by its hash, and is not looked up when that is too many", async () => {
    const before = counter(false);
    const { answer, harness, minted } = await askCounted({ APP_COUNT_300_PER_MINUTE: before });
    expect(answer).toEqual({ answer: "too_many", limit: "token_requests_before_lookup", retryAfterSeconds: 60 });
    expect(before.limit.mock.calls).toEqual([[{ key: `token_requests_before_lookup:${minted.hash}` }]]);
    expect(harness.calls).toEqual([]);
    expect(Object.isFrozen(answer)).toBe(true);
  });

  it("then for its connection and for its workspace, in that order", async () => {
    const order: string[] = [];
    const noting = () => ({
      limit: vi.fn(async ({ key }: { key: string }) => {
        order.push(key.split(":")[0]);
        return { success: true };
      }),
    });
    const sixty = noting();
    const threeHundred = noting();
    const { answer } = await askCounted({ APP_COUNT_60_PER_MINUTE: sixty, APP_COUNT_300_PER_MINUTE: threeHundred });
    expect(answer.answer).toBe("holder");
    expect(order).toEqual(["token_requests_before_lookup", "connection_requests", "company_requests"]);
    expect(sixty.limit.mock.calls).toEqual([[{ key: `connection_requests:${CONNECTION}` }]]);
    expect(threeHundred.limit.mock.calls[1]).toEqual([{ key: `company_requests:${COMPANY}` }]);
  });

  it("and a connection that asks too often is stopped before it uses the workspace's count", async () => {
    const threeHundred = counter(true);
    const { answer } = await askCounted({ APP_COUNT_60_PER_MINUTE: counter(false), APP_COUNT_300_PER_MINUTE: threeHundred });
    expect(answer).toEqual({ answer: "too_many", limit: "connection_requests", retryAfterSeconds: 60 });
    expect(threeHundred.limit).toHaveBeenCalledOnce();
  });

  it("and a person's app that asks too often is stopped before its person's membership is read", async () => {
    const { answer, harness } = await askCounted({ APP_COUNT_60_PER_MINUTE: counter(false) }, [
      endpoint("POST", HOLDER, () => [personRow]),
      endpoint("POST", AUTHORIZE, () => member()),
    ], "mcp");
    expect(answer).toEqual({ answer: "too_many", limit: "connection_requests", retryAfterSeconds: 60 });
    expect(harness.callsTo("POST", AUTHORIZE)).toEqual([]);
  });

  it("and a person's app whose person left does not use the workspace's count", async () => {
    const threeHundred = counter(true);
    const { answer } = await askCounted({ APP_COUNT_300_PER_MINUTE: threeHundred }, [
      endpoint("POST", HOLDER, () => [personRow]),
      endpoint("POST", AUTHORIZE, () => ({ member: null })),
    ], "mcp");
    expect(answer).toEqual({ answer: "nobody", why: "person_gone" });
    expect(threeHundred.limit).toHaveBeenCalledOnce();
  });

  it("and a workspace whose apps and keys ask too often is stopped", async () => {
    const threeHundred = {
      limit: vi.fn(async ({ key }: { key: string }) => ({ success: !key.startsWith("company_requests:") })),
    };
    const { answer } = await askCounted({ APP_COUNT_60_PER_MINUTE: counter(true), APP_COUNT_300_PER_MINUTE: threeHundred });
    expect(answer).toEqual({ answer: "too_many", limit: "company_requests", retryAfterSeconds: 60 });
  });

  it.each([
    ["nobody's", []],
    ["paused", [{ ...botRow, ...nothingBeside, paused: true }]],
    ["switched off", [{ ...botRow, ...nothingBeside, switched_off: true }]],
    ["of an app off the list", [{ ...botRow, registered_app: "sample_gone" }]],
  ])("but a token that is %s is counted only before the lookup", async (_name, rows) => {
    const sixty = counter(true);
    const threeHundred = counter(true);
    const { answer } = await askCounted(
      { APP_COUNT_60_PER_MINUTE: sixty, APP_COUNT_300_PER_MINUTE: threeHundred },
      [endpoint("POST", HOLDER, () => rows)],
    );
    expect(answer.answer).not.toBe("holder");
    expect(sixty.limit).not.toHaveBeenCalled();
    expect(threeHundred.limit).toHaveBeenCalledOnce();
  });

  it("and is not answered in production without the counters", async () => {
    stubFetch(makeHarness(row).route);
    const production = { ...env, DEPLOY_ENV: "production" as const, POSTHOG_API_KEY: "phc_production_test_key" };
    const { token } = await mintAppToken(keyring, "access");
    await expect(appAtTheDoor(production, getDb(production), token, "public_api", { userAgent: null })).rejects.toThrow(
      /APP_COUNT_300_PER_MINUTE is not bound/,
    );
  });

  it("while a token that is not ours is not counted at all", async () => {
    const threeHundred = counter(true);
    stubFetch(makeHarness([]).route);
    const counted = { ...env, APP_COUNT_300_PER_MINUTE: threeHundred };
    await appAtTheDoor(counted, getDb(counted), `lnx_app_1_${"a".repeat(60)}`, "public_api", { userAgent: null });
    await appAtTheDoor(counted, getDb(counted), (await mintAppToken(keyring, "refresh")).token, "public_api", {
      userAgent: null,
    });
    expect(threeHundred.limit).not.toHaveBeenCalled();
  });
});

describe("a bot", () => {
  const endpoints = (row: object = botRow) => [endpoint("POST", HOLDER, () => [row])];

  it("from our list speaks for the app and for no person, on its own numbers", async () => {
    const { answer, harness } = await ask(endpoints(), "access", "public_api");
    expect(answer).toEqual({
      answer: "holder",
      holder: {
        connectionId: CONNECTION,
        companyId: COMPANY,
        registeredApp: SAMPLE_BOT.id,
        companyAppId: null,
        person: null,
        scopes: ["contacts:read", "messages:send"],
        numbers: [NUM_A],
      },
    });
    // One read says all of it: no second question about its numbers or anybody's membership.
    expect(harness.calls).toHaveLength(1);
  });

  it("with no number allowed has none, which is not all of them", async () => {
    const { answer } = await ask(endpoints({ ...botRow, number_ids: [] }), "access", "public_api");
    if (answer.answer !== "holder") throw new Error("no holder");
    expect(answer.holder.numbers).toEqual([]);
    expect(Object.isFrozen(answer.holder.numbers)).toBe(true);
  });

  it("is looked up at the public API as a token for the public API", async () => {
    const { harness } = await ask(endpoints(), "access", "public_api");
    const [call] = harness.callsTo("POST", HOLDER);
    expect(JSON.parse(String(call.body))).toMatchObject({ p_audience: "public_api" });
  });

  it("manages webhooks only where its entry says so", async () => {
    const { answer } = await ask(
      endpoints({ ...botRow, scopes: ["webhooks:manage", "contacts:write", "tasks:read"] }),
      "access",
      "public_api",
    );
    if (answer.answer !== "holder") throw new Error("no holder");
    expect(answer.holder.scopes).toEqual(["contacts:write", "webhooks:manage"]);
  });

  // The list itself refuses an entry that could manage webhooks without subscribing,
  // so the largest set is what a sound list takes it away with.
  it("never manages webhooks under an entry that does not say so, whatever its row holds", async () => {
    const { answer } = await ask(
      endpoints({ ...botRow, registered_app: "sample_reader", scopes: ["webhooks:manage", "contacts:write"] }),
      "access",
      "public_api",
    );
    if (answer.answer !== "holder") throw new Error("no holder");
    expect(answer.holder.scopes).toEqual(["contacts:write"]);
  });

  it.each([
    ["with a person in its row", { person_id: PERSON }],
    ["under a person's entry", { registered_app: SAMPLE_PERSON_APP.id }],
  ])("from our list is nobody's %s", async (_name, change) => {
    const { answer } = await ask(endpoints({ ...botRow, ...change }), "access", "public_api");
    expect(answer).toEqual({ answer: "nobody", why: "unlisted" });
  });

  it("of the workspace's own speaks for that app, and never manages webhooks or writes drafts", async () => {
    const { answer } = await ask(
      endpoints({ ...ownRow, scopes: ["messages:send", "webhooks:manage", "drafts:write", "contacts:read", "made:up"] }),
      "app",
      "public_api",
    );
    expect(answer).toEqual({
      answer: "holder",
      holder: {
        connectionId: CONNECTION,
        companyId: COMPANY,
        registeredApp: null,
        companyAppId: OWN_APP,
        person: null,
        scopes: ["contacts:read", "messages:send"],
        numbers: [NUM_A],
      },
    });
  });

  it("of the workspace's own with every number says all", async () => {
    const { answer } = await ask(endpoints({ ...ownRow, all_numbers: true, number_ids: null }), "app", "public_api");
    if (answer.answer !== "holder") throw new Error("no holder");
    expect(answer.holder.numbers).toBe("all");
  });

  it.each([
    ["with an access token", "access", "public_api", {}],
    ["with an access token its row agrees with", "access", "public_api", { kind: "access" }],
    ["at the other place", "app", "mcp", {}],
    ["with a person in its row", "app", "public_api", { person_id: PERSON }],
  ] as const)("of the workspace's own is nobody's %s", async (_name, kind, audience, change) => {
    const { answer } = await ask(endpoints({ ...ownRow, ...change }), kind, audience);
    expect(answer).toEqual({ answer: "nobody", why: "unlisted" });
  });

  it.each([
    ["", {}],
    [" its row agrees with", { kind: "app" }],
  ])("from our list is nobody's with the token of a workspace's own app%s", async (_name, change) => {
    const { answer } = await ask(endpoints({ ...botRow, ...change }), "app", "public_api");
    expect(answer).toEqual({ answer: "nobody", why: "unlisted" });
  });

  it("counts a number once", async () => {
    const { answer } = await ask(
      endpoints({ ...botRow, number_ids: [NUM_A, NUM_B, NUM_A] }),
      "access",
      "public_api",
    );
    if (answer.answer !== "holder") throw new Error("no holder");
    expect(answer.holder.numbers).toEqual([NUM_A, NUM_B]);
  });
});
