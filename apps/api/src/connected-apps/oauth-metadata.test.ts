/** What we tell an app about connecting: the whole document, and the two addresses its tokens are for. */
import { APP_SCOPES } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import {
  appAuthorizationServerMetadata,
  appIssuer,
  appResource,
  MCP_RESOURCE_METADATA_PATH,
  mcpChallenge,
  mcpResourceMetadata,
  mcpScopeChallenge,
} from "./oauth-metadata";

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

const READS = ["conversations:read", "messages:read", "contacts:read", "tasks:read"];

describe(mcpResourceMetadata, () => {
  it("is this document, and nothing more", () => {
    const document = mcpResourceMetadata(env, READS);
    expect(document).toEqual({
      resource: "https://api.sample-loonext.com/mcp",
      authorization_servers: ["https://api.sample-loonext.com"],
      scopes_supported: READS,
      bearer_methods_supported: ["header"],
      resource_name: "Loonext",
    });
    expect(Object.isFrozen(document)).toBe(true);
  });

  it("names the place exactly as a token names it, and the one issuer exactly as its own document does", () => {
    const document = mcpResourceMetadata(env, READS);
    expect(document.resource).toBe(appResource(env, "mcp"));
    expect(document.authorization_servers).toEqual([appAuthorizationServerMetadata(env).issuer]);
  });

  it("names no permission that is none, whatever it is handed", () => {
    expect(mcpResourceMetadata(env, ["tasks:read", "everything:read", 'x" y']).scopes_supported).toEqual(["tasks:read"]);
    expect(mcpResourceMetadata(env, []).scopes_supported).toEqual([]);
  });

  it("is served where an app looks for it: the well-known name, then the path of the place", () => {
    expect(MCP_RESOURCE_METADATA_PATH).toBe("/.well-known/oauth-protected-resource/mcp");
    expect(MCP_RESOURCE_METADATA_PATH.endsWith(new URL(appResource(env, "mcp")).pathname)).toBe(true);
  });
});

describe(mcpChallenge, () => {
  const where = 'resource_metadata="https://api.sample-loonext.com/.well-known/oauth-protected-resource/mcp"';

  it("says where the document is and what to ask for, in two quoted values and nothing else", () => {
    expect(mcpChallenge(env, READS)).toBe(
      `Bearer ${where}, scope="conversations:read messages:read contacts:read tasks:read"`,
    );
    expect(mcpChallenge(env, READS).match(/"/g)).toHaveLength(4);
    expect(mcpChallenge(env, READS)).not.toContain("error=");
  });

  it("says only where the document is while no tool needs anything", () => {
    expect(mcpChallenge(env, [])).toBe(`Bearer ${where}`);
  });

  it("never carries a word that is no permission, so nothing in it can close a quote", () => {
    expect(mcpChallenge(env, ['tasks:read", error="x', "tasks:read"])).toBe(`Bearer ${where}, scope="tasks:read"`);
    expect(mcpChallenge(env, ["nothing:read"])).toBe(`Bearer ${where}`);
  });
});

describe(mcpScopeChallenge, () => {
  const where = 'resource_metadata="https://api.sample-loonext.com/.well-known/oauth-protected-resource/mcp"';

  it("names the permission that is missing, the way OAuth says", () => {
    expect(mcpScopeChallenge(env, ["tasks:read"])).toBe(`Bearer error="insufficient_scope", scope="tasks:read", ${where}`);
  });

  it("names the ones held beside it, in the order it is handed them", () => {
    expect(mcpScopeChallenge(env, ["conversations:read", "tasks:read"])).toBe(
      `Bearer error="insufficient_scope", scope="conversations:read tasks:read", ${where}`,
    );
  });

  it.each([
    ["a word that closes a quote", ['tasks:read", x="']],
    ["nothing", []],
    ["an empty word", [""]],
    ["a word that is none beside one that is", ["tasks:read", "everything:read"]],
    ["two in one word", ["tasks:read contacts:read"]],
  ])("throws for %s", (_what, scopes) => {
    expect(() => mcpScopeChallenge(env, scopes)).toThrow(/not a permission/);
  });
});
