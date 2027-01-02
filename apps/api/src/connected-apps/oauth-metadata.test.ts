/** What we tell an app about connecting: the whole document, and the two addresses its tokens are for. */
import { APP_SCOPES } from "@loonext/shared";
import { describe, expect, it, vi } from "vitest";

import {
  appAuthorizationServerMetadata,
  appIssuer,
  appResource,
  MCP_RESOURCE_METADATA_PATH,
  mcpChallenge,
  mcpResourceMetadata,
  mcpScopes,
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

describe(mcpScopes, () => {
  it("names every permission an app for one person may hold that only reads, in the order of the file", () => {
    expect(mcpScopes()).toEqual([
      "conversations:read",
      "messages:read",
      "contacts:read",
      "tasks:read",
      "calls:read",
      "planner:read",
      "quotes:read",
    ]);
    expect(Object.isFrozen(mcpScopes())).toBe(true);
  });

  it("names nothing that writes, sends or manages, and nothing only a bot may hold", () => {
    const forAPerson = new Set(APP_SCOPES.filter((row) => row.person_app).map((row) => row.scope));
    for (const scope of mcpScopes()) {
      expect(scope).toMatch(/^[a-z]+:read$/);
      expect(forAPerson.has(scope), scope).toBe(true);
    }
    expect(mcpScopes()).not.toContain("drafts:write");
    // Every read in the file that a person's app may hold is named: none is left out by hand.
    const reads = APP_SCOPES.filter((row) => row.person_app && row.scope.endsWith(":read")).map((row) => row.scope);
    expect(mcpScopes()).toEqual(reads);
  });
});

describe("what is asked for at /mcp, over another list of permissions", () => {
  it("leaves out a read that only a bot may hold, and a row that is no permission", async () => {
    const { default: rows } = await import("../../../../packages/shared/data/app-scopes.json");
    const changed = [
      ...rows.map((row) => (row.scope === "calls:read" ? { ...row, person_app: false, company_app: true } : row)),
      { scope: "everything:read", person_app: true, company_app: true },
      null,
    ];
    vi.resetModules();
    vi.doMock("../../../../packages/shared/data/app-scopes.json", () => ({ default: changed }));
    try {
      const fresh = await import("./oauth-metadata");
      expect(fresh.mcpScopes()).toEqual([
        "conversations:read",
        "messages:read",
        "contacts:read",
        "tasks:read",
        "planner:read",
        "quotes:read",
      ]);
    } finally {
      vi.doUnmock("../../../../packages/shared/data/app-scopes.json");
      vi.resetModules();
    }
  });
});

describe(mcpResourceMetadata, () => {
  it("is this document, and nothing more", () => {
    const document = mcpResourceMetadata(env);
    expect(document).toEqual({
      resource: "https://api.sample-loonext.com/mcp",
      authorization_servers: ["https://api.sample-loonext.com"],
      scopes_supported: [...mcpScopes()],
      bearer_methods_supported: ["header"],
      resource_name: "Loonext",
    });
    expect(Object.isFrozen(document)).toBe(true);
  });

  it("names the place exactly as a token names it, and the one issuer exactly as its own document does", () => {
    const document = mcpResourceMetadata(env);
    expect(document.resource).toBe(appResource(env, "mcp"));
    expect(document.authorization_servers).toEqual([appAuthorizationServerMetadata(env).issuer]);
  });

  it("is served where an app looks for it: the well-known name, then the path of the place", () => {
    expect(MCP_RESOURCE_METADATA_PATH).toBe("/.well-known/oauth-protected-resource/mcp");
    expect(MCP_RESOURCE_METADATA_PATH.endsWith(new URL(appResource(env, "mcp")).pathname)).toBe(true);
  });
});

describe(mcpChallenge, () => {
  it("says where the document is and what to ask for, in two quoted values and nothing else", () => {
    expect(mcpChallenge(env)).toBe(
      'Bearer resource_metadata="https://api.sample-loonext.com/.well-known/oauth-protected-resource/mcp", ' +
        'scope="conversations:read messages:read contacts:read tasks:read calls:read planner:read quotes:read"',
    );
    expect(mcpChallenge(env).match(/"/g)).toHaveLength(4);
    expect(mcpChallenge(env)).not.toContain("error=");
  });
});
