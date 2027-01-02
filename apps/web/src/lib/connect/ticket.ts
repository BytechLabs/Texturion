/**
 * The ticket an app's request arrives with on the Allow page (D275).
 *
 * The server hands it over after the `#` of the address, which no server is
 * sent and no other site is told. It holds the app's own values, so this page
 * reads it once, takes it out of the address bar and this tab's history entry
 * as the first thing it runs, and keeps it in memory from then on. A browser
 * may have noted the first address in its own history list before any script
 * ran; the ten minutes and the one store are what cover that. The one time it
 * is written down is for the trip through sign-in, for this tab alone, and it
 * is taken out again by the first read.
 */

/** The shape the server writes. What it holds is the server's to judge. */
const SHAPE = /^[1-9][0-9]{0,3}\.[A-Za-z0-9_-]{1,8192}\.[A-Za-z0-9_-]{43}$/;

/** What the server says in place of a ticket, when there is no request to show. */
export const ARRIVAL_PROBLEMS = ["link", "wait"] as const;
export type ArrivalProblem = (typeof ARRIVAL_PROBLEMS)[number];

export type Arrival = { ticket: string } | { problem: ArrivalProblem } | null;

const isProblem = (word: string | null): word is ArrivalProblem =>
  ARRIVAL_PROBLEMS.some((known) => known === word);

/** What an address carries for this page. Anything that is not one of ours is a link that is not right. */
export function readArrival(address: { hash: string; search: string }): Arrival {
  const handed = new URLSearchParams(address.hash.replace(/^#/, "")).get("ticket");
  if (handed !== null) return SHAPE.test(handed) ? { ticket: handed } : { problem: "link" };
  const problem = new URLSearchParams(address.search).get("problem");
  return isProblem(problem) ? { problem } : null;
}

const KEPT_AS = "loonext:connect-ticket";
/** A link lasts ten minutes, so a ticket kept longer is of no use. */
const KEPT_FOR_MS = 10 * 60 * 1000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Written down for this tab, before it leaves for the sign-in page. */
export function keepThroughSignIn(store: Store, ticket: string, now: number): void {
  try {
    store.setItem(KEPT_AS, JSON.stringify({ ticket, at: now }));
  } catch {
    // No storage: after signing in, the page says to start again from the app.
  }
}

/** The ticket kept for the trip through sign-in, which this read takes out again. */
export function takeKept(store: Store, now: number): string | null {
  let written: string | null;
  try {
    written = store.getItem(KEPT_AS);
    store.removeItem(KEPT_AS);
  } catch {
    return null;
  }
  if (written === null) return null;
  let kept: unknown;
  try {
    kept = JSON.parse(written);
  } catch {
    return null;
  }
  if (typeof kept !== "object" || kept === null) return null;
  const { ticket, at } = kept as { ticket?: unknown; at?: unknown };
  if (typeof ticket !== "string" || !SHAPE.test(ticket) || typeof at !== "number") return null;
  return now >= at && now - at < KEPT_FOR_MS ? ticket : null;
}

/**
 * Where the server said the browser goes once a press is answered. Only an
 * https address, and only at the host this page named before the press.
 */
export function wayBack(goTo: unknown, returnsTo: string): string | null {
  if (typeof goTo !== "string") return null;
  let address: URL;
  try {
    address = new URL(goTo);
  } catch {
    return null;
  }
  return address.protocol === "https:" && address.host === returnsTo ? goTo : null;
}
