/**
 * The three steps behind the Allow page. The router behind the real sign-in
 * and workspace checks, over a stubbed database and a list that holds the two
 * sample apps.
 *
 * What is held here is what must never happen: a page's own values believed,
 * a bot let in by somebody who does not run the workspace, a press without
 * proof, a browser sent anywhere but to the app's own address, and a code
 * that reaches the database or an email.
 */
import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import { appTokenKeyring, readAppTokenOfKind } from "../connected-apps/token";
import type { AppEnv } from "../context";
import { EMAIL_URL, sentEmail } from "../test/email-support";
import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { APP_REQUEST_REFUSALS, appRequestRoutes } from "./app-requests";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  const person = {
    ...structuredClone(sample.SAMPLE_PERSON_APP),
    redirect_uris: [...sample.SAMPLE_PERSON_APP.redirect_uris, "https://sample-assistant.com/api/mcp/second_callback"],
  };
  return { default: [person, structuredClone(sample.SAMPLE_BOT)] };
});

/** A second return address for the sample app for one person, so "the one it sent" is not "the first one it has". */
const SECOND_BACK = "https://sample-assistant.com/api/mcp/second_callback";

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));

const settings = { APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(1) }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" };
const env = { ...completeEnv(), ...settings };
const keyring = appTokenKeyring(settings)!;

const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const REQUEST_ID = "aaaaaaaa-1111-4222-8333-444444444444";
const OWNER_ID = "99999999-1111-4222-8333-444444444444";
const NUMBER_A = "bbbbbbbb-1111-4222-8333-444444444444";
const NUMBER_B = "cccccccc-1111-4222-8333-444444444444";
const [PERSON_BACK] = SAMPLE_PERSON_APP.redirect_uris;
const [BOT_BACK] = SAMPLE_BOT.redirect_uris;
/** What an app sends for PKCE: 43 characters. Sample text, not a secret. */
const CHALLENGE = "sample-challenge-".padEnd(43, "x");
const STATE = "sample state, with a comma";

const askedByPersonApp = {
  response_type: "code",
  client_id: SAMPLE_PERSON_APP.client_id,
  redirect_uri: PERSON_BACK,
  scope: "tasks:read",
  state: STATE,
  code_challenge: CHALLENGE,
  code_challenge_method: "S256",
};
const askedByBot = { ...askedByPersonApp, client_id: SAMPLE_BOT.client_id, redirect_uri: BOT_BACK, scope: "contacts:read" };

const storedForPerson = [{ registered_app: SAMPLE_PERSON_APP.id, for_person: true }];
const storedForBot = [{ registered_app: SAMPLE_BOT.id, for_person: false }];
const stands = (over: Record<string, unknown> = {}) => [
  { known: true, makes_a_connection: true, takes_a_place: true, connected_today: 0, at_work: 0, ...over },
];
const goesBack = (redirect: unknown = PERSON_BACK, state: unknown = STATE) => [
  { connection_id: "dddddddd-1111-4222-8333-444444444444", redirect_uri: redirect, state },
];

/** The database failing the way PostgREST says it. */
const fails = (code: string, message = "sample failure") =>
  Response.json({ code, message, details: null, hint: null }, { status: 400 });

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

let auth: TestAuth;
/** What a step threw. The answer to it says nothing, so the test reads it here. */
const thrown: Error[] = [];
const app = new Hono<AppEnv>();
app.use("*", async (c, next) => {
  await next();
  if (c.error) thrown.push(c.error);
});
app.route("/", buildTestApp(appRequestRoutes));
/** The one thing that went wrong on our side, in our own words. */
const failure = () => thrown.map((error) => error.message);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
  thrown.length = 0;
});

type Rpc = Record<string, unknown>;
type Answers = Record<string, (args: Rpc) => unknown>;

/** A press that goes through, for a person's own app, unless a step is replaced. */
const pressed = (over: Answers = {}): Answers => ({
  app_allow_read: () => storedForPerson,
  app_allow_standing: () => stands(),
  api_sign_in_proved: () => true,
  app_allow: () => goesBack(),
  ...over,
});

function world(role: string, rpc: Answers = {}, options: { reads?: string } = {}) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, role));
  for (const [name, respond] of Object.entries(rpc)) {
    sb.on("POST", `/rest/v1/rpc/${name}`, (req) => respond(req.body as Rpc));
  }
  // Who an email would go to: the owner is somebody else than the person signed in.
  sb.on("GET", "/rest/v1/companies", () => [{ name: "Brightside  Plumbing", owner_user_id: OWNER_ID }]);
  sb.on("GET", "/rest/v1/profiles", () => (options.reads ? { locale: options.reads } : null));
  sb.on("GET", /^\/auth\/v1\/admin\/users\//, (req) => ({
    id: req.path.split("/").at(-1),
    email: req.path.endsWith(OWNER_ID) ? "owner@crew.test" : "pressed@crew.test",
  }));
  return sb;
}

interface Sent {
  to: string[];
  subject: string;
  text: string;
}

type Counter = { limit: ReturnType<typeof vi.fn<(asked: { key: string }) => Promise<{ success: boolean }>>> };
const counter = (answer = true): Counter => ({ limit: vi.fn(async () => ({ success: answer })) });

async function call(sb: ReturnType<typeof world>, path: string, body?: unknown, options: { env?: object; sent?: Sent[] } = {}) {
  stubFetch(jwksRoute(auth), sb.route, async (url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    options.sent?.push(await sentEmail(request));
    return Response.json({ MessageId: "email_1" });
  });
  return apiRequest(app, (options.env ?? env) as typeof env, await auth.token(), `/v1/app-requests${path}`, {
    method: "POST",
    companyId: COMPANY_ID,
    ...(body === undefined ? {} : { body }),
  });
}

/** The steps that reached the database, but for the sign-in's own. */
const reached = (sb: ReturnType<typeof world>) =>
  sb.calls
    .filter((one) => one.path.startsWith("/rest/v1/rpc/") && !one.path.endsWith("api_authorize_request"))
    .map((one) => one.path.slice("/rest/v1/rpc/".length));
const sentTo = (sb: ReturnType<typeof world>, step: string) => sb.find("POST", `/rest/v1/rpc/${step}`).map((one) => one.body);

const refused = async (res: Response) => ({ status: res.status, ...(await res.json<{ refused?: string }>()) });
const refusal = (word: keyof typeof APP_REQUEST_REFUSALS) => ({ status: APP_REQUEST_REFUSALS[word], refused: word });

const NOT_ONE_ROW = "app_allow_read did not answer one row";
const NOT_OURS = "app_allow_read answered a request this server would not have stored";
const ALLOW = `/${REQUEST_ID}/allow`;
const REFUSE = `/${REQUEST_ID}/refuse`;
const EVERY_NUMBER = { all_numbers: true, number_ids: [] };

describe("what a refusal is told with", () => {
  it("is a word and a status, and only what can work later says to come back", () => {
    expect(APP_REQUEST_REFUSALS).toEqual({
      link: 422,
      ask_an_admin: 403,
      ran_out: 410,
      numbers: 422,
      too_many_today: 409,
      too_many_at_once: 409,
      wait: 429,
      off: 503,
      busy: 503,
    });
    expect(Object.isFrozen(APP_REQUEST_REFUSALS)).toBe(true);
  });
});

describe("while nothing connects", () => {
  it.each([
    ["", askedByPersonApp],
    [ALLOW, EVERY_NUMBER],
    [REFUSE, undefined],
  ])("POST /v1/app-requests%s is not there without the keys of the check", async (path, body) => {
    const sb = world("owner", pressed({ app_allow_open: () => REQUEST_ID, app_allow_refuse: () => goesBack() }));
    const res = await call(sb, path, body, { env: completeEnv() });
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });
});

describe("POST /v1/app-requests", () => {
  it("stores what an app for one person asked, for the person signed in, and answers what the page shows", async () => {
    const sb = world("member", { app_allow_open: () => REQUEST_ID });
    const res = await call(sb, "", askedByPersonApp);
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({
      request: {
        id: REQUEST_ID,
        app: { id: SAMPLE_PERSON_APP.id, name: SAMPLE_PERSON_APP.name, kind: "person" },
        returns_to: "sample-assistant.com",
        scopes: ["tasks:read"],
      },
    });
    expect(sentTo(sb, "app_allow_open")).toEqual([
      {
        p_registered_app: SAMPLE_PERSON_APP.id,
        p_client_id: SAMPLE_PERSON_APP.client_id,
        p_redirect_uri: PERSON_BACK,
        p_scopes: ["tasks:read"],
        p_code_challenge: CHALLENGE,
        p_audience: "mcp",
        p_state: STATE,
        p_for_person: true,
        p_person_id: auth.subject,
      },
    ]);
  });

  it("stores every permission the app's own record holds when the app named none", async () => {
    const sb = world("member", { app_allow_open: () => REQUEST_ID });
    const { scope: _none, ...asked } = askedByPersonApp;
    const res = await call(sb, "", asked);
    expect(res.status).toBe(201);
    expect(sentTo(sb, "app_allow_open")).toEqual([expect.objectContaining({ p_scopes: [...SAMPLE_PERSON_APP.largest_scopes] })]);
  });

  it("stores the return address the app sent, which need not be the first it has", async () => {
    const sb = world("member", { app_allow_open: () => REQUEST_ID });
    const res = await call(sb, "", { ...askedByPersonApp, redirect_uri: SECOND_BACK });
    expect(res.status).toBe(201);
    expect(sentTo(sb, "app_allow_open")).toEqual([expect.objectContaining({ p_redirect_uri: SECOND_BACK })]);
  });

  it("reads the permissions with the one check, however many an app named that nobody holds", async () => {
    const sb = world("member", { app_allow_open: () => REQUEST_ID });
    const res = await call(sb, "", { ...askedByPersonApp, scope: `tasks:read ${"made:up ".repeat(400)}`.trim() });
    expect(res.status).toBe(201);
    expect(sentTo(sb, "app_allow_open")).toEqual([expect.objectContaining({ p_scopes: ["tasks:read"] })]);
  });

  it("stores a request that came without a state, without one", async () => {
    const sb = world("member", { app_allow_open: () => REQUEST_ID });
    const { state: _none, ...asked } = askedByPersonApp;
    expect((await call(sb, "", asked)).status).toBe(201);
    expect(sentTo(sb, "app_allow_open")).toEqual([expect.objectContaining({ p_state: null })]);
  });

  it("stores a bot's request for somebody who runs the workspace, as a bot's", async () => {
    const sb = world("admin", { app_allow_open: () => REQUEST_ID });
    const res = await call(sb, "", askedByBot);
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toMatchObject({ request: { app: { kind: "company" }, returns_to: "connector.sample-automation.com" } });
    expect(sentTo(sb, "app_allow_open")).toEqual([
      expect.objectContaining({ p_registered_app: SAMPLE_BOT.id, p_for_person: false, p_audience: "public_api", p_redirect_uri: BOT_BACK }),
    ]);
  });

  it.each(["member", "read_only", "bookkeeper"])("stores no bot's request for a %s", async (role) => {
    const sb = world(role, { app_allow_open: () => REQUEST_ID });
    await expect(refused(await call(sb, "", askedByBot))).resolves.toEqual(refusal("ask_an_admin"));
    expect(reached(sb)).toEqual([]);
  });

  it.each([
    ["an app that is not on our list", { client_id: "https://elsewhere.example/client.json" }],
    ["an address that is not the app's own", { redirect_uri: BOT_BACK }],
    ["an address that only starts like the app's own", { redirect_uri: `${PERSON_BACK}/more` }],
    ["a permission the app may not hold", { scope: "contacts:write" }],
    ["no way to check the code afterwards", { code_challenge: undefined }],
    ["a weaker way to check the code", { code_challenge_method: "plain" }],
    ["a state that cannot be given back as it came", { state: "two\nlines" }],
    ["another kind of answer", { response_type: "token" }],
    ["another place to work at", { resource: "https://elsewhere.example/mcp" }],
  ])("stores nothing for %s, and sends the browser nowhere", async (_what, change) => {
    const sb = world("owner", { app_allow_open: () => REQUEST_ID });
    const res = await call(sb, "", { ...askedByPersonApp, ...change });
    const body = await res.text();
    expect({ status: res.status, body: JSON.parse(body) as unknown }).toEqual({ status: 422, body: { refused: "link" } });
    expect(reached(sb)).toEqual([]);
  });

  it.each([
    ["a name the check does not know", { ...askedByPersonApp, redirect: BOT_BACK }],
    ["a value that is a list", { ...askedByPersonApp, scope: ["tasks:read"] }],
    ["a list", [askedByPersonApp]],
  ])("does not read %s", async (_what, body) => {
    const sb = world("owner", { app_allow_open: () => REQUEST_ID });
    const res = await call(sb, "", body);
    expect(res.status).toBe(422);
    expect(reached(sb)).toEqual([]);
  });

  it("counts every open for the person, before it reads what the page handed over", async () => {
    const ten = counter();
    const sb = world("member", { app_allow_open: () => REQUEST_ID });
    await call(sb, "", askedByPersonApp, { env: { ...env, APP_COUNT_10_PER_MINUTE: ten } });
    await call(sb, "", { nothing: "of ours" }, { env: { ...env, APP_COUNT_10_PER_MINUTE: ten } });
    expect(ten.limit.mock.calls.map(([one]) => one.key)).toEqual([`allow_page_opens:${auth.subject}`, `allow_page_opens:${auth.subject}`]);
  });

  it("past the count, stores nothing and says to wait a minute", async () => {
    const sb = world("owner", { app_allow_open: () => REQUEST_ID });
    const res = await call(sb, "", askedByPersonApp, { env: { ...env, APP_COUNT_10_PER_MINUTE: counter(false) } });
    expect(res.headers.get("Retry-After")).toBe("60");
    await expect(refused(res)).resolves.toEqual(refusal("wait"));
    expect(reached(sb)).toEqual([]);
  });

  it("counts an answer to a request for nobody: each answers one open, which was counted", async () => {
    const ten = counter(false);
    const counted = { env: { ...env, APP_COUNT_10_PER_MINUTE: ten } };
    expect((await call(world("owner", pressed()), ALLOW, EVERY_NUMBER, counted)).status).toBe(200);
    const cancelled = world("owner", { app_allow_read: () => storedForPerson, app_allow_refuse: () => [{ redirect_uri: PERSON_BACK, state: STATE }] });
    expect((await call(cancelled, REFUSE, undefined, counted)).status).toBe(200);
    expect(ten.limit).not.toHaveBeenCalled();
  });

  it.each([
    ["LXOFF", "off", "300"],
    ["55P03", "busy", "5"],
    ["57014", "busy", "5"],
  ] as const)("says %s from the database as %s, to come back", async (code, word, wait) => {
    const sb = world("owner", { app_allow_open: () => fails(code) });
    const res = await call(sb, "", askedByPersonApp);
    expect(res.headers.get("Retry-After")).toBe(wait);
    await expect(refused(res)).resolves.toEqual(refusal(word));
  });

  it("fails on anything else the database says, and never repeats its sentence", async () => {
    const sb = world("owner", { app_allow_open: () => fails("23514", `sample sentence about ${STATE}`) });
    const res = await call(sb, "", askedByPersonApp);
    expect(res.status).toBe(500);
    await expect(res.text()).resolves.not.toContain("sample sentence");
    // Not in what is written down either: the sentence can quote what an app sent.
    expect(failure()).toEqual(["app_allow_open failed (23514)"]);
  });

  it("writes down no code of the database's that is not one", async () => {
    const sb = world("owner", { app_allow_open: () => fails("23514 and more") });
    expect((await call(sb, "", askedByPersonApp)).status).toBe(500);
    expect(failure()).toEqual(["app_allow_open failed (unknown)"]);
  });

  it.each([[null], ["not an id"], [[REQUEST_ID]], [REQUEST_ID.toUpperCase()]])("fails when the database answers %j for the request", async (answer) => {
    const sb = world("owner", { app_allow_open: () => answer });
    expect((await call(sb, "", askedByPersonApp)).status).toBe(500);
    expect(failure()).toEqual(["app_allow_open did not answer a request"]);
  });
});

describe("POST /v1/app-requests/:id/allow", () => {
  it("lets an app for one person in: asked as stored, proved, and the browser goes to the app with a code", async () => {
    const sb = world("member", pressed());
    const res = await call(sb, ALLOW, { all_numbers: false, number_ids: [NUMBER_A] });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const goTo = new URL((await res.json<{ go_to: string }>()).go_to);
    expect(`${goTo.origin}${goTo.pathname}`).toBe(PERSON_BACK);
    expect([...goTo.searchParams.keys()].toSorted()).toEqual(["code", "iss", "state"]);
    expect(goTo.searchParams.get("state")).toBe(STATE);
    expect(goTo.searchParams.get("iss")).toBe(env.API_ORIGIN);
    const code = goTo.searchParams.get("code")!;
    await expect(readAppTokenOfKind(keyring, code, "code")).resolves.toMatchObject({ hash: await sha256(code) });

    expect(reached(sb)).toEqual(["app_allow_read", "app_allow_standing", "user_has_verified_mfa", "api_sign_in_proved", "app_allow"]);
    const whose = { p_request_id: REQUEST_ID, p_person_id: auth.subject };
    expect(sentTo(sb, "app_allow_read")).toEqual([whose]);
    expect(sentTo(sb, "app_allow_standing")).toEqual([{ ...whose, p_company_id: COMPANY_ID }]);
    // An app for one person sees what that person sees: there are no numbers to choose, whatever a page sends.
    expect(sentTo(sb, "app_allow")).toEqual([
      { ...whose, p_company_id: COMPANY_ID, p_all_numbers: true, p_number_ids: [], p_code_hash: await sha256(code) },
    ]);
    // The code itself goes to the browser and nowhere else.
    expect(JSON.stringify(sb.calls.map((one) => [one.path, one.body]))).not.toContain(code);
  });

  it("lets a bot in for somebody who runs the workspace, on the numbers chosen, each once", async () => {
    const sb = world("admin", pressed({ app_allow_read: () => storedForBot, app_allow: () => goesBack(BOT_BACK) }));
    const res = await call(sb, ALLOW, { all_numbers: false, number_ids: [NUMBER_A, NUMBER_B, NUMBER_A] });
    expect(res.status).toBe(200);
    expect(sentTo(sb, "app_allow")).toEqual([expect.objectContaining({ p_all_numbers: false, p_number_ids: [NUMBER_A, NUMBER_B] })]);
    expect((await res.json<{ go_to: string }>()).go_to.startsWith(`${BOT_BACK}?code=`)).toBe(true);
  });

  it("lets a bot in on every number, and then names none", async () => {
    const sb = world("owner", pressed({ app_allow_read: () => storedForBot, app_allow: () => goesBack(BOT_BACK) }));
    expect((await call(sb, ALLOW, { all_numbers: true, number_ids: [NUMBER_A] })).status).toBe(200);
    expect(sentTo(sb, "app_allow")).toEqual([expect.objectContaining({ p_all_numbers: true, p_number_ids: [] })]);
  });

  it("does not press for a bot with some numbers and none chosen", async () => {
    const sb = world("owner", pressed({ app_allow_read: () => storedForBot }));
    await expect(refused(await call(sb, ALLOW, { all_numbers: false, number_ids: [] }))).resolves.toEqual(refusal("numbers"));
    expect(reached(sb)).toEqual(["app_allow_read"]);
  });

  it.each(["member", "read_only", "bookkeeper"])("does not press for a bot when a %s asks", async (role) => {
    const sb = world(role, pressed({ app_allow_read: () => storedForBot }));
    await expect(refused(await call(sb, ALLOW, EVERY_NUMBER))).resolves.toEqual(refusal("ask_an_admin"));
    expect(reached(sb)).toEqual(["app_allow_read"]);
  });

  it.each([
    ["no numbers said", {}],
    ["a number that is no id", { all_numbers: false, number_ids: ["one"] }],
    ["more than 200 numbers", { all_numbers: false, number_ids: Array.from({ length: 201 }, () => NUMBER_A) }],
    ["something else besides", { ...EVERY_NUMBER, scopes: ["contacts:write"] }],
  ])("does not read a press with %s", async (_what, body) => {
    const sb = world("owner", pressed());
    expect((await call(sb, ALLOW, body)).status).toBe(422);
    expect(reached(sb)).toEqual([]);
  });

  it("is no route for an id that is none", async () => {
    const sb = world("owner", pressed());
    expect((await call(sb, "/not-an-id/allow", EVERY_NUMBER)).status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });

  it.each([
    ["nothing stored for this person", () => []],
    ["an app that has left our list since", () => [{ registered_app: "sample_gone", for_person: true }]],
  ])("says the request ran out for %s", async (_what, read) => {
    const sb = world("owner", pressed({ app_allow_read: read }));
    await expect(refused(await call(sb, ALLOW, EVERY_NUMBER))).resolves.toEqual(refusal("ran_out"));
    expect(reached(sb)).toEqual(["app_allow_read"]);
  });

  it.each([
    ["a bot stored as a person's app", () => [{ registered_app: SAMPLE_BOT.id, for_person: true }], NOT_OURS],
    ["a person's app stored as a bot", () => [{ registered_app: SAMPLE_PERSON_APP.id, for_person: false }], NOT_OURS],
    ["a row that does not say whose", () => [{ registered_app: SAMPLE_PERSON_APP.id }], NOT_OURS],
    ["two rows", () => [...storedForPerson, ...storedForPerson], NOT_ONE_ROW],
    ["a row that is none", () => [null], NOT_ONE_ROW],
    ["a row that is text", () => ["sample"], NOT_ONE_ROW],
    ["no list", () => null, NOT_ONE_ROW],
    ["one row outside a list", () => storedForPerson[0], NOT_ONE_ROW],
  ])("fails when the database answers %s", async (_what, read, why) => {
    const sb = world("owner", pressed({ app_allow_read: read }));
    expect((await call(sb, ALLOW, EVERY_NUMBER)).status).toBe(500);
    expect(failure()).toEqual([why]);
    expect(reached(sb)).toEqual(["app_allow_read"]);
  });

  it.each([["LXOFF", "off"], ["55P03", "busy"]] as const)("says %s from reading the request as %s", async (code, word) => {
    const sb = world("owner", pressed({ app_allow_read: () => fails(code) }));
    await expect(refused(await call(sb, ALLOW, EVERY_NUMBER))).resolves.toEqual(refusal(word));
    expect(reached(sb)).toEqual(["app_allow_read"]);
  });

  describe("the numbers in force, held before the proof", () => {
    const BEFORE_THE_PROOF = ["app_allow_read", "app_allow_standing"];

    it.each([
      ["the tenth new app in a day", { connected_today: 9 }],
      ["an app connected here already, however many today", { makes_a_connection: false, takes_a_place: false, connected_today: 50, at_work: 50 }],
      ["the fifth app of their own at once", { at_work: 4 }],
      ["a bot, however many of their own are at work", { takes_a_place: false, at_work: 50 }],
      ["one that ran out and comes back, however many today", { makes_a_connection: false, connected_today: 50, at_work: 4 }],
    ])("presses for %s", async (_what, standing) => {
      const sb = world("owner", pressed({ app_allow_standing: () => stands(standing) }));
      expect((await call(sb, ALLOW, EVERY_NUMBER)).status).toBe(200);
    });

    it.each([
      ["an eleventh new app in a day", { connected_today: 10 }, "too_many_today"],
      ["a new bot after ten in a day", { takes_a_place: false, connected_today: 10 }, "too_many_today"],
      ["a sixth app of their own at once", { at_work: 5 }, "too_many_at_once"],
      ["one that comes back to a sixth place", { makes_a_connection: false, at_work: 5 }, "too_many_at_once"],
      ["a request the database knows no more", { known: false, makes_a_connection: false, takes_a_place: false }, "ran_out"],
    ] as const)("does not press for %s, and asks for no code", async (_what, standing, word) => {
      const sb = world("owner", pressed({ app_allow_standing: () => stands(standing) }));
      await expect(refused(await call(sb, ALLOW, EVERY_NUMBER))).resolves.toEqual(refusal(word));
      expect(reached(sb)).toEqual(BEFORE_THE_PROOF);
    });

    it.each([
      ["no row", () => []],
      ["two rows", () => [...stands(), ...stands()]],
      ["a count that is missing", () => stands({ connected_today: undefined })],
      ["a count that is none", () => stands({ at_work: null })],
      ["a count below nothing", () => stands({ at_work: -1 })],
      ["a count that is text", () => stands({ connected_today: "0" })],
      ["a count that is no whole number", () => stands({ connected_today: 0.5 })],
      ["a count that is none where it decides nothing", () => stands({ makes_a_connection: false, connected_today: null })],
      ["a count below nothing where it decides nothing", () => stands({ takes_a_place: false, at_work: -1 })],
      ["a row that does not say whether it is known", () => stands({ known: null })],
      ["a row that does not say whether it is new", () => stands({ makes_a_connection: null })],
      ["a row that does not say whether it takes a place", () => stands({ takes_a_place: "no" })],
    ])("fails when the database answers %s", async (_what, standing) => {
      const sb = world("owner", pressed({ app_allow_standing: standing }));
      expect((await call(sb, ALLOW, EVERY_NUMBER)).status).toBe(500);
      expect(reached(sb)).toEqual(BEFORE_THE_PROOF);
    });

    it.each([["LXOFF", "off"], ["57014", "busy"]] as const)("says %s from the database as %s", async (code, word) => {
      const sb = world("owner", pressed({ app_allow_standing: () => fails(code) }));
      await expect(refused(await call(sb, ALLOW, EVERY_NUMBER))).resolves.toEqual(refusal(word));
    });
  });

  it("does not press until this sign-in has given its code, and says what the code is for", async () => {
    const sb = world("owner", pressed({ api_sign_in_proved: () => false }));
    const res = await call(sb, ALLOW, EVERY_NUMBER);
    expect(res.status).toBe(403);
    expect((await res.json<{ error: { code: string; prove?: string } }>()).error).toMatchObject({
      code: "confirmation_code_required",
      prove: "connect_app",
    });
    expect(reached(sb)).not.toContain("app_allow");
  });

  it.each([
    ["this request can no longer be answered", "ran_out"],
    ["this person may not allow that here", "ask_an_admin"],
    ["this person has connected too many apps today", "too_many_today"],
    ["this person has too many apps connected", "too_many_at_once"],
    ["a connection uses only its own workspace's numbers", "numbers"],
  ] as const)("says the database's own refusal %j as %s, with nowhere to go", async (sentence, word) => {
    const sent: Sent[] = [];
    const sb = world("owner", pressed({ app_allow: () => fails("23514", sentence) }));
    const res = await call(sb, ALLOW, EVERY_NUMBER, { sent });
    const body = await res.text();
    expect({ status: res.status, body: JSON.parse(body) as unknown }).toEqual({ status: APP_REQUEST_REFUSALS[word], body: { refused: word } });
    expect(sent).toEqual([]);
  });

  it.each([
    ["the same sentence under another code", "P0001", "this request can no longer be answered"],
    ["a refusal it has no word for", "23514", "this press on Allow is incomplete"],
    ["a sentence that only starts like one of ours", "23514", "this request can no longer be answered, sample"],
    ["no sentence", "23514", undefined],
  ])("fails on %s", async (_what, code, sentence) => {
    const sb = world("owner", pressed({ app_allow: () => Response.json({ code, message: sentence }, { status: 400 }) }));
    const res = await call(sb, ALLOW, EVERY_NUMBER);
    expect(res.status).toBe(500);
    await expect(res.text()).resolves.not.toContain("go_to");
  });

  it.each([["LXOFF", "off", "300"], ["55P03", "busy", "5"]] as const)("says %s from the press as %s, to come back", async (code, word, wait) => {
    const sb = world("owner", pressed({ app_allow: () => fails(code) }));
    const res = await call(sb, ALLOW, EVERY_NUMBER);
    expect(res.headers.get("Retry-After")).toBe(wait);
    await expect(refused(res)).resolves.toEqual(refusal(word));
  });

  it.each([
    ["an address that is another app's", () => goesBack(BOT_BACK)],
    ["an address that only starts like the app's own", () => goesBack(`${PERSON_BACK}?next=https://elsewhere.example`)],
    ["no address", () => goesBack(null)],
    ["an address that is a list of the app's own", () => goesBack([PERSON_BACK])],
    ["a state that is no text", () => goesBack(PERSON_BACK, 7)],
    ["a state that is missing", () => [{ redirect_uri: PERSON_BACK }]],
    ["no row", () => []],
    ["two rows", () => [...goesBack(), ...goesBack()]],
  ])("sends the browser nowhere when the database answers %s", async (_what, answer) => {
    const sent: Sent[] = [];
    const sb = world("owner", pressed({ app_allow: answer }));
    const res = await call(sb, ALLOW, EVERY_NUMBER, { sent });
    expect(res.status).toBe(500);
    await expect(res.text()).resolves.not.toContain("go_to");
    expect(sent).toEqual([]);
  });

  it("goes back to the address that was stored, which need not be the first the app has", async () => {
    const sb = world("owner", pressed({ app_allow: () => goesBack(SECOND_BACK) }));
    const goTo = new URL((await (await call(sb, ALLOW, EVERY_NUMBER)).json<{ go_to: string }>()).go_to);
    expect(`${goTo.origin}${goTo.pathname}`).toBe(SECOND_BACK);
  });

  it("goes back without a state when none was stored", async () => {
    const sb = world("owner", pressed({ app_allow: () => goesBack(PERSON_BACK, null) }));
    const goTo = new URL((await (await call(sb, ALLOW, EVERY_NUMBER)).json<{ go_to: string }>()).go_to);
    expect([...goTo.searchParams.keys()].toSorted()).toEqual(["code", "iss"]);
  });

  describe("the email", () => {
    it("tells the person who let their own app in, and never carries the code", async () => {
      const sent: Sent[] = [];
      const sb = world("member", pressed());
      const res = await call(sb, ALLOW, EVERY_NUMBER, { sent });
      const code = new URL((await res.json<{ go_to: string }>()).go_to).searchParams.get("code")!;
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({ to: ["pressed@crew.test"], subject: "Sample Assistant is now connected to your Loonext account" });
      expect(sent[0].text).toContain("You just let Sample Assistant see what you see in Brightside Plumbing.");
      expect(sent[0].text).toContain(`${env.APP_ORIGIN}/settings/connections`);
      expect(JSON.stringify(sent[0])).not.toContain(code);
    });

    it("tells the owner about a bot, whoever let it in", async () => {
      const sent: Sent[] = [];
      const sb = world("admin", pressed({ app_allow_read: () => storedForBot, app_allow: () => goesBack(BOT_BACK) }));
      await call(sb, ALLOW, EVERY_NUMBER, { sent });
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({ to: ["owner@crew.test"], subject: "Sample Connector is now connected to Brightside Plumbing" });
      expect(sent[0].text).toContain("If you were not expecting this, disconnect it.");
    });

    it.each([
      [storedForPerson, PERSON_BACK, "Sample Assistant est maintenant connecté à votre compte Loonext", "Si ce n’était pas vous, déconnectez-le"],
      [storedForBot, BOT_BACK, "Sample Connector est maintenant connecté à Brightside Plumbing", "Si vous ne vous y attendiez pas, déconnectez-le."],
    ])("says it in French to somebody who reads French", async (stored, back, subject, sentence) => {
      const sent: Sent[] = [];
      const sb = world("owner", pressed({ app_allow_read: () => stored, app_allow: () => goesBack(back) }), { reads: "fr-CA" });
      await call(sb, ALLOW, EVERY_NUMBER, { sent });
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].subject).toBe(subject);
      expect(sent[0].text).toContain(sentence);
    });
  });
});

describe("POST /v1/app-requests/:id/refuse", () => {
  const cancelled = (over: Answers = {}): Answers => ({
    app_allow_read: () => storedForPerson,
    app_allow_refuse: () => [{ redirect_uri: PERSON_BACK, state: STATE }],
    ...over,
  });

  it("answers the request with no, and the browser goes to the app to say so", async () => {
    const sb = world("member", cancelled());
    const res = await call(sb, REFUSE);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const goTo = new URL((await res.json<{ go_to: string }>()).go_to);
    expect(`${goTo.origin}${goTo.pathname}`).toBe(PERSON_BACK);
    expect(Object.fromEntries(goTo.searchParams)).toEqual({ error: "access_denied", state: STATE, iss: env.API_ORIGIN });
    // No proof is asked to say no.
    expect(reached(sb)).toEqual(["app_allow_read", "app_allow_refuse"]);
    expect(sentTo(sb, "app_allow_refuse")).toEqual([{ p_request_id: REQUEST_ID, p_person_id: auth.subject }]);
  });

  it.each([
    ["nothing stored for this person", cancelled({ app_allow_read: () => [] }), ["app_allow_read"]],
    ["a request answered between the two steps", cancelled({ app_allow_refuse: () => [] }), ["app_allow_read", "app_allow_refuse"]],
  ])("says the request ran out for %s", async (_what, answers, steps) => {
    const sb = world("owner", answers);
    await expect(refused(await call(sb, REFUSE))).resolves.toEqual(refusal("ran_out"));
    expect(reached(sb)).toEqual(steps);
  });

  it.each([
    ["an address that is another app's", () => [{ redirect_uri: BOT_BACK, state: STATE }]],
    ["two rows", () => [{ redirect_uri: PERSON_BACK, state: STATE }, { redirect_uri: PERSON_BACK, state: STATE }]],
    ["no list", () => null],
  ])("sends the browser nowhere when the database answers %s", async (_what, answer) => {
    const sb = world("owner", cancelled({ app_allow_refuse: answer }));
    const res = await call(sb, REFUSE);
    expect(res.status).toBe(500);
    await expect(res.text()).resolves.not.toContain("go_to");
  });

  it("says off from the database as off", async () => {
    const sb = world("owner", cancelled({ app_allow_refuse: () => fails("LXOFF") }));
    await expect(refused(await call(sb, REFUSE))).resolves.toEqual(refusal("off"));
  });

  it("is no route for an id that is none", async () => {
    const sb = world("owner", cancelled());
    expect((await call(sb, "/not-an-id/refuse")).status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });
});
