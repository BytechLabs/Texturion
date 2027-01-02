/**
 * What the Allow page was handed, taken off the address before anything else
 * in the browser runs (D275).
 *
 * The first line of `instrumentation-client.ts` calls this, ahead of
 * analytics and of the router: both read the address they start on and keep
 * it, so by then the ticket has to be gone from it. The page then takes what
 * was read from here, once, and keeps it in memory.
 */
import { readArrival } from "./ticket";
import type { Arrival } from "./ticket";

/** The one page an app's request arrives on. */
const PAGE = "/connect";

let taken: { arrival: Arrival } | null = null;

/** Reads what this visit carries and cleans the address in the same step. On every other page it does nothing. */
export function takeArrivalOffTheAddress(): void {
  const { location, history } = globalThis;
  if (location.pathname !== PAGE) return;
  taken = { arrival: readArrival(location) };
  if (location.hash !== "" || location.search !== "") history.replaceState(null, "", location.pathname);
}

/** What was read off the address when the page opened, handed over once. Null when nothing read it yet. */
export function arrivalTaken(): { arrival: Arrival } | null {
  const handed = taken;
  taken = null;
  return handed;
}
