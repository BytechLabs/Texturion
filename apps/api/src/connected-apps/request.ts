/**
 * What a request with a connected app's token is answered (D275).
 *
 * Nothing mounts this yet. The step that does names the place, and only routes
 * written for apps go behind it: a bot has no person, so a route that asks who
 * the person is would find nobody.
 */
import { PUBLIC_API_VERSION, PUBLIC_API_VERSION_HEADER } from "@loonext/shared";
import type { ErrorCode } from "@loonext/shared";
import type { Context } from "hono";
import { defineMiddleware } from "hono/handler";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { errorResponse } from "../http/errors";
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
 */
export function appTokenAuth(audience: AppAudience) {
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

    if (answer.answer === "nobody") c.header("WWW-Authenticate", "Bearer");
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
