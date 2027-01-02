/**
 * What we tell an app about connecting to Loonext (D275): the document an app
 * reads before it sends anybody to the Allow page (RFC 8414).
 *
 * Everything in it follows from what the server does, so the two cannot say
 * different things: the ways an app proves itself are the ones the token route
 * takes, and the permissions are the list in packages/shared.
 */
import { APP_SCOPES, appScopeKind, PUBLIC_API_BASE } from "@loonext/shared";

import type { Env } from "../env";
import type { AppAudience } from "./door";
import { TOKEN_ENDPOINT_AUTH_METHODS } from "./oauth-client";

/** The paths of the app server. Their own, apart from the ones our own sign-in answers at. */
export const APP_OAUTH_PATHS = Object.freeze({
  metadata: "/.well-known/oauth-authorization-server",
  authorize: "/oauth/authorize",
  token: "/oauth/token",
} as const);

/**
 * Where an app reads who issues the tokens for `/mcp` (RFC 9728): the
 * well-known name, then the path of the place it is about.
 */
export const MCP_RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource/mcp";

/** The two things a token request can ask for. */
export const APP_GRANT_TYPES = Object.freeze(["authorization_code", "refresh_token"] as const);
export type AppGrantType = (typeof APP_GRANT_TYPES)[number];

type Origins = Pick<Env, "API_ORIGIN">;

/** Who issues the tokens: this server, named by its own address and nothing after it. */
export function appIssuer(env: Origins): string {
  return env.API_ORIGIN;
}

/**
 * The address that names each place a token works at (RFC 8707). An app that
 * says where its tokens are for has to say exactly this.
 */
export function appResource(env: Origins, audience: AppAudience): string {
  if (audience === "mcp") return `${env.API_ORIGIN}/mcp`;
  if (audience === "public_api") return `${env.API_ORIGIN}${PUBLIC_API_BASE}`;
  throw new Error("not a place an app token works at");
}

/** The document at `/.well-known/oauth-authorization-server`. */
export function appAuthorizationServerMetadata(env: Origins): Readonly<Record<string, unknown>> {
  const issuer = appIssuer(env);
  return Object.freeze({
    issuer,
    authorization_endpoint: `${issuer}${APP_OAUTH_PATHS.authorize}`,
    token_endpoint: `${issuer}${APP_OAUTH_PATHS.token}`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: [...APP_GRANT_TYPES],
    // `none` has to be here, or an app that proves itself by its document tries to register itself instead.
    token_endpoint_auth_methods_supported: [...TOKEN_ENDPOINT_AUTH_METHODS],
    // S256 and nothing else. An app that cannot find this here must not go on.
    code_challenge_methods_supported: ["S256"],
    // Read as carefully as the door reads it: a row that is no permission names none.
    scopes_supported: APP_SCOPES.map((row) => (row as { scope?: unknown } | null)?.scope).filter(
      (scope): scope is string => typeof scope === "string" && appScopeKind(scope) !== null,
    ),
    // An app is known by the address of a document its maker hosts. Nobody registers itself, so no registration_endpoint.
    client_id_metadata_document_supported: true,
    // Every answer of the Allow page says who it is from (RFC 9207).
    authorization_response_iss_parameter_supported: true,
  });
}

/**
 * The document at `MCP_RESOURCE_METADATA_PATH`: this place, the one server
 * whose tokens work at it, and the permissions the tools here need.
 */
export function mcpResourceMetadata(env: Origins, scopes: readonly string[]): Readonly<Record<string, unknown>> {
  return Object.freeze({
    resource: appResource(env, "mcp"),
    authorization_servers: [appIssuer(env)],
    scopes_supported: scopes.filter((scope) => appScopeKind(scope) !== null),
    // A token comes in the Authorization header and nowhere else.
    bearer_methods_supported: ["header"],
    resource_name: "Loonext",
  });
}

const whereTheDocumentIs = (env: Origins) => `resource_metadata="${env.API_ORIGIN}${MCP_RESOURCE_METADATA_PATH}"`;
/** Permissions as a header names them. Only our own names, so nothing in it can carry a quote. */
const named = (scopes: readonly string[]) => scopes.filter((scope) => appScopeKind(scope) !== null).join(" ");

/**
 * What `/mcp` answers somebody it does not know (RFC 6750, RFC 9728): where
 * the document above is, and what to ask for, which is what the tools need.
 * With no tool there is nothing to ask for, and the header says only where
 * the document is.
 */
export function mcpChallenge(env: Origins, scopes: readonly string[]): string {
  const asked = named(scopes);
  return asked === "" ? `Bearer ${whereTheDocumentIs(env)}` : `Bearer ${whereTheDocumentIs(env)}, scope="${asked}"`;
}

/**
 * What `/mcp` answers a connection that lacks the permission a tool needs
 * (RFC 6750): what to ask for, which is that permission and the ones it
 * holds already.
 */
export function mcpScopeChallenge(env: Origins, scopes: readonly string[]): string {
  const asked = named(scopes);
  if (asked === "" || asked.split(" ").length !== scopes.length) throw new Error("not a permission");
  return `Bearer error="insufficient_scope", scope="${asked}", ${whereTheDocumentIs(env)}`;
}
