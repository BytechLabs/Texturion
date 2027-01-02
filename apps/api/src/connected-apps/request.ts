/**
 * What a request with a connected app's token is answered (D275).
 *
 * Only routes written for apps go behind it: a bot has no person, so a route
 * that asks who the person is would find nobody.
 */
import { PUBLIC_API_VERSION, PUBLIC_API_VERSION_HEADER } from "@loonext/shared";
import type { ErrorCode } from "@loonext/shared";
import type { Context } from "hono";
import { defineMiddleware } from "hono/handler";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { errorResponse } from "../http/errors";
import { loggedPath } from "../observability/scrub";
import { appAtTheDoor } from "./door";
import type { AppAudience, AppDoorAnswer } from "./door";
import { hasAppTokenShape } from "./token";

/** How long an app we switched off is told to wait before it asks again. */
export const APP_OFF_RETRY_AFTER_SECONDS = 300;

/**
 * The token of a request, or null. From the Authorization header and from
 * nowhere else: never the address, a cookie or the body, which end up in logs
 * and in other people's hands.
 */
export function bearerToken(header: string | undefined): string | null {
  if (typeof header !== "string") return null;
  const match = /^Bearer +(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

/**
 * Does this request carry something with the whole shape of an app's token?
 * The mount asks this to send a request to this middleware or to the one for
 * today's keys, and to that one only. Shape says nothing about whose it is.
 */
export function carriesAppToken(header: string | undefined): boolean {
  const token = bearerToken(header);
  return hasAppTokenShape(token, "access") || hasAppTokenShape(token, "app");
}

/**
 * Let a connected app in, or answer why not.
 *
 * `audience` is fixed where this is mounted and is never read from the
 * request. Every "nobody" gets the same answer, whatever the reason.
 * `challenge` is what that answer's `WWW-Authenticate` says, for a place
 * whose apps find their way to the Allow page from it.
 */
export function appTokenAuth(audience: AppAudience, options: { challenge?: (c: Context<AppEnv>) => string } = {}) {
  return defineMiddleware<AppEnv>(async (c, next) => {
    if (audience === "public_api") c.header(PUBLIC_API_VERSION_HEADER, PUBLIC_API_VERSION);

    const env = getEnv(c.env);
    const answer = await appAtTheDoor(env, getDb(env), bearerToken(c.req.header("Authorization")), audience, {
      userAgent: c.req.header("User-Agent") ?? null,
    });

    if (answer.answer === "holder") {
      const { holder } = answer;
      c.set("connectedApp", holder);
      c.set("companyId", holder.companyId);
      // A person's app is that person, narrowed. A bot sets none of the three.
      if (holder.person) {
        c.set("userId", holder.person.userId);
        c.set("role", holder.person.role);
        c.set("memberId", holder.person.memberId);
      }
      return next();
    }

    // A string that only looks like a token is anybody's to send, as often
    // as they like, and says nothing about an app: no line for it.
    if (answer.answer !== "nobody" || answer.why !== "not_ours") console.warn(refusalLine(c, answer));
    // A place that says where its tokens come from says so here, and only to nobody.
    if (answer.answer === "nobody") c.header("WWW-Authenticate", options.challenge?.(c) ?? "Bearer");
    if (answer.answer === "off") c.header("Retry-After", String(APP_OFF_RETRY_AFTER_SECONDS));
    if (answer.answer === "too_many") c.header("Retry-After", String(answer.retryAfterSeconds));
    const [code, message] = REFUSALS[answer.answer];
    return refuse(c, code, message);
  });
}

/**
 * What each refusal says. Another company's program reads these, so they are in
 * English and carry no key into our own apps' translations, like the rest of
 * the public API's.
 */
const REFUSALS = Object.freeze({
  nobody: ["unauthorized", "That token is not valid."],
  paused: ["forbidden", "This connection is paused. Someone in the workspace can resume it in Loonext."],
  off: ["service_unavailable", "This app is switched off for now. Try again later."],
  too_many: ["rate_limited", "Too many requests. Try again in a minute."],
} as const satisfies Record<Exclude<AppDoorAnswer["answer"], "holder">, readonly [ErrorCode, string]>);

function refuse(c: Context, code: ErrorCode, message: string) {
  return errorResponse(c, code, message);
}

/**
 * An app used up a limit that is counted by the day or the hour. Nothing was
 * done. `Retry-After` is the seconds until the count starts again.
 */
export function appReachedLimit(c: Context, limit: string, retryAfterSeconds: number) {
  c.header("Retry-After", String(retryAfterSeconds));
  return refuse(c, "rate_limited", `This app reached a limit (${limit}). Retry-After says when it starts again.`);
}

/** How long an app waits when its count could not be taken. */
export const APP_COUNT_BUSY_RETRY_AFTER_SECONDS = 5;

/** The count could not be taken, so nothing was done: never let through uncounted. */
export function appCountBusy(c: Context) {
  c.header("Retry-After", String(APP_COUNT_BUSY_RETRY_AFTER_SECONDS));
  return refuse(c, "service_unavailable", "Loonext is busy. Try again shortly.");
}

/** Something a member may do here and an app may not, said in words the app's maker can act on. */
export function appMayNot(c: Context, message: string) {
  return refuse(c, "forbidden", message);
}

/** What an app asked for met a change somebody else made in the same moment. Asking again settles it. */
export function appMetAChange(c: Context, message: string) {
  return refuse(c, "conflict", message);
}

/** Tells an app that what it sent cannot be read, in the same plain English. */
export function appSentWrong(c: Context, message: string) {
  return refuse(c, "validation_failed", message);
}

/** A part of a path that is a word or an id. Anything longer or odder may be a secret somebody put there. */
const PLAIN_PATH_PART = /^[\w-]{0,36}$/;
/** The methods a line names. Any other word in that place is the sender's own. */
const METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
/** Cloudflare's own name for a request. Anything else in that header is the sender's. */
const RAY = /^[0-9a-f]{16}-[A-Z]{3}$/;

/**
 * One line for our own logs about a request the door turned away: which
 * answer, why nobody, which count was full. The token is never in it, also
 * not when somebody put one in the path, and neither is the address the
 * request came from.
 */
function refusalLine(c: Context, answer: Exclude<AppDoorAnswer, { answer: "holder" }>): string {
  const detail =
    answer.answer === "nobody" ? ` why=${answer.why}` : (answer.answer === "too_many" ? ` limit=${answer.limit}` : "");
  const path = loggedPath(c.req.url)
    .split("/")
    .slice(0, 8)
    .map((part) => (PLAIN_PATH_PART.test(part) ? part : "[long]"))
    .join("/");
  const ray = c.req.header("cf-ray") ?? "";
  const method = METHODS.has(c.req.method) ? c.req.method : "[method]";
  return `[app door] ${answer.answer}${detail}: ${method} ${path} ray=${RAY.test(ray) ? ray : "-"}`;
}

/**
 * A route that was not written for apps answers one with this. The app is who
 * it says it is, so this is no 401: what it asked for is not there for it.
 */
export function notForApps(c: Context) {
  return refuse(c, "forbidden", "A connected app cannot use this part of the API.");
}

/**
 * Only an app with no person behind it passes: a workspace's own app, or one
 * of ours that connects as a bot. A person's app reads as that person, with
 * that person's hidden numbers, and no route here does that yet.
 */
export function requireBot() {
  return defineMiddleware<AppEnv>(async (c, next) => {
    const app = c.get("connectedApp");
    if (app === undefined || app.person !== null) return notForApps(c);
    return next();
  });
}

/**
 * Does the app behind this request hold this permission? Read from what the
 * door answered and from nowhere else, so a route mounted without the door
 * refuses everybody.
 */
export function requireAppScope(scope: string) {
  return defineMiddleware<AppEnv>(async (c, next) => {
    const held = c.get("connectedApp")?.scopes ?? [];
    if (!held.includes(scope)) {
      return refuse(c, "forbidden", `This connection does not have the \`${scope}\` permission.`);
    }
    return next();
  });
}
