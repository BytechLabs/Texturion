/**
 * The connected apps somebody is shown, and the press that disconnects one (D275).
 *
 *   GET  /v1/app-connections                   the list
 *   POST /v1/app-connections/:id/disconnect
 *
 * The database holds every rule: who is shown which connection, who may end
 * it, and what stands in the way. The list carries its answer for each row, so
 * the screen offers what a press would do, and the press asks the same step
 * again under its lock. This server keeps no copy of the rules. It names the
 * app, says whose it is, and turns the database's one word into an answer. A
 * word it does not know is our own fault and is thrown.
 *
 * A disconnect takes away, so it asks for no proof and is taken while changes
 * are stopped (D331). It is not taken back: the app is connected again by a
 * new press on Allow.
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

import { APP_TOKENS_BUSY_RETRY_AFTER_SECONDS } from "../connected-apps/oauth-token";
import { appTokenKeyring } from "../connected-apps/token";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { resolveActorNames } from "./core/attribution";
import { pathUuid } from "./core/http";

export const appConnectionRoutes = new Hono<AppEnv>();

/** Why a disconnect did not happen, and the status it is told with. The page has a sentence for each. */
export const APP_CONNECTION_REFUSALS = Object.freeze({
  /** No such connection, it has ended, or it is not this person's to see. */
  gone: 404,
  /** A workspace's own app ends when it is removed, on its own page. */
  own_app: 409,
  /** The database could not take the turn in time. Nothing happened. */
  busy: 503,
} as const);
export type AppConnectionRefusal = keyof typeof APP_CONNECTION_REFUSALS;

function refuse(c: Context<AppEnv>, refusal: AppConnectionRefusal): Response {
  if (refusal === "busy") c.header("Retry-After", String(APP_TOKENS_BUSY_RETRY_AFTER_SECONDS));
  return c.json({ refused: refusal }, APP_CONNECTION_REFUSALS[refusal]);
}

/**
 * What the database says stands in the way of a disconnect (`app_connection_stop`):
 * nothing, or why not. The list says one of these for every row.
 */
const stands = z.enum(["go", "gone", "own_app"]);
/** What the disconnect itself answers: that it is done, or why not. */
const ended = z.enum(["done", "gone", "own_app"]);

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
  last_used_at: z.string().nullable(),
  disconnect: stands,
});
type SeenRow = z.infer<typeof seenRow>;

const BUSY: ReadonlySet<unknown> = new Set(["55P03", "57014"]);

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

/** How a connection stands, in one word: the one thing the screen says about it. */
function stateOf(row: SeenRow): "ran_out" | "paused_by_us" | "paused" | "on" {
  if (row.ran_out) return "ran_out";
  if (row.paused_by_us) return "paused_by_us";
  return row.paused ? "paused" : "on";
}

appConnectionRoutes.get("/app-connections", async (c) => {
  const env = getEnv(c.env);
  if (!appTokenKeyring(env)) return c.notFound();
  const db = getDb(env);
  const step = "app_connections_seen";
  const { data, error } = await db.rpc(step, { p_company_id: c.get("companyId"), p_person_id: c.get("userId") });
  if (error) throw failed(step, error);
  const rows = z.array(seenRow).parse(data);

  const lookingId = c.get("userId");
  const crew = rows.flatMap((row) => (row.person_id !== null && row.person_id !== lookingId ? [row.person_id] : []));
  const names = await resolveActorNames(db, crew);

  c.header("Cache-Control", "no-store");
  return c.json({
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
        // Only a plain "go" is a yes.
        can_disconnect: row.disconnect === "go",
      };
    }),
  });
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
