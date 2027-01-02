/**
 * A workspace's own app: the presses that make one, change what it may do,
 * give it a new token, rename it and remove it. The router behind the real
 * sign-in and workspace checks, over a stubbed database.
 *
 * What is held here is what must never happen: a rule decided by this server,
 * an answer of the database's believed when it has another shape, a token kept
 * or shown anywhere but in the answer that made it, a press that names
 * somebody else, and a word passed on that the page has no sentence for.
 */
import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { appTokenKeyring, hashOf, readAppTokenOfKind } from "../connected-apps/token";
import type { AppEnv } from "../context";
import { buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { COMPANY_APP_REFUSALS, companyAppRoutes } from "./company-apps";

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));

const settings = { APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(1) }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" };
const env = { ...completeEnv(), ...settings };

const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const CREW_ID = "99999999-1111-4222-8333-444444444444";
const APP_ID = "eeeeeeee-1111-4222-8333-444444444444";
const CONNECTION_ID = "aaaaaaaa-1111-4222-8333-444444444444";
const NUMBER_A = "bbbbbbbb-1111-4222-8333-444444444444";
const NUMBER_B = "bbbbbbbb-2222-4222-8333-444444444444";
const other = "77777777-1111-4222-8333-444444444444";

let auth: TestAuth;
/** What a step threw. The answer to it says nothing, so the test reads it here. */
const thrown: Error[] = [];
const app = new Hono<AppEnv>();
app.use("*", async (c, next) => {
  await next();
  if (c.error) thrown.push(c.error);
});
app.route("/", buildTestApp(companyAppRoutes));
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

function world(role: string, rpc: Answers = {}, changesStoppedUntil: string | null = null) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, role));
  for (const [name, respond] of Object.entries(rpc)) {
    sb.on("POST", `/rest/v1/rpc/${name}`, (req) => respond(req.body as Rpc));
  }
  sb.on("GET", "/rest/v1/companies", () => [{ changes_stopped_until: changesStoppedUntil, timezone: "America/Toronto" }]);
  return sb;
}

async function call(
  sb: ReturnType<typeof world>,
  path: string,
  body?: unknown,
  over: object = env,
  more: { method?: string; headers?: Record<string, string> } = {},
) {
  stubFetch(jwksRoute(auth), sb.route);
  return app.request(
    `/v1/company-apps${path}`,
    {
      method: more.method ?? "POST",
      headers: {
        ...more.headers,
        Authorization: `Bearer ${await auth.token()}`,
        "X-Company-Id": COMPANY_ID,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    over,
    { waitUntil: () => {}, passThroughOnException: () => {}, props: {} },
  );
}

/** The steps that reached the database, but for the sign-in's own. */
const reached = (sb: ReturnType<typeof world>) =>
  sb.calls
    .filter((one) => one.path.startsWith("/rest/v1/rpc/") && !one.path.endsWith("api_authorize_request"))
    .map((one) => one.path.slice("/rest/v1/rpc/".length));
const sentTo = (sb: ReturnType<typeof world>, step: string) =>
  sb.find("POST", `/rest/v1/rpc/${step}`).map((one) => one.body as Rpc);

/** The database failing the way PostgREST says it. */
const fails = (code: string, message = "sample failure") =>
  Response.json({ code, message, details: null, hint: null }, { status: 400 });

/** Somebody else, somewhere else, named every way an address and a header can. */
const NAMING_SOMEBODY_ELSE = {
  query: `?as=${CREW_ID}&person=${CREW_ID}&person_id=${CREW_ID}&p_person_id=${CREW_ID}&user_id=${CREW_ID}&company=${other}&company_id=${other}&p_company_id=${other}&id=${other}&p_company_app_id=${other}&session_id=${other}&p_session_id=${other}`,
  headers: { "X-Person-Id": CREW_ID, "X-User-Id": CREW_ID, "X-As": CREW_ID, "X-Session-Id": other },
};

/** When a sample app ends: thirty days on. */
const ENDS = new Date(Date.now() + 30 * 86_400_000).toISOString();

/** What the page sends to make one: a sample that reads customers on one number. */
const making = (over: Rpc = {}) => ({
  name: "Booking helper",
  scopes: ["contacts:read"],
  all_numbers: false,
  number_ids: [NUMBER_A],
  expires_at: null,
  ...over,
});
const { name: _name, ...sampleAccess } = making();
const giving = (over: Rpc = {}) => ({ ...sampleAccess, ...over });

/** The one row `company_app_make` answers. */
const madeRow = (word: string, over: Rpc = {}) => [
  { word, company_app_id: word === "done" ? APP_ID : null, connection_id: word === "done" ? CONNECTION_ID : null, ...over },
];

/** The five presses: where each goes, what it sends, the step it asks, and the step's answer when it is done. */
const PRESSES = [
  { what: "making one", path: "", body: making(), step: "company_app_make", done: madeRow("done"), status: 201 },
  { what: "changing what it may do", path: `/${APP_ID}/access`, body: giving(), step: "company_app_give", done: "done", status: 204 },
  { what: "a new token", path: `/${APP_ID}/token`, body: undefined, step: "company_app_new_token", done: "done", status: 200 },
  { what: "another name", path: `/${APP_ID}/name`, body: { name: "Late desk" }, step: "company_app_name_set", done: "done", status: 204 },
  { what: "removing it", path: `/${APP_ID}/remove`, body: undefined, step: "company_app_remove", done: "done", status: 204 },
] as const;
/** The three that give something, and so ask what a press on Allow asks. */
const GIVING = PRESSES.filter((press) => ["company_app_make", "company_app_give", "company_app_new_token"].includes(press.step));
/** What a step answers with a word alone: the row for making, the word for the others. */
const answering = (step: string, word: string) => (step === "company_app_make" ? madeRow(word) : word);

describe("what a refusal is told with", () => {
  it("is a word and a status, and only what can work later says to come back", () => {
    expect(COMPANY_APP_REFUSALS).toEqual({
      gone: 404,
      not_yours: 403,
      name_taken: 409,
      name: 422,
      numbers: 422,
      too_many_today: 409,
      too_many_apps: 409,
      too_many_changes: 429,
      busy: 503,
    });
    expect(Object.isFrozen(COMPANY_APP_REFUSALS)).toBe(true);
  });
});

describe("while nothing connects", () => {
  it.each(PRESSES)("$what is not there without the keys of the check", async ({ path, body, step, done }) => {
    const sb = world("owner", { [step]: () => done });
    const res = await call(sb, path, body, completeEnv());
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });

  it("holds the keys this test runs with to be keys", () => {
    expect(appTokenKeyring(completeEnv())).toBeNull();
    expect(appTokenKeyring(env)).not.toBeNull();
  });
});

describe("every press", () => {
  it.each(PRESSES)("$what asks its one step, for the person and the workspace of the request", async ({ path, body, step, done, status }) => {
    const sb = world("owner", { [step]: () => done });
    const res = await call(sb, path, body);
    expect(res.status).toBe(status);
    expect(reached(sb)).toEqual([step]);
    const [sent] = sentTo(sb, step);
    expect(sent).toMatchObject({ p_company_id: COMPANY_ID, p_person_id: auth.subject });
    // The app of the address, but where one is made.
    expect(sent.p_company_app_id).toBe(step === "company_app_make" ? undefined : APP_ID);
  });

  it.each(GIVING)("$what hands the database the sign-in it came with, for the proof", async ({ path, body, step, done }) => {
    const sb = world("owner", { [step]: () => done });
    await call(sb, path, body);
    expect(sentTo(sb, step)[0].p_session_id).toBe(auth.sessionId);
  });

  it.each(PRESSES)("$what asks for nobody, nowhere and no sign-in that the address or a header names", async ({ path, body, step, done, status }) => {
    const sb = world("owner", { [step]: () => done });
    const res = await call(sb, `${path}${NAMING_SOMEBODY_ELSE.query}`, body, env, { headers: NAMING_SOMEBODY_ELSE.headers });
    expect(res.status).toBe(status);
    const [sent] = sentTo(sb, step);
    expect(sent).toMatchObject({ p_company_id: COMPANY_ID, p_person_id: auth.subject });
    expect(JSON.stringify(sent)).not.toContain(CREW_ID);
    expect(JSON.stringify(sent)).not.toContain(other);
  });

  it.each(PRESSES.filter((press) => press.body !== undefined))(
    "$what asks nothing of the database when somebody, a workspace or a sign-in is named beside it",
    async ({ path, body, step, done }) => {
      for (const naming of [{ person_id: CREW_ID }, { p_person_id: CREW_ID }, { company_id: other }, { p_company_id: other }, { p_session_id: other }, { id: other }]) {
        const sb = world("owner", { [step]: () => done });
        const res = await call(sb, path, { ...body, ...naming });
        expect(res.status).toBe(422);
        expect(reached(sb)).toEqual([]);
      }
    },
  );

  it.each(PRESSES)("$what asks the database whoever is signed in: this server decides nothing by role", async ({ path, body, step }) => {
    for (const role of ["owner", "admin", "member"]) {
      const sb = world(role, { [step]: () => answering(step, "not_yours") });
      const res = await call(sb, path, body);
      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toEqual({ refused: "not_yours" });
      expect(reached(sb)).toEqual([step]);
    }
  });

  it.each(PRESSES)("$what tells the page gone as the database said it", async ({ path, body, step }) => {
    const sb = world("owner", { [step]: () => answering(step, "gone") });
    const res = await call(sb, path, body);
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ refused: "gone" });
    expect(res.headers.get("Retry-After")).toBeNull();
  });

  it.each(PRESSES.flatMap((press) => ["55P03", "57014", "40P01"].map((code) => ({ ...press, code }))))(
    "$what says to come back in a moment when the database could not take the turn ($code)",
    async ({ path, body, step, code }) => {
      const sb = world("owner", { [step]: () => fails(code) });
      const res = await call(sb, path, body);
      expect(res.status).toBe(503);
      await expect(res.json()).resolves.toEqual({ refused: "busy" });
      expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    },
  );

  it.each(PRESSES)("$what throws with the database's code only when the database fails, whatever it says", async ({ path, body, step }) => {
    const sb = world("owner", { [step]: () => fails("23514", "a sample sentence of the database") });
    const res = await call(sb, path, body);
    expect(res.status).toBe(500);
    expect(failure()).toEqual([`${step} failed (23514)`]);
    await expect(res.text()).resolves.not.toContain("sample sentence");
  });

  it.each(PRESSES.filter((press) => press.step !== "company_app_make"))("$what is not there for an address that names no app", async ({ path, body, step, done }) => {
    const sb = world("owner", { [step]: () => done });
    const res = await call(sb, path.replace(APP_ID, "not-an-app"), body);
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });

  it.each(PRESSES.flatMap((press) => ["GET", "PUT", "PATCH", "DELETE"].map((method) => ({ ...press, method }))))(
    "$method where $what is pressed is not there",
    async ({ path, step, done, method }) => {
      const sb = world("owner", { [step]: () => done });
      const res = await call(sb, path, undefined, env, { method });
      expect(res.status).toBe(404);
      expect(reached(sb)).toEqual([]);
    },
  );
});

describe("the presses that give: making one, giving it more, a new token", () => {
  it.each(
    GIVING.flatMap((press) =>
      [
        ["email", "confirmation_code_required"],
        ["authenticator", "mfa_reprove_required"],
      ].map(([missing, code]) => ({ ...press, missing, code })),
    ),
  )("$what asks this sign-in for the proof the database says is owed ($missing), and says what it is for", async ({ path, body, step, missing, code }) => {
    const sb = world("owner", { [step]: () => answering(step, missing) });
    const res = await call(sb, path, body);
    expect(res.status).toBe(403);
    const answer = await res.text();
    expect(JSON.parse(answer).error).toMatchObject({ code, prove: "connect_app" });
    // The database asked for it. This server asks no question of its own about proof.
    expect(reached(sb)).toEqual([step]);
    // And no token leaves with a refusal.
    expect(answer).not.toContain("lnx_app");
  });

  it.each(GIVING)("$what tells a workspace that made too many changes when its next hour starts", async ({ path, body, step }) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-02T10:59:30Z") });
    try {
      const sb = world("owner", { [step]: () => answering(step, "too_many_changes") });
      const res = await call(sb, path, body === undefined ? undefined : { ...body, expires_at: null });
      expect(res.status).toBe(429);
      await expect(res.json()).resolves.toEqual({ refused: "too_many_changes" });
      expect(res.headers.get("Retry-After")).toBe("30");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(GIVING)("$what is not taken while changes are stopped, and says until when as every stopped change does", async ({ path, body, step }) => {
    const sb = world("owner", { [step]: () => answering(step, "changes_stopped") }, new Date(Date.now() + 3_600_000).toISOString());
    const res = await call(sb, path, body);
    expect(res.status).toBe(409);
    expect((await res.json<{ error: { code: string; message_key?: string } }>()).error).toMatchObject({
      code: "conflict",
      message_key: "apiRefusals.changesStopped",
    });
  });

  it.each(GIVING)("$what says to try again when the stop is over by the time it is read", async ({ path, body, step }) => {
    const sb = world("owner", { [step]: () => answering(step, "changes_stopped") }, new Date(Date.now() - 1000).toISOString());
    const res = await call(sb, path, body);
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ refused: "busy" });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it.each(PRESSES)("$what does not ask whether changes are stopped itself: the database says so, under its own lock", async ({ path, body, step, done, status }) => {
    const sb = world("owner", { [step]: () => done }, new Date(Date.now() + 3_600_000).toISOString());
    const res = await call(sb, path, body);
    expect(res.status).toBe(status);
    expect(sb.find("GET", "/rest/v1/companies")).toEqual([]);
  });
});

describe("POST /v1/company-apps", () => {
  const step = "company_app_make";

  it("makes a token, hands the database its hash and its first characters, and shows the token once", async () => {
    const sb = world("owner", { [step]: () => madeRow("done") });
    const res = await call(sb, "", making({ expires_at: ENDS }));
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const answer = await res.json<{ id: string; connection_id: string; token: string }>();
    expect(Object.keys(answer).toSorted()).toEqual(["connection_id", "id", "token"]);
    expect(answer).toMatchObject({ id: APP_ID, connection_id: CONNECTION_ID });

    // The token is one of ours, of the kind a bot carries.
    const keyring = appTokenKeyring(env);
    if (!keyring) throw new Error("no keys");
    await expect(readAppTokenOfKind(keyring, answer.token, "app")).resolves.toMatchObject({ ours: true });

    const [sent] = sentTo(sb, step);
    expect(sent).toEqual({
      p_company_id: COMPANY_ID,
      p_person_id: auth.subject,
      p_session_id: auth.sessionId,
      p_name: "Booking helper",
      p_scopes: ["contacts:read"],
      p_all_numbers: false,
      p_number_ids: [NUMBER_A],
      p_expires_at: ENDS,
      p_token_hash: await hashOf(answer.token),
      p_shown: answer.token.slice(0, "lnx_app_1_".length + 6),
    });
    // The database is never sent the token itself.
    expect(JSON.stringify(sb.calls.map((one) => one.body))).not.toContain(answer.token);
  });

  it("makes a new token for every press", async () => {
    const sb = world("owner", { [step]: () => madeRow("done") });
    const first = await (await call(sb, "", making())).json<{ token: string }>();
    const second = await (await call(sb, "", making({ name: "Day desk" }))).json<{ token: string }>();
    expect(first.token).not.toBe(second.token);
    expect(new Set(sentTo(sb, step).map((sent) => sent.p_token_hash)).size).toBe(2);
  });

  it("sends the name as it was typed: the database keeps it in one spelling", async () => {
    const sb = world("owner", { [step]: () => madeRow("done") });
    await call(sb, "", making({ name: "  Booking\u00A0 helper " }));
    expect(sentTo(sb, step)[0].p_name).toBe("  Booking\u00A0 helper ");
  });

  it("takes every number with no list, and a list given twice as one", async () => {
    const sb = world("owner", { [step]: () => madeRow("done") });
    await call(sb, "", making({ all_numbers: true, number_ids: [] }));
    await call(sb, "", making({ number_ids: [NUMBER_A, NUMBER_B, NUMBER_A] }));
    expect(sentTo(sb, step).map((sent) => [sent.p_all_numbers, sent.p_number_ids])).toEqual([
      [true, []],
      [false, [NUMBER_A, NUMBER_B]],
    ]);
  });

  it.each([
    ["every number and a list beside it", { all_numbers: true, number_ids: [NUMBER_A] }],
    ["some numbers and none chosen", { all_numbers: false, number_ids: [] }],
  ])("refuses %s as numbers, with nothing asked of the database", async (_what, over) => {
    const sb = world("owner", { [step]: () => madeRow("done") });
    const res = await call(sb, "", making(over));
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toEqual({ refused: "numbers" });
    expect(reached(sb)).toEqual([]);
  });

  it.each([
    ["nothing", undefined],
    ["an empty body", {}],
    ["a list", [making()]],
    ["no name", making({ name: undefined })],
    ["a number for a name", making({ name: 7 })],
    ["a book for a name", making({ name: "a".repeat(501) })],
    ["no permissions", making({ scopes: [] })],
    ["a word for the permissions", making({ scopes: "contacts:read" })],
    ["a permission there is none of", making({ scopes: ["contacts:read", "everything:write"] })],
    ["a permission only one person's app holds", making({ scopes: ["drafts:write"] })],
    ["a permission only an app of our list holds", making({ scopes: ["webhooks:manage"] })],
    ["a part no app reaches", making({ scopes: ["billing:read"] })],
    ["a permission twice", making({ scopes: ["contacts:read", "contacts:read"] })],
    ["a word for every number", making({ all_numbers: "false" })],
    ["a number that is no id", making({ number_ids: ["the first one"] })],
    ["more numbers than a press takes", making({ number_ids: Array.from({ length: 201 }, (_, at) => `bbbbbbbb-1111-4222-8333-${String(at).padStart(12, "0")}`) })],
    ["no word on its end", making({ expires_at: undefined })],
    ["an end that is a day and no moment", making({ expires_at: "2099-01-01" })],
    ["an end with no offset", making({ expires_at: "2099-01-01T00:00:00" })],
    ["an end that is past", making({ expires_at: new Date(Date.now() - 60_000).toISOString() })],
    ["an end that is now", making({ expires_at: new Date(Date.now() + 60_000).toISOString() })],
    ["a token of its own", making({ token: "lnx_app_1_sample" })],
    ["a hash of its own", making({ p_token_hash: "a".repeat(64) })],
  ])("asks nothing of the database when it is sent %s", async (_what, body) => {
    const sb = world("owner", { [step]: () => madeRow("done") });
    const res = await call(sb, "", body);
    expect(res.status).toBe(422);
    expect(reached(sb)).toEqual([]);
  });

  it.each(["name_taken", "name", "numbers", "too_many_today", "too_many_apps"] as const)(
    "tells the page %s as the database said it, by that word and its status, and shows no token",
    async (word) => {
      const sb = world("owner", { [step]: () => madeRow(word) });
      const res = await call(sb, "", making());
      expect(res.status).toBe(COMPANY_APP_REFUSALS[word]);
      const answer = await res.text();
      expect(JSON.parse(answer)).toEqual({ refused: word });
      expect(answer).not.toContain("lnx_app");
      expect(res.headers.get("Retry-After")).toBeNull();
    },
  );

  it.each([
    ["no row", []],
    ["two rows", [...madeRow("done"), ...madeRow("done")]],
    ["a word alone", "done"],
    ["nothing", null],
    ["done with no app", madeRow("done", { company_app_id: null })],
    ["done with no connection", madeRow("done", { connection_id: null })],
    ["a refusal that made an app", madeRow("gone", { company_app_id: APP_ID, connection_id: CONNECTION_ID })],
    ["a refusal with half an app", madeRow("name_taken", { company_app_id: APP_ID })],
    ["a word that is no word of ours", madeRow("yes")],
    ["the list's word for a press that would go", madeRow("go")],
    ["a word only another press answers", madeRow("own_app")],
    ["a refusal the database never says", madeRow("busy")],
    ["an id that is none", madeRow("done", { company_app_id: "the new one" })],
    ["a row with more in it", madeRow("done", { token: "kept" })],
  ])("throws on %s, changes its answer into nothing and shows no token", async (_what, answer) => {
    const sb = world("owner", { [step]: () => answer });
    const res = await call(sb, "", making());
    expect(res.status).toBe(500);
    expect(failure()).toEqual([`${step} answered a row this server does not understand`]);
    await expect(res.text()).resolves.not.toContain("lnx_app");
  });
});

describe("POST /v1/company-apps/:id/access", () => {
  const step = "company_app_give";
  const path = `/${APP_ID}/access`;

  it("sends what the page said as the whole of what the app may do, and answers nothing when done", async () => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, path, giving({ scopes: ["contacts:read", "tasks:read"], all_numbers: true, number_ids: [], expires_at: ENDS }));
    expect(res.status).toBe(204);
    await expect(res.text()).resolves.toBe("");
    expect(sentTo(sb, step)).toEqual([
      {
        p_company_id: COMPANY_ID,
        p_company_app_id: APP_ID,
        p_person_id: auth.subject,
        p_session_id: auth.sessionId,
        p_scopes: ["contacts:read", "tasks:read"],
        p_all_numbers: true,
        p_number_ids: [],
        p_expires_at: ENDS,
      },
    ]);
  });

  it("sends a list of numbers given twice as one", async () => {
    const sb = world("owner", { [step]: () => "done" });
    await call(sb, path, giving({ number_ids: [NUMBER_B, NUMBER_A, NUMBER_B] }));
    expect(sentTo(sb, step)[0].p_number_ids).toEqual([NUMBER_B, NUMBER_A]);
  });

  it("does not decide whether it is more or less: the database does, from what the app holds", async () => {
    // The same press is asked the same way whatever the app held before.
    const sb = world("owner", { [step]: () => "email" });
    const res = await call(sb, path, giving());
    expect(res.status).toBe(403);
    expect(reached(sb)).toEqual([step]);
  });

  it.each([
    ["every number and a list beside it", { all_numbers: true, number_ids: [NUMBER_A] }],
    ["some numbers and none chosen", { all_numbers: false, number_ids: [] }],
  ])("refuses %s as numbers, with nothing asked of the database", async (_what, over) => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, path, giving(over));
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toEqual({ refused: "numbers" });
    expect(reached(sb)).toEqual([]);
  });

  it("tells the page numbers as the database said it", async () => {
    const sb = world("owner", { [step]: () => "numbers" });
    const res = await call(sb, path, giving());
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toEqual({ refused: "numbers" });
  });

  it.each([
    ["nothing", undefined],
    ["an empty body", {}],
    ["a name beside it", giving({ name: "Late desk" })],
    ["no permissions", giving({ scopes: [] })],
    ["a permission there is none of", giving({ scopes: ["everything:write"] })],
    ["a permission only one person's app holds", giving({ scopes: ["drafts:write"] })],
    ["a permission only an app of our list holds", giving({ scopes: ["webhooks:manage"] })],
    ["no word on every number", giving({ all_numbers: undefined })],
    ["no word on its end", giving({ expires_at: undefined })],
    ["an end that is past", giving({ expires_at: new Date(Date.now() - 60_000).toISOString() })],
  ])("asks nothing of the database when it is sent %s", async (_what, body) => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, path, body);
    expect(res.status).toBe(422);
    expect(reached(sb)).toEqual([]);
  });

  it.each([
    ["the list's word for a press that would go", "go"],
    ["a word that is no word of ours", "yes"],
    ["a word only making one answers", "name_taken"],
    ["a word only making one answers", "too_many_today"],
    ["a refusal the database never says", "busy"],
    ["nothing", null],
    ["true", true],
    ["a row", [{ word: "done" }]],
    ["a list of words", ["done"]],
  ])("throws on %s and changes its answer into nothing", async (_what, answer) => {
    const sb = world("owner", { [step]: () => answer });
    const res = await call(sb, path, giving());
    expect(res.status).toBe(500);
    expect(failure()).toEqual([`${step} answered a word this server does not understand`]);
  });
});

describe("POST /v1/company-apps/:id/token", () => {
  const step = "company_app_new_token";
  const path = `/${APP_ID}/token`;

  it("makes a token, hands the database its hash and its first characters, and shows the token once", async () => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, path);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const answer = await res.json<{ token: string }>();
    expect(Object.keys(answer)).toEqual(["token"]);
    const keyring = appTokenKeyring(env);
    if (!keyring) throw new Error("no keys");
    await expect(readAppTokenOfKind(keyring, answer.token, "app")).resolves.toMatchObject({ ours: true });
    expect(sentTo(sb, step)).toEqual([
      {
        p_company_id: COMPANY_ID,
        p_company_app_id: APP_ID,
        p_person_id: auth.subject,
        p_session_id: auth.sessionId,
        p_token_hash: await hashOf(answer.token),
        p_shown: answer.token.slice(0, "lnx_app_1_".length + 6),
      },
    ]);
    expect(JSON.stringify(sb.calls.map((one) => one.body))).not.toContain(answer.token);
  });

  it("takes no token, hash or anything else from the page", async () => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, path, { token: "lnx_app_1_sample", p_token_hash: "a".repeat(64) });
    const answer = await res.json<{ token: string }>();
    expect(sentTo(sb, step)[0].p_token_hash).toBe(await hashOf(answer.token));
    expect(answer.token).not.toContain("sample");
  });

  it.each([
    ["the list's word for a press that would go", "go"],
    ["a word that is no word of ours", "yes"],
    ["a word only making one answers", "name_taken"],
    ["a word only a change answers", "numbers"],
    ["a refusal the database never says", "busy"],
    ["nothing", null],
    ["true", true],
    ["a row", [{ word: "done" }]],
  ])("throws on %s, changes its answer into nothing and shows no token", async (_what, answer) => {
    const sb = world("owner", { [step]: () => answer });
    const res = await call(sb, path);
    expect(res.status).toBe(500);
    expect(failure()).toEqual([`${step} answered a word this server does not understand`]);
    await expect(res.text()).resolves.not.toContain("lnx_app");
  });
});

describe("POST /v1/company-apps/:id/name", () => {
  const step = "company_app_name_set";
  const path = `/${APP_ID}/name`;

  it("sends the name as it was typed, and answers nothing when done", async () => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, path, { name: " Late\u00A0desk " });
    expect(res.status).toBe(204);
    await expect(res.text()).resolves.toBe("");
    expect(sentTo(sb, step)).toEqual([
      { p_company_id: COMPANY_ID, p_company_app_id: APP_ID, p_person_id: auth.subject, p_name: " Late\u00A0desk " },
    ]);
  });

  it.each(["name_taken", "name"] as const)("tells the page %s as the database said it, by that word and its status", async (word) => {
    const sb = world("owner", { [step]: () => word });
    const res = await call(sb, path, { name: "Late desk" });
    expect(res.status).toBe(COMPANY_APP_REFUSALS[word]);
    await expect(res.json()).resolves.toEqual({ refused: word });
  });

  it.each([
    ["nothing", undefined],
    ["an empty body", {}],
    ["a number for a name", { name: 7 }],
    ["nothing for a name", { name: null }],
    ["a book for a name", { name: "a".repeat(501) }],
    ["permissions beside it", { name: "Late desk", scopes: ["contacts:read"] }],
  ])("asks nothing of the database when it is sent %s", async (_what, body) => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, path, body);
    expect(res.status).toBe(422);
    expect(reached(sb)).toEqual([]);
  });

  it("asks for no proof and no sign-in: another name gives an app nothing", async () => {
    const sb = world("owner", { [step]: () => "done" });
    await call(sb, path, { name: "Late desk" });
    expect(Object.keys(sentTo(sb, step)[0])).not.toContain("p_session_id");
  });

  it.each([
    ["a word that is no word of ours", "yes"],
    ["a proof, which this press never asks", "email"],
    ["a stop, which this press never is held by", "changes_stopped"],
    ["a count, which this press is never in", "too_many_changes"],
    ["nothing", null],
    ["a row", [{ word: "done" }]],
  ])("throws on %s and changes its answer into nothing", async (_what, answer) => {
    const sb = world("owner", { [step]: () => answer });
    const res = await call(sb, path, { name: "Late desk" });
    expect(res.status).toBe(500);
    expect(failure()).toEqual([`${step} answered a word this server does not understand`]);
  });
});

describe("POST /v1/company-apps/:id/remove", () => {
  const step = "company_app_remove";
  const path = `/${APP_ID}/remove`;

  it("asks the database to remove it, and answers nothing when done", async () => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, path);
    expect(res.status).toBe(204);
    await expect(res.text()).resolves.toBe("");
    expect(sentTo(sb, step)).toEqual([{ p_company_id: COMPANY_ID, p_company_app_id: APP_ID, p_person_id: auth.subject }]);
  });

  it("writes nothing itself: the step removes it, ends its token and writes the history", async () => {
    const sb = world("owner", { [step]: () => "done" });
    await call(sb, path);
    expect(sb.calls.filter((one) => !one.path.startsWith("/rest/v1/rpc/"))).toEqual([]);
  });

  it.each([
    ["a word that is no word of ours", "yes"],
    ["a proof, which this press never asks", "email"],
    ["a stop, which this press never is held by", "changes_stopped"],
    ["a word only a name answers", "name_taken"],
    ["nothing", null],
    ["a row", [{ word: "done" }]],
  ])("throws on %s and changes its answer into nothing", async (_what, answer) => {
    const sb = world("owner", { [step]: () => answer });
    const res = await call(sb, path);
    expect(res.status).toBe(500);
    expect(failure()).toEqual([`${step} answered a word this server does not understand`]);
  });
});
