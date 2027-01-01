/**
 * The gates and the number rule of a route that answers a key and a bot. The
 * door is left out here: a stand-in puts on the request what the door or the
 * key's middleware would have, so each gate is tried against every caller,
 * also the ones the real door never lets this far.
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { requireScope } from "../auth/api-key";
import type { AppEnv, AppVariables } from "../context";
import { getDb } from "../db";
import { endpoint, makeHarness } from "../test/billing-support";
import { completeEnv, stubFetch } from "../test/support";
import type { AppAtTheDoor } from "./door";
import { actorOf, botTakes, numberReach, requireKeyOrBot } from "./public-api";
import { requireBot } from "./request";

const env = completeEnv();
const COMPANY = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const PERSON = "11111111-0000-4000-8000-000000000011";
const MEMBER = "22222222-0000-4000-8000-000000000022";
const NUM_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const LEVELS = /\/rest\/v1\/rpc\/member_number_levels/;

const bot: AppAtTheDoor = {
  connectionId: "c0000000-0000-4000-8000-00000000000c",
  companyId: COMPANY,
  registeredApp: null,
  companyAppId: "0a000000-0000-4000-8000-0000000000a0",
  person: null,
  scopes: ["tasks:read"],
  numbers: [NUM_A],
};
const personsApp: AppAtTheDoor = {
  ...bot,
  companyAppId: null,
  registeredApp: "sample_assistant",
  person: { userId: PERSON, role: "owner", memberId: MEMBER },
};

type Caller = Partial<AppVariables>;
const asBot = (app: AppAtTheDoor): Caller => ({ companyId: COMPANY, ["connectedApp" as const]: app });
const asKey = (scopes: string[], role: AppVariables["role"]): Caller => ({
  companyId: COMPANY,
  userId: PERSON,
  role,
  memberId: MEMBER,
  apiKeyId: "cccccccc-1111-4222-8333-444444444444",
  apiKeyScopes: scopes,
});

/** One route behind the gate, asked by whoever `caller` says. */
function ask(caller: Caller, gate = requireKeyOrBot("tasks:read", "conversations.read")) {
  const app = new Hono<AppEnv>()
    .use(async (c, next) => {
      for (const [name, value] of Object.entries(caller)) c.set(name as keyof AppVariables, value as never);
      await next();
    })
    .get("/thing", gate, async (c) => c.json(await numberReach(c, getDb(env))));
  return app.request("http://localhost/thing", {}, env);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe(requireKeyOrBot, () => {
  it("lets a bot on that holds the permission, whatever a role would say", async () => {
    stubFetch(makeHarness([]).route);
    const response = await ask(asBot(bot));
    expect(response.status).toBe(200);
  });

  it("refuses a bot without the permission", async () => {
    const response = await ask(asBot({ ...bot, scopes: ["contacts:read", "tasks:write"] }));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { message: "This connection does not have the `tasks:read` permission." },
    });
  });

  it("refuses an app that acts for a person, though it holds the permission and its person may", async () => {
    const response = await ask({ ...asBot(personsApp), userId: PERSON, role: "owner", memberId: MEMBER });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { message: "A connected app cannot use this part of the API." },
    });
  });

  it("refuses an app that also carries a key's permissions: an app is never read as a key", async () => {
    const response = await ask({ ...asKey(["tasks:read"], "owner"), ...asBot({ ...bot, scopes: [] }) });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { message: "This connection does not have the `tasks:read` permission." },
    });
  });

  it("holds a key to both of its gates, as before", async () => {
    stubFetch(makeHarness([endpoint("POST", LEVELS, () => [])]).route);
    expect((await ask(asKey(["tasks:read"], "owner"))).status).toBe(200);
    const noScope = await ask(asKey(["contacts:read"], "owner"));
    expect(noScope.status).toBe(403);
    await expect(noScope.json()).resolves.toMatchObject({
      error: { message: "This API key does not have the `tasks:read` scope." },
    });
    // A bookkeeper may not read conversations, whatever the key was given.
    const noRole = await ask(asKey(["tasks:read"], "bookkeeper"));
    expect(noRole.status).toBe(403);
    await expect(noRole.json()).resolves.toMatchObject({ error: { message: "Insufficient role for this action." } });
  });

  it("refuses a request that is nobody's", async () => {
    expect((await ask({})).status).toBe(403);
  });
});

describe(requireBot, () => {
  it.each([
    ["nobody", {}],
    ["a key", asKey(["tasks:read"], "owner")],
    ["a person's app", asBot(personsApp)],
  ])("refuses %s", async (_name, caller) => {
    const response = await ask(caller, requireBot());
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { message: "A connected app cannot use this part of the API." },
    });
  });

  it("lets a bot on, whatever it holds", async () => {
    stubFetch(makeHarness([]).route);
    expect((await ask(asBot({ ...bot, scopes: [] }), requireBot())).status).toBe(200);
  });
});

describe(requireScope, () => {
  it.each([
    ["a bot", asBot({ ...bot, scopes: ["tasks:read"] })],
    ["a person's app", asBot(personsApp)],
    ["an app that also carries a key's permissions", { ...asKey(["tasks:read"], "owner"), ...asBot(bot) }],
  ])("refuses %s on a route written for keys", async (_name, caller) => {
    const response = await ask(caller, requireScope("tasks:read"));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "forbidden", message: "A connected app cannot use this part of the API." },
    });
  });
});

describe(numberReach, () => {
  it("is a bot's own list, and asks the database nothing", async () => {
    const harness = makeHarness([]);
    stubFetch(harness.route);
    await expect((await ask(asBot(bot))).json()).resolves.toEqual({ only: [NUM_A], hidden: [] });
    await expect((await ask(asBot({ ...bot, numbers: [] }))).json()).resolves.toEqual({ only: [], hidden: [] });
    await expect((await ask(asBot({ ...bot, numbers: "all" }))).json()).resolves.toEqual({ only: null, hidden: [] });
    expect(harness.calls).toEqual([]);
  });

  it("is what is hidden from the person who made a key", async () => {
    stubFetch(makeHarness([endpoint("POST", LEVELS, () => [
      { phone_number_id: NUM_A, level: "none" },
      { phone_number_id: "bbbbbbbb-0000-4000-8000-00000000000b", level: "note" },
    ])]).route);
    await expect((await ask(asKey(["tasks:read"], "member"))).json()).resolves.toEqual({ only: null, hidden: [NUM_A] });
  });

  it("is never worked out for a person's app", async () => {
    const app = new Hono<AppEnv>()
      .use(async (c, next) => {
        c.set("companyId", COMPANY);
        c.set("connectedApp" as const, personsApp);
        await next();
      })
      .get("/thing", async (c) => c.json(await numberReach(c, getDb(env))));
    app.onError((error, c) => c.text(error.message, 500));
    const response = await app.request("http://localhost/thing", {}, env);
    expect(response.status).toBe(500);
    await expect(response.text()).resolves.toBe("a person's app has no numbers of its own to read by");
  });
});

/** One route that says who the caller would be recorded as, after the day's count. */
function askWho(caller: Caller) {
  const app = new Hono<AppEnv>()
    .use(async (c, next) => {
      for (const [name, value] of Object.entries(caller)) c.set(name as keyof AppVariables, value as never);
      await next();
    })
    .get("/who", async (c) => (await botTakes(c, getDb(env), ["app_record_changes"])) ?? c.json(actorOf(c)));
  return app.request("http://localhost/who", {}, env);
}

describe(actorOf, () => {
  const TAKE = /\/rest\/v1\/rpc\/app_count_take/;
  const taken = [
    { limit_id: "app_record_changes", allowed: 2000, used: 1, resets_at: "2099-01-02T05:00:00.000Z", refused: false },
  ];

  it("is a bot's own connection and no person", async () => {
    const harness = makeHarness([endpoint("POST", TAKE, () => taken)]);
    stubFetch(harness.route);
    const response = await askWho(asBot(bot));
    await expect(response.json()).resolves.toEqual({ userId: null, appConnectionId: bot.connectionId });
    expect(harness.calls).toHaveLength(1);
  });

  it("is the person who made a key, and a key's writes are not counted here", async () => {
    const harness = makeHarness([]);
    stubFetch(harness.route);
    const response = await askWho(asKey(["contacts:write"], "member"));
    await expect(response.json()).resolves.toEqual({ userId: PERSON, appConnectionId: null });
    expect(response.headers.get("RateLimit")).toBeNull();
    expect(harness.calls).toEqual([]);
  });

  it("is never worked out for a person's app, and nothing is counted for one", async () => {
    const harness = makeHarness([endpoint("POST", TAKE, () => taken)]);
    stubFetch(harness.route);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await askWho(asBot(personsApp));
    expect(response.status).toBe(500);
    expect(harness.calls).toEqual([]);
  });
});
