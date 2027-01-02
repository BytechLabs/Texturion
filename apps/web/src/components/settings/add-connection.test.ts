/** The address an app that works for one person is given. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { ourAddressForApps } from "./add-connection";

vi.mock("@/lib/api/client", () => ({ getApiBaseUrl: () => "https://api.loonext.test" }));

describe("our address for apps", () => {
  it("is the server's name and the place its own document names", () => {
    const server = readFileSync(join(import.meta.dirname, "../../../../api/src/connected-apps/oauth-metadata.ts"), "utf8");
    expect(server).toContain('if (audience === "mcp") return `${env.API_ORIGIN}/mcp`;');
    expect(ourAddressForApps()).toBe("https://api.loonext.test/mcp");
    expect(ourAddressForApps("https://api.sample-server.com")).toBe("https://api.sample-server.com/mcp");
  });

  it.each([
    ["over plain http", "http://api.loonext.test"],
    ["on somebody's own computer", "http://127.0.0.1:8787"],
    ["with a path", "https://api.loonext.test/v1"],
    ["that ends in a slash", "https://api.loonext.test/"],
    ["with a question mark", "https://api.loonext.test?x=1"],
    ["with a name and password", "https://user:word@api.loonext.test"],
    ["in capitals", "https://API.loonext.test"],
    ["with no scheme", "api.loonext.test"],
    ["that is empty", ""],
  ])("is not given for a server address %s", (_name, base) => {
    expect(ourAddressForApps(base)).toBeNull();
  });
});
