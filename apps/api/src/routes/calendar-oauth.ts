/**
 * Public OAuth callback and provider webhook receivers for #245.
 *
 * These routes intentionally live outside `/v1`: an OAuth provider and a
 * calendar webhook have no Loonext session. The callback only hands the browser
 * back to the app, which finishes the connection as the signed-in member
 * (calendar/finish-connection.ts). Notifications are authenticated by the random
 * client-state/channel token stored only as a hash.
 */
import { Hono } from "hono";
import type { Context } from "hono";

import type { CalendarProviderName } from "../calendar/providers/types";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import type { Env } from "../env";
import { hashToken } from "../public-links/tokens";
import { unwrap } from "./core/http";

export const calendarPublicRoutes = new Hono<AppEnv>();

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const SUBSCRIPTION_ID_SHAPE = /^.{1,1000}$/s;
const GOOGLE_RESOURCE_ID_SHAPE = /^.{1,2000}$/s;
const GOOGLE_MESSAGE_NUMBER_SHAPE = /^\d{1,40}$/;
const MICROSOFT_WEBHOOK_MAX_BYTES = 128 * 1024;
const MAX_CODE_LENGTH = 4096;

function providerFromPath(raw: string): CalendarProviderName | null {
  return raw === "google" || raw === "microsoft" ? raw : null;
}

calendarPublicRoutes.get("/calendar/oauth/:provider/callback", (c) => {
  const settings = `${getEnv(c.env).APP_ORIGIN}/settings/profile`;
  const provider = providerFromPath(c.req.param("provider"));
  const state = c.req.query("state");
  const code = c.req.query("code");
  c.header("Cache-Control", "no-store");
  if (
    !provider ||
    !state ||
    !TOKEN_SHAPE.test(state) ||
    !code ||
    code.length > MAX_CODE_LENGTH ||
    c.req.query("error")
  ) {
    return c.redirect(`${settings}?calendar=failed`, 303);
  }
  // In the fragment, which browsers keep out of requests, logs and referrers.
  // Not named "code" and "state": the app's sign-in library reads those.
  const handover = new URLSearchParams({
    calendar_provider: provider,
    calendar_state: state,
    calendar_code: code,
  });
  return c.redirect(`${settings}?calendar=finish#${handover.toString()}`, 303);
});

/** Too many notices from one address. Both providers send a refused one again. */
async function overWebhookLimit(c: Context<AppEnv>): Promise<boolean> {
  const { CALENDAR_WEBHOOK_RATE_LIMITER: limiter } = getEnv(c.env);
  if (!limiter) return false;
  const ip = c.req.header("CF-Connecting-IP") ?? "unknown";
  const { success } = await limiter.limit({ key: `calendar-webhook:${ip}` });
  return !success;
}

interface CalendarPullRequest {
  provider: CalendarProviderName;
  subscriptionId: string;
  resourceId: string | null;
  clientState: string;
}

async function requestPull(
  env: Env,
  request: CalendarPullRequest,
): Promise<boolean> {
  const result = unwrap<{ outcome: string }>(
    await getDb(env).rpc("api_request_calendar_pull", {
      p_provider: request.provider,
      p_subscription_id: request.subscriptionId,
      p_resource_id: request.resourceId,
      p_client_state_hash: await hashToken(request.clientState),
    }),
    "calendar webhook enqueue",
  );
  return result.outcome === "queued";
}

calendarPublicRoutes.post("/calendar/webhooks/google", async (c) => {
  if (await overWebhookLimit(c)) return c.text("Try again later", 503);
  const subscriptionId = c.req.header("X-Goog-Channel-ID") ?? "";
  const resourceId = c.req.header("X-Goog-Resource-ID") ?? "";
  const clientState = c.req.header("X-Goog-Channel-Token") ?? "";
  const resourceState = c.req.header("X-Goog-Resource-State") ?? "";
  const messageNumber = c.req.header("X-Goog-Message-Number") ?? "";
  if (
    !SUBSCRIPTION_ID_SHAPE.test(subscriptionId) ||
    !GOOGLE_RESOURCE_ID_SHAPE.test(resourceId) ||
    !TOKEN_SHAPE.test(clientState) ||
    !["sync", "exists", "not_exists"].includes(resourceState) ||
    !GOOGLE_MESSAGE_NUMBER_SHAPE.test(messageNumber)
  ) {
    return c.text("Not found", 404);
  }

  const accepted = await requestPull(getEnv(c.env), {
    provider: "google",
    subscriptionId,
    resourceId,
    clientState,
  });
  return accepted ? c.body(null, 204) : c.text("Not found", 404);
});

interface MicrosoftNotification {
  subscriptionId?: unknown;
  clientState?: unknown;
  resource?: unknown;
}

/**
 * Graph may deliver the webhook with chunked transfer encoding, so checking
 * Content-Length alone would still let an unauthenticated caller make the
 * worker buffer an arbitrary body. Read the stream under the same hard cap in
 * both the declared-length and chunked cases.
 */
async function boundedJsonBody(
  request: Request,
  maxBytes: number,
): Promise<unknown> {
  const declared = request.headers.get("Content-Length");
  if (
    declared !== null &&
    (!/^\d+$/.test(declared) || Number(declared) > maxBytes)
  ) {
    return null;
  }

  const stream = request.body;
  if (!stream) return null;
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes),
    );
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

/** One database call for the whole delivery. True when every notice was known. */
async function requestPulls(
  env: Env,
  provider: CalendarProviderName,
  requests: readonly CalendarPullRequest[],
): Promise<boolean> {
  const result = unwrap<{ requested: number; queued: number }>(
    await getDb(env).rpc("api_request_calendar_pulls", {
      p_provider: provider,
      p_requests: await Promise.all(
        requests.map(async (request) => ({
          subscription_id: request.subscriptionId,
          resource_id: request.resourceId,
          client_state_hash: await hashToken(request.clientState),
        })),
      ),
    }),
    "calendar webhook batch enqueue",
  );
  return result.queued === result.requested;
}

calendarPublicRoutes.post("/calendar/webhooks/microsoft", async (c) => {
  const validationToken = c.req.query("validationToken");
  if (validationToken !== undefined) {
    // Graph requires the decoded query value echoed byte-for-byte in the body.
    // It is not HTML and no wrapper/object/newline may be added.
    if (validationToken.length === 0 || validationToken.length > 1024) {
      return c.text("Not found", 404);
    }
    return c.body(validationToken, 200, { "Content-Type": "text/plain" });
  }
  if (await overWebhookLimit(c)) return c.text("Try again later", 503);

  const payload = await boundedJsonBody(
    c.req.raw,
    MICROSOFT_WEBHOOK_MAX_BYTES,
  );
  if (payload === null) return c.text("Not found", 404);
  const value = (payload as { value?: unknown } | null)?.value;
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    return c.text("Not found", 404);
  }

  const requests = new Map<string, CalendarPullRequest>();
  for (const raw of value as MicrosoftNotification[]) {
    const subscriptionId = raw?.subscriptionId;
    const clientState = raw?.clientState;
    const resource = raw?.resource;
    if (
      typeof subscriptionId !== "string" ||
      !SUBSCRIPTION_ID_SHAPE.test(subscriptionId) ||
      typeof clientState !== "string" ||
      !TOKEN_SHAPE.test(clientState) ||
      (resource !== undefined &&
        (typeof resource !== "string" || !GOOGLE_RESOURCE_ID_SHAPE.test(resource)))
    ) {
      return c.text("Not found", 404);
    }
    // Graph can batch duplicate notices for the same subscription. One RPC is
    // enough to coalesce a durable pull, and deduplication keeps the response
    // comfortably inside Graph's ten-second delivery deadline.
    requests.set(`${subscriptionId}\0${clientState}`, {
      provider: "microsoft",
      subscriptionId,
      resourceId: typeof resource === "string" ? resource : null,
      clientState,
    });
  }

  // The RPC only coalesces a durable pull; no provider event is fetched while
  // Graph waits for this response. Duplicate notifications merely increment a
  // generation and remain one claimable connection.
  const env = getEnv(c.env);
  const accepted = await requestPulls(env, "microsoft", [...requests.values()]);
  return accepted
    ? c.body(null, 202)
    : c.text("Not found", 404);
});
