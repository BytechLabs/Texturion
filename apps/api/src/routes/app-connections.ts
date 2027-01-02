/**
 * The connected apps somebody is shown, the presses that pause one, turn it
 * back on and disconnect it (D275), and the switch that lets crew connect apps
 * of their own (D364).
 *
 *   GET  /v1/app-connections                   the list, and the switch
 *   POST /v1/app-connections/:id/pause
 *   POST /v1/app-connections/:id/turn-on
 *   POST /v1/app-connections/:id/disconnect
 *   POST /v1/app-connections/crew-apps         the switch, on or off
 *
 * The database holds every rule: who is shown which connection, who may change
 * it, and what stands in the way. The list carries its answer for each row, so
 * the screen offers what a press would do, and the press asks the same step
 * again under its lock. This server keeps no copy of the rules. It names the
 * app, says whose it is, and turns the database's one word into an answer. A
 * word it does not know is our own fault and is thrown.
 *
 * A pause and a disconnect take away, so they ask for no proof and are taken
 * while changes are stopped (D331). A disconnect is not taken back: the app is
 * connected again by a new press on Allow.
 *
 * Turning back on gives back, so it asks what a press on Allow asks: proof
 * that nothing else used, a workspace that takes changes, and room in the
 * workspace's count of changes that take proof. The database asks for all
 * three in its own step, and says which one is missing.
 *
 * The switch for crew apps is changed by whoever runs the workspace. Off, it
 * holds every crew member's app the way a pause does, and the list says so.
 * Switching it off takes away and asks nothing. Switching it on gives those
 * apps back and lets crew connect more, so it asks what turning one app back
 * on asks.
 *
 * Who is pressing is the person this sign-in belongs to, and where is the
 * workspace the sign-in is in. Nothing in the address, the body or a header
 * names either.
 *
 * Somebody sees the apps that work for them. Whoever runs the workspace sees
 * every app connected to it. Nobody is told whether a connection exists that
 * they are not shown.
 *
 * What these answer is for one page of our own, which says it in the person's
 * language. So a refusal here is a word from a short list and no sentence.
 */
import { registeredAppOfId } from "@loonext/shared";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { signInProofRefusal } from "../auth/confirm-action";
import { refusedWhileStopped } from "../auth/not-me";
import { APP_TOKENS_BUSY_RETRY_AFTER_SECONDS } from "../connected-apps/oauth-token";
import { appTokenKeyring } from "../connected-apps/token";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { secondsLeftInTheHour } from "./app-requests";
import { resolveActorNames } from "./core/attribution";
import { parseJsonBody, pathUuid } from "./core/http";

export const appConnectionRoutes = new Hono<AppEnv>();

/** Why a change did not happen, and the status it is told with. The page has a sentence for each. */
export const APP_CONNECTION_REFUSALS = Object.freeze({
  /** No such connection, it has ended, or it is not this person's to see. */
  gone: 404,
  /** A workspace's own app is paused and ended on its own page. */
  own_app: 409,
  /** We paused it, and nobody in the workspace turns it back on. */
  ours: 409,
  /** Somebody else paused it, and it is theirs to turn back on. Or the switch, which is not this person's to change. */
  not_yours: 403,
  /** This workspace made as many changes that take proof as one may in an hour. */
  too_many_changes: 429,
  /** The database could not take the turn in time. Nothing happened. */
  busy: 503,
} as const);
export type AppConnectionRefusal = keyof typeof APP_CONNECTION_REFUSALS;

function refuse(c: Context<AppEnv>, refusal: AppConnectionRefusal): Response {
  if (refusal === "busy") c.header("Retry-After", String(APP_TOKENS_BUSY_RETRY_AFTER_SECONDS));
  if (refusal === "too_many_changes") c.header("Retry-After", String(secondsLeftInTheHour()));
  return c.json({ refused: refusal }, APP_CONNECTION_REFUSALS[refusal]);
}

/**
 * What the database says stands in the way of one change (`app_connection_stop`):
 * nothing, that it is so already, or why not. The list says one of these for
 * every row and every change.
 */
const standsForPause = z.enum(["go", "done", "gone", "own_app"]);
const standsForTurnOn = z.enum(["go", "done", "gone", "own_app", "ours", "not_yours"]);
const standsForDisconnect = z.enum(["go", "gone", "own_app"]);

/** What each step itself answers: that it is done, or why not. */
const paused = z.enum(["done", "gone", "own_app"]);
const turnedOn = z.enum([
  "done",
  "gone",
  "own_app",
  "ours",
  "not_yours",
  "changes_stopped",
  "too_many_changes",
  "authenticator",
  "email",
]);
const ended = z.enum(["done", "gone", "own_app"]);
const switched = z.enum([
  "done",
  "gone",
  "not_yours",
  "changes_stopped",
  "too_many_changes",
  "authenticator",
  "email",
]);

/** The one row of `app_crew_switch_seen`: the switch, and what stands in the way of changing it. */
const switchRow = z.strictObject({ is_on: z.boolean(), change: z.enum(["go", "not_yours", "gone"]) });

/** What the page sends to change the switch, and nothing else. */
const switchPress = z.strictObject({ on: z.boolean() });

/** One row of `app_connections_seen`, and nothing else. */
const seenRow = z.strictObject({
  id: z.uuid(),
  registered_app: z.string().nullable(),
  company_app_id: z.uuid().nullable(),
  own_app_name: z.string().nullable(),
  person_id: z.uuid().nullable(),
  connected_at: z.string(),
  scopes: z.array(z.string()),
  all_numbers: z.boolean(),
  number_ids: z.array(z.uuid()),
  expires_at: z.string().nullable(),
  ran_out: z.boolean(),
  paused: z.boolean(),
  paused_by_us: z.boolean(),
  paused_by_person: z.boolean(),
  held_by_switch: z.boolean(),
  last_used_at: z.string().nullable(),
  pause: standsForPause,
  turn_on: standsForTurnOn,
  disconnect: standsForDisconnect,
});
type SeenRow = z.infer<typeof seenRow>;

// A lock not had in time, a statement that ran out, and a deadlock the database ended: nothing was written, and the next try can work.
const BUSY: ReadonlySet<unknown> = new Set(["55P03", "57014", "40P01"]);

/** The database failed a step: its code only, since its own sentence can quote what it was sent. */
function failed(step: string, error: { code?: unknown }): Error {
  const code = typeof error.code === "string" && /^[0-9A-Z]{5}$/.test(error.code) ? error.code : "unknown";
  return new Error(`${step} failed (${code})`);
}

/**
 * Whose a connection is, for the person looking: their own, the workspace's, or
 * a crew member's. A row that is a bot's and somebody's at once, or an app of
 * our list and the workspace's own at once, is one the table never holds.
 */
function whoseAndWhich(row: SeenRow, lookingId: string) {
  const own = row.company_app_id !== null;
  if (own === (row.registered_app !== null) || own !== (row.own_app_name !== null) || (own && row.person_id !== null)) {
    throw new TypeError("app_connections_seen answered a row this server does not understand");
  }
  const theirs = row.person_id === lookingId ? "yours" : "crew";
  const whose = row.person_id === null ? "company" : theirs;
  const registeredKind = row.person_id === null ? "company" : "person";
  const kind = own ? "own" : registeredKind;
  // An app that has left our list keeps its connection until somebody ends it, and has no name to show.
  const name = own ? row.own_app_name : (registeredAppOfId(row.registered_app)?.name ?? null);
  return { whose, kind, name } as const;
}

/**
 * How a connection stands, in one word: the one thing the screen says about it.
 * The switch comes before a pause of somebody's here, because no pause is
 * lifted by its person while the switch holds their app.
 */
function stateOf(row: SeenRow): "ran_out" | "paused_by_us" | "crew_apps_off" | "paused" | "on" {
  if (row.held_by_switch && row.person_id === null) {
    throw new TypeError("app_connections_seen answered a row this server does not understand");
  }
  if (row.ran_out) return "ran_out";
  if (row.paused_by_us) return "paused_by_us";
  if (row.held_by_switch) return "crew_apps_off";
  return row.paused ? "paused" : "on";
}

/**
 * Whose pause it is: ours, the person's the app works for, or somebody's who
 * runs the workspace. A row that is paused by two of them, or by somebody and
 * not paused, is one the database never answers.
 */
function pausedBy(row: SeenRow): "us" | "person" | "admin" | null {
  const isPaused = row.paused;
  if ((row.paused_by_us || row.paused_by_person) && !isPaused) {
    throw new TypeError("app_connections_seen answered a row this server does not understand");
  }
  if (row.paused_by_us && row.paused_by_person) {
    throw new TypeError("app_connections_seen answered a row this server does not understand");
  }
  if (!isPaused) return null;
  if (row.paused_by_us) return "us";
  return row.paused_by_person ? "person" : "admin";
}

appConnectionRoutes.get("/app-connections", async (c) => {
  const env = getEnv(c.env);
  if (!appTokenKeyring(env)) return c.notFound();
  const db = getDb(env);
  const step = "app_connections_seen";
  const switchStep = "app_crew_switch_seen";
  const asked = { p_company_id: c.get("companyId"), p_person_id: c.get("userId") };
  const [{ data, error }, shown] = await Promise.all([db.rpc(step, asked), db.rpc(switchStep, asked)]);
  if (error) throw failed(step, error);
  if (shown.error) throw failed(switchStep, shown.error);
  const rows = z.array(seenRow).parse(data);
  // Always one row, which says so when there is nothing to show.
  const [crewSwitch] = z.tuple([switchRow]).parse(shown.data);

  const lookingId = c.get("userId");
  const crew = rows.flatMap((row) => (row.person_id !== null && row.person_id !== lookingId ? [row.person_id] : []));
  const names = await resolveActorNames(db, crew);

  c.header("Cache-Control", "no-store");
  return c.json({
    // Only a plain "go" is a yes.
    crew_apps: { on: crewSwitch.is_on, can_change: crewSwitch.change === "go" },
    connections: rows.map((row) => {
      const { whose, kind, name } = whoseAndWhich(row, lookingId);
      return {
        id: row.id,
        app: { name, kind },
        whose,
        // Who a crew member's app works for. The person looking knows their own name.
        person: whose === "crew" ? { id: row.person_id, name: names.get(row.person_id ?? "") ?? null } : null,
        scopes: row.scopes,
        all_numbers: row.all_numbers,
        number_ids: row.number_ids,
        connected_at: row.connected_at,
        expires_at: row.expires_at,
        last_used_at: row.last_used_at,
        state: stateOf(row),
        paused_by: pausedBy(row),
        // Only a plain "go" is a yes.
        can_pause: row.pause === "go",
        can_turn_on: row.turn_on === "go",
        can_disconnect: row.disconnect === "go",
      };
    }),
  });
});

appConnectionRoutes.post("/app-connections/:id/pause", async (c) => {
  const env = getEnv(c.env);
  if (!appTokenKeyring(env)) return c.notFound();
  const id = pathUuid(c, "id");
  const step = "app_connection_pause";
  const { data, error } = await getDb(env).rpc(step, {
    p_connection_id: id,
    p_person_id: c.get("userId"),
    p_company_id: c.get("companyId"),
  });
  if (error) {
    if (BUSY.has(error.code)) return refuse(c, "busy");
    throw failed(step, error);
  }
  const said = paused.safeParse(data);
  if (!said.success) throw new TypeError(`${step} answered a word this server does not understand`);
  return said.data === "done" ? c.body(null, 204) : refuse(c, said.data);
});

appConnectionRoutes.post("/app-connections/:id/turn-on", async (c) => {
  const env = getEnv(c.env);
  if (!appTokenKeyring(env)) return c.notFound();
  const id = pathUuid(c, "id");
  const step = "app_connection_turn_on";
  const { data, error } = await getDb(env).rpc(step, {
    p_connection_id: id,
    p_person_id: c.get("userId"),
    p_company_id: c.get("companyId"),
    p_session_id: c.get("sessionId") ?? null,
  });
  if (error) {
    if (BUSY.has(error.code)) return refuse(c, "busy");
    throw failed(step, error);
  }
  const said = turnedOn.safeParse(data);
  if (!said.success) throw new TypeError(`${step} answered a word this server does not understand`);
  const word = said.data;
  if (word === "done") return c.body(null, 204);
  if (word === "authenticator" || word === "email") return signInProofRefusal(c, "connect_app", word);
  // The answer every change gets while changes are stopped, which says until
  // when. When it is over in the moment between, the press can be made again.
  if (word === "changes_stopped") return (await refusedWhileStopped(c)) ?? refuse(c, "busy");
  return refuse(c, word);
});

appConnectionRoutes.post("/app-connections/crew-apps", async (c) => {
  const env = getEnv(c.env);
  if (!appTokenKeyring(env)) return c.notFound();
  const press = await parseJsonBody(c, switchPress);
  const step = "app_crew_switch_set";
  const { data, error } = await getDb(env).rpc(step, {
    p_company_id: c.get("companyId"),
    p_person_id: c.get("userId"),
    p_session_id: c.get("sessionId") ?? null,
    p_on: press.on,
  });
  if (error) {
    if (BUSY.has(error.code)) return refuse(c, "busy");
    throw failed(step, error);
  }
  const said = switched.safeParse(data);
  if (!said.success) throw new TypeError(`${step} answered a word this server does not understand`);
  const word = said.data;
  if (word === "done") return c.body(null, 204);
  if (word === "authenticator" || word === "email") return signInProofRefusal(c, "connect_app", word);
  if (word === "changes_stopped") return (await refusedWhileStopped(c)) ?? refuse(c, "busy");
  return refuse(c, word);
});

appConnectionRoutes.post("/app-connections/:id/disconnect", async (c) => {
  const env = getEnv(c.env);
  if (!appTokenKeyring(env)) return c.notFound();
  const id = pathUuid(c, "id");
  const step = "app_connection_end";
  const { data, error } = await getDb(env).rpc(step, {
    p_connection_id: id,
    p_person_id: c.get("userId"),
    p_company_id: c.get("companyId"),
  });
  if (error) {
    if (BUSY.has(error.code)) return refuse(c, "busy");
    throw failed(step, error);
  }
  const said = ended.safeParse(data);
  if (!said.success) throw new TypeError(`${step} answered a word this server does not understand`);
  return said.data === "done" ? c.body(null, 204) : refuse(c, said.data);
});
