import type { Env } from "./env";
import { fetchWithDeadline } from "./http/deadline";
import { networkOf } from "./http/network";

/**
 * The website and both phone apps ask this server for sign-in, live updates and files.
 * While SUPABASE_URL is a Supabase project, sign-in and live updates are passed on to it,
 * and our own database, files and sign-in wait unused. They are in use once SUPABASE_URL
 * is this server's own address.
 *
 * So one changed secret moves everything at once, and moves it back. This goes once
 * Supabase is closed (issue 1501).
 */
const isOurs = ({ SUPABASE_URL, API_ORIGIN }: Pick<Env, "SUPABASE_URL" | "API_ORIGIN">): boolean =>
  new URL(SUPABASE_URL).origin === new URL(API_ORIGIN).origin;

/** What is in use, out of what this deployment has. */
export function inUse(env: Env): Env {
  if (isOurs(env)) return env;
  return { ...env, DB: undefined, FILES: undefined, AUTH_DB: undefined };
}

/** Longer than the server gives its own calls: some of these send an email. */
const PASS_ON_TIMEOUT_MS = 20_000;

/** What the apps ask, written plainly. Anything else, and any other spelling of it, stops here. */
const ASKED =
  /^\/(?:realtime\/v1\/websocket|auth\/v1\/(?:\.well-known\/jwks\.json|(?!admin(?:\/|$))[a-z][a-z\d_-]*(?:\/[\w-]+)*))$/u;

/** An app that hears this keeps its session and asks again. At a 429 the website ends it. */
const busy = ({ APP_ORIGIN }: Env) =>
  new Response(null, {
    status: 503,
    headers: { "Access-Control-Allow-Origin": APP_ORIGIN, "Retry-After": "5" },
  });

/** Passes a request on to Supabase, or null when it isn't one to pass on. */
export async function passOn(request: Request, env: Env): Promise<Response | null> {
  const { pathname, search, searchParams } = new URL(request.url);
  if (isOurs(env) || !ASKED.test(pathname)) return null;
  // To Supabase everybody now comes from one address, so nobody may use up what is for all.
  const from = networkOf(request.headers.get("cf-connecting-ip") ?? "unknown");
  const permit = await env.SIGN_IN_RATE_LIMITER?.limit({ key: `passed-on|${from}` });
  if (permit?.success === false) return busy(env);
  // Google's page comes after a redirect, and that is for the browser to follow.
  const asked = new Request(new URL(pathname + search, env.SUPABASE_URL), request);
  const answer = await fetchWithDeadline(asked, { redirect: "manual" }, PASS_ON_TIMEOUT_MS);
  if (answer.status === 429 && searchParams.get("grant_type") === "refresh_token") return busy(env);
  // An opened live connection goes back as it is. Anything else gets headers of ours on top.
  return answer.status === 101 ? answer : new Response(answer.body, answer);
}
