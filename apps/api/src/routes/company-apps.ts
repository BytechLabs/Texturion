/**
 * A workspace's own app (D275, D370): the presses that make one, change what it
 * may do, give it a new token, rename it and remove it.
 *
 *   POST /v1/company-apps               make one, and show its token once
 *   POST /v1/company-apps/:id/access    its permissions, its numbers, its end
 *   POST /v1/company-apps/:id/token     a new token, shown once, and the old one stops
 *   POST /v1/company-apps/:id/name      another name
 *   POST /v1/company-apps/:id/remove    remove it, which ends its token for good
 *
 * The list of connected apps shows these beside every other app
 * (`GET /v1/app-connections`).
 *
 * The database holds every rule: who may press, what stands in the way, and
 * what a press that gives is asked. This server keeps no copy. It makes the
 * token, hands the database its hash, and turns the database's one word into an
 * answer. A word it does not know is our own fault and is thrown.
 *
 * Making an app, giving it more and a new token give something. So they ask
 * what a press on Allow asks: proof that nothing else used, a workspace that
 * takes changes (D331), and room in the workspace's count of changes that take
 * proof. Less for an app, another name and removing it give nothing, ask
 * nothing and are taken while changes are stopped. Whether a change is more or
 * less is the database's to say, from what the app holds under its lock.
 *
 * A token is shown in the answer that made it and kept nowhere on our side.
 * The database gets its hash and the first few characters.
 *
 * Who is pressing is the person this sign-in belongs to, and where is the
 * workspace the sign-in is in. Nothing in the address, the body or a header
 * names either.
 *
 * What these answer is for one page of our own, which says it in the person's
 * language. So a refusal here is a word from a short list and no sentence.
 */
import { appMayHold, appScopeKind } from "@loonext/shared";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { signInProofRefusal } from "../auth/confirm-action";
import { refusedWhileStopped } from "../auth/not-me";
import { APP_TOKENS_BUSY_RETRY_AFTER_SECONDS } from "../connected-apps/oauth-token";
import { appTokenKeyring, mintAppToken } from "../connected-apps/token";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { secondsLeftInTheHour } from "./app-requests";
import { parseJsonBody, pathUuid } from "./core/http";

export const companyAppRoutes = new Hono<AppEnv>();

/** Why a press did not happen, and the status it is told with. The page has a sentence for each. */
export const COMPANY_APP_REFUSALS = Object.freeze({
  /** No such app, it was removed, or whoever asks is not at work here. */
  gone: 404,
  /** Somebody at work here who does not run the workspace. */
  not_yours: 403,
  /** The workspace has another app whose name reads the same. */
  name_taken: 409,
  /** No name, one too long, or one with a character nobody sees. */
  name: 422,
  /** Some numbers were to be chosen and none was, or one is not this workspace's. */
  numbers: 422,
  /** This person connected as many apps as one person may in a day. */
  too_many_today: 409,
  /** The workspace has as many apps and keys as it may. */
  too_many_apps: 409,
  /** This workspace made as many changes that take proof as one may in an hour. */
  too_many_changes: 429,
  /** The database could not take the turn in time. Nothing happened. */
  busy: 503,
} as const);
export type CompanyAppRefusal = keyof typeof COMPANY_APP_REFUSALS;

function refuse(c: Context<AppEnv>, refusal: CompanyAppRefusal): Response {
  if (refusal === "busy") c.header("Retry-After", String(APP_TOKENS_BUSY_RETRY_AFTER_SECONDS));
  if (refusal === "too_many_changes") c.header("Retry-After", String(secondsLeftInTheHour()));
  return c.json({ refused: refusal }, COMPANY_APP_REFUSALS[refusal]);
}

/** What a press that gives is asked, when something is missing (`app_give_stop`). */
const GIVE_STOPS = ["changes_stopped", "too_many_changes", "authenticator", "email"] as const;

/** What each step itself answers: that it is done, or why not. */
const made = z.enum(["done", "gone", "not_yours", "too_many_today", "too_many_apps", "numbers", "name_taken", "name", ...GIVE_STOPS]);
const given = z.enum(["done", "gone", "not_yours", "numbers", ...GIVE_STOPS]);
const tokenGiven = z.enum(["done", "gone", "not_yours", ...GIVE_STOPS]);
const named = z.enum(["done", "gone", "not_yours", "name_taken", "name"]);
const removed = z.enum(["done", "gone", "not_yours"]);

/** The one row of `company_app_make`: its word, and what it made when the word is done. */
const madeRow = z.strictObject({ word: made, company_app_id: z.uuid().nullable(), connection_id: z.uuid().nullable() });

/** A workspace's own app is a bot, and one that subscribes no webhooks. */
const OWN_APP = Object.freeze({ kind: "company", subscribesWebhooks: false } as const);
/** How soon an app may end at the earliest, so that an end never passes on the way to the database. */
const ENDS_NO_SOONER_THAN_MS = 5 * 60_000;

/**
 * What the page sends about what an app may do, and nothing else. Whether it
 * is well formed is decided here, so that the database is sent only what a
 * press of ours could say. What it means is the database's to decide.
 */
const access = {
  // Each one is a permission a workspace's own app may hold, and each is there once.
  scopes: z
    .array(z.string().max(64))
    .min(1)
    .max(64)
    .refine((scopes) => new Set(scopes).size === scopes.length)
    .refine((scopes) => scopes.every((scope) => appScopeKind(scope) !== null && appMayHold(OWN_APP, scope))),
  all_numbers: z.boolean(),
  number_ids: z.array(z.uuid()).max(200),
  // A moment with its offset, and one that is still ahead.
  expires_at: z.iso
    .datetime({ offset: true })
    .refine((end) => Date.parse(end) > Date.now() + ENDS_NO_SOONER_THAN_MS)
    .nullable(),
};
/** The database keeps a name in one spelling and holds what a name may be. This only keeps a book out. */
const name = z.string().max(500);

const makePress = z.strictObject({ name, ...access });
const accessPress = z.strictObject(access);
const namePress = z.strictObject({ name });

// A lock not had in time, a statement that ran out, and a deadlock the database ended: nothing was written, and the next try can work.
const BUSY: ReadonlySet<unknown> = new Set(["55P03", "57014", "40P01"]);

/** The database failed a step: its code only, since its own sentence can quote what it was sent. */
function failed(step: string, error: { code?: unknown }): Error {
  const code = typeof error.code === "string" && /^[0-9A-Z]{5}$/.test(error.code) ? error.code : "unknown";
  return new Error(`${step} failed (${code})`);
}

type GiveStop = (typeof GIVE_STOPS)[number];
const isProofOwed = (word: string): word is "authenticator" | "email" => word === "authenticator" || word === "email";

/** The answer to a word that is not "done". */
async function told(c: Context<AppEnv>, word: CompanyAppRefusal | GiveStop): Promise<Response> {
  if (isProofOwed(word)) return signInProofRefusal(c, "connect_app", word);
  // The answer every change gets while changes are stopped, which says until
  // when. When it is over in the moment between, the press can be made again.
  if (word === "changes_stopped") return (await refusedWhileStopped(c)) ?? refuse(c, "busy");
  return refuse(c, word);
}

/** Every number, or a list of some, and never both: a press says one thing. */
function numbersOf(press: { all_numbers: boolean; number_ids: string[] }): string[] | null {
  const ids = [...new Set(press.number_ids)];
  if (press.all_numbers ? ids.length > 0 : ids.length === 0) return null;
  return ids;
}

companyAppRoutes.post("/company-apps", async (c) => {
  const env = getEnv(c.env);
  const keyring = appTokenKeyring(env);
  if (!keyring) return c.notFound();
  const press = await parseJsonBody(c, makePress);
  const numberIds = numbersOf(press);
  if (numberIds === null) return refuse(c, "numbers");

  const token = await mintAppToken(keyring, "app");
  const step = "company_app_make";
  const { data, error } = await getDb(env).rpc(step, {
    p_company_id: c.get("companyId"),
    p_person_id: c.get("userId"),
    p_session_id: c.get("sessionId") ?? null,
    p_name: press.name,
    p_scopes: press.scopes,
    p_all_numbers: press.all_numbers,
    p_number_ids: numberIds,
    p_expires_at: press.expires_at,
    p_token_hash: token.hash,
    p_shown: token.shown,
  });
  if (error) {
    if (BUSY.has(error.code)) return refuse(c, "busy");
    throw failed(step, error);
  }
  // Always one row, which says how it went.
  const said = z.tuple([madeRow]).safeParse(data);
  if (!said.success) throw new TypeError(`${step} answered a row this server does not understand`);
  const [row] = said.data;
  const isMade = row.company_app_id !== null && row.connection_id !== null;
  if ((row.word === "done") !== isMade || (!isMade && (row.company_app_id !== null || row.connection_id !== null))) {
    throw new TypeError(`${step} answered a row this server does not understand`);
  }
  if (row.word !== "done") return told(c, row.word);

  c.header("Cache-Control", "no-store");
  return c.json({ id: row.company_app_id, connection_id: row.connection_id, token: token.token }, 201);
});

companyAppRoutes.post("/company-apps/:id/access", async (c) => {
  const env = getEnv(c.env);
  if (!appTokenKeyring(env)) return c.notFound();
  const id = pathUuid(c, "id");
  const press = await parseJsonBody(c, accessPress);
  const numberIds = numbersOf(press);
  if (numberIds === null) return refuse(c, "numbers");

  const step = "company_app_give";
  const { data, error } = await getDb(env).rpc(step, {
    p_company_id: c.get("companyId"),
    p_company_app_id: id,
    p_person_id: c.get("userId"),
    p_session_id: c.get("sessionId") ?? null,
    p_scopes: press.scopes,
    p_all_numbers: press.all_numbers,
    p_number_ids: numberIds,
    p_expires_at: press.expires_at,
  });
  if (error) {
    if (BUSY.has(error.code)) return refuse(c, "busy");
    throw failed(step, error);
  }
  const said = given.safeParse(data);
  if (!said.success) throw new TypeError(`${step} answered a word this server does not understand`);
  return said.data === "done" ? c.body(null, 204) : told(c, said.data);
});

companyAppRoutes.post("/company-apps/:id/token", async (c) => {
  const env = getEnv(c.env);
  const keyring = appTokenKeyring(env);
  if (!keyring) return c.notFound();
  const id = pathUuid(c, "id");

  const token = await mintAppToken(keyring, "app");
  const step = "company_app_new_token";
  const { data, error } = await getDb(env).rpc(step, {
    p_company_id: c.get("companyId"),
    p_company_app_id: id,
    p_person_id: c.get("userId"),
    p_session_id: c.get("sessionId") ?? null,
    p_token_hash: token.hash,
    p_shown: token.shown,
  });
  if (error) {
    if (BUSY.has(error.code)) return refuse(c, "busy");
    throw failed(step, error);
  }
  const said = tokenGiven.safeParse(data);
  if (!said.success) throw new TypeError(`${step} answered a word this server does not understand`);
  if (said.data !== "done") return told(c, said.data);

  c.header("Cache-Control", "no-store");
  return c.json({ token: token.token });
});

companyAppRoutes.post("/company-apps/:id/name", async (c) => {
  const env = getEnv(c.env);
  if (!appTokenKeyring(env)) return c.notFound();
  const id = pathUuid(c, "id");
  const press = await parseJsonBody(c, namePress);

  const step = "company_app_name_set";
  const { data, error } = await getDb(env).rpc(step, {
    p_company_id: c.get("companyId"),
    p_company_app_id: id,
    p_person_id: c.get("userId"),
    p_name: press.name,
  });
  if (error) {
    if (BUSY.has(error.code)) return refuse(c, "busy");
    throw failed(step, error);
  }
  const said = named.safeParse(data);
  if (!said.success) throw new TypeError(`${step} answered a word this server does not understand`);
  return said.data === "done" ? c.body(null, 204) : refuse(c, said.data);
});

companyAppRoutes.post("/company-apps/:id/remove", async (c) => {
  const env = getEnv(c.env);
  if (!appTokenKeyring(env)) return c.notFound();
  const id = pathUuid(c, "id");

  const step = "company_app_remove";
  const { data, error } = await getDb(env).rpc(step, {
    p_company_id: c.get("companyId"),
    p_company_app_id: id,
    p_person_id: c.get("userId"),
  });
  if (error) {
    if (BUSY.has(error.code)) return refuse(c, "busy");
    throw failed(step, error);
  }
  const said = removed.safeParse(data);
  if (!said.success) throw new TypeError(`${step} answered a word this server does not understand`);
  return said.data === "done" ? c.body(null, 204) : refuse(c, said.data);
});
