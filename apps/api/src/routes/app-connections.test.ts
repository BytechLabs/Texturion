/**
 * The list of connected apps and the press that disconnects one. The router behind
 * the real sign-in and workspace checks, over a stubbed database and a list
 * that holds the two sample apps.
 *
 * What is held here is what must never happen: a rule decided by this server,
 * an answer of the database's believed when it has another shape, somebody
 * told about a connection they are not shown, and a word passed on that the
 * page has no sentence for.
 */
import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import { appTokenKeyring } from "../connected-apps/token";
import type { AppEnv } from "../context";
import { buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { APP_CONNECTION_REFUSALS, appConnectionRoutes } from "./app-connections";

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

const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const CONNECTION_ID = "aaaaaaaa-1111-4222-8333-444444444444";
const CREW_ID = "99999999-1111-4222-8333-444444444444";
const OWN_APP_ID = "eeeeeeee-1111-4222-8333-444444444444";
const NUMBER_A = "bbbbbbbb-1111-4222-8333-444444444444";

let auth: TestAuth;
/** What a step threw. The answer to it says nothing, so the test reads it here. */
const thrown: Error[] = [];
const app = new Hono<AppEnv>();
app.use("*", async (c, next) => {
  await next();
  if (c.error) thrown.push(c.error);
});
app.route("/", buildTestApp(appConnectionRoutes));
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

/** The names on file: the crew member's, unless a test says otherwise. */
const ON_FILE = [{ user_id: CREW_ID, display_name: "Sam Rivera" }];

function world(role: string, rpc: Answers = {}, changesStoppedUntil: string | null = null, onFile: object[] = ON_FILE) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, role));
  for (const [name, respond] of Object.entries(rpc)) {
    sb.on("POST", `/rest/v1/rpc/${name}`, (req) => respond(req.body as Rpc));
  }
  sb.on("GET", "/rest/v1/companies", () => [{ changes_stopped_until: changesStoppedUntil, timezone: "America/Toronto" }]);
  sb.on("GET", "/rest/v1/profiles", () => onFile);
  return sb;
}

async function call(
  sb: ReturnType<typeof world>,
  method: "GET" | "POST",
  path: string,
  over: object = env,
  more: { headers?: Record<string, string>; body?: unknown } = {},
) {
  stubFetch(jwksRoute(auth), sb.route);
  return app.request(
    `/v1/app-connections${path}`,
    {
      method,
      headers: {
        ...more.headers,
        Authorization: `Bearer ${await auth.token()}`,
        "X-Company-Id": COMPANY_ID,
        ...(more.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(more.body === undefined ? {} : { body: JSON.stringify(more.body) }),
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
const sentTo = (sb: ReturnType<typeof world>, step: string) => sb.find("POST", `/rest/v1/rpc/${step}`).map((one) => one.body);

/** The database failing the way PostgREST says it. */
const fails = (code: string, message = "sample failure") =>
  Response.json({ code, message, details: null, hint: null }, { status: 400 });

/** When the person's own app runs out: ninety days on. */
const RUNS_OUT = new Date(Date.now() + 90 * 86_400_000).toISOString();

/** A row as the database answers one: the person's own app, running. */
const seen = (over: Rpc = {}) => ({
  id: CONNECTION_ID,
  registered_app: SAMPLE_PERSON_APP.id,
  company_app_id: null,
  own_app_name: null,
  person_id: "the person signed in",
  connected_at: "2027-01-02T10:00:00+00:00",
  scopes: ["tasks:read"],
  all_numbers: true,
  number_ids: [],
  expires_at: RUNS_OUT,
  ran_out: false,
  paused: false,
  paused_by_us: false,
  last_used_at: null,
  disconnect: "go",
  ...over,
});
/** The same with the person signed in put where the row says so. */
const forMe = (row: Rpc) => ({ ...row, person_id: row.person_id === "the person signed in" ? auth.subject : row.person_id });
const lists = (...rows: Rpc[]): Answers => ({ app_connections_seen: () => rows.map(forMe) });

interface Shown {
  connections: {
    id: string;
    app: { name: string | null; kind: string };
    whose: string;
    person: { id: string; name: string | null } | null;
    state: string;
    can_disconnect: boolean;
  }[];
}

describe("what a refusal is told with", () => {
  it("is a word and a status, and only what can work later says to come back", () => {
    expect(APP_CONNECTION_REFUSALS).toEqual({
      gone: 404,
      own_app: 409,
      busy: 503,
    });
    expect(Object.isFrozen(APP_CONNECTION_REFUSALS)).toBe(true);
  });
});

describe("while nothing connects", () => {
  it.each([
    ["GET", ""],
    ["POST", `/${CONNECTION_ID}/disconnect`],
  ] as const)("%s /v1/app-connections%s is not there without the keys of the check", async (method, path) => {
    const sb = world("owner", { ...lists(seen()), app_connection_end: () => "done" });
    const res = await call(sb, method, path, completeEnv());
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });

  it("holds the keys this test runs with to be keys", () => {
    expect(appTokenKeyring(settings)).not.toBeNull();
    expect(appTokenKeyring(completeEnv())).toBeNull();
  });
});

describe("GET /v1/app-connections", () => {
  it("asks the database for the person signed in, in the workspace of the request, and nothing else", async () => {
    const sb = world("member", lists());
    const res = await call(sb, "GET", "");
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ connections: [] });
    expect(reached(sb)).toEqual(["app_connections_seen"]);
    expect(sentTo(sb, "app_connections_seen")).toEqual([{ p_company_id: COMPANY_ID, p_person_id: auth.subject }]);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    // Nobody's name is looked up for an empty list.
    expect(sb.find("GET", "/rest/v1/profiles")).toEqual([]);
  });

  it("asks for nobody the address names", async () => {
    const sb = world("member", lists());
    const res = await call(sb, "GET", `?person=${CREW_ID}&p_person_id=${CREW_ID}&company=${CREW_ID}`);
    expect(res.status).toBe(200);
    expect(sentTo(sb, "app_connections_seen")).toEqual([{ p_company_id: COMPANY_ID, p_person_id: auth.subject }]);
  });

  it("shows somebody's own app with the name from our list, and what a press would do", async () => {
    const sb = world("member", lists(seen()));
    const res = await call(sb, "GET", "");
    await expect(res.json()).resolves.toEqual({
      connections: [
        {
          id: CONNECTION_ID,
          app: { name: SAMPLE_PERSON_APP.name, kind: "person" },
          whose: "yours",
          person: null,
          scopes: ["tasks:read"],
          all_numbers: true,
          number_ids: [],
          connected_at: "2027-01-02T10:00:00+00:00",
          expires_at: RUNS_OUT,
          last_used_at: null,
          state: "on",
          can_disconnect: true,
        },
      ],
    });
    expect(sb.find("GET", "/rest/v1/profiles")).toEqual([]);
  });

  it("says whose each one is: the workspace's, a crew member's by name, and the workspace's own by its own name", async () => {
    const sb = world(
      "owner",
      lists(
        seen({ id: CONNECTION_ID, registered_app: SAMPLE_BOT.id, person_id: null, expires_at: null, all_numbers: false, number_ids: [NUMBER_A] }),
        seen({ id: "aaaaaaaa-2222-4222-8333-444444444444", person_id: CREW_ID }),
        seen({
          id: "aaaaaaaa-3333-4222-8333-444444444444",
          registered_app: null,
          company_app_id: OWN_APP_ID,
          own_app_name: "Booking helper",
          person_id: null,
          expires_at: null,
          disconnect: "own_app",
        }),
      ),
    );
    const { connections } = await (await call(sb, "GET", "")).json<Shown>();
    expect(connections.map((one) => ({ app: one.app, whose: one.whose, person: one.person }))).toEqual([
      { app: { name: SAMPLE_BOT.name, kind: "company" }, whose: "company", person: null },
      { app: { name: SAMPLE_PERSON_APP.name, kind: "person" }, whose: "crew", person: { id: CREW_ID, name: "Sam Rivera" } },
      { app: { name: "Booking helper", kind: "own" }, whose: "company", person: null },
    ]);
    expect(connections.map((one) => one.can_disconnect)).toEqual([true, true, false]);
    // One lookup, for the crew member only.
    const lookups = sb.find("GET", "/rest/v1/profiles");
    expect(lookups).toHaveLength(1);
    expect(lookups[0]?.url.searchParams.get("user_id")).toBe(`in.(${CREW_ID})`);
  });

  it("shows a crew member with no name on file without one, and an app that left our list without one", async () => {
    const sb = world("owner", lists(seen({ person_id: CREW_ID, registered_app: "no_such_app" })), null, []);
    const { connections } = await (await call(sb, "GET", "")).json<Shown>();
    expect(connections[0]?.app).toEqual({ name: null, kind: "person" });
    expect(connections[0]?.person).toEqual({ id: CREW_ID, name: null });
  });

  it.each([
    [{}, "on", true],
    [{ paused: true }, "paused", true],
    [{ paused: true, paused_by_us: true }, "paused_by_us", true],
    [{ ran_out: true }, "ran_out", true],
    [{ ran_out: true, paused: true }, "ran_out", true],
    [{ ran_out: true, paused: true, paused_by_us: true }, "ran_out", true],
    [{ disconnect: "gone" }, "on", false],
    [{ paused: true, disconnect: "own_app" }, "paused", false],
  ])("reads %j as %s, and offers a disconnect only where the database said it would go", async (over, state, can) => {
    const sb = world("owner", lists(seen(over)));
    const { connections } = await (await call(sb, "GET", "")).json<Shown>();
    expect(connections[0]?.state).toBe(state);
    expect(connections[0]?.can_disconnect).toBe(can);
  });

  it.each([
    ["no list", null],
    ["a row that is no row", ["sample"]],
    ["a row with a value too many", [{ ...seen(), person_id: CREW_ID, secret_of_the_app: "sample" }]],
    ["a row with a value too few", [Object.fromEntries(Object.entries({ ...seen(), person_id: CREW_ID }).filter(([name]) => name !== "disconnect"))]],
    ["a word for a press that is no word of ours", [{ ...seen(), person_id: CREW_ID, disconnect: "yes" }]],
    ["a word only the press answers", [{ ...seen(), person_id: CREW_ID, disconnect: "done" }]],
    ["a word that is true", [{ ...seen(), person_id: CREW_ID, disconnect: true }]],
    ["an id that is none", [{ ...seen(), person_id: CREW_ID, id: "sample" }]],
    ["an app of our list that is the workspace's own too", [{ ...seen(), person_id: null, company_app_id: OWN_APP_ID, own_app_name: "Booking helper" }]],
    ["an app that is neither", [{ ...seen(), person_id: null, registered_app: null }]],
    ["a workspace's own app with no name", [{ ...seen(), person_id: null, registered_app: null, company_app_id: OWN_APP_ID }]],
    ["a name for an app that is not the workspace's own", [{ ...seen(), person_id: CREW_ID, own_app_name: "Booking helper" }]],
    ["a workspace's own app that works for one person", [{ ...seen(), person_id: CREW_ID, registered_app: null, company_app_id: OWN_APP_ID, own_app_name: "Booking helper" }]],
  ])("throws on %s, and shows nothing of it", async (_what, answer) => {
    const sb = world("owner", { app_connections_seen: () => answer });
    const res = await call(sb, "GET", "");
    expect(res.status).toBe(500);
    expect(failure()).toHaveLength(1);
    await expect(res.text()).resolves.not.toContain("Booking helper");
  });

  it("throws with the database's code only when the database fails", async () => {
    const sb = world("owner", { app_connections_seen: () => fails("42883", "function app_connections_seen(sample) does not exist") });
    const res = await call(sb, "GET", "");
    expect(res.status).toBe(500);
    expect(failure()).toEqual(["app_connections_seen failed (42883)"]);
  });
});

describe("POST /v1/app-connections/:id/disconnect", () => {
  const path = `/${CONNECTION_ID}/disconnect`;
  const asked = { p_connection_id: CONNECTION_ID, p_person_id: "the person signed in", p_company_id: COMPANY_ID };
  const forMeAsked = () => ({ ...asked, p_person_id: auth.subject });

  it("asks the database for the person signed in, in the workspace of the request, and answers nothing when done", async () => {
    const sb = world("member", { app_connection_end: () => "done" });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(204);
    await expect(res.text()).resolves.toBe("");
    expect(reached(sb)).toEqual(["app_connection_end"]);
    expect(sentTo(sb, "app_connection_end")).toEqual([forMeAsked()]);
  });

  it("asks for nobody and nowhere that the address, a header or a body names", async () => {
    const sb = world("member", { app_connection_end: () => "done" });
    const other = "77777777-1111-4222-8333-444444444444";
    const res = await call(
      sb,
      "POST",
      `${path}?as=${CREW_ID}&person=${CREW_ID}&p_person_id=${CREW_ID}&company=${other}&p_company_id=${other}&p_connection_id=${other}`,
      env,
      {
        headers: { "X-Person-Id": CREW_ID, "X-User-Id": CREW_ID, "X-As": CREW_ID },
        body: { as: CREW_ID, person_id: CREW_ID, p_person_id: CREW_ID, company_id: other, p_company_id: other, id: other },
      },
    );
    expect(res.status).toBe(204);
    expect(sentTo(sb, "app_connection_end")).toEqual([forMeAsked()]);
  });

  it.each(["gone", "own_app"] as const)("tells the page %s as the database said it, by that word and its status", async (word) => {
    const sb = world("owner", { app_connection_end: () => word });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(APP_CONNECTION_REFUSALS[word]);
    await expect(res.json()).resolves.toEqual({ refused: word });
    expect(res.headers.get("Retry-After")).toBeNull();
  });

  it("asks nothing else, and so is taken while changes are stopped", async () => {
    const sb = world("owner", { app_connection_end: () => "done" }, new Date(Date.now() + 3_600_000).toISOString());
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(204);
    expect(reached(sb)).toEqual(["app_connection_end"]);
    expect(sb.find("GET", "/rest/v1/companies")).toEqual([]);
  });

  it.each(["55P03", "57014"])("says to come back in a moment when the database could not take the turn (%s)", async (code) => {
    const sb = world("owner", { app_connection_end: () => fails(code) });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ refused: "busy" });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it.each([
    ["the list's word for a press that would go", "go"],
    ["a word that is no word of ours", "yes"],
    ["a refusal the database never says", "busy"],
    ["nothing", null],
    ["true", true],
    ["a row", [{ outcome: "done" }]],
    ["a list of words", ["done"]],
  ])("throws on %s and changes its answer into nothing", async (_what, answer) => {
    const sb = world("owner", { app_connection_end: () => answer });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(500);
    expect(failure()).toEqual(["app_connection_end answered a word this server does not understand"]);
  });

  it("throws with the database's code only when the database fails, whatever it says", async () => {
    const sb = world("owner", { app_connection_end: () => fails("23514", "a sample sentence of the database") });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(500);
    expect(failure()).toEqual(["app_connection_end failed (23514)"]);
    await expect(res.text()).resolves.not.toContain("sample sentence");
  });

  it("asks nothing for an id that is none", async () => {
    const sb = world("owner", { app_connection_end: () => "done" });
    const res = await call(sb, "POST", "/not-an-id/disconnect");
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });

  it("asks the database whoever is signed in: this server decides nothing by role", async () => {
    for (const role of ["owner", "admin", "member"]) {
      const sb = world(role, { app_connection_end: () => "gone" });
      const res = await call(sb, "POST", path);
      expect(res.status).toBe(404);
      expect(reached(sb)).toEqual(["app_connection_end"]);
    }
  });
});

describe("what is no press of ours", () => {
  it.each(["pause", "resume", "reconnect", "end", "delete", "allow", ""])("POST /v1/app-connections/:id/%s is not there", async (what) => {
    const sb = world("owner", { app_connection_end: () => "done" });
    const res = await call(sb, "POST", `/${CONNECTION_ID}/${what}`);
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });
});
