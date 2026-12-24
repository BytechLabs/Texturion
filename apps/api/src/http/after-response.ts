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
