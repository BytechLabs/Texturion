/**
 * A workspace's bot at the public API (D275).
 *
 * What matters is what a bot is NOT answered: a route nobody opened to it, a
 * permission it does not hold, and anything on a phone number it was not
 * given. Only the network edge is stubbed, so the token's check is real and
 * every database request is the one supabase-js writes.
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { API_KEY_PREFIX, PUBLIC_API_BASE, PUBLIC_API_VERSION_HEADER } from "@loonext/shared";

import { SAMPLE_BOT } from "../../../../packages/shared/src/registered-apps-sample";
import { appTokenKeyring, mintAppToken } from "../connected-apps/token";
import type { AppEnv } from "../context";
import { ApiError, errorResponse } from "../http/errors";
import { endpoint, makeHarness } from "../test/billing-support";
import type { StubEndpoint } from "../test/billing-support";
import { completeEnv, stubFetch } from "../test/support";
import { publicApiRoutes } from "./public-api";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  return { default: [structuredClone(sample.SAMPLE_PERSON_APP), structuredClone(sample.SAMPLE_BOT)] };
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
const OWN_APP = "0a000000-0000-4000-8000-0000000000a0";
const NUM_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const NUM_B = "bbbbbbbb-0000-4000-8000-00000000000b";
const CONVERSATION = "dddddddd-1111-4222-8333-444444444444";
const CONTACT = "eeeeeeee-1111-4222-8333-444444444444";

const HOLDER = /\/rest\/v1\/rpc\/app_token_holder/;
const CONTACTS = /\/rest\/v1\/contacts/;
const CONVERSATIONS = /\/rest\/v1\/conversations/;
const MESSAGES = /\/rest\/v1\/messages/;
const TASKS = /\/rest\/v1\/tasks/;

const EVERY_SCOPE = [
  "conversations:read",
  "messages:read",
  "messages:send",
  "contacts:read",
  "contacts:write",
  "tasks:read",
  "tasks:write",
];

/** A workspace's own app, held to one number, as the database answers for its token. */
const ownRow = {
  connection_id: CONNECTION,
  company_id: COMPANY,
  registered_app: null,
  company_app_id: OWN_APP,
  person_id: null,
  scopes: EVERY_SCOPE,
  all_numbers: false,
  paused: false,
  switched_off: false,
  kind: "app",
  number_ids: [NUM_A],
};
const everyNumber = { all_numbers: true, number_ids: null };

/** Mounted as index.ts mounts it, with the same answer for a thrown refusal. */
const app = new Hono<AppEnv>();
app.route("/", publicApiRoutes);
app.notFound((c) => errorResponse(c, "not_found", "No such route."));
app.onError((error, c) => {
  if (error instanceof ApiError) return errorResponse(c, error.code, error.message);
  throw error;
});

/** The lists a task answer is decorated from. Empty: no labels, no repeat. */
const taskExtras = [
  endpoint("GET", /\/rest\/v1\/task_tags/, () => []),
  endpoint("GET", /\/rest\/v1\/task_series/, () => []),
  endpoint("GET", /\/rest\/v1\/task_assignees/, () => []),
];

async function asBot(
  path: string,
  row: object | null,
  endpoints: StubEndpoint[] = [],
  init: RequestInit & { kind?: "app" | "access" } = {},
) {
  const harness = makeHarness([endpoint("POST", HOLDER, () => (row === null ? [] : [row])), ...endpoints]);
  stubFetch(harness.route);
  const { token } = await mintAppToken(keyring, init.kind ?? "app");
  const response = await app.request(
    `http://localhost${PUBLIC_API_BASE}${path}`,
    { ...init, headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" } },
    env,
  );
  return { response, harness, token };
}

const asked = (call: { url: URL }) => Object.fromEntries(call.url.searchParams);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("which door a request goes to", () => {
  it("an app's token is never looked up as a key, and what the door for apps refuses stays refused", async () => {
    // No key lookup is stubbed, so asking for one would fail the test loudly.
    const { response, harness } = await asBot("/me", null);
    expect(response.status).toBe(401);
    expect(response.headers.get(PUBLIC_API_VERSION_HEADER)).toBe("v1");
    // The answer is the door's for apps, word for word, and not the one for keys.
    expect(response.headers.get("WWW-Authenticate")).toBe("Bearer");
    await expect(response.json()).resolves.toMatchObject({ error: { message: "That token is not valid." } });
    expect(harness.calls.map((call) => call.url.pathname)).toEqual(["/rest/v1/rpc/app_token_holder"]);
  });

  it("a key is never looked up as an app's token", async () => {
    const harness = makeHarness([endpoint("POST", /\/rest\/v1\/rpc\/api_resolve_key/, () => [])]);
    stubFetch(harness.route);
    const response = await app.request(
      `http://localhost${PUBLIC_API_BASE}/me`,
      { headers: { Authorization: `Bearer ${API_KEY_PREFIX}0123456789abcdef0123456789abcdef` } },
      env,
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
    await expect(response.json()).resolves.toMatchObject({ error: { message: "That API key is not valid." } });
    expect(harness.calls.map((call) => call.url.pathname)).toEqual(["/rest/v1/rpc/api_resolve_key"]);
  });

  it("says in our logs why it turned a request away, and never the token", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { token } = await asBot("/contacts", null);
    expect(warned.mock.calls).toEqual([["[app door] nobody why=unknown: GET /public/v1/contacts ray=-"]]);
    expect(JSON.stringify(warned.mock.calls)).not.toContain(token);
  });

  it("keeps a token out of the line when somebody put it in the path, and a made-up ray too", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { token } = await mintAppToken(keyring, "app");
    stubFetch(makeHarness([endpoint("POST", HOLDER, () => [])]).route);
    const ask = (ray: string, method = "GET") =>
      app.request(
        `http://localhost${PUBLIC_API_BASE}/conversations/${token}/messages/a%0Ab/b.c/c/d/e/f?t=${token}`,
        { method, headers: { Authorization: `Bearer ${token}`, "cf-ray": ray } },
        env,
      );
    await ask(`x ${token}`);
    await ask("x 8a1b3c5d7e9f4a2b-YYZ y");
    await ask("8a1b3c5d7e9f4a2b-YYZ", "PURGE");
    const path = "/public/v1/conversations/[long]/messages/[long]/[long]";
    expect(warned.mock.calls).toEqual([
      [`[app door] nobody why=unknown: GET ${path} ray=-`],
      [`[app door] nobody why=unknown: GET ${path} ray=-`],
      [`[app door] nobody why=unknown: [method] ${path} ray=8a1b3c5d7e9f4a2b-YYZ`],
    ]);
  });

  it("writes no line for a string that only looks like a token", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const harness = makeHarness([]);
    stubFetch(harness.route);
    const { token } = await mintAppToken(keyring, "app");
    const last = token.at(-1) === "A" ? "B" : "A";
    const response = await app.request(
      `http://localhost${PUBLIC_API_BASE}/contacts`,
      { headers: { Authorization: `Bearer ${token.slice(0, -1)}${last}` } },
      env,
    );
    expect(response.status).toBe(401);
    expect(harness.calls).toEqual([]);
    expect(warned).not.toHaveBeenCalled();
  });
});

describe("what a bot is told about itself", () => {
  it("its workspace, its connection, its permissions and the numbers it is held to", async () => {
    const { response } = await asBot("/me", { ...ownRow, scopes: ["contacts:read"] });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      company_id: COMPANY,
      connection_id: CONNECTION,
      scopes: ["contacts:read"],
      phone_number_ids: [NUM_A],
    });
  });

  it("null for its numbers when it may use every one", async () => {
    const { response } = await asBot("/me", { ...ownRow, ...everyNumber });
    await expect(response.json()).resolves.toMatchObject({ phone_number_ids: null });
  });
});

/** The four routes a bot is answered on, each with the one permission that opens it. */
const OPEN_TO_A_BOT = [
  ["GET", `${PUBLIC_API_BASE}/contacts`, "contacts:read"],
  ["GET", `${PUBLIC_API_BASE}/conversations`, "conversations:read"],
  ["GET", `${PUBLIC_API_BASE}/conversations/:id/messages`, "messages:read"],
  ["GET", `${PUBLIC_API_BASE}/tasks`, "tasks:read"],
] as const;

const readsAnswered = [
  endpoint("GET", CONTACTS, () => []),
  endpoint("GET", CONVERSATIONS, () => [{ id: CONVERSATION }]),
  endpoint("GET", MESSAGES, () => []),
  endpoint("GET", TASKS, () => []),
  ...taskExtras,
];

/** Every route the public API serves, read from the routes themselves. */
const served = publicApiRoutes.routes
  // All but the door itself, which is the one entry for every path, and `/me`, which has no permission.
  .filter((route) => route.path !== `${PUBLIC_API_BASE}/*` && route.path !== `${PUBLIC_API_BASE}/me`)
  .map((route) => [route.method, route.path] as const)
  .filter(([method, path], index, all) => all.findIndex(([m, p]) => m === method && p === path) === index);

const filled = (path: string) => path.replace(PUBLIC_API_BASE, "").replace(":id", CONVERSATION);
const openTo = (method: string, path: string) =>
  OPEN_TO_A_BOT.find(([openMethod, openPath]) => openMethod === method && openPath === path);

describe("every route of the public API, asked by a bot", () => {
  it("is in this walk", () => {
    expect(served.length).toBeGreaterThanOrEqual(9);
    for (const [method, path] of OPEN_TO_A_BOT) {
      expect(served.some(([m, p]) => m === method && p === path), `${method} ${path}`).toBe(true);
    }
  });

  it.each(served.filter(([method, path]) => openTo(method, path) === undefined))(
    "%s %s refuses a bot that holds every permission, before anything is read",
    async (method, path) => {
      const { response, harness } = await asBot(filled(path), { ...ownRow, ...everyNumber }, [], {
        method,
        body: method === "GET" || method === "DELETE" ? undefined : "{}",
      });
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "forbidden", message: "A connected app cannot use this part of the API." },
      });
      expect(harness.calls.map((call) => call.url.pathname)).toEqual(["/rest/v1/rpc/app_token_holder"]);
    },
  );

  it.each(OPEN_TO_A_BOT)("%s %s answers a bot that holds only %s", async (_method, path, scope) => {
    const { response } = await asBot(filled(path), { ...ownRow, scopes: [scope] }, readsAnswered);
    expect(response.status).toBe(200);
  });

  it.each(OPEN_TO_A_BOT)("%s %s refuses a bot that holds every permission but %s", async (_method, path, scope) => {
    const { response, harness } = await asBot(filled(path), {
      ...ownRow,
      scopes: EVERY_SCOPE.filter((held) => held !== scope),
    });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { message: `This connection does not have the \`${scope}\` permission.` },
    });
    expect(harness.calls.map((call) => call.url.pathname)).toEqual(["/rest/v1/rpc/app_token_holder"]);
  });
});

describe("customers, read by a bot", () => {
  it("are the workspace's, whatever numbers the bot is held to", async () => {
    const { response, harness } = await asBot("/contacts", { ...ownRow, scopes: ["contacts:read"] }, [
      endpoint("GET", CONTACTS, () => [
        { id: CONTACT, phone_e164: "+14165550100", name: "Maria Alvarez", created_at: "2026-01-02T00:00:00Z", contact_tags: [] },
      ]),
    ]);
    expect(response.status).toBe(200);
    const [call] = harness.callsTo("GET", CONTACTS);
    expect(asked(call)).toMatchObject({ company_id: `eq.${COMPANY}`, deleted_at: "is.null", merged_into: "is.null" });
    await expect(response.json()).resolves.toMatchObject({ data: [{ id: CONTACT, tags: [] }] });
  });

  it("are read by one of our listed bots too, within what its entry may hold", async () => {
    const listed = { ...ownRow, registered_app: SAMPLE_BOT.id, company_app_id: null, kind: "access", scopes: ["contacts:read", "tasks:read"] };
    const answered = await asBot("/contacts", listed, [endpoint("GET", CONTACTS, () => [])], { kind: "access" });
    expect(answered.response.status).toBe(200);
    // Its entry in our list does not name tasks, so the row's word for it counts for nothing.
    const refused = await asBot("/tasks", listed, [], { kind: "access" });
    expect(refused.response.status).toBe(403);
  });
});

describe("conversations, read by a bot", () => {
  const rows = [
    {
      id: CONVERSATION,
      contact_id: CONTACT,
      status: "open",
      last_message_at: "2026-01-02T00:00:00+00:00",
      assigned_user_id: null,
      phone_number_id: NUM_A,
      is_spam: false,
    },
  ];

  it("are only the ones on its numbers, without spam and the Trash, and as nobody", async () => {
    const { response, harness } = await asBot("/conversations?status=open", { ...ownRow, number_ids: [NUM_A, NUM_B] }, [
      endpoint("GET", CONVERSATIONS, () => rows),
    ]);
    expect(response.status).toBe(200);
    expect(harness.calls.map((call) => call.url.pathname)).toEqual([
      "/rest/v1/rpc/app_token_holder",
      "/rest/v1/conversations",
    ]);
    expect(asked(harness.callsTo("GET", CONVERSATIONS)[0])).toEqual({
      select: "id,contact_id,status,last_message_at,assigned_user_id",
      company_id: `eq.${COMPANY}`,
      deleted_at: "is.null",
      is_spam: "eq.false",
      phone_number_id: `in.(${NUM_A},${NUM_B})`,
      status: "eq.open",
      order: "last_message_at.desc,id.desc",
      limit: "26",
    });
    // The same five things a key is given, and nothing more of the row.
    await expect(response.json()).resolves.toEqual({
      data: [{ id: CONVERSATION, contact_id: CONTACT, status: "open", last_message_at: rows[0].last_message_at, assigned_user_id: null }],
      limit: 25,
      next_cursor: null,
    });
  });

  it("are every number's when it may use every number", async () => {
    const { harness } = await asBot("/conversations", { ...ownRow, ...everyNumber }, [endpoint("GET", CONVERSATIONS, () => [])]);
    const query = asked(harness.callsTo("GET", CONVERSATIONS)[0]);
    expect(query).not.toHaveProperty("phone_number_id");
    expect(query).toMatchObject({ company_id: `eq.${COMPANY}`, deleted_at: "is.null", is_spam: "eq.false" });
  });

  it("are none, and nothing is asked, when it is held to numbers and has none left", async () => {
    const { response, harness } = await asBot("/conversations", { ...ownRow, number_ids: [] });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ data: [], limit: 25, next_cursor: null });
    expect(harness.calls.map((call) => call.url.pathname)).toEqual(["/rest/v1/rpc/app_token_holder"]);
  });

  it("go on from where a page ended", async () => {
    const two = [rows[0], { ...rows[0], id: "dddddddd-0000-4222-8333-444444444444", last_message_at: "2026-01-01T00:00:00+00:00" }];
    const first = await asBot("/conversations?limit=1", ownRow, [endpoint("GET", CONVERSATIONS, () => two)]);
    const { next_cursor: cursor } = await first.response.json<{ next_cursor: string }>();
    expect(cursor).toEqual(expect.any(String));
    const second = await asBot(`/conversations?limit=1&cursor=${encodeURIComponent(cursor)}`, ownRow, [
      endpoint("GET", CONVERSATIONS, () => []),
    ]);
    expect(asked(second.harness.callsTo("GET", CONVERSATIONS)[0]).or).toBe(
      `(last_message_at.lt.${rows[0].last_message_at},and(last_message_at.eq.${rows[0].last_message_at},id.lt.${CONVERSATION}))`,
    );
  });

  it("refuse a status that is none of the four, before anything is read", async () => {
    const { response, harness } = await asBot("/conversations?status=opened", ownRow);
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "validation_failed", message: "status: use new, open, waiting, closed." },
    });
    expect(harness.calls.map((call) => call.url.pathname)).toEqual(["/rest/v1/rpc/app_token_holder"]);
  });
});

describe("the texts of a conversation, read by a bot", () => {
  const path = `/conversations/${CONVERSATION}/messages`;

  it("are read when the conversation is on one of its numbers", async () => {
    const { response, harness } = await asBot(path, ownRow, [
      endpoint("GET", CONVERSATIONS, () => [{ id: CONVERSATION }]),
      endpoint("GET", MESSAGES, () => [{ id: "m1", conversation_id: CONVERSATION, created_at: "2026-01-02T00:00:00Z" }]),
    ]);
    expect(response.status).toBe(200);
    expect(asked(harness.callsTo("GET", CONVERSATIONS)[0])).toEqual({
      select: "id",
      company_id: `eq.${COMPANY}`,
      id: `eq.${CONVERSATION}`,
      deleted_at: "is.null",
      phone_number_id: `in.(${NUM_A})`,
      limit: "1",
    });
    // Texts both ways, and never the crew's notes.
    expect(asked(harness.callsTo("GET", MESSAGES)[0])).toMatchObject({
      company_id: `eq.${COMPANY}`,
      conversation_id: `eq.${CONVERSATION}`,
      deleted_at: "is.null",
      direction: "in.(inbound,outbound)",
    });
  });

  it("are read when the id is written in capital letters, as for a key", async () => {
    const { response } = await asBot(path.replace(CONVERSATION, CONVERSATION.toUpperCase()), ownRow, [
      endpoint("GET", CONVERSATIONS, () => [{ id: CONVERSATION }]),
      endpoint("GET", MESSAGES, () => []),
    ]);
    expect(response.status).toBe(200);
  });

  it("a key still reads the notes its maker may read", async () => {
    const harness = makeHarness([
      endpoint("POST", /\/rest\/v1\/rpc\/api_resolve_key/, () => [
        { id: "cccccccc-1111-4222-8333-444444444444", company_id: COMPANY, scopes: ["messages:read"], created_by: OWN_APP },
      ]),
      endpoint("POST", /\/rest\/v1\/rpc\/api_authorize_request/, () => ({ member: { id: OWN_APP, member_id: OWN_APP, role: "owner" } })),
      endpoint("GET", MESSAGES, () => []),
    ]);
    stubFetch(harness.route);
    const response = await app.request(
      `http://localhost${PUBLIC_API_BASE}${path}`,
      { headers: { Authorization: `Bearer ${API_KEY_PREFIX}0123456789abcdef0123456789abcdef` } },
      env,
    );
    expect(response.status).toBe(200);
    expect(asked(harness.callsTo("GET", MESSAGES)[0])).not.toHaveProperty("direction");
  });

  it.each([
    ["on another number, in the Trash, in another workspace or nowhere", () => []],
    ["answered with a different conversation", () => [{ id: "dddddddd-0000-4222-8333-444444444444" }]],
    ["answered twice", () => [{ id: CONVERSATION }, { id: CONVERSATION }]],
  ])("are not read when the conversation is %s", async (_name, found) => {
    const { response, harness } = await asBot(path, ownRow, [endpoint("GET", CONVERSATIONS, found)]);
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: { message: "No such conversation." } });
    expect(harness.callsTo("GET", MESSAGES)).toEqual([]);
  });

  it("are not read, and nothing is asked, when it has no number left", async () => {
    const { response, harness } = await asBot(path, { ...ownRow, number_ids: [] });
    expect(response.status).toBe(404);
    expect(harness.calls.map((call) => call.url.pathname)).toEqual(["/rest/v1/rpc/app_token_holder"]);
  });

  it("are read on any number when it may use every number, if the conversation is the workspace's", async () => {
    const { response, harness } = await asBot(path, { ...ownRow, ...everyNumber }, [
      endpoint("GET", CONVERSATIONS, () => [{ id: CONVERSATION }]),
      endpoint("GET", MESSAGES, () => []),
    ]);
    expect(response.status).toBe(200);
    const query = asked(harness.callsTo("GET", CONVERSATIONS)[0]);
    expect(query).not.toHaveProperty("phone_number_id");
    expect(query).toMatchObject({ company_id: `eq.${COMPANY}`, id: `eq.${CONVERSATION}`, deleted_at: "is.null" });
  });
});

describe("tasks, read by a bot", () => {
  it("are the ones of no conversation and the ones on its numbers", async () => {
    const { response, harness } = await asBot("/tasks", { ...ownRow, number_ids: [NUM_A, NUM_B] }, [
      endpoint("GET", TASKS, () => [{ id: "t1", message_id: null, source_call_id: null, created_at: "2026-01-02T00:00:00Z", own_line: null }]),
      ...taskExtras,
    ]);
    expect(response.status).toBe(200);
    const query = asked(harness.callsTo("GET", TASKS)[0]);
    expect(query.select).toContain(",own_line:conversations!conversation_id()");
    expect(query.select).not.toContain("hidden_line");
    expect(query).toMatchObject({
      company_id: `eq.${COMPANY}`,
      deleted_at: "is.null",
      "own_line.company_id": `eq.${COMPANY}`,
      "own_line.phone_number_id": `in.(${NUM_A},${NUM_B})`,
      or: "(conversation_id.is.null,own_line.not.is.null)",
    });
    const body = await response.json<{ data: Record<string, unknown>[] }>();
    expect(body.data[0]).not.toHaveProperty("own_line");
  });

  it("are only the ones of no conversation when it has no number left", async () => {
    const { harness } = await asBot("/tasks", { ...ownRow, number_ids: [] }, [endpoint("GET", TASKS, () => []), ...taskExtras]);
    const query = asked(harness.callsTo("GET", TASKS)[0]);
    expect(query).toMatchObject({ company_id: `eq.${COMPANY}`, conversation_id: "is.null" });
    expect(query.select).not.toContain("conversations");
  });

  it("are every task of the workspace when it may use every number", async () => {
    const { harness } = await asBot("/tasks", { ...ownRow, ...everyNumber }, [endpoint("GET", TASKS, () => []), ...taskExtras]);
    const query = asked(harness.callsTo("GET", TASKS)[0]);
    expect(query.select).not.toContain("conversations");
    expect(query).not.toHaveProperty("or");
    expect(query).toMatchObject({ company_id: `eq.${COMPANY}`, deleted_at: "is.null" });
  });

  it("of one customer are still held to its numbers", async () => {
    const { harness } = await asBot(`/tasks?contact_id=${CONTACT}`, ownRow, [endpoint("GET", TASKS, () => []), ...taskExtras]);
    const [call] = harness.callsTo("GET", TASKS);
    expect(call.url.searchParams.getAll("or")).toEqual([
      "(conversation_id.is.null,own_line.not.is.null)",
      `(contact_id.eq.${CONTACT},conversations.not.is.null)`,
    ]);
    expect(asked(call)).toMatchObject({
      "own_line.phone_number_id": `in.(${NUM_A})`,
      "conversations.contact_id": `eq.${CONTACT}`,
    });
  });
});
