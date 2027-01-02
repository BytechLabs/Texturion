/**
 * The steps behind the Allow page (D275), for the person signed in.
 *
 *   POST /v1/app-requests/look          what the app asked, to be shown
 *   POST /v1/app-requests               the same, stored once somebody presses
 *   POST /v1/app-requests/:id/allow     the press on Allow
 *   POST /v1/app-requests/:id/refuse    the press on Cancel
 *
 * The page hands over the ticket `/oauth/authorize` passed it after the `#`
 * of the page's address. Only a ticket this server made in the last ten
 * minutes is taken, what it holds is checked again by the same check, and a
 * ticket stores one request: the person who stored it gets the same request
 * again while it waits, and nobody else gets anything. Looking stores nothing,
 * so opening a link leaves nothing behind. From the stored request on, the page names it by its id and
 * the database uses what was stored, never what a page sends back.
 *
 * The press on Allow is the one place a connection is made, and the database
 * holds every rule of it: whose request it is and in which workspace, who lets
 * an app in, how many one person connects, how many presses a workspace makes
 * in an hour, and proof that this sign-in is the person's own, given after the
 * request was stored and after this person's last press, so that one proof
 * lets one app in. This server asks the database what would stop a press
 * before it makes one, so that a person hears it before a code is made, and
 * the press asks the same step again under its lock. Only somebody who may
 * manage settings gets as far as the database at all.
 *
 * What these answer is for one page of our own, which says it in the person's
 * language. So a refusal here is a word from a short list and no sentence.
 */
import { registeredAppOfId, roleHasCapability } from "@loonext/shared";
import type { RegisteredApp } from "@loonext/shared";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { sendAppNoticesOf } from "../auth/account-notices";
import { signInProofRefusal } from "../auth/confirm-action";
import { refusedWhileStopped } from "../auth/not-me";
import { backToTheApp, checkAllowRequest } from "../connected-apps/allow-request";
import type { AllowRequestChecked } from "../connected-apps/allow-request";
import { ALLOW_TICKET_LASTS_SECONDS, readAllowTicket } from "../connected-apps/allow-ticket";
import { APP_EDGE_WINDOW_SECONDS, appEdgeTake } from "../connected-apps/edge-count";
import { APP_TOKENS_BUSY_RETRY_AFTER_SECONDS, connecting } from "../connected-apps/oauth-token";
import { APP_OFF_RETRY_AFTER_SECONDS } from "../connected-apps/request";
import { mintAppToken } from "../connected-apps/token";
import type { AppTokenKeyring } from "../connected-apps/token";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { afterResponse } from "../http/after-response";
import { reportHandledFailure } from "../observability/capture";
import { parseJsonBody, pathUuid } from "./core/http";

export const appRequestRoutes = new Hono<AppEnv>();

/** Why a step did not happen, and the status it is told with. The page has a sentence for each. */
export const APP_REQUEST_REFUSALS = Object.freeze({
  /** What the page handed over is no ticket of ours, or holds no request an app of ours could make now. */
  link: 422,
  /** This person may not manage settings, and so lets no app in. */
  ask_an_admin: 403,
  /** The link was used already, the request was answered, or its ten minutes are over. */
  ran_out: 410,
  /** Some numbers were to be chosen and none was, or one is not this workspace's. */
  numbers: 422,
  /** This person connected as many apps as one person may in a day. */
  too_many_today: 409,
  /** This person has as many of their own apps connected as one person may. */
  too_many_at_once: 409,
  /** This workspace pressed Allow as often as one may in an hour. */
  too_many_changes: 429,
  /** This person opened the Allow page as often as anybody may in a minute. */
  wait: 429,
  /** We switched this app off, or every app. */
  off: 503,
  /** The database could not take the turn in time. Nothing happened. */
  busy: 503,
} as const);
export type AppRequestRefusal = keyof typeof APP_REQUEST_REFUSALS;

const RETRY_AFTER_SECONDS: Readonly<Partial<Record<AppRequestRefusal, number>>> = Object.freeze({
  wait: APP_EDGE_WINDOW_SECONDS,
  off: APP_OFF_RETRY_AFTER_SECONDS,
  busy: APP_TOKENS_BUSY_RETRY_AFTER_SECONDS,
});

/** The hour a workspace's presses are counted by is the clock's, so this is when the next one starts. */
export const secondsLeftInTheHour = (): number => 3600 - (Math.floor(Date.now() / 1000) % 3600);

function refuse(c: Context<AppEnv>, refusal: AppRequestRefusal): Response {
  const wait = refusal === "too_many_changes" ? secondsLeftInTheHour() : RETRY_AFTER_SECONDS[refusal];
  if (wait !== undefined) c.header("Retry-After", String(wait));
  return c.json({ refused: refusal }, APP_REQUEST_REFUSALS[refusal]);
}

/** The proof a press still takes, in the database's two words. */
type ProofOwed = "authenticator" | "email";
const isProofOwed = (word: unknown): word is ProofOwed => word === "authenticator" || word === "email";

/**
 * What stops a press: one of the page's words, the proof that is still owed, or
 * that somebody said a change in this workspace was not theirs (D331).
 */
type Stop = AppRequestRefusal | ProofOwed | "changes_stopped";

/**
 * What the database says when it refuses a press, word for word
 * (supabase/tests/connected_app_grants.test.sql holds the same sentences).
 * Anything else it says is our own fault and is never turned into an answer.
 */
const DATABASE_REFUSALS: ReadonlyMap<string, Stop> = new Map<string, Stop>([
  ["this request can no longer be answered", "ran_out"],
  ["this person may not allow that here", "ask_an_admin"],
  ["this workspace takes no such change for now", "changes_stopped"],
  ["this person has connected too many apps today", "too_many_today"],
  ["this person has too many apps connected", "too_many_at_once"],
  ["this workspace has made too many changes that take proof this hour", "too_many_changes"],
  ["this press takes proof by authenticator", "authenticator"],
  ["this press takes proof by emailed code", "email"],
  ["a connection uses only its own workspace's numbers", "numbers"],
]);

/**
 * The words the database's own question answers with, before a press
 * (`app_allow_stop`). Each is one of the page's words or a proof.
 */
const DATABASE_STOPS: ReadonlySet<Stop> = new Set<Stop>([
  "ran_out",
  "ask_an_admin",
  "changes_stopped",
  "too_many_today",
  "too_many_at_once",
  "too_many_changes",
  "authenticator",
  "email",
]);

/**
 * The answer for what stopped a press: the page's word, the usual request for
 * proof, or the answer every change gets while changes are stopped. That last
 * one says until when, which is read for the answer. When it is over in the
 * moment between, the press can be made again at once.
 */
async function stopped(c: Context<AppEnv>, stop: Stop): Promise<Response> {
  if (isProofOwed(stop)) return signInProofRefusal(c, "connect_app", stop);
  if (stop !== "changes_stopped") return refuse(c, stop);
  return (await refusedWhileStopped(c)) ?? refuse(c, "busy");
}

const CHECK_VIOLATION = "23514";
const SWITCHED_OFF = "LXOFF";
const BUSY: ReadonlySet<unknown> = new Set(["55P03", "57014"]);

/** The database did not take a step: as a word for the page where it refused, and a throw where it failed. */
async function refusedBy(
  c: Context<AppEnv>,
  step: string,
  error: { code?: unknown; message?: unknown },
): Promise<Response> {
  if (error.code === SWITCHED_OFF) return refuse(c, "off");
  if (BUSY.has(error.code)) return refuse(c, "busy");
  const stop = error.code === CHECK_VIOLATION ? DATABASE_REFUSALS.get(String(error.message)) : undefined;
  if (stop !== undefined) return stopped(c, stop);
  // The code only. The database's own sentence can quote what it was sent.
  const code = typeof error.code === "string" && /^[0-9A-Z]{5}$/.test(error.code) ? error.code : "unknown";
  throw new Error(`${step} failed (${code})`);
}

/**
 * Who may let an app in. The plan gives a crew member their own apps once an
 * owner has switched that on. No such switch exists yet, so until it does an
 * app of either kind is let in only by somebody who may manage settings.
 */
const mayLetAppsIn = (c: Context<AppEnv>): boolean => roleHasCapability(c.get("role"), "settings.manage");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The one row a database function answered, or a throw. */
function oneRow(step: string, data: unknown): Record<string, unknown> {
  const rows: unknown = data;
  const row: unknown = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (typeof row !== "object" || row === null) throw new TypeError(`${step} did not answer one row`);
  return row as Record<string, unknown>;
}

const ticketSchema = z.strictObject({ ticket: z.string() });

interface Ticketed {
  readonly checked: Extract<AllowRequestChecked, { outcome: "ask" }>;
  readonly askedAt: Date;
  readonly ticketHash: string;
}

/**
 * The request a ticket holds, for somebody who may let an app in, or why not.
 * Looking and storing ask the same, in the same order, so the page never
 * shows a request that a press could not store a moment later.
 */
async function ticketed(c: Context<AppEnv>, keyring: AppTokenKeyring): Promise<Ticketed | Response> {
  const env = getEnv(c.env);
  // The same ten a minute as for the address the browser came from, held for the
  // person now that there is one. Every press answers one stored request, so
  // this bounds the presses and the emails after them as well.
  const opens = await appEdgeTake(env, "allow_page_opens", c.get("userId"));
  if (!opens.allowed) return refuse(c, "wait");
  const { ticket } = await parseJsonBody(c, ticketSchema);
  const read = await readAllowTicket(keyring, ticket, new Date());
  if (!read.ours) return refuse(c, "link");
  if (read.ranOut) return refuse(c, "ran_out");
  const checked = checkAllowRequest(env, read.asked);
  // Whatever is wrong, the person is told the same and the browser is sent nowhere:
  // an app's own mistakes were told to the app before the browser got here.
  if (checked.outcome !== "ask") return refuse(c, "link");
  if (!mayLetAppsIn(c)) return refuse(c, "ask_an_admin");
  return { checked, askedAt: read.askedAt, ticketHash: read.hash };
}

appRequestRoutes.post("/app-requests/look", async (c) => {
  const keyring = connecting(getEnv(c.env));
  if (!keyring) return c.notFound();
  const asked = await ticketed(c, keyring);
  if (asked instanceof Response) return asked;
  const { app, redirectUri, scopes } = asked.checked;
  return c.json({
    request: {
      app: { id: app.id, name: app.name, kind: app.kind },
      // Where the browser goes afterwards, so the page can say it before the press.
      returns_to: new URL(redirectUri).host,
      scopes: [...scopes],
      // About when the link stops working, so the page can say so before a press
      // fails. Counted as the database counts it: from now when a clock of ours
      // dated the link ahead. The press itself is what says it is over.
      ends_at: new Date(Math.min(asked.askedAt.getTime(), Date.now()) + ALLOW_TICKET_LASTS_SECONDS * 1000).toISOString(),
    },
  });
});

appRequestRoutes.post("/app-requests", async (c) => {
  const env = getEnv(c.env);
  const keyring = connecting(env);
  if (!keyring) return c.notFound();
  const asked = await ticketed(c, keyring);
  if (asked instanceof Response) return asked;
  const { app } = asked.checked;

  const { data, error } = await getDb(env).rpc("app_allow_open", {
    p_registered_app: app.id,
    p_client_id: app.client_id,
    p_redirect_uri: asked.checked.redirectUri,
    p_scopes: [...asked.checked.scopes],
    p_code_challenge: asked.checked.codeChallenge,
    p_audience: app.works_at,
    p_state: asked.checked.state,
    p_for_person: app.kind === "person",
    p_person_id: c.get("userId"),
    p_company_id: c.get("companyId"),
    p_ticket_hash: asked.ticketHash,
    p_asked_at: asked.askedAt.toISOString(),
  });
  if (error) return refusedBy(c, "app_allow_open", error);
  const id: unknown = data;
  if (typeof id !== "string" || !UUID.test(id)) throw new TypeError("app_allow_open did not answer a request");
  return c.json({ request: { id } }, 201);
});

interface StoredRequest {
  readonly app: Readonly<RegisteredApp>;
  readonly forPerson: boolean;
}

/**
 * The request as it was stored, for the person it was stored for, in the
 * workspace it was stored in, while it can still be answered. Null when there
 * is none, and also when its app or its return address has left our list
 * since: such an app is let in by nobody.
 */
async function storedRequest(c: Context<AppEnv>, id: string): Promise<StoredRequest | Response | null> {
  const { data, error } = await getDb(getEnv(c.env)).rpc("app_allow_read", {
    p_request_id: id,
    p_person_id: c.get("userId"),
    p_company_id: c.get("companyId"),
  });
  if (error) return refusedBy(c, "app_allow_read", error);
  if (Array.isArray(data) && data.length === 0) return null;
  const row = oneRow("app_allow_read", data);
  const app = registeredAppOfId(row.registered_app);
  if (!app) return null;
  if (row.for_person !== (app.kind === "person")) {
    throw new TypeError("app_allow_read answered a request this server would not have stored");
  }
  // An address the app held when it asked and holds no more is nowhere to go back to.
  if (!app.redirect_uris.some((own) => own === row.redirect_uri)) return null;
  return { app, forPerson: row.for_person };
}

/**
 * What would stop this press now, asked of the database before a code is made
 * for it: the request, who is pressing, whether changes are stopped, the
 * numbers in force and the proof, in that order. Null for nothing. The press
 * asks the same again for itself.
 */
async function whatStops(c: Context<AppEnv>, id: string): Promise<Response | null> {
  const step = "app_allow_standing";
  const { data, error } = await getDb(getEnv(c.env)).rpc(step, {
    p_request_id: id,
    p_person_id: c.get("userId"),
    p_company_id: c.get("companyId"),
    p_session_id: c.get("sessionId") ?? null,
  });
  if (error) return refusedBy(c, step, error);
  const row = oneRow(step, data);
  if (row.stopped === false && row.stopped_by === null) return null;
  const stop = [...DATABASE_STOPS].find((word) => word === row.stopped_by);
  if (row.stopped !== true || stop === undefined) {
    throw new TypeError(`${step} answered a row this server does not understand`);
  }
  return stopped(c, stop);
}

const allowSchema = z.strictObject({
  all_numbers: z.boolean(),
  number_ids: z.array(z.string().regex(UUID)).max(200),
});

/**
 * Who is told was written down by the press. This sends it once the answer has
 * left, and what does not go now is sent by the task that tries again, so
 * nothing here can fail the answer: the connection is made.
 *
 * Without the connection nobody is asked: that would be everybody's emails.
 */
function tellOfThePress(c: Context<AppEnv>, connection: unknown): void {
  const env = getEnv(c.env);
  const sending =
    typeof connection === "string" && UUID.test(connection)
      ? sendAppNoticesOf(env, connection)
      : Promise.reject(new TypeError("app_allow answered no connection to tell people about"));
  afterResponse(
    c,
    sending.catch((error: unknown) => reportHandledFailure(env, "app-connected-notice", error)),
  );
}

appRequestRoutes.post("/app-requests/:id/allow", async (c) => {
  const env = getEnv(c.env);
  const keyring = connecting(env);
  if (!keyring) return c.notFound();
  const id = pathUuid(c, "id");
  const body = await parseJsonBody(c, allowSchema);

  const stored = await storedRequest(c, id);
  if (stored instanceof Response) return stored;
  if (!stored) return refuse(c, "ran_out");
  if (!mayLetAppsIn(c)) return refuse(c, "ask_an_admin");
  // Every number, or a list of some, and never both: a press says one thing.
  // An app for one person sees what that person sees, so it has no list.
  const numberIds = [...new Set(body.number_ids)];
  if (body.all_numbers ? numberIds.length > 0 : stored.forPerson || numberIds.length === 0) return refuse(c, "numbers");
  const stop = await whatStops(c, id);
  if (stop) return stop;

  const code = await mintAppToken(keyring, "code");
  const { data, error } = await getDb(env).rpc("app_allow", {
    p_request_id: id,
    p_person_id: c.get("userId"),
    p_company_id: c.get("companyId"),
    p_session_id: c.get("sessionId") ?? null,
    p_all_numbers: body.all_numbers,
    p_number_ids: numberIds,
    p_code_hash: code.hash,
  });
  if (error) return refusedBy(c, "app_allow", error);
  const made = oneRow("app_allow", data);
  const back = backAddress("app_allow", made, stored.app);

  tellOfThePress(c, made.connection_id);
  c.header("Cache-Control", "no-store");
  return c.json({ go_to: backToTheApp(env, back.redirectUri, { code: code.token }, back.state) });
});

appRequestRoutes.post("/app-requests/:id/refuse", async (c) => {
  const env = getEnv(c.env);
  if (!connecting(env)) return c.notFound();
  const id = pathUuid(c, "id");
  const stored = await storedRequest(c, id);
  if (stored instanceof Response) return stored;
  if (!stored) return refuse(c, "ran_out");
  if (!mayLetAppsIn(c)) return refuse(c, "ask_an_admin");

  const { data, error } = await getDb(env).rpc("app_allow_refuse", {
    p_request_id: id,
    p_person_id: c.get("userId"),
    p_company_id: c.get("companyId"),
  });
  if (error) return refusedBy(c, "app_allow_refuse", error);
  // Answered or over between the two steps: nothing was refused just now, so nobody is sent anywhere.
  if (Array.isArray(data) && data.length === 0) return refuse(c, "ran_out");
  const back = backAddress("app_allow_refuse", oneRow("app_allow_refuse", data), stored.app);
  c.header("Cache-Control", "no-store");
  return c.json({ go_to: backToTheApp(env, back.redirectUri, { error: "access_denied" }, back.state) });
});

/**
 * Where the database says the browser goes back to. It is the address that
 * was stored, which was one of the app's own when it was stored. It is held
 * to the app's own list once more here, so that nothing else is ever handed
 * to a browser as a place to go.
 */
function backAddress(
  step: string,
  row: Record<string, unknown>,
  app: Readonly<RegisteredApp>,
): { redirectUri: string; state: string } {
  const { state } = row;
  const redirectUri = app.redirect_uris.find((own) => own === row.redirect_uri);
  if (redirectUri === undefined || typeof state !== "string") {
    throw new TypeError(`${step} answered a row this server does not understand`);
  }
  return { redirectUri, state };
}
