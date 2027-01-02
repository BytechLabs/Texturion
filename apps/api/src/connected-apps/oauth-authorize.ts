/**
 * Where an app sends somebody's browser to connect (D275): `GET /oauth/authorize`.
 *
 * This server does not know who is at the browser. Our sign-in is kept by the
 * website, so the Allow page is a page of the website, and all this route does
 * is check what the app asked and pass the browser on:
 *
 *   - to the Allow page, with a ticket for the request as it was checked
 *     (allow-ticket.ts) after the `#` of its address, which that page hands
 *     back once somebody is signed in;
 *   - back to the app with an `error`, when the app and its return address are
 *     ours and something else about the request is wrong;
 *   - to the Allow page with nothing but "this link is not right", when the
 *     app or the return address is not one of ours. The browser is never sent
 *     to an address we do not hold for that app.
 *
 * Nothing is stored and nobody is asked anything here, and this server says no
 * words to a person: the page says them, in the person's language.
 */
import { Hono } from "hono";
import type { Context } from "hono";

import type { AppEnv } from "../context";
import { getEnv } from "../env";
import type { Env } from "../env";
import { backToTheApp, checkAllowRequestQuery } from "./allow-request";
import { makeAllowTicket } from "./allow-ticket";
import { APP_EDGE_WINDOW_SECONDS, appEdgeTake } from "./edge-count";
import { APP_OAUTH_PATHS } from "./oauth-metadata";
import { addressOf, connecting } from "./oauth-token";

export const appAuthorizeRoutes = new Hono<AppEnv>();

/** The Allow page, on the website. */
export const ALLOW_PAGE_PATH = "/connect";

/** What the page is told when there is no request to show. Each is a word of ours, never the app's. */
export type AllowPageProblem = "link" | "wait";

/**
 * The ticket holds the app's own values, so it rides after the `#`: a browser
 * sends that part to no server, ours included, and names it to no other site.
 * Only the page's own code reads it. A problem is a word of ours and no secret.
 */
function toThePage(c: Context<AppEnv>, env: Env, handed: { problem: AllowPageProblem } | { ticket: string }): Response {
  // Nothing keeps the address, and no page it leads to is told where it came from.
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  const carried = new URLSearchParams(handed).toString();
  return c.redirect(`${env.APP_ORIGIN}${ALLOW_PAGE_PATH}${"ticket" in handed ? "#" : "?"}${carried}`, 302);
}

appAuthorizeRoutes.get(APP_OAUTH_PATHS.authorize, async (c) => {
  const env = getEnv(c.env);
  const keyring = connecting(env);
  if (!keyring) return c.notFound();

  const opens = await appEdgeTake(env, "allow_page_opens", addressOf(c));
  if (!opens.allowed) {
    c.header("Retry-After", String(APP_EDGE_WINDOW_SECONDS));
    return toThePage(c, env, { problem: "wait" });
  }

  const checked = checkAllowRequestQuery(env, new URL(c.req.url).searchParams);
  if (checked.outcome === "tell_the_person") return toThePage(c, env, { problem: "link" });
  if (checked.outcome === "tell_the_app") {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    return c.redirect(backToTheApp(env, checked.redirectUri, { error: checked.error }, checked.state), 302);
  }
  return toThePage(c, env, { ticket: await makeAllowTicket(keyring, checked, new Date()) });
});
