/**
 * The list of connected apps, the presses that pause one, turn it back on and
 * disconnect it, and the switch that lets crew connect their own. The router behind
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
  paused_by_person: false,
  held_by_switch: false,
  last_used_at: null,
  pause: "go",
  turn_on: "done",
  disconnect: "go",
  ...over,
});
/** The same with the person signed in put where the row says so. */
const forMe = (row: Rpc) => ({ ...row, person_id: row.person_id === "the person signed in" ? auth.subject : row.person_id });
/** The switch for crew apps as the database answers it: one row. Off, and not this person's to change. */
const switchSeen = (over: Rpc = {}) => [{ is_on: false, change: "not_yours", ...over }];
const lists = (...rows: Rpc[]): Answers => ({
  app_connections_seen: () => rows.map(forMe),
  app_crew_switch_seen: () => switchSeen(),
});

interface Shown {
  crew_apps: { on: boolean; can_change: boolean };
  connections: {
    id: string;
    app: { name: string | null; kind: string };
    whose: string;
    person: { id: string; name: string | null } | null;
    state: string;
    paused_by: string | null;
    can_pause: boolean;
    can_turn_on: boolean;
    can_disconnect: boolean;
  }[];
}

describe("what a refusal is told with", () => {
  it("is a word and a status, and only what can work later says to come back", () => {
    expect(APP_CONNECTION_REFUSALS).toEqual({
      gone: 404,
      own_app: 409,
      ours: 409,
      not_yours: 403,
      too_many_changes: 429,
      busy: 503,
    });
    expect(Object.isFrozen(APP_CONNECTION_REFUSALS)).toBe(true);
  });
});

describe("while nothing connects", () => {
  it.each([
    ["GET", ""],
    ["POST", `/${CONNECTION_ID}/pause`],
    ["POST", `/${CONNECTION_ID}/turn-on`],
    ["POST", `/${CONNECTION_ID}/disconnect`],
    ["POST", "/crew-apps"],
  ] as const)("%s /v1/app-connections%s is not there without the keys of the check", async (method, path) => {
    const sb = world("owner", {
      ...lists(seen()),
      app_connection_pause: () => "done",
      app_connection_turn_on: () => "done",
      app_connection_end: () => "done",
      app_crew_switch_set: () => "done",
    });
    const res = await call(sb, method, path, completeEnv(), method === "POST" ? { body: { on: false } } : {});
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
    await expect(res.json()).resolves.toEqual({ crew_apps: { on: false, can_change: false }, connections: [] });
    expect(reached(sb).toSorted()).toEqual(["app_connections_seen", "app_crew_switch_seen"]);
    expect(sentTo(sb, "app_connections_seen")).toEqual([{ p_company_id: COMPANY_ID, p_person_id: auth.subject }]);
    expect(sentTo(sb, "app_crew_switch_seen")).toEqual([{ p_company_id: COMPANY_ID, p_person_id: auth.subject }]);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    // Nobody's name is looked up for an empty list.
    expect(sb.find("GET", "/rest/v1/profiles")).toEqual([]);
  });

  it("asks for nobody the address names", async () => {
    const sb = world("member", lists());
    const res = await call(sb, "GET", `?person=${CREW_ID}&p_person_id=${CREW_ID}&company=${CREW_ID}`);
    expect(res.status).toBe(200);
    expect(sentTo(sb, "app_connections_seen")).toEqual([{ p_company_id: COMPANY_ID, p_person_id: auth.subject }]);
    expect(sentTo(sb, "app_crew_switch_seen")).toEqual([{ p_company_id: COMPANY_ID, p_person_id: auth.subject }]);
  });

  it("shows somebody's own app with the name from our list, and what a press would do", async () => {
    const sb = world("member", lists(seen()));
    const res = await call(sb, "GET", "");
    await expect(res.json()).resolves.toEqual({
      crew_apps: { on: false, can_change: false },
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
          paused_by: null,
          can_pause: true,
          can_turn_on: false,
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
    // The switch comes before a pause of somebody's here, and after ours and an app that ran out.
    [{ held_by_switch: true }, "crew_apps_off", true],
    [{ held_by_switch: true, paused: true }, "crew_apps_off", true],
    [{ held_by_switch: true, paused: true, paused_by_person: true }, "crew_apps_off", true],
    [{ held_by_switch: true, paused: true, paused_by_us: true }, "paused_by_us", true],
    [{ held_by_switch: true, ran_out: true }, "ran_out", true],
  ])("reads %j as %s, and offers a disconnect only where the database said it would go", async (over, state, can) => {
    const sb = world("owner", lists(seen(over)));
    const { connections } = await (await call(sb, "GET", "")).json<Shown>();
    expect(connections[0]?.state).toBe(state);
    expect(connections[0]?.can_disconnect).toBe(can);
  });

  it.each([
    [{}, null, true, false],
    [{ paused: true, paused_by_person: true, pause: "done", turn_on: "go" }, "person", false, true],
    [{ paused: true, paused_by_person: true, pause: "go", turn_on: "not_yours" }, "person", true, false],
    [{ paused: true, pause: "done", turn_on: "go" }, "admin", false, true],
    [{ paused: true, pause: "done", turn_on: "not_yours" }, "admin", false, false],
    [{ paused: true, paused_by_us: true, pause: "done", turn_on: "ours" }, "us", false, false],
    [{ pause: "own_app", turn_on: "own_app" }, null, false, false],
    [{ pause: "gone", turn_on: "gone" }, null, false, false],
    [{ pause: "done", turn_on: "done" }, null, false, false],
  ])("reads %j as paused by %s, and offers a pause and turning back on only where the database said each would go", async (over, by, pause, turnOn) => {
    const sb = world("owner", lists(seen(over)));
    const { connections } = await (await call(sb, "GET", "")).json<Shown>();
    expect(connections[0]?.paused_by).toBe(by);
    expect(connections[0]?.can_pause).toBe(pause);
    expect(connections[0]?.can_turn_on).toBe(turnOn);
  });

  it.each([
    ["no list", null],
    ["a row that is no row", ["sample"]],
    ["a row with a value too many", [{ ...seen(), person_id: CREW_ID, secret_of_the_app: "sample" }]],
    ["a row with a value too few", [Object.fromEntries(Object.entries({ ...seen(), person_id: CREW_ID }).filter(([name]) => name !== "disconnect"))]],
    ["a row that does not say whether it can be paused", [Object.fromEntries(Object.entries({ ...seen(), person_id: CREW_ID }).filter(([name]) => name !== "pause"))]],
    ["a row that does not say whether it can be turned back on", [Object.fromEntries(Object.entries({ ...seen(), person_id: CREW_ID }).filter(([name]) => name !== "turn_on"))]],
    ["a row that does not say whose pause it is", [Object.fromEntries(Object.entries({ ...seen(), person_id: CREW_ID }).filter(([name]) => name !== "paused_by_person"))]],
    ["a row that does not say whether the switch holds it", [Object.fromEntries(Object.entries({ ...seen(), person_id: CREW_ID }).filter(([name]) => name !== "held_by_switch"))]],
    ["a bot the switch holds, which is nobody's", [{ ...seen(), person_id: null, held_by_switch: true }]],
    ["a word for whether the switch holds it", [{ ...seen(), person_id: CREW_ID, held_by_switch: "yes" }]],
    ["a word for a pause that is no word of ours", [{ ...seen(), person_id: CREW_ID, pause: "yes" }]],
    ["a word for a pause that only turning back on has", [{ ...seen(), person_id: CREW_ID, pause: "ours" }]],
    ["a word for turning back on that is no word of ours", [{ ...seen(), person_id: CREW_ID, turn_on: "yes" }]],
    ["a word for turning back on that only the step answers", [{ ...seen(), person_id: CREW_ID, turn_on: "email" }]],
    ["a word for a disconnect that only a pause has", [{ ...seen(), person_id: CREW_ID, disconnect: "done" }]],
    ["a pause of ours on an app that is not paused", [{ ...seen(), person_id: CREW_ID, paused_by_us: true }]],
    ["a pause of its person on an app that is not paused", [{ ...seen(), person_id: CREW_ID, paused_by_person: true }]],
    ["a pause that is ours and its person's", [{ ...seen(), person_id: CREW_ID, paused: true, paused_by_us: true, paused_by_person: true }]],
    ["a word for a press that is no word of ours", [{ ...seen(), person_id: CREW_ID, disconnect: "yes" }]],
    ["a word that is true", [{ ...seen(), person_id: CREW_ID, disconnect: true }]],
    ["an id that is none", [{ ...seen(), person_id: CREW_ID, id: "sample" }]],
    ["an app of our list that is the workspace's own too", [{ ...seen(), person_id: null, company_app_id: OWN_APP_ID, own_app_name: "Booking helper" }]],
    ["an app that is neither", [{ ...seen(), person_id: null, registered_app: null }]],
    ["a workspace's own app with no name", [{ ...seen(), person_id: null, registered_app: null, company_app_id: OWN_APP_ID }]],
    ["a name for an app that is not the workspace's own", [{ ...seen(), person_id: CREW_ID, own_app_name: "Booking helper" }]],
    ["a workspace's own app that works for one person", [{ ...seen(), person_id: CREW_ID, registered_app: null, company_app_id: OWN_APP_ID, own_app_name: "Booking helper" }]],
  ])("throws on %s, and shows nothing of it", async (_what, answer) => {
    const sb = world("owner", { app_connections_seen: () => answer, app_crew_switch_seen: () => switchSeen() });
    const res = await call(sb, "GET", "");
    expect(res.status).toBe(500);
    expect(failure()).toHaveLength(1);
    await expect(res.text()).resolves.not.toContain("Booking helper");
  });

  it("holds that a bot on its own is shown, so the row above is refused for the switch alone", async () => {
    const sb = world("owner", lists({ ...seen(), person_id: null }));
    const res = await call(sb, "GET", "");
    expect(res.status).toBe(200);
  });

  it("throws with the database's code only when the database fails", async () => {
    const sb = world("owner", {
      app_connections_seen: () => fails("42883", "function app_connections_seen(sample) does not exist"),
      app_crew_switch_seen: () => switchSeen(),
    });
    const res = await call(sb, "GET", "");
    expect(res.status).toBe(500);
    expect(failure()).toEqual(["app_connections_seen failed (42883)"]);
  });

  it.each([
    [{ is_on: true, change: "go" }, { on: true, can_change: true }],
    [{ is_on: false, change: "go" }, { on: false, can_change: true }],
    [{ is_on: true, change: "not_yours" }, { on: true, can_change: false }],
    [{ is_on: false, change: "not_yours" }, { on: false, can_change: false }],
    [{ is_on: false, change: "gone" }, { on: false, can_change: false }],
  ])("reads the switch %j as %j: only a plain go is a yes", async (row, shown) => {
    // Whatever the role of the sign-in says: the database's word is the answer.
    for (const role of ["owner", "member"]) {
      const sb = world(role, { ...lists(seen()), app_crew_switch_seen: () => [row] });
      const { crew_apps: crewApps } = await (await call(sb, "GET", "")).json<Shown>();
      expect(crewApps).toEqual(shown);
    }
  });

  it.each([
    ["no answer", null],
    ["no row", []],
    ["two rows", [...switchSeen(), ...switchSeen()]],
    ["a row that is no row", ["sample"]],
    ["a row and not a list", switchSeen()[0]],
    ["a row with a value too many", switchSeen({ changed_by: CREW_ID })],
    ["a row that does not say whether it is on", [{ change: "go" }]],
    ["a row that does not say whether it can be changed", [{ is_on: true }]],
    ["a word for on", switchSeen({ is_on: "yes" })],
    ["a word for the change that is no word of ours", switchSeen({ change: "yes" })],
    ["a word for the change that only the press answers", switchSeen({ change: "done" })],
    ["true for the change", switchSeen({ change: true })],
  ])("throws on %s for the switch, and shows no list either", async (_what, answer) => {
    const sb = world("owner", { ...lists(seen()), app_crew_switch_seen: () => answer });
    const res = await call(sb, "GET", "");
    expect(res.status).toBe(500);
    expect(failure()).toHaveLength(1);
    await expect(res.text()).resolves.not.toContain(SAMPLE_PERSON_APP.name);
  });

  it("throws with the database's code only when the switch cannot be read", async () => {
    const sb = world("owner", { ...lists(seen()), app_crew_switch_seen: () => fails("42883", "a sample sentence of the database") });
    const res = await call(sb, "GET", "");
    expect(res.status).toBe(500);
    expect(failure()).toEqual(["app_crew_switch_seen failed (42883)"]);
    await expect(res.text()).resolves.not.toContain("sample sentence");
  });
});

/** What is asked of every change: the person signed in, in the workspace of the request. */
const other = "77777777-1111-4222-8333-444444444444";
const NAMING_SOMEBODY_ELSE = {
  query: `?as=${CREW_ID}&person=${CREW_ID}&p_person_id=${CREW_ID}&company=${other}&p_company_id=${other}&p_connection_id=${other}&p_session_id=${other}`,
  more: {
    headers: { "X-Person-Id": CREW_ID, "X-User-Id": CREW_ID, "X-As": CREW_ID, "X-Session-Id": other },
    body: { as: CREW_ID, person_id: CREW_ID, p_person_id: CREW_ID, company_id: other, p_company_id: other, id: other, p_session_id: other },
  },
};

describe("POST /v1/app-connections/:id/pause", () => {
  const path = `/${CONNECTION_ID}/pause`;
  const forMeAsked = () => ({ p_connection_id: CONNECTION_ID, p_person_id: auth.subject, p_company_id: COMPANY_ID });

  it("asks the database for the person signed in, in the workspace of the request, and answers nothing when done", async () => {
    const sb = world("member", { app_connection_pause: () => "done" });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(204);
    await expect(res.text()).resolves.toBe("");
    expect(reached(sb)).toEqual(["app_connection_pause"]);
    expect(sentTo(sb, "app_connection_pause")).toEqual([forMeAsked()]);
  });

  it("asks for nobody and nowhere that the address, a header or a body names", async () => {
    const sb = world("member", { app_connection_pause: () => "done" });
    const res = await call(sb, "POST", `${path}${NAMING_SOMEBODY_ELSE.query}`, env, NAMING_SOMEBODY_ELSE.more);
    expect(res.status).toBe(204);
    expect(sentTo(sb, "app_connection_pause")).toEqual([forMeAsked()]);
  });

  it.each(["gone", "own_app"] as const)("tells the page %s as the database said it, by that word and its status", async (word) => {
    const sb = world("owner", { app_connection_pause: () => word });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(APP_CONNECTION_REFUSALS[word]);
    await expect(res.json()).resolves.toEqual({ refused: word });
    expect(res.headers.get("Retry-After")).toBeNull();
  });

  it("asks nothing else, and so is taken while changes are stopped", async () => {
    const sb = world("owner", { app_connection_pause: () => "done" }, new Date(Date.now() + 3_600_000).toISOString());
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(204);
    expect(reached(sb)).toEqual(["app_connection_pause"]);
    expect(sb.find("GET", "/rest/v1/companies")).toEqual([]);
  });

  it.each(["55P03", "57014", "40P01"])("says to come back in a moment when the database could not take the turn (%s)", async (code) => {
    const sb = world("owner", { app_connection_pause: () => fails(code) });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ refused: "busy" });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it.each([
    ["the list's word for a press that would go", "go"],
    ["a word that only turning back on answers", "ours"],
    ["the other word that only turning back on answers", "not_yours"],
    ["a word for a workspace that takes no changes", "changes_stopped"],
    ["a word for a count that is full", "too_many_changes"],
    ["a word that asks for proof", "email"],
    ["the other word that asks for proof", "authenticator"],
    ["a word that is no word of ours", "yes"],
    ["a refusal the database never says", "busy"],
    ["nothing", null],
    ["true", true],
    ["a row", [{ outcome: "done" }]],
    ["a list of words", ["done"]],
  ])("throws on %s and changes its answer into nothing", async (_what, answer) => {
    const sb = world("owner", { app_connection_pause: () => answer });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(500);
    expect(failure()).toEqual(["app_connection_pause answered a word this server does not understand"]);
  });

  it("throws with the database's code only when the database fails, whatever it says", async () => {
    const sb = world("owner", { app_connection_pause: () => fails("23514", "a sample sentence of the database") });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(500);
    expect(failure()).toEqual(["app_connection_pause failed (23514)"]);
    await expect(res.text()).resolves.not.toContain("sample sentence");
  });

  it("asks nothing for an id that is none", async () => {
    const sb = world("owner", { app_connection_pause: () => "done" });
    const res = await call(sb, "POST", "/not-an-id/pause");
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });

  it("asks the database whoever is signed in: this server decides nothing by role", async () => {
    for (const role of ["owner", "admin", "member"]) {
      const sb = world(role, { app_connection_pause: () => "gone" });
      const res = await call(sb, "POST", path);
      expect(res.status).toBe(404);
      expect(reached(sb)).toEqual(["app_connection_pause"]);
    }
  });
});

describe("POST /v1/app-connections/:id/turn-on", () => {
  const path = `/${CONNECTION_ID}/turn-on`;
  const forMeAsked = () => ({
    p_connection_id: CONNECTION_ID,
    p_person_id: auth.subject,
    p_company_id: COMPANY_ID,
    p_session_id: auth.sessionId,
  });

  it("asks the database for the person and the sign-in of the request, in its workspace, and answers nothing when done", async () => {
    const sb = world("member", { app_connection_turn_on: () => "done" });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(204);
    await expect(res.text()).resolves.toBe("");
    expect(reached(sb)).toEqual(["app_connection_turn_on"]);
    expect(sentTo(sb, "app_connection_turn_on")).toEqual([forMeAsked()]);
    expect(auth.sessionId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("asks for nobody, nowhere and no sign-in that the address, a header or a body names", async () => {
    const sb = world("member", { app_connection_turn_on: () => "done" });
    const res = await call(sb, "POST", `${path}${NAMING_SOMEBODY_ELSE.query}`, env, NAMING_SOMEBODY_ELSE.more);
    expect(res.status).toBe(204);
    expect(sentTo(sb, "app_connection_turn_on")).toEqual([forMeAsked()]);
  });

  it.each(["gone", "own_app", "ours", "not_yours"] as const)(
    "tells the page %s as the database said it, by that word and its status",
    async (word) => {
      const sb = world("owner", { app_connection_turn_on: () => word });
      const res = await call(sb, "POST", path);
      expect(res.status).toBe(APP_CONNECTION_REFUSALS[word]);
      await expect(res.json()).resolves.toEqual({ refused: word });
      expect(res.headers.get("Retry-After")).toBeNull();
      expect(reached(sb)).toEqual(["app_connection_turn_on"]);
    },
  );

  it.each([
    ["email", "confirmation_code_required"],
    ["authenticator", "mfa_reprove_required"],
  ])("asks this sign-in for the proof the database says is owed (%s), and says what it is for", async (missing, code) => {
    const sb = world("owner", { app_connection_turn_on: () => missing });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(403);
    expect((await res.json<{ error: { code: string; prove?: string } }>()).error).toMatchObject({ code, prove: "connect_app" });
    // The database asked for it. This server asks no question of its own about proof.
    expect(reached(sb)).toEqual(["app_connection_turn_on"]);
  });

  it("tells a workspace that made too many changes when its next hour starts", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-02T10:59:30Z") });
    try {
      const sb = world("owner", { app_connection_turn_on: () => "too_many_changes" });
      const res = await call(sb, "POST", path);
      expect(res.status).toBe(429);
      await expect(res.json()).resolves.toEqual({ refused: "too_many_changes" });
      expect(res.headers.get("Retry-After")).toBe("30");
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not taken while changes are stopped, and says until when as every stopped change does", async () => {
    const sb = world("owner", { app_connection_turn_on: () => "changes_stopped" }, new Date(Date.now() + 3_600_000).toISOString());
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(409);
    expect((await res.json<{ error: { code: string; message_key?: string } }>()).error).toMatchObject({
      code: "conflict",
      message_key: "apiRefusals.changesStopped",
    });
  });

  it.each([
    ["is over by the time it is read", new Date(Date.now() - 1000).toISOString()],
    ["is no longer written down", null],
  ])("says to try again when the stop %s", async (_when, until) => {
    const sb = world("owner", { app_connection_turn_on: () => "changes_stopped" }, until);
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ refused: "busy" });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("does not ask whether changes are stopped itself: the database says so, under its own lock", async () => {
    const sb = world("owner", { app_connection_turn_on: () => "done" }, new Date(Date.now() + 3_600_000).toISOString());
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(204);
    expect(sb.find("GET", "/rest/v1/companies")).toEqual([]);
  });

  it.each(["55P03", "57014", "40P01"])("says to come back in a moment when the database could not take the turn (%s)", async (code) => {
    const sb = world("owner", { app_connection_turn_on: () => fails(code) });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ refused: "busy" });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it.each([
    ["the list's word for a press that would go", "go"],
    ["a word that is no word of ours", "yes"],
    ["a word of the press on Allow", "too_many_today"],
    ["a refusal the database never says", "busy"],
    ["nothing", null],
    ["true", true],
    ["a row", [{ outcome: "done" }]],
    ["a list of words", ["done"]],
  ])("throws on %s and changes its answer into nothing", async (_what, answer) => {
    const sb = world("owner", { app_connection_turn_on: () => answer });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(500);
    expect(failure()).toEqual(["app_connection_turn_on answered a word this server does not understand"]);
  });

  it("throws with the database's code only when the database fails, whatever it says", async () => {
    const sb = world("owner", { app_connection_turn_on: () => fails("23514", "a sample sentence of the database") });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(500);
    expect(failure()).toEqual(["app_connection_turn_on failed (23514)"]);
    await expect(res.text()).resolves.not.toContain("sample sentence");
  });

  it("asks nothing for an id that is none", async () => {
    const sb = world("owner", { app_connection_turn_on: () => "done" });
    const res = await call(sb, "POST", "/not-an-id/turn-on");
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });

  it("asks the database whoever is signed in: this server decides nothing by role", async () => {
    for (const role of ["owner", "admin", "member"]) {
      const sb = world(role, { app_connection_turn_on: () => "not_yours" });
      const res = await call(sb, "POST", path);
      expect(res.status).toBe(403);
      expect(reached(sb)).toEqual(["app_connection_turn_on"]);
    }
  });
});

describe("POST /v1/app-connections/crew-apps", () => {
  const path = "/crew-apps";
  const step = "app_crew_switch_set";
  const forMeAsked = (on: boolean) => ({
    p_company_id: COMPANY_ID,
    p_person_id: auth.subject,
    p_session_id: auth.sessionId,
    p_on: on,
  });

  it.each([true, false])("asks the database for the person and the sign-in of the request, in its workspace, with on as %s", async (on) => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, "POST", path, env, { body: { on } });
    expect(res.status).toBe(204);
    await expect(res.text()).resolves.toBe("");
    expect(reached(sb)).toEqual([step]);
    expect(sentTo(sb, step)).toEqual([forMeAsked(on)]);
  });

  it("asks for nobody, nowhere and no sign-in that the address or a header names", async () => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, "POST", `${path}${NAMING_SOMEBODY_ELSE.query}&on=true`, env, {
      headers: NAMING_SOMEBODY_ELSE.more.headers,
      body: { on: false },
    });
    expect(res.status).toBe(204);
    expect(sentTo(sb, step)).toEqual([forMeAsked(false)]);
  });

  it.each([
    ["nothing", undefined],
    ["an empty body", {}],
    ["a word for on", { on: "true" }],
    ["a number for on", { on: 1 }],
    ["nothing for on", { on: null }],
    ["a list", [{ on: true }]],
    ["somebody named beside it", { on: true, person_id: CREW_ID }],
    ["a workspace named beside it", { on: true, p_company_id: other }],
    ["a sign-in named beside it", { on: true, p_session_id: other }],
  ])("asks nothing of the database when it is sent %s", async (_what, body) => {
    const sb = world("owner", { [step]: () => "done" });
    const res = await call(sb, "POST", path, env, { body });
    expect(res.status).toBe(422);
    expect(reached(sb)).toEqual([]);
  });

  it.each(["gone", "not_yours"] as const)("tells the page %s as the database said it, by that word and its status", async (word) => {
    const sb = world("owner", { [step]: () => word });
    const res = await call(sb, "POST", path, env, { body: { on: true } });
    expect(res.status).toBe(APP_CONNECTION_REFUSALS[word]);
    await expect(res.json()).resolves.toEqual({ refused: word });
    expect(res.headers.get("Retry-After")).toBeNull();
    expect(reached(sb)).toEqual([step]);
  });

  it.each([
    ["email", "confirmation_code_required"],
    ["authenticator", "mfa_reprove_required"],
  ])("asks this sign-in for the proof the database says is owed (%s), and says what it is for", async (missing, code) => {
    const sb = world("owner", { [step]: () => missing });
    const res = await call(sb, "POST", path, env, { body: { on: true } });
    expect(res.status).toBe(403);
    expect((await res.json<{ error: { code: string; prove?: string } }>()).error).toMatchObject({ code, prove: "connect_app" });
    // The database asked for it. This server asks no question of its own about proof.
    expect(reached(sb)).toEqual([step]);
  });

  it("tells a workspace that made too many changes when its next hour starts", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-02T10:59:30Z") });
    try {
      const sb = world("owner", { [step]: () => "too_many_changes" });
      const res = await call(sb, "POST", path, env, { body: { on: true } });
      expect(res.status).toBe(429);
      await expect(res.json()).resolves.toEqual({ refused: "too_many_changes" });
      expect(res.headers.get("Retry-After")).toBe("30");
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not switched on while changes are stopped, and says until when as every stopped change does", async () => {
    const sb = world("owner", { [step]: () => "changes_stopped" }, new Date(Date.now() + 3_600_000).toISOString());
    const res = await call(sb, "POST", path, env, { body: { on: true } });
    expect(res.status).toBe(409);
    expect((await res.json<{ error: { code: string; message_key?: string } }>()).error).toMatchObject({
      code: "conflict",
      message_key: "apiRefusals.changesStopped",
    });
  });

  it("says to try again when the stop is over by the time it is read", async () => {
    const sb = world("owner", { [step]: () => "changes_stopped" }, new Date(Date.now() - 1000).toISOString());
    const res = await call(sb, "POST", path, env, { body: { on: true } });
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ refused: "busy" });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it.each([true, false])("does not ask whether changes are stopped itself, with on as %s: the database says so, under its own lock", async (on) => {
    const sb = world("owner", { [step]: () => "done" }, new Date(Date.now() + 3_600_000).toISOString());
    const res = await call(sb, "POST", path, env, { body: { on } });
    expect(res.status).toBe(204);
    expect(sb.find("GET", "/rest/v1/companies")).toEqual([]);
  });

  it.each(["55P03", "57014", "40P01"])("says to come back in a moment when the database could not take the turn (%s)", async (code) => {
    const sb = world("owner", { [step]: () => fails(code) });
    const res = await call(sb, "POST", path, env, { body: { on: false } });
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ refused: "busy" });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it.each([
    ["the list's word for a press that would go", "go"],
    ["a word that is no word of ours", "yes"],
    ["a word only one app's press answers", "own_app"],
    ["a word only a pause of ours answers", "ours"],
    ["a refusal the database never says", "busy"],
    ["nothing", null],
    ["true", true],
    ["a row", [{ outcome: "done" }]],
    ["a list of words", ["done"]],
  ])("throws on %s and changes its answer into nothing", async (_what, answer) => {
    const sb = world("owner", { [step]: () => answer });
    const res = await call(sb, "POST", path, env, { body: { on: true } });
    expect(res.status).toBe(500);
    expect(failure()).toEqual([`${step} answered a word this server does not understand`]);
  });

  it("throws with the database's code only when the database fails, whatever it says", async () => {
    const sb = world("owner", { [step]: () => fails("23514", "a sample sentence of the database") });
    const res = await call(sb, "POST", path, env, { body: { on: true } });
    expect(res.status).toBe(500);
    expect(failure()).toEqual([`${step} failed (23514)`]);
    await expect(res.text()).resolves.not.toContain("sample sentence");
  });

  it("asks the database whoever is signed in: this server decides nothing by role", async () => {
    for (const role of ["owner", "admin", "member"]) {
      const sb = world(role, { [step]: () => "not_yours" });
      const res = await call(sb, "POST", path, env, { body: { on: true } });
      expect(res.status).toBe(403);
      expect(reached(sb)).toEqual([step]);
    }
  });

  it.each(["GET", "PUT", "PATCH", "DELETE"])("%s /v1/app-connections/crew-apps is not there", async (method) => {
    const sb = world("owner", { [step]: () => "done" });
    stubFetch(jwksRoute(auth), sb.route);
    const res = await app.request(
      "/v1/app-connections/crew-apps",
      { method, headers: { Authorization: `Bearer ${await auth.token()}`, "X-Company-Id": COMPANY_ID } },
      env,
      { waitUntil: () => {}, passThroughOnException: () => {}, props: {} },
    );
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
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
    const res = await call(sb, "POST", `${path}${NAMING_SOMEBODY_ELSE.query}`, env, NAMING_SOMEBODY_ELSE.more);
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

  it.each(["55P03", "57014", "40P01"])("says to come back in a moment when the database could not take the turn (%s)", async (code) => {
    const sb = world("owner", { app_connection_end: () => fails(code) });
    const res = await call(sb, "POST", path);
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ refused: "busy" });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it.each([
    ["the list's word for a press that would go", "go"],
    ["a word that is no word of ours", "yes"],
    ["a word that only turning back on answers", "ours"],
    ["the other word that only turning back on answers", "not_yours"],
    ["a word that asks for proof", "email"],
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
  it.each(["resume", "turn_on", "unpause", "reconnect", "end", "delete", "allow", ""])("POST /v1/app-connections/:id/%s is not there", async (what) => {
    const sb = world("owner", {
      app_connection_pause: () => "done",
      app_connection_turn_on: () => "done",
      app_connection_end: () => "done",
    });
    const res = await call(sb, "POST", `/${CONNECTION_ID}/${what}`);
    expect(res.status).toBe(404);
    expect(reached(sb)).toEqual([]);
  });
});
