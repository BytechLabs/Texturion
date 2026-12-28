/**
 * A connected app at the public API (D275).
 *
 * The public API had one kind of caller, a key, which acts as the person who
 * made it. A bot is a second kind: it has no person, only the permissions and
 * the phone numbers an owner gave it. Three things here keep the two apart: a
 * request goes to one door and never to the other, a route says for itself
 * that it answers a bot, and a bot's numbers are a list of what it may see,
 * where a person's are a list of what is hidden from them.
 */
import { appLimit } from "@loonext/shared";
import type { ApiKeyScope, AppLimitId, Capability } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Context, MiddlewareHandler } from "hono";
import { defineMiddleware } from "hono/handler";

import { apiKeyAuth, requireScope } from "../auth/api-key";
import { requireCapability } from "../auth/company";
import { resolveNumberAccess } from "../auth/number-access";
import type { AppEnv } from "../context";
import { appCountTake } from "./counts";
import type { AppCountStanding } from "./counts";
import {
  appCountBusy,
  appReachedLimit,
  appTokenAuth,
  carriesAppToken,
  requireAppScope,
  requireBot,
} from "./request";

/**
 * Lets in whoever a public API request comes from. Something with the whole
 * shape of an app's token goes to the door for apps, everything else to the
 * one for keys, and what one door refuses the other never tries.
 */
export function publicApiAuth() {
  const forApps = appTokenAuth("public_api");
  const forKeys = apiKeyAuth();
  return defineMiddleware<AppEnv>((c, next) =>
    carriesAppToken(c.req.header("Authorization")) ? forApps(c, next) : forKeys(c, next));
}

/** Runs one gate. Null when it let the request on, its refusal when it did not. */
async function refusalOf(gate: MiddlewareHandler<AppEnv>, c: Context<AppEnv>): Promise<Response | null> {
  let passed = false;
  const answer = await gate(c, async () => {
    passed = true;
  });
  if (passed) return null;
  if (answer instanceof Response) return answer;
  throw new Error("a gate neither let the request on nor answered it");
}

/**
 * The gates of a route that answers a key and a bot.
 *
 * A key passes the two it always did: the permission it holds, and what the
 * person who made it may do. A bot passes two of its own: it has no person,
 * and it holds the permission. A route without this gate refuses every app.
 */
export function requireKeyOrBot(scope: ApiKeyScope, capability: Capability) {
  const forKey = [requireScope(scope), requireCapability(capability)];
  const forBot = [requireBot(), requireAppScope(scope)];
  return defineMiddleware<AppEnv>(async (c, next) => {
    for (const gate of c.get("connectedApp") === undefined ? forKey : forBot) {
      const refusal = await refusalOf(gate, c);
      if (refusal !== null) return refusal;
    }
    return next();
  });
}

/**
 * The phone numbers a request reaches.
 *
 * `only` is a bot's list: it sees what is on these numbers and nothing else,
 * so an empty list is nothing at all. Null means every number.
 * `hidden` is a key's list, the numbers hidden from the person who made it:
 * everything else is seen. Never both.
 */
export interface NumberReach {
  readonly only: readonly string[] | null;
  readonly hidden: readonly string[];
}

/** Held to numbers, and none is left: nothing that is on a number is in reach. */
export function reachesNoNumber(reach: NumberReach): boolean {
  return reach.only?.length === 0;
}

export async function numberReach(c: Context<AppEnv>, db: SupabaseClient): Promise<NumberReach> {
  const app = c.get("connectedApp");
  if (app !== undefined) {
    if (app.person !== null) throw new Error("a person's app has no numbers of its own to read by");
    return Object.freeze({ only: app.numbers === "all" ? null : app.numbers, hidden: Object.freeze([]) });
  }
  const access = await resolveNumberAccess(db, {
    companyId: c.get("companyId"),
    userId: c.get("userId"),
    role: c.get("role"),
  });
  return Object.freeze({ only: null, hidden: Object.freeze([...(access.hiddenNumberIds ?? [])]) });
}

/**
 * Who a write is recorded under: the person who made the key, or the bot's
 * own connection. Never both, and a person's app writes nothing here.
 */
export interface Actor {
  readonly userId: string | null;
  readonly appConnectionId: string | null;
}

export function actorOf(c: Context<AppEnv>): Actor {
  const app = c.get("connectedApp");
  if (app === undefined) return Object.freeze({ userId: c.get("userId"), appConnectionId: null });
  if (app.person !== null) throw new Error("a person's app adds and changes nothing under its own name");
  return Object.freeze({ userId: null, appConnectionId: app.connectionId });
}

/** The length of the stretch a limit is counted over, where an app is told one. */
const WINDOW_SECONDS: Readonly<Record<string, number>> = Object.freeze({ day: 86_400, hour: 3600 });

function secondsUntil(at: Date, now: number): number {
  return Math.max(1, Math.ceil((at.getTime() - now) / 1000));
}

/**
 * What is left of each limit, in the two headers an app can slow down by.
 * Their names come from an IETF draft that is not final (httpapi
 * ratelimit-headers, draft 12), so they may still change. `Retry-After` is
 * the settled one and is what a refusal is read by.
 *
 * A bot is told what all of its workspace's apps have left together, which
 * says how busy the others were. That is the workspace's own to know. An app
 * that acts for one person must not be told it this way.
 */
function sayWhatIsLeft(c: Context<AppEnv>, standing: readonly AppCountStanding[], now: number): void {
  const policy: string[] = [];
  const left: string[] = [];
  for (const one of standing) {
    const limit = appLimit(one.limit);
    const window = WINDOW_SECONDS[limit.per];
    policy.push(`"${limit.id}";q=${one.allowed};qu="${limit.unit}"${window ? `;w=${window}` : ""}`);
    left.push(`"${limit.id}";a=${Math.max(0, one.allowed - one.used)};w=${secondsUntil(one.resetsAt, now)}`);
  }
  c.header("RateLimit-Policy", policy.join(", "));
  c.header("RateLimit", left.join(", "));
}

/**
 * Counts what a bot is about to add or change, before it does. Null when it
 * may go on, its refusal when a limit is full or the count could not be
 * taken. A key is not counted here yet and always goes on.
 */
export async function botTakes(
  c: Context<AppEnv>,
  db: SupabaseClient,
  limits: readonly AppLimitId[],
  amount = 1,
): Promise<Response | null> {
  const { appConnectionId } = actorOf(c);
  if (appConnectionId === null) return null;

  const take = await appCountTake(db, appConnectionId, limits, amount);
  if (take.answer === "busy") return appCountBusy(c);

  const now = Date.now();
  sayWhatIsLeft(c, take.standing, now);
  if (take.answer === "taken") return null;
  // Asking again helps only once every full limit has started again.
  const wait = Math.max(...take.full.map((one) => secondsUntil(one.resetsAt, now)));
  return appReachedLimit(c, take.full.map((one) => one.limit).join(", "), wait);
}
