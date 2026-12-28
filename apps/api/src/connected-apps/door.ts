/**
 * Who a token of a connected app speaks for (D275), or why nobody.
 *
 * Nothing calls this yet: no route takes an app's token until the step that
 * mounts it is reviewed. It answers one question for that step, in one place,
 * so no route has to put the answer together by itself.
 *
 * The order is the point. A token that is not ours by its check never reaches
 * the database. A token that is ours is counted before it is looked up, so one
 * that has ended cannot cost a lookup on every request. It is looked up once,
 * and that one row says what it may do, on which numbers, as of one moment.
 * What the row says is then held against the lists in the repository, and the
 * smaller of the two wins: a permission we took off a list is gone at the next
 * request, whatever the row still holds. A token that is somebody's is then
 * counted for its connection and its workspace.
 *
 * A person's app keeps the person's membership, read on every request the way
 * an API key reads its maker's. A bot has no person behind it.
 */
import { APP_SCOPES, appMayHold, grantableAppScopes, MEMBER_ROLES, registeredAppOfId } from "@loonext/shared";
import type { AppHolder, MemberRole } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "../env";
import { appEdgeTake } from "./edge-count";
import { appTokenKeyring, readAppToken } from "./token";

/** The two places a token can work. A token made for one is refused at the other. */
export type AppAudience = "mcp" | "public_api";

/** The person behind a person's app, as their membership stands at this request. */
export interface AppPerson {
  readonly userId: string;
  readonly role: MemberRole;
  readonly memberId: string;
}

/** What an accepted token may be used for. Frozen, and whole: a route reads it and adds nothing. */
export interface AppAtTheDoor {
  readonly connectionId: string;
  readonly companyId: string;
  /** Our id for an app on our list. Null for a workspace's own app. */
  readonly registeredApp: string | null;
  /** A workspace's own app. Null for an app on our list. */
  readonly companyAppId: string | null;
  /** Null for a bot, which acts as the app and as nobody else. */
  readonly person: AppPerson | null;
  /** What the row holds, less whatever the lists no longer let this kind of app hold. */
  readonly scopes: readonly string[];
  /** The numbers it was allowed. For a person's app, the person's own view narrows this further. */
  readonly numbers: "all" | readonly string[];
}

/**
 * Why nobody. For our logs and tests only: outside, every one of these is the
 * same refusal, so a guess never learns which of its guesses was once real.
 */
export type AppNobody =
  /** Connected apps are not set up here, or the token is not one we issued. No lookup was made. */
  | "not_ours"
  /** Ours, of a kind that is never carried on a request (a code, a refresh token, a client secret). */
  | "not_for_requests"
  /** No row that stands: unknown, ended, past its time, made for the other place, or its connection ended. */
  | "unknown"
  /** Its app is not on our list any more, or the list, the row and the token no longer say the same about it. */
  | "unlisted"
  /** The person behind it is no longer a member of the workspace. */
  | "person_gone";

export type AppDoorAnswer =
  | { readonly answer: "holder"; readonly holder: AppAtTheDoor }
  | { readonly answer: "nobody"; readonly why: AppNobody }
  /** The workspace paused this connection. Nothing is wrong with the token. */
  | { readonly answer: "paused" }
  /** We switched the app off, or every app. It works again when we switch it back on, so: try later. */
  | { readonly answer: "off" }
  /** More requests in a minute than the token, its connection or its workspace may make. */
  | { readonly answer: "too_many"; readonly limit: AppRequestLimit; readonly retryAfterSeconds: number };

/** The three counts a request passes, in the order it passes them. Said in logs, never to the app. */
export type AppRequestLimit = "token_requests_before_lookup" | "connection_requests" | "company_requests";

const nobody = (why: AppNobody): AppDoorAnswer => Object.freeze({ answer: "nobody", why });
const tooMany = (limit: AppRequestLimit, retryAfterSeconds: number): AppDoorAnswer =>
  Object.freeze({ answer: "too_many", limit, retryAfterSeconds });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

interface HolderRow {
  connection_id: string;
  company_id: string;
  registered_app: string | null;
  company_app_id: string | null;
  person_id: string | null;
  scopes: string[];
  all_numbers: boolean;
  paused: boolean;
  switched_off: boolean;
  kind: "access" | "app";
  /** Null beside `all_numbers`, and only there. */
  number_ids: string[] | null;
}

/**
 * The row as the database answered it, or a throw. An answer of another shape
 * is our own fault, and is never read as "no limits" or "nobody behind it".
 */
function holderRow(value: unknown): HolderRow {
  const row = value as Partial<Record<keyof HolderRow, unknown>> | null;
  const sound =
    row !== null &&
    typeof row === "object" &&
    isUuid(row.connection_id) &&
    isUuid(row.company_id) &&
    (row.registered_app === null || (typeof row.registered_app === "string" && row.registered_app !== "")) &&
    (row.company_app_id === null || isUuid(row.company_app_id)) &&
    (row.registered_app === null) !== (row.company_app_id === null) &&
    (row.person_id === null || isUuid(row.person_id)) &&
    Array.isArray(row.scopes) &&
    row.scopes.every((scope) => typeof scope === "string") &&
    typeof row.all_numbers === "boolean" &&
    typeof row.paused === "boolean" &&
    typeof row.switched_off === "boolean" &&
    (row.kind === "access" || row.kind === "app") &&
    // Every number is said twice, and the two have to agree: no list, and the word for it.
    (row.all_numbers
      ? row.number_ids === null
      : Array.isArray(row.number_ids) && row.number_ids.every(isUuid));
  if (!sound) throw new Error("app_token_holder answered a row this server does not understand");
  return row as HolderRow;
}

/**
 * What this kind of app may hold of what its row holds.
 * Null when the row and the lists do not say the same about the app.
 */
function scopesHeld(row: HolderRow, kind: "access" | "app", audience: AppAudience): string[] | null {
  // What the token says it is by its mark, and what its row was kept as.
  if (row.kind !== kind) return null;
  if (row.company_app_id !== null) {
    // A workspace's own app: a bot, at the public API, with the one token that never ends by itself.
    if (kind !== "app" || audience !== "public_api" || row.person_id !== null) return null;
    const holder: AppHolder = { kind: "company", subscribesWebhooks: false };
    const kept = new Set(row.scopes.filter((scope) => appMayHold(holder, scope)));
    return APP_SCOPES.map((entry) => entry.scope).filter((scope) => kept.has(scope));
  }

  const listed = registeredAppOfId(row.registered_app);
  if (kind !== "access" || !listed || listed.works_at !== audience) return null;
  if ((listed.kind === "person") !== (row.person_id !== null)) return null;
  const holder: AppHolder = { kind: listed.kind, subscribesWebhooks: listed.subscribes_webhooks };
  return grantableAppScopes(holder, row.scopes, listed.largest_scopes);
}

interface AuthorizeAnswer {
  member?: { role?: unknown; member_id?: unknown; id?: unknown } | null;
}

/**
 * Who does this token speak for at this place?
 *
 * `presented` is the bare token, as it came. Anything that goes wrong on our
 * side throws, so it is a 500 and is reported, and is never an answer about
 * the token.
 */
export async function appAtTheDoor(
  env: Env,
  db: SupabaseClient,
  presented: unknown,
  audience: AppAudience,
  request: { userAgent: string | null },
): Promise<AppDoorAnswer> {
  if (audience !== "mcp" && audience !== "public_api") throw new Error("not a place an app token works at");

  const keyring = appTokenKeyring(env);
  if (!keyring) return nobody("not_ours");
  const read = await readAppToken(keyring, presented);
  if (!read.ours) return nobody("not_ours");
  if (read.kind !== "access" && read.kind !== "app") return nobody("not_for_requests");
  const { kind } = read;

  const beforeLookup = await appEdgeTake(env, "token_requests_before_lookup", read.hash);
  if (!beforeLookup.allowed) return tooMany("token_requests_before_lookup", beforeLookup.retryAfterSeconds);

  const { data, error } = await db.rpc("app_token_holder", { p_token_hash: read.hash, p_audience: audience });
  if (error) throw new Error(`app token lookup failed: ${error.message}`);
  const rows: unknown = data;
  // No rows is an answer about the token. No answer at all is our own fault.
  if (!Array.isArray(rows)) throw new TypeError("app_token_holder did not answer rows");
  if (rows.length === 0) return nobody("unknown");
  if (rows.length !== 1) throw new Error("app_token_holder answered more than one holder for one token");
  const row = holderRow(rows[0]);

  // The lists are asked first: a token of an app we took off the list is nobody's,
  // and is never told to try later.
  const scopes = scopesHeld(row, kind, audience);
  if (!scopes) return nobody("unlisted");
  // Then the workspace's own choice, since trying later does not undo a pause.
  if (row.paused) return Object.freeze({ answer: "paused" });
  if (row.switched_off) return Object.freeze({ answer: "off" });

  // Counted for its connection before anything more is read, so one busy app is
  // stopped here: before the read of its person's membership, and before it uses
  // up what the workspace's other apps and keys share.
  const forConnection = await appEdgeTake(env, "connection_requests", row.connection_id);
  if (!forConnection.allowed) return tooMany("connection_requests", forConnection.retryAfterSeconds);

  let person: AppPerson | null = null;
  if (row.person_id !== null) {
    const { data: authorized, error: authError } = await db.rpc("api_authorize_request", {
      p_user_id: row.person_id,
      p_session_id: null,
      p_company_id: row.company_id,
      p_client: "api",
      p_user_agent: request.userAgent,
      p_country: null,
      p_region: null,
      p_city: null,
      p_app_version: null,
    });
    if (authError) throw new Error(`app token authorization failed: ${authError.message}`);
    const member = (authorized as AuthorizeAnswer | null)?.member;
    const role = member?.role;
    const memberId = member?.member_id ?? member?.id;
    if (typeof role !== "string" || !(MEMBER_ROLES as readonly string[]).includes(role) || !isUuid(memberId)) {
      return nobody("person_gone");
    }
    person = Object.freeze({ userId: row.person_id, role: role as MemberRole, memberId });
  }

  const numbers = row.number_ids === null ? "all" : Object.freeze([...new Set(row.number_ids)]);

  // The workspace's count comes last, once it is somebody's request for certain.
  const forCompany = await appEdgeTake(env, "company_requests", row.company_id);
  if (!forCompany.allowed) return tooMany("company_requests", forCompany.retryAfterSeconds);

  return Object.freeze({
    answer: "holder",
    holder: Object.freeze({
      connectionId: row.connection_id,
      companyId: row.company_id,
      registeredApp: row.registered_app,
      companyAppId: row.company_app_id,
      person,
      scopes: Object.freeze(scopes),
      numbers,
    }),
  });
}
