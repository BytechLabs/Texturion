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
import type { ApiKeyScope, Capability } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Context, MiddlewareHandler } from "hono";
import { defineMiddleware } from "hono/handler";

import { apiKeyAuth, requireScope } from "../auth/api-key";
import { requireCapability } from "../auth/company";
import { resolveNumberAccess } from "../auth/number-access";
import type { AppEnv } from "../context";
import { appTokenAuth, carriesAppToken, requireAppScope, requireBot } from "./request";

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
