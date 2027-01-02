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
import { appAuthorizeRoutes } from "../connected-apps/oauth-authorize";
import { appKeySignature, appTokenKeyring, readAppTokenOfKind } from "../connected-apps/token";
import type { AppEnv } from "../context";
import { EMAIL_URL, sendKey, sentEmail } from "../test/email-support";
import { buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { APP_REQUEST_REFUSALS, appRequestRoutes } from "./app-requests";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  const person = {
    ...structuredClone(sample.SAMPLE_PERSON_APP),
    redirect_uris: [...sample.SAMPLE_PERSON_APP.redirect_uris, "https://second.sample-assistant.com/api/mcp/callback"],
  };
  return { default: [person, structuredClone(sample.SAMPLE_BOT)] };
});

/** A second return address for the sample app for one person, so "the one it sent" is not "the first one it has". */
const SECOND_BACK = "https://second.sample-assistant.com/api/mcp/callback";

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
const CONNECTION_ID = "dddddddd-1111-4222-8333-444444444444";
const NUMBER_A = "bbbbbbbb-1111-4222-8333-444444444444";
const NUMBER_B = "cccccccc-1111-4222-8333-444444444444";
const [PERSON_BACK] = SAMPLE_PERSON_APP.redirect_uris;
const [BOT_BACK] = SAMPLE_BOT.redirect_uris;
/** What an app sends for PKCE: 43 characters. Sample text, not a secret. */
const CHALLENGE = "sample-challenge-".padEnd(43, "x");
const STATE = "sample state, with a comma";

/** What a ticket holds of a request: the app's values as `/oauth/authorize` checked them. */
const askedByPersonApp = {
  client_id: SAMPLE_PERSON_APP.client_id,
  redirect_uri: PERSON_BACK,
  scope: "tasks:read",
  state: STATE,
  code_challenge: CHALLENGE,
};
const askedByBot = { ...askedByPersonApp, client_id: SAMPLE_BOT.client_id, redirect_uri: BOT_BACK, scope: "contacts:read" };

const seconds = () => Math.floor(Date.now() / 1000);
/**
 * A ticket as this server signs one, holding whatever the test says, made `ago`
 * seconds back. Signed here by hand, so a test can put into one what the
 * server itself would never write.
 */
async function ticketOf(held: object, ago = 0, signedWith = keyring): Promise<string> {
  const written = { v: 1, at: seconds() - ago, id: "sample-ticket-id-00001", ...held };
  const body = spelled(new TextEncoder().encode(JSON.stringify(written)));
  return `${signedWith.active}.${body}.${await appKeySignature(signedWith, "allow-ticket", signedWith.active, body)}`;
}
/** The body the page sends: the ticket and nothing else. */
const handsOver = async (held: object, ago = 0) => ({ ticket: await ticketOf(held, ago) });

const storedForPerson = [{ registered_app: SAMPLE_PERSON_APP.id, for_person: true, redirect_uri: PERSON_BACK }];
const storedForBot = [{ registered_app: SAMPLE_BOT.id, for_person: false, redirect_uri: BOT_BACK }];
/** What the database says would stop a press: nothing, unless a word is named. */
const stands = (by: unknown = null, over: Record<string, unknown> = {}) => [
  { stopped: by !== null, stopped_by: by, ...over },
];
const goesBack = (redirect: unknown = PERSON_BACK, state: unknown = STATE) => [
  { connection_id: CONNECTION_ID, redirect_uri: redirect, state },
];
/** What the press wrote down for the person who pressed and for the owner, as the database hands it over. */
const NOTICE_THEIRS = "eeeeeeee-1111-4222-8333-444444444444";
const NOTICE_OWNERS = "ffffffff-1111-4222-8333-444444444444";
const written = (over: Record<string, unknown> = {}) => [
  { id: NOTICE_THEIRS, email: "pressed@crew.test", locale: null, workspace: "Brightside  Plumbing", registered_app: SAMPLE_PERSON_APP.id, for_person: true, pressed: true, member: "pressed@crew.test", ...over },
  { id: NOTICE_OWNERS, email: "owner@crew.test", locale: null, workspace: "Brightside  Plumbing", registered_app: SAMPLE_PERSON_APP.id, for_person: true, pressed: false, member: "pressed@crew.test", ...over },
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

/**
 * A press that goes through, for a person's own app, unless a step is replaced.
 * Two emails are written down for whichever connection is asked about, so a
 * test that expects none sent holds that nobody asked.
 */
const pressed = (over: Answers = {}): Answers => ({
  app_allow_read: () => storedForPerson,
  app_allow_standing: () => stands(),
  app_allow: () => goesBack(),
  app_notices_claim: () => written(),
  app_notices_told: ({ p_ids: ids }) => (ids as unknown[]).length,
  ...over,
});

interface People {
  /** Somebody said a change in this workspace was not theirs, and nothing changes until then. */
  changesStoppedUntil?: string;
}

/** The database's word for who lets an app in: yes, unless a test says another. */
const letsIn = (word: unknown = "go"): Answers => ({ app_let_in_seen: () => [{ word }] });

function world(role: string, rpc: Answers = {}, options: People = {}) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, role));
  const answers = { ...letsIn(), ...rpc };
  for (const [name, respond] of Object.entries(answers)) {
    sb.on("POST", `/rest/v1/rpc/${name}`, (req) => respond(req.body as Rpc));
  }
  // An email is sent once: the database keeps its key.
  sb.on("POST", "/rest/v1/rpc/api_claim_email_send", () => null);
  sb.on("POST", "/rest/v1/rpc/api_finish_email_send", () => null);
  sb.on("GET", "/rest/v1/companies", () => [
    { name: "Brightside  Plumbing", changes_stopped_until: options.changesStoppedUntil ?? null, timezone: "America/Toronto" },
  ]);
  return sb;
}

interface Sent {
  to: string[];
  subject: string;
  text: string;
}

type Counter = { limit: ReturnType<typeof vi.fn<(asked: { key: string }) => Promise<{ success: boolean }>>> };
const counter = (answer = true): Counter => ({ limit: vi.fn(async () => ({ success: answer })) });

interface CallOptions {
  env?: object;
  /** Headers a browser could add for itself, which name nobody to this server. */
  headers?: Record<string, string>;
  sent?: Sent[];
  /** An address the email service fails for, and where each try for it is noted. */
  failsFor?: string;
  failed?: Sent[];
}

async function call(sb: ReturnType<typeof world>, path: string, body?: unknown, options: CallOptions = {}) {
  stubFetch(jwksRoute(auth), sb.route, async (url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    const email = await sentEmail(request);
    if (email.to.includes(options.failsFor ?? "")) {
      options.failed?.push(email);
      // Refused, not busy: a busy service is tried again by itself, long after this test.
      return Response.json({ message: "sample failure" }, { status: 400 });
    }
    options.sent?.push(email);
    return Response.json({ MessageId: "email_1" });
  });
  // The emails follow the answer. The call is over when they are, so that none arrives in another test.
  const afterwards: Promise<unknown>[] = [];
  const res = await app.request(
    `/v1/app-requests${path}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await auth.token()}`,
        "X-Company-Id": COMPANY_ID,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...options.headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    options.env ?? env,
    { waitUntil: (work: Promise<unknown>) => void afterwards.push(work), passThroughOnException: () => {}, props: {} },
  );
  await Promise.all(afterwards);
  return res;
}

/** The steps that reached the database, but for the sign-in's own and the two that keep an email from going twice. */
const reached = (sb: ReturnType<typeof world>) =>
  sb.calls
    .filter((one) => one.path.startsWith("/rest/v1/rpc/") && !/api_(authorize_request|claim_email_send|finish_email_send)$/.test(one.path))
    // Who lets an app in is asked on every route, and has its own tests.
    .filter((one) => !one.path.endsWith("/app_let_in_seen"))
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
      crew_apps_off: 403,
      ran_out: 410,
      numbers: 422,
      too_many_today: 409,
      too_many_at_once: 409,
      too_many_changes: 429,
      wait: 429,
      off: 503,
      busy: 503,
    });
    expect(Object.isFrozen(APP_REQUEST_REFUSALS)).toBe(true);
  });
});

describe("while nothing connects", () => {
  it.each([
    ["/look", askedByPersonApp],
    ["", askedByPersonApp],
    [ALLOW, EVERY_NUMBER],
    [REFUSE, undefined],
  ])("POST /v1/app-requests%s is not there without the keys of the check", async (path, body) => {
    const sb = world("owner", pressed({ app_allow_open: () => REQUEST_ID, app_allow_refuse: () => goesBack() }));
    const handed = body === askedByPersonApp ? await handsOver(body) : body;
    const res = await call(sb, path, handed, { env: completeEnv() });
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });
});

const LOOK = "/look";
const STORE = "";
/** Looking and storing read the ticket the same way. */
const BOTH = [[LOOK], [STORE]] as const;

describe("POST /v1/app-requests/look", () => {
  it("answers what the page shows for an app for one person, and stores nothing", async () => {
    const sb = world("admin", { app_allow_open: () => REQUEST_ID });
    const res = await call(sb, LOOK, await handsOver(askedByPersonApp));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      request: {
        app: { id: SAMPLE_PERSON_APP.id, name: SAMPLE_PERSON_APP.name, kind: "person" },
        returns_to: "sample-assistant.com",
        scopes: ["tasks:read"],
        ends_at: expect.any(String),
      },
    });
    expect(reached(sb)).toEqual([]);
  });

  it("names the place this request returns to, which need not be the first the app has", async () => {
    const res = await call(world("owner"), LOOK, await handsOver({ ...askedByPersonApp, redirect_uri: SECOND_BACK }));
    await expect(res.json()).resolves.toMatchObject({ request: { returns_to: "second.sample-assistant.com" } });
  });

  it("answers a bot as a bot, with the place it returns to", async () => {
    const res = await call(world("owner"), LOOK, await handsOver(askedByBot));
    await expect(res.json()).resolves.toEqual({
      request: {
        app: { id: SAMPLE_BOT.id, name: SAMPLE_BOT.name, kind: "company" },
        returns_to: "connector.sample-automation.com",
        scopes: ["contacts:read"],
        ends_at: expect.any(String),
      },
    });
  });

  it("says when the link stops working: ten minutes after it was made, whenever it is looked at", async () => {
    const madeAt = seconds() - 125;
    const res = await call(world("owner"), LOOK, await handsOver(askedByPersonApp, 125));
    const { request } = await res.json<{ request: { ends_at: string } }>();
    expect([madeAt, madeAt + 1].map((at) => new Date((at + 600) * 1000).toISOString())).toContain(request.ends_at);
  });

  it("says no later end for a link one of our clocks dated ahead: the database counts from now", async () => {
    const res = await call(world("owner"), LOOK, await handsOver(askedByPersonApp, -25));
    const { request } = await res.json<{ request: { ends_at: string } }>();
    expect(Date.parse(request.ends_at)).toBeLessThanOrEqual(Date.now() + 600_000);
    expect(Date.parse(request.ends_at)).toBeGreaterThan(Date.now() + 590_000);
  });
});

describe("POST /v1/app-requests", () => {
  it("stores what an app for one person asked, for the person signed in, in their workspace, from this ticket", async () => {
    const sb = world("admin", { app_allow_open: () => REQUEST_ID });
    const ticket = await ticketOf(askedByPersonApp, 125);
    const madeAt = seconds() - 125;
    const res = await call(sb, STORE, { ticket });
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ request: { id: REQUEST_ID } });
    const [stored] = sentTo(sb, "app_allow_open") as [Record<string, string>];
    expect(stored).toEqual({
      p_registered_app: SAMPLE_PERSON_APP.id,
      p_client_id: SAMPLE_PERSON_APP.client_id,
      p_redirect_uri: PERSON_BACK,
      p_scopes: ["tasks:read"],
      p_code_challenge: CHALLENGE,
      p_audience: "mcp",
      p_state: STATE,
      p_for_person: true,
      p_person_id: auth.subject,
      p_company_id: COMPANY_ID,
      p_ticket_hash: await sha256(ticket),
      p_asked_at: expect.any(String),
    });
    // When the link was made, not when it was stored: the ten minutes run from there.
    expect([madeAt, madeAt + 1].map((at) => new Date(at * 1000).toISOString())).toContain(stored.p_asked_at);
    expect(reached(sb)).toEqual(["app_allow_open"]);
  });

  it("stores from the ticket the door itself hands the page", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("the door fetches nothing"))));
    const asked = { ...askedByPersonApp, response_type: "code", code_challenge_method: "S256" };
    const door = await appAuthorizeRoutes.request(`http://localhost/oauth/authorize?${new URLSearchParams(asked).toString()}`, {}, env);
    const ticket = new URLSearchParams(new URL(door.headers.get("Location")!).hash.slice(1)).get("ticket")!;
    const sb = world("owner", { app_allow_open: () => REQUEST_ID });
    expect((await call(sb, LOOK, { ticket })).status).toBe(200);
    expect((await call(sb, STORE, { ticket })).status).toBe(201);
    expect(sentTo(sb, "app_allow_open")).toEqual([
      expect.objectContaining({ p_client_id: SAMPLE_PERSON_APP.client_id, p_state: STATE, p_ticket_hash: await sha256(ticket) }),
    ]);
  });

  it("stores the return address the app sent, which need not be the first it has", async () => {
    const sb = world("owner", { app_allow_open: () => REQUEST_ID });
    const res = await call(sb, STORE, await handsOver({ ...askedByPersonApp, redirect_uri: SECOND_BACK }));
    expect(res.status).toBe(201);
    expect(sentTo(sb, "app_allow_open")).toEqual([expect.objectContaining({ p_redirect_uri: SECOND_BACK })]);
  });

  it("stores a bot's request for somebody who runs the workspace, as a bot's", async () => {
    const sb = world("admin", { app_allow_open: () => REQUEST_ID });
    const res = await call(sb, STORE, await handsOver(askedByBot));
    expect(res.status).toBe(201);
    expect(sentTo(sb, "app_allow_open")).toEqual([
      expect.objectContaining({ p_registered_app: SAMPLE_BOT.id, p_for_person: false, p_audience: "public_api", p_redirect_uri: BOT_BACK }),
    ]);
  });

  it.each([
    ["LXOFF", "off", "300"],
    ["55P03", "busy", "5"],
    ["40P01", "busy", "5"],
    ["57014", "busy", "5"],
  ] as const)("says %s from the database as %s, to come back", async (code, word, wait) => {
    const sb = world("owner", { app_allow_open: () => fails(code) });
    const res = await call(sb, STORE, await handsOver(askedByPersonApp));
    expect(res.headers.get("Retry-After")).toBe(wait);
    await expect(refused(res)).resolves.toEqual(refusal(word));
  });

  it.each([
    // A ticket stores one request, and the database's ten minutes are the ones that hold.
    ["this request can no longer be answered", "ran_out"],
    // Taken off the team since the page opened.
    ["this person may not allow that here", "ask_an_admin"],
  ] as const)("says the database's \"%s\" as %s", async (sentence, word) => {
    const sb = world("owner", { app_allow_open: () => fails("23514", sentence) });
    await expect(refused(await call(sb, STORE, await handsOver(askedByPersonApp)))).resolves.toEqual(refusal(word));
  });

  it("fails on anything else the database says, and never repeats its sentence", async () => {
    const sb = world("owner", { app_allow_open: () => fails("23514", `sample sentence about ${STATE}`) });
    const res = await call(sb, STORE, await handsOver(askedByPersonApp));
    expect(res.status).toBe(500);
    await expect(res.text()).resolves.not.toContain("sample sentence");
    // Not in what is written down either: the sentence can quote what an app sent.
    expect(failure()).toEqual(["app_allow_open failed (23514)"]);
  });

  it("writes down no code of the database's that is not one", async () => {
    const sb = world("owner", { app_allow_open: () => fails("23514 and more") });
    expect((await call(sb, STORE, await handsOver(askedByPersonApp))).status).toBe(500);
    expect(failure()).toEqual(["app_allow_open failed (unknown)"]);
  });

  it.each([[null], ["not an id"], [[REQUEST_ID]], [REQUEST_ID.toUpperCase()]])("fails when the database answers %j for the request", async (answer) => {
    const sb = world("owner", { app_allow_open: () => answer });
    expect((await call(sb, STORE, await handsOver(askedByPersonApp))).status).toBe(500);
    expect(failure()).toEqual(["app_allow_open did not answer a request"]);
  });
});

describe.each(BOTH)("what POST /v1/app-requests%s takes", (path) => {
  const sbFor = (role: string) => world(role, { app_allow_open: () => REQUEST_ID });
  const took = path === LOOK ? 200 : 201;

  it("takes a ticket up to the end of its ten minutes, and none after", async () => {
    expect((await call(sbFor("owner"), path, await handsOver(askedByPersonApp, 598))).status).toBe(took);
    const late = sbFor("owner");
    await expect(refused(await call(late, path, await handsOver(askedByPersonApp, 600)))).resolves.toEqual(refusal("ran_out"));
    expect(reached(late)).toEqual([]);
  });

  it("takes a ticket from a clock a little ahead of this one, and none from further ahead", async () => {
    expect((await call(sbFor("owner"), path, await handsOver(askedByPersonApp, -28))).status).toBe(took);
    const ahead = sbFor("owner");
    await expect(refused(await call(ahead, path, await handsOver(askedByPersonApp, -32)))).resolves.toEqual(refusal("link"));
    expect(reached(ahead)).toEqual([]);
  });

  it("takes every permission a ticket names that the app may still hold, and no other", async () => {
    const sb = sbFor("owner");
    const res = await call(sb, path, await handsOver({ ...askedByPersonApp, scope: "tasks:read made:up conversations:read" }));
    expect(res.status).toBe(took);
    // Looking answers them to the page, storing hands them to the database.
    const shown = (await res.json<{ request: { scopes?: string[] } }>()).request.scopes;
    const [stored] = sentTo(sb, "app_allow_open") as { p_scopes: string[] }[];
    expect(path === LOOK ? shown : stored.p_scopes).toEqual(["conversations:read", "tasks:read"]);
  });

  // D364: who lets an app in is the database's to say, whatever role the sign-in holds.
  it.each([
    ["ask_an_admin", "owner", askedByPersonApp],
    ["ask_an_admin", "member", askedByBot],
    ["crew_apps_off", "member", askedByPersonApp],
    ["crew_apps_off", "owner", askedByBot],
  ] as const)("says %s when the database does, to a %s, and stores nothing", async (word, role, asked) => {
    const sb = world(role, { ...letsIn(word), app_allow_open: () => REQUEST_ID });
    await expect(refused(await call(sb, path, await handsOver(asked)))).resolves.toEqual(refusal(word));
    expect(reached(sb)).toEqual([]);
  });

  it("stores nothing when asking who lets it in fails", async () => {
    const sb = world("owner", { app_let_in_seen: () => Response.json({ code: "42501", message: "sample" }, { status: 400 }), app_allow_open: () => REQUEST_ID });
    expect((await call(sb, path, await handsOver(askedByPersonApp))).status).toBe(500);
    expect(reached(sb)).toEqual([]);
  });

  it.each(["member", "read_only", "bookkeeper"])("goes on for a %s the database says yes to", async (role) => {
    expect((await call(sbFor(role), path, await handsOver(askedByPersonApp))).status).toBe(took);
  });

  it.each([
    ["a person's own app", askedByPersonApp, true],
    ["a bot", askedByBot, false],
  ])("asks for who is signed in, in the workspace they are in, about %s", async (_, asked, forPerson) => {
    const sb = sbFor("owner");
    expect((await call(sb, path, await handsOver(asked))).status).toBe(took);
    expect(sentTo(sb, "app_let_in_seen")).toEqual([
      { p_company_id: COMPANY_ID, p_person_id: auth.subject, p_for_person: forPerson },
    ]);
  });

  it.each([
    ["no row", []],
    ["two rows", [{ word: "go" }, { word: "go" }]],
    ["a word it does not know", [{ word: "yes" }]],
    ["no word", [{}]],
    ["a word that is true", [{ word: true }]],
  ])("throws on %s from the database, and stores nothing", async (_, answer) => {
    const sb = world("owner", { app_let_in_seen: () => answer, app_allow_open: () => REQUEST_ID });
    expect((await call(sb, path, await handsOver(askedByPersonApp))).status).toBe(500);
    expect(reached(sb)).toEqual([]);
  });

  // Signed by us, and no longer a request an app of ours could make: the app or its record changed within the ten minutes.
  it.each([
    ["an app that is not on our list", { client_id: "https://elsewhere.example/client.json" }],
    ["an address that is not the app's own", { redirect_uri: BOT_BACK }],
    ["an address that only starts like the app's own", { redirect_uri: `${PERSON_BACK}/more` }],
    ["only permissions the app may not hold", { scope: "contacts:write" }],
    ["a way to check the code that is not a SHA-256", { code_challenge: "plain" }],
    ["a state that cannot be given back as it came", { state: "two\nlines" }],
    ["a state of nothing", { state: "" }],
  ])("takes no ticket that holds %s, and sends the browser nowhere", async (_what, change) => {
    const sb = sbFor("owner");
    const res = await call(sb, path, await handsOver({ ...askedByPersonApp, ...change }));
    const body = await res.text();
    expect({ status: res.status, body: JSON.parse(body) as unknown }).toEqual({ status: 422, body: { refused: "link" } });
    expect(reached(sb)).toEqual([]);
  });

  it("takes nothing that is not a ticket this server signed", async () => {
    const ticket = await ticketOf(askedByPersonApp);
    const [number, body, signature] = ticket.split(".");
    const other = appTokenKeyring({ APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(2) }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" })!;
    const handed = [
      "",
      "sample",
      // The values by themselves, as the page once got them.
      JSON.stringify(askedByPersonApp),
      `${number}.${body}`,
      `${number}.${body}.${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`,
      // Signed with a key that is not in our list, under a number that is.
      await ticketOf(askedByPersonApp, 0, other),
      `2.${body}.${signature}`,
    ];
    for (const one of handed) {
      const sb = sbFor("owner");
      await expect(refused(await call(sb, path, { ticket: one })), one).resolves.toEqual(refusal("link"));
      expect(reached(sb)).toEqual([]);
    }
  });

  it.each([
    ["a name beside the ticket", async () => ({ ...(await handsOver(askedByPersonApp)), redirect_uri: BOT_BACK })],
    ["a ticket that is a list", async () => ({ ticket: [await ticketOf(askedByPersonApp)] })],
    ["the values with no ticket", async () => askedByPersonApp],
    ["a list", async () => [await handsOver(askedByPersonApp)]],
  ])("does not read %s", async (_what, body) => {
    const sb = sbFor("owner");
    const res = await call(sb, path, await body());
    expect(res.status).toBe(422);
    // Not read at all, which is another answer than a ticket read and found wrong.
    await expect(res.json()).resolves.not.toHaveProperty("refused");
    expect(reached(sb)).toEqual([]);
  });

  it("says what is wrong with the link first, to whoever hands it over", async () => {
    const sb = sbFor("member");
    await expect(refused(await call(sb, path, { ticket: "sample" }))).resolves.toEqual(refusal("link"));
    await expect(refused(await call(sb, path, await handsOver(askedByPersonApp, 600)))).resolves.toEqual(refusal("ran_out"));
    await expect(refused(await call(sb, path, await handsOver({ ...askedByPersonApp, redirect_uri: BOT_BACK })))).resolves.toEqual(refusal("link"));
  });

  it("counts every open for the person, before it reads what the page handed over", async () => {
    const ten = counter();
    const sb = sbFor("admin");
    await call(sb, path, await handsOver(askedByPersonApp), { env: { ...env, APP_COUNT_10_PER_MINUTE: ten } });
    await call(sb, path, { nothing: "of ours" }, { env: { ...env, APP_COUNT_10_PER_MINUTE: ten } });
    expect(ten.limit.mock.calls.map(([one]) => one.key)).toEqual([`allow_page_opens:${auth.subject}`, `allow_page_opens:${auth.subject}`]);
  });

  it("past the count, reads nothing and says to wait a minute", async () => {
    const sb = sbFor("owner");
    const res = await call(sb, path, await handsOver(askedByPersonApp), { env: { ...env, APP_COUNT_10_PER_MINUTE: counter(false) } });
    expect(res.headers.get("Retry-After")).toBe("60");
    await expect(refused(res)).resolves.toEqual(refusal("wait"));
    expect(reached(sb)).toEqual([]);
  });
});

describe("what is counted for the person", () => {
  it("is the open, and not the answer to a request: each answers one open, which was counted", async () => {
    const ten = counter(false);
    const counted = { env: { ...env, APP_COUNT_10_PER_MINUTE: ten } };
    expect((await call(world("owner", pressed()), ALLOW, EVERY_NUMBER, counted)).status).toBe(200);
    const cancelled = world("owner", { app_allow_read: () => storedForPerson, app_allow_refuse: () => [{ redirect_uri: PERSON_BACK, state: STATE }] });
    expect((await call(cancelled, REFUSE, undefined, counted)).status).toBe(200);
    expect(ten.limit).not.toHaveBeenCalled();
  });
});

describe("POST /v1/app-requests/:id/allow", () => {
  it("lets an app for one person in: asked as stored, proved, and the browser goes to the app with a code", async () => {
    const sb = world("admin", pressed());
    const res = await call(sb, ALLOW, EVERY_NUMBER);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const { go_to: goTo } = await res.json<{ go_to: string }>();
    const code = new URL(goTo).searchParams.get("code")!;
    // The whole address, letter for letter: the app's own, then the code, the state and who answers, each once.
    expect(goTo).toBe(`${PERSON_BACK}?${new URLSearchParams({ code, state: STATE, iss: env.API_ORIGIN }).toString()}`);
    await expect(readAppTokenOfKind(keyring, code, "code")).resolves.toMatchObject({ hash: await sha256(code) });

    // The database is asked what would stop the press, and then the press: both for this sign-in.
    // Then what the press wrote down for that connection is sent, and said to have gone.
    expect(reached(sb)).toEqual(["app_allow_read", "app_allow_standing", "app_allow", "app_notices_claim", "app_notices_told"]);
    const whose = { p_request_id: REQUEST_ID, p_person_id: auth.subject, p_company_id: COMPANY_ID };
    expect(sentTo(sb, "app_allow_read")).toEqual([whose]);
    expect(sentTo(sb, "app_allow_standing")).toEqual([{ ...whose, p_session_id: auth.sessionId }]);
    expect(sentTo(sb, "app_allow")).toEqual([
      { ...whose, p_session_id: auth.sessionId, p_all_numbers: true, p_number_ids: [], p_code_hash: await sha256(code) },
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
    expect((await call(sb, ALLOW, EVERY_NUMBER)).status).toBe(200);
    expect(sentTo(sb, "app_allow")).toEqual([expect.objectContaining({ p_all_numbers: true, p_number_ids: [] })]);
  });

  // A press says one thing. "Every number" with a list beside it is two, and the list must not be the one dropped.
  it.each([
    ["a bot: some numbers and none chosen", storedForBot, { all_numbers: false, number_ids: [] }],
    ["a bot: every number and a list as well", storedForBot, { all_numbers: true, number_ids: [NUMBER_A] }],
    ["a person's app: a list of numbers", storedForPerson, { all_numbers: false, number_ids: [NUMBER_A] }],
    ["a person's app: some numbers and none chosen", storedForPerson, { all_numbers: false, number_ids: [] }],
    ["a person's app: every number and a list as well", storedForPerson, { all_numbers: true, number_ids: [NUMBER_A] }],
  ])("does not press for %s", async (_what, stored, body) => {
    const sb = world("owner", pressed({ app_allow_read: () => stored }));
    await expect(refused(await call(sb, ALLOW, body))).resolves.toEqual(refusal("numbers"));
    expect(reached(sb)).toEqual(["app_allow_read"]);
  });

  it.each([
    ["ask_an_admin", storedForPerson],
    ["ask_an_admin", storedForBot],
    ["crew_apps_off", storedForPerson],
  ] as const)("does not press when the database says %s, whichever kind of app it is", async (word, stored) => {
    const sb = world("owner", pressed({ ...letsIn(word), app_allow_read: () => stored }));
    await expect(refused(await call(sb, ALLOW, EVERY_NUMBER))).resolves.toEqual(refusal(word));
    expect(reached(sb)).toEqual(["app_allow_read"]);
  });

  it.each([
    ["a person's own app", storedForPerson, true],
    ["a bot", storedForBot, false],
  ])("asks whether this person lets in %s, as the request was stored", async (_, stored, forPerson) => {
    const sb = world("member", pressed({ app_allow_read: () => stored }));
    await call(sb, ALLOW, EVERY_NUMBER);
    expect(sentTo(sb, "app_let_in_seen")).toEqual([
      { p_company_id: COMPANY_ID, p_person_id: auth.subject, p_for_person: forPerson },
    ]);
  });

  it("asks about who is signed in and the workspace they are in, whatever else the request names", async () => {
    const other = "9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
    const sb = world("member", pressed());
    const named = { "X-User-Id": other, "X-Person-Id": other };
    await call(sb, `${ALLOW}?company_id=${other}&person_id=${other}&user_id=${other}`, EVERY_NUMBER, { headers: named });
    expect(sentTo(sb, "app_let_in_seen")).toEqual([
      { p_company_id: COMPANY_ID, p_person_id: auth.subject, p_for_person: true },
    ]);
  });

  it.each(["42501", "23514", "XX000"])("does not press when asking who lets it in fails (%s)", async (code) => {
    const sb = world("owner", pressed({ app_let_in_seen: () => Response.json({ code, message: "sample" }, { status: 400 }) }));
    expect((await call(sb, ALLOW, EVERY_NUMBER)).status).toBe(500);
    expect(reached(sb)).toEqual(["app_allow_read"]);
  });

  it("presses for a crew member the database says yes to, and throws on a word it does not know", async () => {
    const crew = world("member", pressed());
    expect((await call(crew, ALLOW, EVERY_NUMBER)).status).toBe(200);
    const odd = world("member", pressed({ ...letsIn("maybe") }));
    expect((await call(odd, ALLOW, EVERY_NUMBER)).status).toBe(500);
    expect(reached(odd)).toEqual(["app_allow_read"]);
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
    ["an app that has left our list since", () => [{ registered_app: "sample_gone", for_person: true, redirect_uri: PERSON_BACK }]],
    ["a return address the app holds no more", () => [{ registered_app: SAMPLE_PERSON_APP.id, for_person: true, redirect_uri: "https://sample-assistant.com/old" }]],
    ["a return address that is another app's", () => [{ registered_app: SAMPLE_PERSON_APP.id, for_person: true, redirect_uri: BOT_BACK }]],
    ["no return address", () => [{ registered_app: SAMPLE_PERSON_APP.id, for_person: true }]],
  ])("says the request ran out for %s", async (_what, read) => {
    const sb = world("owner", pressed({ app_allow_read: read }));
    await expect(refused(await call(sb, ALLOW, EVERY_NUMBER))).resolves.toEqual(refusal("ran_out"));
    expect(reached(sb)).toEqual(["app_allow_read"]);
  });

  it.each([
    ["a bot stored as a person's app", () => [{ ...storedForBot[0], for_person: true }], NOT_OURS],
    ["a person's app stored as a bot", () => [{ ...storedForPerson[0], for_person: false }], NOT_OURS],
    ["a row that does not say whose", () => [{ ...storedForPerson[0], for_person: undefined }], NOT_OURS],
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

  describe("what the database says would stop the press, asked before a code is made", () => {
    const BEFORE_THE_PRESS = ["app_allow_read", "app_allow_standing"];

    it.each([["ran_out"], ["ask_an_admin"], ["too_many_today"], ["too_many_at_once"], ["too_many_changes"]] as const)(
      "does not press when it says %s, and says the same word",
      async (word) => {
        const sb = world("owner", pressed({ app_allow_standing: () => stands(word) }));
        await expect(refused(await call(sb, ALLOW, EVERY_NUMBER))).resolves.toEqual(refusal(word));
        expect(reached(sb)).toEqual(BEFORE_THE_PRESS);
      },
    );

    it.each([
      ["email", "confirmation_code_required"],
      ["authenticator", "mfa_reprove_required"],
    ])("does not press until this sign-in has given its proof for this request (%s), and says what it is for", async (missing, code) => {
      const sb = world("owner", pressed({ app_allow_standing: () => stands(missing) }));
      const res = await call(sb, ALLOW, EVERY_NUMBER);
      expect(res.status).toBe(403);
      expect((await res.json<{ error: { code: string; prove?: string } }>()).error).toMatchObject({ code, prove: "connect_app" });
      expect(reached(sb)).toEqual(BEFORE_THE_PRESS);
    });

    it("tells a workspace that pressed too often when its next hour starts", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-02T10:59:30Z") });
      try {
        const sb = world("owner", pressed({ app_allow_standing: () => stands("too_many_changes") }));
        expect((await call(sb, ALLOW, EVERY_NUMBER)).headers.get("Retry-After")).toBe("30");
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not press while changes are stopped, and says until when as every stopped change does", async () => {
      const until = new Date(Date.now() + 3_600_000).toISOString();
      const sb = world("owner", pressed({ app_allow_standing: () => stands("changes_stopped") }), {
        changesStoppedUntil: until,
      });
      const res = await call(sb, ALLOW, EVERY_NUMBER);
      expect(res.status).toBe(409);
      expect((await res.json<{ error: { code: string; message_key?: string } }>()).error).toMatchObject({
        code: "conflict",
        message_key: "apiRefusals.changesStopped",
      });
      expect(reached(sb)).toEqual(BEFORE_THE_PRESS);
    });

    it.each([
      ["is over by the time it is read", new Date(Date.now() - 1000).toISOString()],
      ["is no longer written down", undefined],
    ])("says to try again when the stop %s", async (_when, until) => {
      const sb = world("owner", pressed({ app_allow_standing: () => stands("changes_stopped") }), {
        changesStoppedUntil: until,
      });
      await expect(refused(await call(sb, ALLOW, EVERY_NUMBER))).resolves.toEqual(refusal("busy"));
      expect(reached(sb)).toEqual(BEFORE_THE_PRESS);
    });

    const NOT_UNDERSTOOD = "app_allow_standing answered a row this server does not understand";
    it.each([
      ["no row", () => [], "app_allow_standing did not answer one row"],
      ["two rows", () => [...stands(), ...stands()], "app_allow_standing did not answer one row"],
      ["a word it does not know", () => stands("too_many_apps"), NOT_UNDERSTOOD],
      ["a word of the page's that is not the database's to say", () => stands("link"), NOT_UNDERSTOOD],
      ["a word that is no text", () => stands(7), NOT_UNDERSTOOD],
      ["a word in a list", () => stands(["ran_out"]), NOT_UNDERSTOOD],
      ["a word, and that nothing stops it", () => stands("ran_out", { stopped: false }), NOT_UNDERSTOOD],
      ["no word, and that something stops it", () => stands(null, { stopped: true }), NOT_UNDERSTOOD],
      ["no word, and not whether anything stops it", () => stands(null, { stopped: null }), NOT_UNDERSTOOD],
      ["a row that does not say whether anything stops it", () => [{ stopped_by: null }], NOT_UNDERSTOOD],
      ["a row with no word at all", () => [{ stopped: false }], NOT_UNDERSTOOD],
      [
        "the row of before",
        () => [{ known: true, makes_a_connection: true, takes_a_place: true, connected_today: 0, at_work: 0 }],
        NOT_UNDERSTOOD,
      ],
    ])("fails when the database answers %s", async (_what, standing, why) => {
      const sb = world("owner", pressed({ app_allow_standing: standing }));
      expect((await call(sb, ALLOW, EVERY_NUMBER)).status).toBe(500);
      expect(failure()).toEqual([why]);
      expect(reached(sb)).toEqual(BEFORE_THE_PRESS);
    });

    it.each([["LXOFF", "off"], ["57014", "busy"]] as const)("says %s from the database as %s", async (code, word) => {
      const sb = world("owner", pressed({ app_allow_standing: () => fails(code) }));
      await expect(refused(await call(sb, ALLOW, EVERY_NUMBER))).resolves.toEqual(refusal(word));
    });
  });

  it("says that changes are stopped when the press itself says so, and sends no email", async () => {
    const sent: Sent[] = [];
    const sb = world("owner", pressed({ app_allow: () => fails("23514", "this workspace takes no such change for now") }), {
      changesStoppedUntil: new Date(Date.now() + 3_600_000).toISOString(),
    });
    const res = await call(sb, ALLOW, EVERY_NUMBER, { sent });
    expect(res.status).toBe(409);
    expect((await res.json<{ error: { message_key?: string } }>()).error.message_key).toBe("apiRefusals.changesStopped");
    expect(sent).toEqual([]);
  });

  it.each([
    ["this press takes proof by emailed code", "confirmation_code_required"],
    ["this press takes proof by authenticator", "mfa_reprove_required"],
  ])("asks for the proof the press itself says it takes (%j)", async (sentence, code) => {
    const sent: Sent[] = [];
    const sb = world("owner", pressed({ app_allow: () => fails("23514", sentence) }));
    const res = await call(sb, ALLOW, EVERY_NUMBER, { sent });
    expect(res.status).toBe(403);
    expect((await res.json<{ error: { code: string; prove?: string } }>()).error).toMatchObject({ code, prove: "connect_app" });
    expect(sent).toEqual([]);
  });

  it.each([
    ["this request can no longer be answered", "ran_out"],
    ["this person may not allow that here", "ask_an_admin"],
    ["this person has connected too many apps today", "too_many_today"],
    ["this person has too many apps connected", "too_many_at_once"],
    ["this workspace has made too many changes that take proof this hour", "too_many_changes"],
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
    ["no state", () => goesBack(PERSON_BACK, null)],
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
    const stored = [{ ...storedForPerson[0], redirect_uri: SECOND_BACK }];
    const sb = world("owner", pressed({ app_allow_read: () => stored, app_allow: () => goesBack(SECOND_BACK) }));
    const { go_to: goTo } = await (await call(sb, ALLOW, EVERY_NUMBER)).json<{ go_to: string }>();
    expect(goTo.startsWith(`${SECOND_BACK}?code=`)).toBe(true);
  });

  describe("the email", () => {
    const told = (sb: ReturnType<typeof world>) => sentTo(sb, "app_notices_told");
    /** What was reported as gone wrong with the emails, so that somebody hears of it. */
    const reports = () => {
      const said = vi.spyOn(console, "error").mockImplementation(() => {});
      return () => said.mock.calls.filter(([what]) => what === "app-connected-notice:").map(([, why]) => String(why));
    };
    afterEach(() => vi.restoreAllMocks());

    it("sends what the press wrote down for this connection, says which went, and never carries the code", async () => {
      const sent: Sent[] = [];
      const reported = reports();
      const sb = world("admin", pressed());
      const res = await call(sb, ALLOW, EVERY_NUMBER, { sent });
      expect(reported()).toEqual([]);
      const code = new URL((await res.json<{ go_to: string }>()).go_to).searchParams.get("code")!;
      // Only this connection's, and only what no server tried yet: the task has the rest.
      expect(sentTo(sb, "app_notices_claim")).toEqual([{ p_limit: 50, p_connection_id: CONNECTION_ID }]);
      expect(sent.map((one) => [one.to.join(","), one.subject])).toEqual([
        ["pressed@crew.test", "Sample Assistant is now connected to your Loonext account"],
        ["owner@crew.test", "Sample Assistant is now connected to an account in Brightside Plumbing"],
      ]);
      expect(told(sb)).toEqual([{ p_ids: [NOTICE_THEIRS, NOTICE_OWNERS] }]);
      // Each is sent once whoever tries it again: its key is the row's own.
      expect(sentTo(sb, "api_claim_email_send")).toEqual([
        { p_key: sendKey(`app-connected:${NOTICE_THEIRS}`, "pressed@crew.test") },
        { p_key: sendKey(`app-connected:${NOTICE_OWNERS}`, "owner@crew.test") },
      ]);
      expect(JSON.stringify([sent, sb.calls.filter((one) => /notices|email/.test(one.path))])).not.toContain(code);
    });

    it.each([
      [NOTICE_THEIRS, "pressed@crew.test", NOTICE_OWNERS],
      [NOTICE_OWNERS, "owner@crew.test", NOTICE_THEIRS],
    ])("leaves an email that did not go written down, and says only the other went (%s)", async (_id, address, other) => {
      const sent: Sent[] = [];
      const failed: Sent[] = [];
      const reported = reports();
      const sb = world("admin", pressed());
      const res = await call(sb, ALLOW, EVERY_NUMBER, { sent, failed, failsFor: address });
      expect(res.status).toBe(200);
      expect(reported()).toHaveLength(1);
      expect([sent.length, failed.length]).toEqual([1, 1]);
      expect(failed[0].to).toEqual([address]);
      expect(told(sb)).toEqual([{ p_ids: [other] }]);
    });

    it("says nothing went when none did", async () => {
      const sb = world("admin", pressed({ app_notices_claim: () => written().slice(0, 1) }));
      const res = await call(sb, ALLOW, EVERY_NUMBER, { failsFor: "pressed@crew.test" });
      expect(res.status).toBe(200);
      expect(told(sb)).toEqual([]);
    });

    it.each([
      ["the emails cannot be asked for", { app_notices_claim: () => fails("57014") }, "app notices claim failed"],
      ["the database hands over rows it does not understand", { app_notices_claim: () => [{ ...written()[0], email: "" }] }, "app_notices_claim answered 1 rows"],
      ["the database hands over something that is no list", { app_notices_claim: () => ({ id: NOTICE_THEIRS }) }, "app_notices_claim answered no list"],
      ["it cannot say which went", { app_notices_told: () => fails("57014") }, "app notices told failed"],
      ["fewer are taken off than went", { app_notices_told: () => 1 }, "app_notices_told answered a number"],
    ] as [string, Answers, string][])("answers the press all the same when %s, and says so to us: the task sends what is written", async (_what, over, why) => {
      const reported = reports();
      const sb = world("admin", pressed(over));
      const res = await call(sb, ALLOW, EVERY_NUMBER);
      expect(res.status).toBe(200);
      await expect(res.json<{ go_to: string }>()).resolves.toMatchObject({ go_to: expect.stringContaining("code=") as unknown });
      expect(reported()).toEqual([expect.stringContaining(why)]);
    });

    it.each([
      ["no connection", [{ redirect_uri: PERSON_BACK, state: STATE }]],
      ["a connection that is no id", [{ connection_id: "sample", redirect_uri: PERSON_BACK, state: STATE }]],
      ["a connection that is null", [{ connection_id: null, redirect_uri: PERSON_BACK, state: STATE }]],
    ])("asks for no emails when the press answers %s, which would be everybody's", async (_what, answer) => {
      const sent: Sent[] = [];
      const reported = reports();
      const sb = world("admin", pressed({ app_allow: () => answer }));
      const res = await call(sb, ALLOW, EVERY_NUMBER, { sent });
      expect(res.status).toBe(200);
      expect(reached(sb)).toEqual(["app_allow_read", "app_allow_standing", "app_allow"]);
      expect(sent).toEqual([]);
      expect(reported()).toEqual([expect.stringContaining("app_allow answered no connection to tell people about")]);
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
    const sb = world("admin", cancelled());
    const res = await call(sb, REFUSE);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    await expect(res.json()).resolves.toEqual({
      go_to: `${PERSON_BACK}?${new URLSearchParams({ error: "access_denied", state: STATE, iss: env.API_ORIGIN }).toString()}`,
    });
    // No proof is asked to say no.
    expect(reached(sb)).toEqual(["app_allow_read", "app_allow_refuse"]);
    expect(sentTo(sb, "app_allow_refuse")).toEqual([
      { p_request_id: REQUEST_ID, p_person_id: auth.subject, p_company_id: COMPANY_ID },
    ]);
  });

  it.each(["ask_an_admin", "crew_apps_off"] as const)(
    "is not for somebody the database says %s to: it is asked to cancel nothing",
    async (word) => {
      const sb = world("owner", cancelled(letsIn(word)));
      await expect(refused(await call(sb, REFUSE))).resolves.toEqual(refusal(word));
      expect(reached(sb)).toEqual(["app_allow_read"]);
      expect(sentTo(sb, "app_let_in_seen")).toEqual([
        { p_company_id: COMPANY_ID, p_person_id: auth.subject, p_for_person: true },
      ]);
    },
  );

  it("asks about a bot as a bot: the kind is the stored request's", async () => {
    const sb = world("owner", cancelled({ app_allow_read: () => storedForBot }));
    await call(sb, REFUSE);
    expect(sentTo(sb, "app_let_in_seen")).toEqual([
      { p_company_id: COMPANY_ID, p_person_id: auth.subject, p_for_person: false },
    ]);
  });

  it("cancels nothing when asking who lets it in fails", async () => {
    const sb = world("owner", cancelled({ app_let_in_seen: () => Response.json({ code: "42501", message: "sample" }, { status: 400 }) }));
    expect((await call(sb, REFUSE)).status).toBe(500);
    expect(reached(sb)).toEqual(["app_allow_read"]);
  });

  it("is for a crew member the database says yes to", async () => {
    const sb = world("member", cancelled());
    expect((await call(sb, REFUSE)).status).toBe(200);
    expect(reached(sb)).toEqual(["app_allow_read", "app_allow_refuse"]);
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
