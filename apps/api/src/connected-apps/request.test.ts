/**
 * What a request with a connected app's token is answered. A small app with
 * the middleware in front of one route, over a stubbed database and a list
 * that holds the two sample apps.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import type { AppEnv } from "../context";
import { endpoint, makeHarness } from "../test/billing-support";
import type { StubEndpoint } from "../test/billing-support";
import { completeEnv, stubFetch } from "../test/support";
import type { AppAudience } from "./door";
import { APP_OFF_RETRY_AFTER_SECONDS, appTokenAuth, bearerToken, carriesAppToken, requireAppScope } from "./request";
import { appTokenKeyring, mintAppToken } from "./token";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  return { default: [structuredClone(sample.SAMPLE_PERSON_APP), structuredClone(sample.SAMPLE_BOT)] };
});

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));

const settings = { APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(1) }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" };
const env = { ...completeEnv(), ...settings };
const keyring = appTokenKeyring(settings)!;

const CONNECTION = "c0000000-0000-4000-8000-00000000000c";
const COMPANY = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const PERSON = "11111111-0000-4000-8000-000000000011";
const MEMBER = "22222222-0000-4000-8000-000000000022";
const NUM_A = "aaaaaaaa-0000-4000-8000-00000000000a";

const HOLDER = /\/rest\/v1\/rpc\/app_token_holder/;
const AUTHORIZE = /\/rest\/v1\/rpc\/api_authorize_request/;

const botRow = {
  connection_id: CONNECTION,
  company_id: COMPANY,
  registered_app: SAMPLE_BOT.id,
  company_app_id: null,
  person_id: null,
  scopes: ["contacts:read"],
  all_numbers: false,
  paused: false,
  switched_off: false,
  kind: "access",
  number_ids: [NUM_A],
};
const personRow = {
  ...botRow,
  registered_app: SAMPLE_PERSON_APP.id,
  person_id: PERSON,
  scopes: ["tasks:read"],
  all_numbers: true,
  number_ids: null,
};

/** One route behind the door, which answers with everything the door set. */
function appAt(audience: AppAudience, scope = "contacts:read") {
  return new Hono<AppEnv>().use(appTokenAuth(audience)).get("/thing", requireAppScope(scope), (c) =>
    c.json({
      connectedApp: c.get("connectedApp"),
      companyId: c.get("companyId"),
      userId: c.get("userId") ?? null,
      role: c.get("role") ?? null,
      memberId: c.get("memberId") ?? null,
      apiKeyId: c.get("apiKeyId") ?? null,
      apiKeyScopes: c.get("apiKeyScopes") ?? null,
    }),
  );
}

async function ask(
  endpoints: StubEndpoint[],
  options: { audience?: AppAudience; scope?: string; authorization?: string; bindings?: object; path?: string } = {},
) {
  const harness = makeHarness(endpoints);
  stubFetch(harness.route);
  const authorization = options.authorization ?? `Bearer ${(await mintAppToken(keyring, "access")).token}`;
  const response = await appAt(options.audience ?? "public_api", options.scope).request(
    `http://localhost${options.path ?? "/thing"}`,
    { headers: { Authorization: authorization } },
    { ...env, ...options.bindings },
  );
  return { response, harness };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe(bearerToken, () => {
  it.each([
    ["Bearer abc", "abc"],
    ["bearer abc", "abc"],
    ["  Bearer   abc  ", "abc"],
  ])("reads %j", (header, token) => {
    expect(bearerToken(header)).toBe(token);
  });

  it.each([undefined, "", "abc", "Basic abc", "Bearer", "Bearer a b", "Bearer\tabc", "Token abc", "Basic x, Bearer abc", "NotBearer abc"])(
    "reads nothing from %j",
    (header) => {
      expect(bearerToken(header)).toBeNull();
    },
  );
});

describe(carriesAppToken, () => {
  it("says yes for the two kinds a request carries, by their whole shape", async () => {
    for (const kind of ["access", "app"] as const) {
      expect(carriesAppToken(`Bearer ${(await mintAppToken(keyring, kind)).token}`), kind).toBe(true);
    }
  });

  it("says no for every other kind, for one of today's keys and for nothing", async () => {
    for (const kind of ["refresh", "code", "client_secret"] as const) {
      expect(carriesAppToken(`Bearer ${(await mintAppToken(keyring, kind)).token}`), kind).toBe(false);
    }
    expect(carriesAppToken(`Bearer lnx_${"a".repeat(43)}`)).toBe(false);
    expect(carriesAppToken(`Bearer lnx_app_`)).toBe(false);
    expect(carriesAppToken(undefined)).toBe(false);
  });
});

describe("a request a connected app makes", () => {
  it("as a bot gets in as the app, in its workspace, and as no person", async () => {
    const { response } = await ask([endpoint("POST", HOLDER, () => [botRow])]);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      connectedApp: {
        connectionId: CONNECTION,
        companyId: COMPANY,
        registeredApp: SAMPLE_BOT.id,
        companyAppId: null,
        person: null,
        scopes: ["contacts:read"],
        numbers: [NUM_A],
      },
      companyId: COMPANY,
      userId: null,
      role: null,
      memberId: null,
      apiKeyId: null,
      apiKeyScopes: null,
    });
  });

  it("as a person's app gets in as that person", async () => {
    const { response } = await ask(
      [
        endpoint("POST", HOLDER, () => [personRow]),
        endpoint("POST", AUTHORIZE, () => ({ member: { role: "member", member_id: MEMBER } })),
      ],
      { audience: "mcp", scope: "tasks:read" },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      companyId: COMPANY,
      userId: PERSON,
      role: "member",
      memberId: MEMBER,
      apiKeyScopes: null,
    });
  });

  it("is looked up for the place the middleware was mounted at, whatever the request says", async () => {
    const { harness } = await ask([endpoint("POST", HOLDER, () => [])], {
      audience: "mcp",
      path: "/thing?audience=public_api&resource=public_api",
    });
    expect(JSON.parse(String(harness.callsTo("POST", HOLDER)[0].body))).toMatchObject({ p_audience: "mcp" });
  });

  it("names the version of the public API, and only there", async () => {
    const atApi = await ask([endpoint("POST", HOLDER, () => [])]);
    expect(atApi.response.headers.get("loonext-api-version")).toBe("v1");
    const atMcp = await ask([endpoint("POST", HOLDER, () => [])], { audience: "mcp" });
    expect(atMcp.response.headers.get("loonext-api-version")).toBeNull();
  });
});

describe("a request that is nobody's", () => {
  const refusal = { error: { code: "unauthorized", message: "That token is not valid." } };

  it.each([
    ["no token", "", []],
    ["one of today's keys", `Bearer lnx_${"a".repeat(43)}`, []],
    ["a token with no row", undefined, [endpoint("POST", HOLDER, () => [])]],
    ["a token of an app off the list", undefined, [endpoint("POST", HOLDER, () => [{ ...botRow, registered_app: "sample_gone" }])]],
    [
      "a person's app whose person left",
      undefined,
      [endpoint("POST", HOLDER, () => [personRow]), endpoint("POST", AUTHORIZE, () => ({ member: null }))],
    ],
  ])("gets one and the same answer: %s", async (_name, authorization, endpoints) => {
    const { response } = await ask(endpoints, { authorization, audience: endpoints.length === 2 ? "mcp" : "public_api" });
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe("Bearer");
    expect(response.headers.get("Retry-After")).toBeNull();
    await expect(response.json()).resolves.toEqual(refusal);
  });

  it("is answered what the place says of itself, where the place says something, and only when it is nobody", async () => {
    const said = 'Bearer resource_metadata="https://api.sample-loonext.com/sample"';
    const app = new Hono<AppEnv>()
      .use(appTokenAuth("mcp", { challenge: () => said }))
      .get("/thing", (c) => c.json({ in: true }));
    const asked = async (endpoints: StubEndpoint[], authorization?: string) => {
      stubFetch(makeHarness(endpoints).route);
      const sent = authorization ?? `Bearer ${(await mintAppToken(keyring, "access")).token}`;
      return app.request("http://localhost/thing", { headers: { Authorization: sent } }, env);
    };
    const nobody = await asked([], "");
    expect(nobody.status).toBe(401);
    expect(nobody.headers.get("WWW-Authenticate")).toBe(said);
    const unknown = await asked([endpoint("POST", HOLDER, () => [])]);
    expect(unknown.headers.get("WWW-Authenticate")).toBe(said);
    const paused = await asked([endpoint("POST", HOLDER, () => [{ ...personRow, scopes: [], paused: true }])]);
    expect(paused.status).toBe(403);
    expect(paused.headers.get("WWW-Authenticate")).toBeNull();
    const known = await asked([
      endpoint("POST", HOLDER, () => [personRow]),
      endpoint("POST", AUTHORIZE, () => ({ member: { role: "member", member_id: MEMBER } })),
    ]);
    expect(known.status).toBe(200);
    expect(known.headers.get("WWW-Authenticate")).toBeNull();
  });

  it("is never read from the address of the request", async () => {
    const { token } = await mintAppToken(keyring, "access");
    const { response, harness } = await ask([endpoint("POST", HOLDER, () => [botRow])], {
      authorization: "",
      path: `/thing?access_token=${token}&token=${token}`,
    });
    expect(response.status).toBe(401);
    expect(harness.calls).toEqual([]);
  });
});

describe("a request that is somebody's and still refused", () => {
  it("of a paused connection is told so, and not to try later", async () => {
    const { response } = await ask([
      endpoint("POST", HOLDER, () => [{ ...botRow, scopes: [], number_ids: [], paused: true }]),
    ]);
    expect(response.status).toBe(403);
    expect(response.headers.get("Retry-After")).toBeNull();
    // Nothing is wrong with the token, so nothing asks the app to sign in again.
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
    await expect(response.json()).resolves.toMatchObject({ error: { code: "forbidden" } });
  });

  it("of an app we switched off is told to come back later", async () => {
    const { response } = await ask([
      endpoint("POST", HOLDER, () => [{ ...botRow, scopes: [], number_ids: [], switched_off: true }]),
    ]);
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe(String(APP_OFF_RETRY_AFTER_SECONDS));
    await expect(response.json()).resolves.toMatchObject({ error: { code: "service_unavailable" } });
  });

  it("that is one too many in a minute is told how long to wait", async () => {
    const { response, harness } = await ask([endpoint("POST", HOLDER, () => [botRow])], {
      bindings: { APP_COUNT_300_PER_MINUTE: { limit: async () => ({ success: false }) } },
    });
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
    await expect(response.json()).resolves.toMatchObject({ error: { code: "rate_limited" } });
    expect(harness.calls).toEqual([]);
  });

  it("without the permission the route names is refused, with the permission named", async () => {
    const { response } = await ask([endpoint("POST", HOLDER, () => [botRow])], { scope: "messages:send" });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "forbidden", message: expect.stringContaining("`messages:send`") },
    });
  });
});

describe("who the app behind a request is", () => {
  it("is written by the door's middleware and by nothing else in the server", () => {
    const source = join(import.meta.dirname, "..");
    const writers = readdirSync(source, { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .filter((name) => /\.set\(\s*["'`]connectedApp["'`]/.test(readFileSync(join(source, name), "utf8")));
    expect(writers).toEqual([join("connected-apps", "request.ts")]);
  });
});

describe(requireAppScope, () => {
  it("refuses everybody on a route that is not behind the door", async () => {
    const app = new Hono<AppEnv>().get("/thing", requireAppScope("contacts:read"), (c) => c.json({ in: true }));
    const response = await app.request("http://localhost/thing", {}, env);
    expect(response.status).toBe(403);
  });

  it("does not let one permission stand for another", async () => {
    for (const scope of ["contacts:write", "contacts", "contacts:read ", "*", ""]) {
      const { response } = await ask([endpoint("POST", HOLDER, () => [botRow])], { scope });
      expect(response.status, scope).toBe(403);
    }
  });
});
