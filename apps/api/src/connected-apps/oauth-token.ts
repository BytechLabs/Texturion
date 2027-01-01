/**
 * Where a connected app gets its tokens (D275): a one-use code for the first
 * pair, and a refresh token for the next.
 *
 *   GET  /.well-known/oauth-authorization-server   what an app reads first
 *   POST /oauth/token                              grant_type=authorization_code | refresh_token
 *
 * Neither is there until the keys of the token check are set and our list
 * holds an app.
 *
 * The order is the point, as at the door. Nothing here is believed and nothing
 * is looked up until the request is a form, names an app on our list in the
 * one way that app proves itself, and carries a code or refresh token that is
 * ours by its check. What is ours is counted before the database is asked. A
 * refresh is then counted for its connection before the token is spent, so an
 * app that is told to wait has lost nothing.
 *
 * Whether a code or a refresh token is still good is the database's to say,
 * in one step each (`app_code_redeem`, `app_token_refresh`). This file never
 * decides it, and never learns why the answer was no. What the database
 * refused is always told to the app as refused, however many refusals came
 * before it: "try again" is only ever said about something that can work later.
 *
 * Codes, refresh tokens and secrets arrive in the body. Nothing of the body
 * goes into a log line or an error: a line names the answer, the kind of
 * request and the app, and a failure of ours names the database's own code.
 */
import { grantableAppScopes, REGISTERED_APPS } from "@loonext/shared";
import type { AppHolder } from "@loonext/shared";
import { Hono } from "hono";
import type { Context } from "hono";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import type { Env } from "../env";
import { networkOf } from "../http/network";
import { APP_EDGE_WINDOW_SECONDS, appEdgeTake } from "./edge-count";
import { tokenAsker } from "./oauth-client";
import type { TokenAsker } from "./oauth-client";
import { APP_GRANT_TYPES, APP_OAUTH_PATHS, appAuthorizationServerMetadata, appResource } from "./oauth-metadata";
import type { AppGrantType } from "./oauth-metadata";
import { APP_OFF_RETRY_AFTER_SECONDS } from "./request";
import { appTokenKeyring, mintAppToken, readAppTokenOfKind } from "./token";
import type { AppTokenKeyring } from "./token";

export const appOAuthRoutes = new Hono<AppEnv>();

/**
 * The routes for connecting are there once two things are true: the keys that
 * check a token are set, and our list holds an app that could ask. The keys
 * alone also open the door to a workspace's own app, which never comes here,
 * so by themselves they put up no document and no route. No app goes on the
 * list before every route the document names is answered.
 */
export function connecting(env: Env): AppTokenKeyring | null {
  const keyring = appTokenKeyring(env);
  return REGISTERED_APPS.length > 0 ? keyring : null;
}

appOAuthRoutes.get(APP_OAUTH_PATHS.metadata, (c) => {
  const env = getEnv(c.env);
  if (!connecting(env)) return c.notFound();
  c.header("Cache-Control", "public, max-age=300");
  return c.json(appAuthorizationServerMetadata(env));
});

appOAuthRoutes.post(APP_OAUTH_PATHS.token, async (c) => {
  const env = getEnv(c.env);
  const keyring = connecting(env);
  if (!keyring) return c.notFound();
  // What this answers is a secret or is about one, whatever the answer.
  c.header("Cache-Control", "no-store");
  c.header("Pragma", "no-cache");
  return answer(c, env, keyring);
});

/** How long an app waits when the database could not take its turn in time. */
export const APP_TOKENS_BUSY_RETRY_AFTER_SECONDS = 5;

/** The longest form this reads. A token request is a few hundred characters. */
const FORM_CHARS_AT_MOST = 8192;
const FORM = /^application\/x-www-form-urlencoded\s*(?:;|$)/i;
/** RFC 7636: 43 to 128 of these. The database checks it again, with the code. */
const CODE_VERIFIER = /^[\w.~-]{43,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** An access token never lasts this long. An answer that says so is not believed. */
const ACCESS_SECONDS_AT_MOST = 86_400;

/** The refusals of RFC 6749 section 5.2, and RFC 8707's for a token asked for another place. */
type Refusal = "invalid_request" | "invalid_client" | "invalid_grant" | "unsupported_grant_type" | "invalid_target";

/**
 * What each refusal says. Another company's program reads these, so they are
 * in English. None says which check failed.
 */
const REFUSALS = Object.freeze({
  invalid_request: [400, "This request is not a form, or it leaves out or repeats something."],
  invalid_client: [401, "This app could not show that it is the app it names."],
  invalid_grant: [400, "This code or refresh token cannot be used. Connect the app again."],
  unsupported_grant_type: [400, "Only authorization_code and refresh_token are answered here."],
  invalid_target: [400, "Tokens for this app are not for that resource."],
} as const satisfies Record<Refusal, readonly [400 | 401, string]>);

/** Who is asking and from where, as far as it is known when an answer is given. */
interface Asking {
  readonly env: Env;
  /** Null until an app has shown it is on our list. */
  readonly asker: TokenAsker | null;
  /** Null until the request named one of the two. */
  readonly grant: AppGrantType | null;
}

/** The form as it was sent, or null: longer than a token request is, or one name twice. */
function readForm(text: string): ReadonlyMap<string, string> | null {
  if (text.length > FORM_CHARS_AT_MOST) return null;
  const form = new Map<string, string>();
  for (const [name, value] of new URLSearchParams(text)) {
    if (form.has(name)) return null;
    form.set(name, value);
  }
  return form;
}

/** A value of the form. One sent empty was not sent (RFC 6749 section 3.2). */
function sent(form: ReadonlyMap<string, string>, name: string): string | undefined {
  const value = form.get(name);
  return value === undefined || value === "" ? undefined : value;
}

/** What a count that is kept for an address is kept under: its network, in letters, digits and lines only. */
export function addressOf(c: Context<AppEnv>): string {
  const network = networkOf(c.req.header("cf-connecting-ip") ?? "");
  return network.replaceAll(/[^\w-]/g, "_").slice(0, 100) || "unknown";
}

async function answer(c: Context<AppEnv>, env: Env, keyring: AppTokenKeyring): Promise<Response> {
  const nobody: Asking = { env, asker: null, grant: null };
  if (!FORM.test(c.req.header("Content-Type") ?? "")) return refuse(c, nobody, "invalid_request");
  const form = readForm(await c.req.text());
  if (!form) return refuse(c, nobody, "invalid_request");

  const grantType = sent(form, "grant_type");
  if (grantType === undefined) return refuse(c, nobody, "invalid_request");
  const grant = APP_GRANT_TYPES.find((known) => known === grantType) ?? null;
  if (!grant) return refuse(c, nobody, "unsupported_grant_type");

  const authorization = c.req.header("Authorization");
  const asker = await tokenAsker(env, keyring, {
    clientId: sent(form, "client_id"),
    clientSecret: sent(form, "client_secret"),
    authorization,
  });
  if (!asker) {
    // RFC 6749 section 5.2: an app that tried with the header is answered in the header's own words.
    if (/^Basic\b/i.test(authorization ?? "")) c.header("WWW-Authenticate", 'Basic realm="Loonext apps"');
    return refuse(c, { env, asker: null, grant }, "invalid_client");
  }
  const asking: Asking = { env, asker, grant };

  // Where the tokens are for is the app's own place, from our list. An app may
  // say it (RFC 8707), and then it has to say exactly that.
  const resource = sent(form, "resource");
  if (resource !== undefined && resource !== appResource(env, asker.app.works_at)) {
    return refuse(c, asking, "invalid_target");
  }

  return grant === "authorization_code" ? withCode(c, asking, asker, keyring, form) : withRefreshToken(c, asking, asker, keyring, form);
}

/** A code for the first pair of tokens. */
async function withCode(
  c: Context<AppEnv>,
  asking: Asking,
  asker: TokenAsker,
  keyring: AppTokenKeyring,
  form: ReadonlyMap<string, string>,
): Promise<Response> {
  const { env } = asking;
  const code = sent(form, "code");
  const redirectUri = sent(form, "redirect_uri");
  const codeVerifier = sent(form, "code_verifier");
  if (code === undefined || redirectUri === undefined || codeVerifier === undefined) {
    return refuse(c, asking, "invalid_request");
  }
  const read = await readAppTokenOfKind(keyring, code, "code");
  // A return address that is not the app's own, and a secret no app could have made, never reach the database.
  if (!read.ours || !asker.app.redirect_uris.includes(redirectUri) || !CODE_VERIFIER.test(codeVerifier)) {
    return refuse(c, asking, "invalid_grant");
  }

  const beforeLookup = await appEdgeTake(env, "token_requests_before_lookup", read.hash);
  if (!beforeLookup.allowed) return wait(c, asking, "too_many", beforeLookup.retryAfterSeconds);

  const access = await mintAppToken(keyring, "access");
  const refresh = await mintAppToken(keyring, "refresh");
  const { data, error } = await getDb(env).rpc("app_code_redeem", {
    p_code_hash: read.hash,
    p_client_id: asker.app.client_id,
    p_redirect_uri: redirectUri,
    p_code_verifier: codeVerifier,
    p_audience: asker.app.works_at,
    p_access_hash: access.hash,
    p_refresh_hash: refresh.hash,
  });
  if (error) return troubled(c, asking, "app_code_redeem", error);
  const issued = issuedBy("app_code_redeem", data);
  if (!issued) return refuse(c, asking, "invalid_grant", "the_database");
  return tokens(c, asker, issued, access.token, refresh.token);
}

/** A refresh token for the next pair. */
async function withRefreshToken(
  c: Context<AppEnv>,
  asking: Asking,
  asker: TokenAsker,
  keyring: AppTokenKeyring,
  form: ReadonlyMap<string, string>,
): Promise<Response> {
  const { env } = asking;
  const presented = sent(form, "refresh_token");
  if (presented === undefined) return refuse(c, asking, "invalid_request");
  const read = await readAppTokenOfKind(keyring, presented, "refresh");
  if (!read.ours) return refuse(c, asking, "invalid_grant");

  const beforeLookup = await appEdgeTake(env, "token_requests_before_lookup", read.hash);
  if (!beforeLookup.allowed) return wait(c, asking, "too_many", beforeLookup.retryAfterSeconds);

  // Which connection, before anything is spent: the count below is kept for it.
  // A token from another time names none, and is counted for nobody's connection.
  const db = getDb(env);
  const asked = await db.rpc("app_refresh_connection", { p_refresh_hash: read.hash });
  if (asked.error) return troubled(c, asking, "app_refresh_connection", asked.error);
  const connectionId = connectionNamedBy(asked.data);
  if (connectionId === null) return refuse(c, asking, "invalid_grant", "the_database");

  const forConnection = await appEdgeTake(env, "token_requests", connectionId);
  if (!forConnection.allowed) return wait(c, asking, "too_many", forConnection.retryAfterSeconds);

  const access = await mintAppToken(keyring, "access");
  const refresh = await mintAppToken(keyring, "refresh");
  const { data, error } = await db.rpc("app_token_refresh", {
    p_refresh_hash: read.hash,
    p_registered_app: asker.app.id,
    p_audience: asker.app.works_at,
    p_new_access_hash: access.hash,
    p_new_refresh_hash: refresh.hash,
  });
  if (error) return troubled(c, asking, "app_token_refresh", error);
  const issued = issuedBy("app_token_refresh", data);
  if (!issued) return refuse(c, asking, "invalid_grant", "the_database");
  if (issued.connectionId !== connectionId) {
    throw new Error("app_token_refresh answered for another connection than the token's");
  }
  return tokens(c, asker, issued, access.token, refresh.token);
}

/**
 * Which connection the database named for a refresh token, or null when it
 * said the token names none. It always answers one row that says which of the
 * two, so an answer with nothing in it is our own fault and throws: it is
 * never read as "names none", which tells the app to give up for good.
 */
function connectionNamedBy(data: unknown): string | null {
  const rows: unknown = data;
  if (!Array.isArray(rows) || rows.length !== 1) throw new TypeError("app_refresh_connection did not answer one row");
  const [row] = rows as [{ known?: unknown; connection_id?: unknown } | null];
  if (row?.known === false && row.connection_id === null) return null;
  if (row?.known !== true || typeof row.connection_id !== "string" || !UUID.test(row.connection_id)) {
    throw new TypeError("app_refresh_connection answered a row this server does not understand");
  }
  return row.connection_id;
}

interface Issued {
  readonly connectionId: string;
  readonly scopes: readonly string[];
  readonly expiresInSeconds: number;
}

/**
 * What the database answered: tokens kept, or null for refused. An answer of
 * any other shape is our own fault and throws. It is never read as a yes, and
 * never as a no either, since a no tells the app to give up for good.
 */
function issuedBy(step: string, data: unknown): Issued | null {
  const rows: unknown = data;
  if (!Array.isArray(rows) || rows.length !== 1) throw new TypeError(`${step} did not answer one row`);
  const row = rows[0] as { status?: unknown; connection_id?: unknown; scopes?: unknown; access_expires_at?: unknown } | null;
  if (row === null) throw new TypeError(`${step} did not answer a row`);
  if (row.status === "refused") {
    if (row.connection_id !== null || row.scopes !== null || row.access_expires_at !== null) {
      throw new TypeError(`${step} refused and answered more than that`);
    }
    return null;
  }
  const { connection_id: connectionId, scopes, access_expires_at: expiresAt } = row;
  const until = typeof expiresAt === "string" ? Date.parse(expiresAt) : Number.NaN;
  const expiresInSeconds = Math.floor((until - Date.now()) / 1000);
  const sound =
    row.status === "issued" &&
    typeof connectionId === "string" &&
    UUID.test(connectionId) &&
    Array.isArray(scopes) &&
    scopes.every((scope) => typeof scope === "string") &&
    Number.isFinite(until) &&
    expiresInSeconds > 0 &&
    expiresInSeconds <= ACCESS_SECONDS_AT_MOST;
  if (!sound) throw new TypeError(`${step} answered a row this server does not understand`);
  return Object.freeze({ connectionId, scopes: Object.freeze([...scopes]), expiresInSeconds });
}

/** The pair, as RFC 6749 section 5.1 writes it. */
function tokens(c: Context<AppEnv>, asker: TokenAsker, issued: Issued, accessToken: string, refreshToken: string): Response {
  const { app } = asker;
  // What the door will let these tokens do, so the app is told no more than it gets.
  const holder: AppHolder = { kind: app.kind, subscribesWebhooks: app.subscribes_webhooks };
  const scopes = grantableAppScopes(holder, issued.scopes, app.largest_scopes);
  return c.json({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: issued.expiresInSeconds,
    refresh_token: refreshToken,
    scope: scopes.join(" "),
  });
}

/** `LXOFF`: we switched this app off, or every app. Nothing was spent, so the same request works once it is back on. */
const SWITCHED_OFF = "LXOFF";
/** The database could not take the turn in time (lock not available, statement cancelled). Nothing was spent. */
const BUSY: ReadonlySet<string> = new Set(["55P03", "57014"]);

/**
 * The database did not answer the step. Off and busy mean "not now": the app
 * keeps what it has and asks again. They are never "invalid_grant", which
 * would have it throw the connection away. Anything else is our own fault.
 */
function troubled(c: Context<AppEnv>, asking: Asking, step: string, error: { code?: unknown }): Response {
  const code = typeof error.code === "string" && /^[0-9A-Z]{5,8}$/.test(error.code) ? error.code : "unknown";
  if (code === SWITCHED_OFF) return wait(c, asking, "off", APP_OFF_RETRY_AFTER_SECONDS);
  if (BUSY.has(code)) return wait(c, asking, "busy", APP_TOKENS_BUSY_RETRY_AFTER_SECONDS);
  // The code only. The database's own sentence can quote what it was sent.
  throw new Error(`${step} failed (${code})`);
}

const WAITS = Object.freeze({
  too_many: [429, "Too many requests. Try again in a minute."],
  off: [503, "This app is switched off for now. Try again later."],
  busy: [503, "Loonext is busy right now. Try again in a moment."],
} as const);

/** "Not now": nothing was spent and nothing is wrong with what the app holds. */
function wait(c: Context<AppEnv>, asking: Asking, why: keyof typeof WAITS, retryAfterSeconds: number): Response {
  const [status, description] = WAITS[why];
  if (asking.asker?.proven) console.warn(line(c, asking, why));
  c.header("Retry-After", String(retryAfterSeconds));
  return c.json({ error: "temporarily_unavailable", error_description: description }, status);
}

/**
 * Refuse, and count the refusal.
 *
 * Refusals are counted for the address they come from, ten a minute. An app
 * that showed its secret is counted as that app instead, at a number no
 * honest app reaches, and past it we are told.
 *
 * Past the count, a refusal this server made by itself is answered "try again
 * in a minute". What the database decided is always told as it is: a code or
 * token it refused is spent or over, and an app told to try again would keep
 * trying, and never tell its person to connect again.
 */
async function refuse(
  c: Context<AppEnv>,
  asking: Asking,
  refusal: Refusal,
  decidedBy: "this_server" | "the_database" = "this_server",
): Promise<Response> {
  const { env, asker } = asking;
  let over: boolean;
  if (asker?.proven) {
    over = !(await appEdgeTake(env, "proven_app_failed_token_requests", asker.app.id)).allowed;
    if (over) console.error(`[app tokens] ${asker.app.id} is past its failed token requests for this minute`);
  } else {
    over = !(await appEdgeTake(env, "failed_token_requests", addressOf(c))).allowed;
  }
  if (over && decidedBy === "this_server") return wait(c, asking, "too_many", APP_EDGE_WINDOW_SECONDS);

  if (asker?.proven) console.warn(line(c, asking, refusal));
  const [status, description] = REFUSALS[refusal];
  return c.json({ error: refusal, error_description: description }, status);
}

/** Cloudflare's own name for a request. Anything else in that header is the sender's. */
const RAY = /^[0-9a-f]{16}-[A-Z]{3}$/;

/**
 * One line for our own logs, written only for an app that showed its secret:
 * a client id alone is public, and anybody could fill our logs by naming one.
 * Every part of the line is ours or from a fixed list, nothing the request sent.
 */
function line(c: Context<AppEnv>, asking: Asking, what: string): string {
  const ray = c.req.header("cf-ray") ?? "";
  return `[app tokens] ${what}: grant=${asking.grant ?? "-"} app=${asking.asker?.app.id ?? "-"} ray=${RAY.test(ray) ? ray : "-"}`;
}
