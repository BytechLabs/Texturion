/**
 * What an app asks when it sends somebody to the Allow page (D275), and the one
 * check of it (RFC 6749 section 4.1.1, with PKCE always).
 *
 * The check runs twice, on purpose. First where the app sends the browser,
 * `/oauth/authorize`, which does not know who is there: our sign-in is kept by
 * the website, not in a cookie this server could read. Then again when the
 * signed-in person's page asks for the request to be stored, because what
 * reaches that page came through a browser's address bar and is believed no
 * more than the first time.
 *
 * There are three answers and the difference between the last two is the
 * point. An app we do not know, or a return address that is not one of that
 * app's own, is told to the person and the browser is never sent there:
 * sending it would make this server a way to reach any address. Anything else
 * that is wrong is told to the app at its own return address, as the standard
 * has it.
 */
import { grantableAppScopes, registeredApp } from "@loonext/shared";
import type { AppHolder, RegisteredApp } from "@loonext/shared";

import type { Env } from "../env";
import { appIssuer, appResource } from "./oauth-metadata";

/** Every name this reads. Any other is the app's own business and is left alone (RFC 6749 section 3.1). */
export const ALLOW_REQUEST_NAMES = Object.freeze([
  "response_type",
  "client_id",
  "redirect_uri",
  "scope",
  "state",
  "code_challenge",
  "code_challenge_method",
  "resource",
] as const);
export type AllowRequestName = (typeof ALLOW_REQUEST_NAMES)[number];

/** What was sent, each name at most once. A name sent empty was not sent. */
export type AllowRequestAsked = Readonly<Partial<Record<AllowRequestName, string>>>;

/** What an app is told at its return address when its request is wrong (RFC 6749 section 4.1.2.1, RFC 8707). */
export type AllowRequestError = "invalid_request" | "unsupported_response_type" | "invalid_scope" | "invalid_target";

export type AllowRequestChecked =
  | {
      readonly outcome: "ask";
      readonly app: Readonly<RegisteredApp>;
      readonly redirectUri: string;
      /** What the app would hold: what it asked for that an app of its kind, with its record, may hold. */
      readonly scopes: readonly string[];
      readonly codeChallenge: string;
      readonly state: string;
    }
  | { readonly outcome: "tell_the_app"; readonly redirectUri: string; readonly state: string | null; readonly error: AllowRequestError }
  | { readonly outcome: "tell_the_person" };

/** RFC 7636: the SHA-256 of the app's secret, in base64url, which is always 43 of these. */
const CODE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
/** RFC 6749 appendix A.5: printable ASCII. The database keeps at most 1,024 of it. */
const STATE = /^[\u0020-\u007E]{1,1024}$/;
/** RFC 6749 section 3.3: words with one space between. */
const SCOPE_LIST = /^[\u0021\u0023-\u005B\u005D-\u007E]+(?: [\u0021\u0023-\u005B\u005D-\u007E]+)*$/;

function sent(asked: AllowRequestAsked, name: AllowRequestName): string | undefined {
  const value = asked[name];
  return typeof value === "string" && value !== "" ? value : undefined;
}

export function checkAllowRequest(env: Pick<Env, "API_ORIGIN">, asked: AllowRequestAsked): AllowRequestChecked {
  const app = registeredApp(sent(asked, "client_id"));
  const redirectUri = sent(asked, "redirect_uri");
  // Exactly one of the app's own, and always said: a return address is never guessed.
  if (!app || redirectUri === undefined || !app.redirect_uris.includes(redirectUri)) {
    return { outcome: "tell_the_person" };
  }

  // The app's own value, which ties the answer to the browser that asked. An
  // app that sends none cannot tell its own request from one a stranger began,
  // so none is a refusal. One that cannot be kept cannot be given back either.
  const state = sent(asked, "state");
  if (state === undefined || !STATE.test(state)) {
    return { outcome: "tell_the_app", redirectUri, state: null, error: "invalid_request" };
  }
  const tell = (error: AllowRequestError): AllowRequestChecked => ({ outcome: "tell_the_app", redirectUri, state, error });

  if (sent(asked, "response_type") !== "code") {
    return tell(sent(asked, "response_type") === undefined ? "invalid_request" : "unsupported_response_type");
  }
  const codeChallenge = sent(asked, "code_challenge");
  if (codeChallenge === undefined || !CODE_CHALLENGE.test(codeChallenge) || sent(asked, "code_challenge_method") !== "S256") {
    return tell("invalid_request");
  }
  const resource = sent(asked, "resource");
  if (resource !== undefined && resource !== appResource(env, app.works_at)) return tell("invalid_target");

  // An app that names no permission asks for all its record holds. One that
  // names some gets those of them its kind and its record may hold, and never
  // more: the page shows exactly what is left, and nothing left is a refusal.
  const scopeSent = sent(asked, "scope");
  if (scopeSent !== undefined && !SCOPE_LIST.test(scopeSent)) return tell("invalid_scope");
  const holder: AppHolder = { kind: app.kind, subscribesWebhooks: app.subscribes_webhooks };
  const scopes = grantableAppScopes(holder, scopeSent === undefined ? app.largest_scopes : scopeSent.split(" "), app.largest_scopes);
  if (scopes.length === 0) return tell("invalid_scope");

  return Object.freeze({ outcome: "ask", app, redirectUri, scopes: Object.freeze(scopes), codeChallenge, state });
}

/**
 * The same check for a query as an app sent it, where one name can come twice.
 * Two values for one name is two requests in one and is refused (RFC 6749
 * section 3.1): to the person when it is the app or the return address that
 * comes twice, since then nobody can say where "back to the app" is.
 */
export function checkAllowRequestQuery(env: Pick<Env, "API_ORIGIN">, query: URLSearchParams): AllowRequestChecked {
  const asked: Partial<Record<AllowRequestName, string>> = {};
  const twice = new Set<AllowRequestName>();
  for (const name of ALLOW_REQUEST_NAMES) {
    const [value, ...more] = query.getAll(name);
    if (more.length > 0) twice.add(name);
    else if (value !== undefined) asked[name] = value;
  }
  if (twice.has("client_id") || twice.has("redirect_uri")) return { outcome: "tell_the_person" };
  const checked = checkAllowRequest(env, asked);
  if (checked.outcome === "tell_the_person" || twice.size === 0) return checked;
  return { outcome: "tell_the_app", redirectUri: checked.redirectUri, state: checked.state, error: "invalid_request" };
}

/**
 * The app's return address with an answer on it. Every answer says who it is
 * from (RFC 9207), a refusal as much as a code: an app that was promised `iss`
 * and does not find it throws the answer away.
 */
export function backToTheApp(
  env: Pick<Env, "API_ORIGIN">,
  redirectUri: string,
  answer: { readonly code: string } | { readonly error: AllowRequestError | "access_denied" },
  state: string | null,
): string {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries(answer)) url.searchParams.set(name, value);
  if (state !== null) url.searchParams.set("state", state);
  url.searchParams.set("iss", appIssuer(env));
  return url.toString();
}

/** The values of a checked request, as the Allow page gets them and hands them back to be checked again. */
export function allowRequestAsChecked(checked: Extract<AllowRequestChecked, { outcome: "ask" }>): Record<string, string> {
  return {
    response_type: "code",
    client_id: checked.app.client_id,
    redirect_uri: checked.redirectUri,
    scope: checked.scopes.join(" "),
    state: checked.state,
    code_challenge: checked.codeChallenge,
    code_challenge_method: "S256",
  };
}
