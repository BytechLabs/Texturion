/** What we tell an app about connecting: the whole document, and the two addresses its tokens are for. */
import { APP_SCOPES } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { appAuthorizationServerMetadata, appIssuer, appResource } from "./oauth-metadata";

const env = { API_ORIGIN: "https://api.sample-loonext.com" };

describe(appAuthorizationServerMetadata, () => {
  it("is this document, and nothing more", () => {
    expect(appAuthorizationServerMetadata(env)).toEqual({
      issuer: "https://api.sample-loonext.com",
      authorization_endpoint: "https://api.sample-loonext.com/oauth/authorize",
      token_endpoint: "https://api.sample-loonext.com/oauth/token",
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: APP_SCOPES.map((row) => row.scope),
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });

  it("lets no program register itself, and names no way to ask for a token that the route does not answer", () => {
    const document = appAuthorizationServerMetadata(env);
    expect(document).not.toHaveProperty("registration_endpoint");
    expect(document.scopes_supported).not.toContain("offline_access");
    expect(document.scopes_supported).toContain("contacts:read");
    expect(Object.isFrozen(document)).toBe(true);
  });

  it("names the issuer exactly as an app will compare it: the server's own address, with nothing after it", () => {
    expect(appIssuer(env)).toBe("https://api.sample-loonext.com");
    expect(appAuthorizationServerMetadata(env).issuer).toBe(appIssuer(env));
  });
});

describe(appResource, () => {
  it("names the one address of each place a token works at", () => {
    expect(appResource(env, "mcp")).toBe("https://api.sample-loonext.com/mcp");
    expect(appResource(env, "public_api")).toBe("https://api.sample-loonext.com/public/v1");
  });

  it("throws for a place that is neither", () => {
    expect(() => appResource(env, "everywhere" as never)).toThrow(/not a place/);
  });
});
