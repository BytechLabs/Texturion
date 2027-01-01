import type { Bindings } from "../env";

/** Serves one request through the app's own routes, as `fetch` of the Worker does. */
export type OwnApp = (request: Request, env: Bindings, ctx?: ExecutionContext) => Response | Promise<Response>;

let serve: OwnApp | null = null;

/**
 * The app's own routes, for a route that sends a request through them: every
 * check a request from outside passes, it passes too. Set once, where the app
 * is built. Until then there is none, and whoever asks must do nothing.
 */
export function setOwnApp(next: OwnApp | null): void {
  serve = next;
}

export function ownApp(): OwnApp | null {
  return serve;
}
