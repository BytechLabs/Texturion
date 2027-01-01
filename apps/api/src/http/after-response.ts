import type { Context } from "hono";

import type { AppEnv } from "../context";

interface ResponseContext {
  executionCtx: { waitUntil: (work: Promise<unknown>) => void };
}

/** Lets `work` finish after the response is sent. It must report its own failures. */
export function afterResponse(c: ResponseContext, work: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(work);
  } catch {
    // `app.request()` in tests has no execution context. The work is already running.
  }
}

/** A route that finishes even when the caller hangs up first, with the emails it sends. */
export function finishAnyway(route: (c: Context<AppEnv>) => Promise<Response>) {
  return (c: Context<AppEnv>): Promise<Response> => {
    const work = route(c);
    afterResponse(c, work.catch(() => {}));
    return work;
  };
}
