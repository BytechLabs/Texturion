/**
 * Where a connected app gets its tokens. The router alone, over a stubbed
 * database and a list that holds the two sample apps.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import { endpoint, makeHarness } from "../test/billing-support";
import type { StubEndpoint } from "../test/billing-support";
import { completeEnv, stubFetch } from "../test/support";
import { appOAuthRoutes } from "./oauth-token";
import { appTokenKeyring, mintAppToken } from "./token";
import type { AppTokenKind } from "./token";

/** A second return address for the sample app for one person, so "the one it sent" is not "the only one it has". */
const SECOND_BACK = "https://sample-assistant.com/api/mcp/second_callback";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  const person = {
    ...structuredClone(sample.SAMPLE_PERSON_APP),
    redirect_uris: [...sample.SAMPLE_PERSON_APP.redirect_uris, "https://sample-assistant.com/api/mcp/second_callback"],
  };
  return { default: [person, structuredClone(sample.SAMPLE_BOT)] };
});

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));

const settings = { APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(1) }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" };
const keyring = appTokenKeyring(settings)!;
const API = completeEnv().API_ORIGIN;

const CONNECTION = "c0000000-0000-4000-8000-00000000000c";
const OTHER_CONNECTION = "d0000000-0000-4000-8000-00000000000d";
/** What an app keeps for PKCE: 43 characters. Sample text, not a secret. */
const VERIFIER = "sample-verifier-".padEnd(43, "x");
const [PERSON_BACK] = SAMPLE_PERSON_APP.redirect_uris;
const [BOT_BACK] = SAMPLE_BOT.redirect_uris;

const REDEEM = /\/rest\/v1\/rpc\/app_code_redeem/;
const WHICH = /\/rest\/v1\/rpc\/app_refresh_connection/;
const REFRESH = /\/rest\/v1\/rpc\/app_token_refresh/;
const ANY_RPC = /\/rest\/v1\//;

const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();
const issued = (scopes: string[] = ["tasks:read"], connection = CONNECTION) => [
  { status: "issued", connection_id: connection, scopes, access_expires_at: inAnHour() },
];
const REFUSED = [{ status: "refused", connection_id: null, scopes: null, access_expires_at: null }];
/** What the database says about a refresh token: one row that names its connection, or one that says it names none. */
const named = (connection: unknown = CONNECTION) => [{ known: true, connection_id: connection }];
const NAMES_NONE = [{ known: false, connection_id: null }];

/** The database failing the way PostgREST says it. */
const fails = (code: string, message = "sample failure") =>
  Response.json({ code, message, details: null, hint: null }, { status: 400 });

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const mint = async (kind: AppTokenKind) => (await mintAppToken(keyring, kind)).token;

type Counter = { limit: ReturnType<typeof vi.fn<(asked: { key: string }) => Promise<{ success: boolean }>>> };
const counter = (answer: boolean | ((key: string) => boolean) = true): Counter => ({
  limit: vi.fn(async ({ key }: { key: string }) => ({ success: typeof answer === "function" ? answer(key) : answer })),
});
const keysOf = (counted: Counter) => counted.limit.mock.calls.map(([asked]) => asked.key);

interface Options {
  endpoints?: StubEndpoint[];
  headers?: Record<string, string>;
  bindings?: object;
  /** Leave the keys of the check out, as production has them today. */
  switchedOff?: boolean;
}

async function post(form: Record<string, string> | string, options: Options = {}) {
  const harness = makeHarness(options.endpoints ?? []);
  stubFetch(harness.route);
  const env = { ...completeEnv(), ...(options.switchedOff ? {} : settings), ...options.bindings };
  const response = await appOAuthRoutes.request(
    "http://localhost/oauth/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...options.headers },
      body: typeof form === "string" ? form : new URLSearchParams(form).toString(),
    },
    env,
  );
  return { response, harness };
}

/** A whole request for a code, from the app for one person. */
const codeForm = async (over: Record<string, string> = {}) => ({
  grant_type: "authorization_code",
  client_id: SAMPLE_PERSON_APP.client_id,
  code: await mint("code"),
  redirect_uri: PERSON_BACK,
  code_verifier: VERIFIER,
  ...over,
});

/** A whole refresh, from the app for one person. */
const refreshForm = async (over: Record<string, string> = {}) => ({
  grant_type: "refresh_token",
  client_id: SAMPLE_PERSON_APP.client_id,
  refresh_token: await mint("refresh"),
  ...over,
});

/** The bot's secret and the setting that keeps its hash. */
async function botSecret() {
  const secret = await mintAppToken(keyring, "client_secret");
  return { secret: secret.token, bindings: { APP_CLIENT_SECRET_HASHES: JSON.stringify({ [SAMPLE_BOT.id]: [secret.hash] }) } };
}

async function refusal(response: Response) {
  return { status: response.status, ...(await response.json<{ error: string; error_description: string }>()) };
}

let warn: ReturnType<typeof vi.spyOn>;
let alert: ReturnType<typeof vi.spyOn>;

/** Everything told to us as an error, as one text: a thrown error with its message and where it was thrown. */
const alerts = () =>
  (alert.mock.calls.flat() as unknown[])
    .map((part) => (part instanceof Error ? `${part.message} ${part.stack ?? ""}` : String(part)))
    .join(" ");

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  alert = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("while connected apps are switched off", () => {
  it("has no token route and no document, and asks the database nothing", async () => {
    const { response, harness } = await post(await codeForm(), { switchedOff: true });
    expect(response.status).toBe(404);
    const document = await appOAuthRoutes.request(
      "http://localhost/.well-known/oauth-authorization-server",
      {},
      completeEnv(),
    );
    expect(document.status).toBe(404);
    expect(harness.calls).toHaveLength(0);
  });
});

describe("while our list holds no app", () => {
  it("has no token route and no document either, although the keys are set", async () => {
    vi.resetModules();
    vi.doMock("../../../../packages/shared/data/registered-apps.json", () => ({ default: [] }));
    try {
      const fresh = await import("./oauth-token");
      const env = { ...completeEnv(), ...settings };
      const document = await fresh.appOAuthRoutes.request("http://localhost/.well-known/oauth-authorization-server", {}, env);
      expect(document.status).toBe(404);
      const form = new URLSearchParams(await codeForm()).toString();
      const token = await fresh.appOAuthRoutes.request(
        "http://localhost/oauth/token",
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form },
        env,
      );
      expect(token.status).toBe(404);
      expect(token.headers.get("Cache-Control")).toBeNull();
    } finally {
      vi.doUnmock("../../../../packages/shared/data/registered-apps.json");
      vi.resetModules();
    }
  });

  it("and half of the keys is our own mistake there too, never a quiet off", async () => {
    vi.resetModules();
    vi.doMock("../../../../packages/shared/data/registered-apps.json", () => ({ default: [] }));
    try {
      const fresh = await import("./oauth-token");
      const [name] = Object.keys(settings);
      const env = { ...completeEnv(), [name]: settings[name as keyof typeof settings] };
      const document = await fresh.appOAuthRoutes.request("http://localhost/.well-known/oauth-authorization-server", {}, env);
      expect(document.status).toBe(500);
    } finally {
      vi.doUnmock("../../../../packages/shared/data/registered-apps.json");
      vi.resetModules();
    }
  });
});

describe("the document an app reads first", () => {
  it("is served once the keys are set, and names this server's own addresses", async () => {
    const response = await appOAuthRoutes.request(
      "http://localhost/.well-known/oauth-authorization-server",
      {},
      { ...completeEnv(), ...settings },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    await expect(response.json()).resolves.toMatchObject({
      issuer: API,
      authorization_endpoint: `${API}/oauth/authorize`,
      token_endpoint: `${API}/oauth/token`,
      token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
      code_challenge_methods_supported: ["S256"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });

  it("is not answered to a POST, and the token route is not answered to a GET", async () => {
    const env = { ...completeEnv(), ...settings };
    const posted = await appOAuthRoutes.request("http://localhost/.well-known/oauth-authorization-server", { method: "POST" }, env);
    expect(posted.status).toBe(404);
    const got = await appOAuthRoutes.request("http://localhost/oauth/token?grant_type=refresh_token", {}, env);
    expect(got.status).toBe(404);
  });
});

describe("a token request that is no request", () => {
  it.each([
    ["JSON", { "Content-Type": "application/json" }],
    ["text", { "Content-Type": "text/plain" }],
    ["a form of another kind", { "Content-Type": "multipart/form-data; boundary=x" }],
    ["something that only starts like a form", { "Content-Type": "application/x-www-form-urlencodedx" }],
  ])("is refused when it is %s", async (_name, headers) => {
    const { response, harness } = await post(await codeForm(), { headers });
    await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "invalid_request" });
    expect(harness.calls).toHaveLength(0);
  });

  it("is read as a form whatever the case, and with a character set named", async () => {
    const { response } = await post(await codeForm(), {
      headers: { "Content-Type": "Application/X-WWW-Form-Urlencoded; charset=UTF-8" },
      endpoints: [endpoint("POST", REDEEM, () => issued())],
    });
    expect(response.status).toBe(200);
  });

  it.each(["grant_type", "client_id", "code", "code_verifier", "redirect_uri", "anything_else"])(
    "is refused when it says %s twice, even the same twice",
    async (name) => {
      const form = new URLSearchParams(await codeForm({ anything_else: "x" }));
      form.append(name, form.get(name)!);
      const { response, harness } = await post(form.toString());
      await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "invalid_request" });
      expect(harness.calls).toHaveLength(0);
    },
  );

  it("is refused when it is longer than a token request is", async () => {
    const { response, harness } = await post(await codeForm({ padding: "x".repeat(8200) }));
    await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "invalid_request" });
    expect(harness.calls).toHaveLength(0);
  });

  it("is refused without a grant type, and one sent empty was not sent", async () => {
    const { grant_type: _left, ...rest } = await codeForm();
    await expect(refusal((await post(rest)).response)).resolves.toMatchObject({ status: 400, error: "invalid_request" });
    await expect(refusal((await post({ ...rest, grant_type: "" })).response)).resolves.toMatchObject({ error: "invalid_request" });
  });

  it.each(["client_credentials", "password", "implicit", "Authorization_Code", "refresh_token ", "urn:ietf:params:oauth:grant-type:jwt-bearer"])(
    "answers no other grant type: %s",
    async (grantType) => {
      const { response, harness } = await post(await codeForm({ grant_type: grantType }));
      await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "unsupported_grant_type" });
      expect(harness.calls).toHaveLength(0);
    },
  );

  it("says nothing may be kept, whatever the answer", async () => {
    const refused = (await post("grant_type=nothing")).response;
    expect(refused.headers.get("Cache-Control")).toBe("no-store");
    expect(refused.headers.get("Pragma")).toBe("no-cache");
  });
});

describe("who is asking", () => {
  it("is refused when it names no app of ours", async () => {
    const { response, harness } = await post(await codeForm({ client_id: "https://stranger.example/client.json" }));
    await expect(refusal(response)).resolves.toMatchObject({ status: 401, error: "invalid_client" });
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
    expect(harness.calls).toHaveLength(0);
  });

  it("is refused without a client id, also when the code is real", async () => {
    const { client_id: _left, ...rest } = await codeForm();
    const { response, harness } = await post(rest);
    await expect(refusal(response)).resolves.toMatchObject({ status: 401, error: "invalid_client" });
    expect(harness.calls).toHaveLength(0);
  });

  it("is refused when it proves itself in the header, and is told so in the header's own words", async () => {
    const { secret, bindings } = await botSecret();
    const { response, harness } = await post(
      await codeForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret, redirect_uri: BOT_BACK }),
      { bindings, headers: { Authorization: `Basic ${btoa(`${SAMPLE_BOT.client_id}:${secret}`)}` } },
    );
    await expect(refusal(response)).resolves.toMatchObject({ status: 401, error: "invalid_client" });
    expect(response.headers.get("WWW-Authenticate")).toBe('Basic realm="Loonext apps"');
    expect(harness.calls).toHaveLength(0);
  });

  it("is refused with a bearer token in the header, without a word about Basic", async () => {
    const { response } = await post(await codeForm(), { headers: { Authorization: `Bearer ${await mint("access")}` } });
    await expect(refusal(response)).resolves.toMatchObject({ status: 401, error: "invalid_client" });
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
  });

  it("is refused as the bot without the bot's secret, and as the person's app with any secret", async () => {
    const { secret, bindings } = await botSecret();
    const asBot = await post(await codeForm({ client_id: SAMPLE_BOT.client_id, redirect_uri: BOT_BACK }), { bindings });
    await expect(refusal(asBot.response)).resolves.toMatchObject({ status: 401, error: "invalid_client" });
    const wrong = await post(
      await codeForm({ client_id: SAMPLE_BOT.client_id, redirect_uri: BOT_BACK, client_secret: await mint("client_secret") }),
      { bindings },
    );
    await expect(refusal(wrong.response)).resolves.toMatchObject({ status: 401, error: "invalid_client" });
    const withOne = await post(await codeForm({ client_secret: secret }), { bindings });
    await expect(refusal(withOne.response)).resolves.toMatchObject({ status: 401, error: "invalid_client" });
    expect([...asBot.harness.calls, ...wrong.harness.calls, ...withOne.harness.calls]).toHaveLength(0);
  });
});

describe("where the tokens are for", () => {
  it("is the app's own place when the app does not say", async () => {
    const { harness } = await post(await codeForm(), { endpoints: [endpoint("POST", REDEEM, () => issued())] });
    expect(harness.callsTo("POST", REDEEM)[0].json()).toMatchObject({ p_audience: "mcp" });
  });

  it("may be said, and then it is exactly the address of that place", async () => {
    const said = await post(await codeForm({ resource: `${API}/mcp` }), { endpoints: [endpoint("POST", REDEEM, () => issued())] });
    expect(said.response.status).toBe(200);
    expect(said.harness.callsTo("POST", REDEEM)[0].json()).toMatchObject({ p_audience: "mcp" });
  });

  it.each([
    ["the other place", `${API}/public/v1`],
    ["the server with no path", API],
    ["the place with a line after it", `${API}/mcp/`],
    ["the place in capitals", `${API.toUpperCase()}/mcp`],
    ["somebody else's server", "https://mcp.stranger.example/mcp"],
    ["the place with a question", `${API}/mcp?x=1`],
  ])("is refused for %s, and nothing is spent", async (_name, resource) => {
    const { response, harness } = await post(await codeForm({ resource }));
    await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "invalid_target" });
    expect(harness.calls).toHaveLength(0);
  });

  it("is the public API for the bot, also on a refresh", async () => {
    const { secret, bindings } = await botSecret();
    const form = await refreshForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret, resource: `${API}/public/v1` });
    const { response, harness } = await post(form, {
      bindings,
      endpoints: [endpoint("POST", WHICH, () => named()), endpoint("POST", REFRESH, () => issued(["contacts:read"]))],
    });
    expect(response.status).toBe(200);
    expect(harness.callsTo("POST", REFRESH)[0].json()).toMatchObject({ p_audience: "public_api" });
    const wrong = await post({ ...form, refresh_token: await mint("refresh"), resource: `${API}/mcp` }, { bindings });
    await expect(refusal(wrong.response)).resolves.toMatchObject({ status: 400, error: "invalid_target" });
  });
});

describe("a code for the first pair of tokens", () => {
  it("is handed to the database whole, with the hashes of the pair it will give out", async () => {
    const form = await codeForm();
    const { response, harness } = await post(form, {
      endpoints: [endpoint("POST", REDEEM, () => issued(["tasks:read", "conversations:read"]))],
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json<Record<string, unknown>>();
    expect(Object.keys(body).toSorted()).toEqual(["access_token", "expires_in", "refresh_token", "scope", "token_type"]);
    expect(body).toMatchObject({ token_type: "Bearer", scope: "conversations:read tasks:read" });
    expect(body.expires_in).toBeGreaterThan(3590);
    expect(body.expires_in).toBeLessThanOrEqual(3600);
    expect(body.access_token).toMatch(/^loonext_at_1_[A-Za-z0-9]{65}$/);
    expect(body.refresh_token).toMatch(/^loonext_rt_1_[A-Za-z0-9]{65}$/);

    expect(harness.calls).toHaveLength(1);
    expect(harness.callsTo("POST", REDEEM)[0].json()).toEqual({
      p_code_hash: await sha256(form.code),
      p_client_id: SAMPLE_PERSON_APP.client_id,
      p_redirect_uri: PERSON_BACK,
      p_code_verifier: VERIFIER,
      p_audience: "mcp",
      p_access_hash: await sha256(body.access_token as string),
      p_refresh_hash: await sha256(body.refresh_token as string),
    });
  });

  it("works for the bot with its secret, for the public API", async () => {
    const { secret, bindings } = await botSecret();
    const form = await codeForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret, redirect_uri: BOT_BACK });
    const { response, harness } = await post(form, {
      bindings,
      endpoints: [endpoint("POST", REDEEM, () => issued(["contacts:read", "contacts:write"]))],
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ scope: "contacts:read contacts:write" });
    const sent = harness.callsTo("POST", REDEEM)[0].json() as Record<string, string>;
    expect(sent).toMatchObject({ p_client_id: SAMPLE_BOT.client_id, p_redirect_uri: BOT_BACK, p_audience: "public_api" });
    // The secret proved the app. It is not sent on.
    expect(JSON.stringify(sent)).not.toContain(secret);
  });

  it("tells the app only the permissions the door will let its tokens use", async () => {
    // One that only a bot may hold, one this kind may hold but this app's entry does not list, and one nobody knows.
    const kept = ["tasks:read", "contacts:write", "messages:send", "contacts:read", "made:up"];
    const { response } = await post(await codeForm(), { endpoints: [endpoint("POST", REDEEM, () => issued(kept))] });
    await expect(response.json()).resolves.toMatchObject({ scope: "tasks:read" });
  });

  it("hands on the return address the app sent, which is one of its own and not always its first", async () => {
    const { response, harness } = await post(await codeForm({ redirect_uri: SECOND_BACK }), {
      endpoints: [endpoint("POST", REDEEM, () => issued())],
    });
    expect(response.status).toBe(200);
    expect(harness.callsTo("POST", REDEEM)[0].json()).toMatchObject({ p_redirect_uri: SECOND_BACK });
  });

  it.each(["code", "redirect_uri", "code_verifier"])("is refused as no request without its %s", async (name) => {
    const form = Object.fromEntries(Object.entries(await codeForm()).filter(([sent]) => sent !== name));
    const { response, harness } = await post(form);
    await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "invalid_request" });
    expect(harness.calls).toHaveLength(0);
  });

  it("never reaches the database with a code we did not issue, or with another kind of token in its place", async () => {
    const real = await mint("code");
    const guesses = ["a-guess", `${real}x`, real.slice(0, -1), await mint("refresh"), await mint("access"), await mint("client_secret")];
    for (const code of guesses) {
      const { response, harness } = await post(await codeForm({ code }));
      await expect(refusal(response), code.slice(0, 12)).resolves.toMatchObject({ status: 400, error: "invalid_grant" });
      expect(harness.calls).toHaveLength(0);
    }
  });

  it("never reaches the database with a return address that is not that app's own", async () => {
    for (const redirectUri of [BOT_BACK, `${PERSON_BACK}/`, `${PERSON_BACK}?x=1`, PERSON_BACK.toUpperCase(), "https://stranger.example/back"]) {
      const { response, harness } = await post(await codeForm({ redirect_uri: redirectUri }));
      await expect(refusal(response), redirectUri).resolves.toMatchObject({ status: 400, error: "invalid_grant" });
      expect(harness.calls).toHaveLength(0);
    }
  });

  it("never reaches the database with a PKCE secret no app could have made", async () => {
    for (const verifier of ["x".repeat(42), "x".repeat(129), `${"x".repeat(42)}!`, `${"x".repeat(42)} `, `${"x".repeat(42)}é`]) {
      const { response, harness } = await post(await codeForm({ code_verifier: verifier }));
      await expect(refusal(response), verifier.slice(40)).resolves.toMatchObject({ status: 400, error: "invalid_grant" });
      expect(harness.calls).toHaveLength(0);
    }
    const longest = await post(await codeForm({ code_verifier: "aZ0-._~".padEnd(128, "x") }), {
      endpoints: [endpoint("POST", REDEEM, () => issued())],
    });
    expect(longest.response.status).toBe(200);
  });

  it("is refused when the database refuses it, in the words every refusal of a code gets", async () => {
    const { response } = await post(await codeForm(), { endpoints: [endpoint("POST", REDEEM, () => REFUSED)] });
    await expect(refusal(response)).resolves.toEqual({
      status: 400,
      error: "invalid_grant",
      error_description: "This code or refresh token cannot be used. Connect the app again.",
    });
  });

  it("is counted by its hash before the database is asked, and waits when that is full", async () => {
    const before = counter((key) => !key.startsWith("token_requests_before_lookup:"));
    const form = await codeForm();
    const { response, harness } = await post(form, { bindings: { APP_COUNT_300_PER_MINUTE: before } });
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    await expect(response.json()).resolves.toMatchObject({ error: "temporarily_unavailable" });
    expect(keysOf(before)).toEqual([`token_requests_before_lookup:${await sha256(form.code)}`]);
    expect(harness.calls).toHaveLength(0);
  });
});

describe("a refresh token for the next pair", () => {
  const both = (connection: unknown = named(), answer: unknown = issued()) => [
    endpoint("POST", WHICH, () => connection),
    endpoint("POST", REFRESH, () => answer),
  ];

  it("is asked for its connection, counted for it, and only then spent", async () => {
    const form = await refreshForm();
    const ten = counter();
    const threeHundred = counter();
    const { response, harness } = await post(form, {
      endpoints: both(),
      bindings: { APP_COUNT_10_PER_MINUTE: ten, APP_COUNT_300_PER_MINUTE: threeHundred },
    });
    expect(response.status).toBe(200);
    const body = await response.json<Record<string, unknown>>();
    expect(body).toMatchObject({ token_type: "Bearer", scope: "tasks:read" });
    expect(body.refresh_token).not.toBe(form.refresh_token);

    const hash = await sha256(form.refresh_token);
    expect(harness.calls.map((call) => call.url.pathname)).toEqual([
      "/rest/v1/rpc/app_refresh_connection",
      "/rest/v1/rpc/app_token_refresh",
    ]);
    expect(harness.callsTo("POST", WHICH)[0].json()).toEqual({ p_refresh_hash: hash });
    expect(harness.callsTo("POST", REFRESH)[0].json()).toEqual({
      p_refresh_hash: hash,
      p_registered_app: SAMPLE_PERSON_APP.id,
      p_audience: "mcp",
      p_new_access_hash: await sha256(body.access_token as string),
      p_new_refresh_hash: await sha256(body.refresh_token as string),
    });
    expect(keysOf(threeHundred)).toEqual([`token_requests_before_lookup:${hash}`]);
    expect(keysOf(ten)).toEqual([`token_requests:${CONNECTION}`]);
  });

  it("names the app that proved itself, never one the request names another way", async () => {
    const { secret, bindings } = await botSecret();
    const { harness } = await post(
      await refreshForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret, registered_app: SAMPLE_PERSON_APP.id }),
      { bindings, endpoints: both(named(), issued(["contacts:read"])) },
    );
    expect(harness.callsTo("POST", REFRESH)[0].json()).toMatchObject({ p_registered_app: SAMPLE_BOT.id, p_audience: "public_api" });
  });

  it("waits when its connection has renewed ten times this minute, and the token is not spent", async () => {
    const ten = counter((key) => !key.startsWith("token_requests:"));
    const { response, harness } = await post(await refreshForm(), { endpoints: both(), bindings: { APP_COUNT_10_PER_MINUTE: ten } });
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    await expect(response.json()).resolves.toMatchObject({ error: "temporarily_unavailable" });
    expect(harness.callsTo("POST", REFRESH)).toHaveLength(0);
    // Waiting is no refusal: nothing is counted against the address.
    expect(keysOf(ten)).toEqual([`token_requests:${CONNECTION}`]);
  });

  it("waits before the database is asked when one token is sent over and over", async () => {
    const before = counter(false);
    const { response, harness } = await post(await refreshForm(), { endpoints: both(), bindings: { APP_COUNT_300_PER_MINUTE: before } });
    expect(response.status).toBe(429);
    expect(harness.calls).toHaveLength(0);
  });

  it("is refused without the token, and never reaches the database with one we did not issue", async () => {
    const { refresh_token: _left, ...rest } = await refreshForm();
    await expect(refusal((await post(rest)).response)).resolves.toMatchObject({ status: 400, error: "invalid_request" });
    for (const token of ["a-guess", await mint("access"), await mint("code"), await mint("app")]) {
      const { response, harness } = await post(await refreshForm({ refresh_token: token }));
      await expect(refusal(response), token.slice(0, 12)).resolves.toMatchObject({ status: 400, error: "invalid_grant" });
      expect(harness.calls).toHaveLength(0);
    }
  });

  it("is refused when it belongs to no connection, without the step that spends one", async () => {
    const { response, harness } = await post(await refreshForm(), { endpoints: both(NAMES_NONE) });
    await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "invalid_grant" });
    expect(harness.callsTo("POST", REFRESH)).toHaveLength(0);
  });

  it("is refused when the database refuses it", async () => {
    const { response } = await post(await refreshForm(), { endpoints: both(named(), REFUSED) });
    await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "invalid_grant" });
  });

  it.each([
    ["nothing", null],
    ["an empty text", ""],
    ["no row", []],
    ["a row that is nothing", [null]],
    ["two rows", [...named(), ...named()]],
    ["two rows that name none", [...NAMES_NONE, ...NAMES_NONE]],
    ["the connection alone", CONNECTION],
    ["a row outside a list", named()[0]],
    ["a row that only names it", [{ connection_id: CONNECTION }]],
    ["a row that says yes and names none", named(null)],
    ["a row that says no and names one", [{ known: false, connection_id: CONNECTION }]],
    ["a row that says neither", [{ known: null, connection_id: null }]],
    ["a row that says yes in a word", [{ known: "true", connection_id: CONNECTION }]],
    ["a row that says no with nothing beside it", [{ known: false }]],
    ["a word for the connection", named("a connection")],
    ["a number for the connection", named(7)],
    ["a list for the connection", named([CONNECTION])],
    ["an id in capitals", named(CONNECTION.toUpperCase())],
  ])("is our own failure, never a no, when the database's answer about the connection is %s", async (_name, answer) => {
    const ten = counter();
    const { response, harness } = await post(await refreshForm(), { endpoints: both(answer), bindings: { APP_COUNT_10_PER_MINUTE: ten } });
    expect(response.status).toBe(500);
    expect(harness.callsTo("POST", REFRESH)).toHaveLength(0);
    expect(keysOf(ten)).toEqual([]);
  });

  it("is our own failure when the next pair is for another connection than the token's", async () => {
    const { response } = await post(await refreshForm(), { endpoints: both(named(), issued(["tasks:read"], OTHER_CONNECTION)) });
    expect(response.status).toBe(500);
  });
});

describe("an answer of the database that is no answer", () => {
  const hourFrom = (ms: number) => new Date(Date.now() + ms).toISOString();
  const odd: [string, unknown][] = [
    ["nothing", null],
    ["no row", []],
    ["two rows", [...issued(), ...issued()]],
    ["a row that is nothing", [null]],
    ["a word in the place of the row", ["issued"]],
    ["a status nobody knows", [{ ...issued()[0], status: "granted" }]],
    ["no status", [{ ...issued()[0], status: undefined }]],
    ["tokens for no connection", [{ ...issued()[0], connection_id: null }]],
    ["tokens for a connection that is no id", [{ ...issued()[0], connection_id: "the connection" }]],
    ["permissions that are no list", [{ ...issued()[0], scopes: "tasks:read" }]],
    ["a permission that is no word", [{ ...issued()[0], scopes: ["tasks:read", 7] }]],
    ["no end", [{ ...issued()[0], access_expires_at: null }]],
    ["an end that is no time", [{ ...issued()[0], access_expires_at: "soon" }]],
    ["an end that has passed", [{ ...issued()[0], access_expires_at: hourFrom(-1000) }]],
    ["an end more than a day away", [{ ...issued()[0], access_expires_at: hourFrom(86_460_000) }]],
    ["a refusal that names a connection", [{ ...REFUSED[0], connection_id: CONNECTION }]],
    ["a refusal that carries permissions", [{ ...REFUSED[0], scopes: [] }]],
    ["a refusal with an end", [{ ...REFUSED[0], access_expires_at: hourFrom(1000) }]],
  ];

  it.each(odd)("is our own failure for a code, never a yes and never a no: %s", async (_name, data) => {
    const { response } = await post(await codeForm(), { endpoints: [endpoint("POST", REDEEM, () => data)] });
    expect(response.status).toBe(500);
  });

  it.each(odd)("is our own failure for a refresh too: %s", async (_name, data) => {
    const { response } = await post(await refreshForm(), {
      endpoints: [endpoint("POST", WHICH, () => named()), endpoint("POST", REFRESH, () => data)],
    });
    expect(response.status).toBe(500);
  });
});

describe("when the database does not take the step", () => {
  const steps: [string, () => Promise<Record<string, string>>, (failure: () => Response) => StubEndpoint[]][] = [
    ["a code", codeForm, (failure) => [endpoint("POST", REDEEM, failure)]],
    ["asking a refresh token's connection", refreshForm, (failure) => [endpoint("POST", WHICH, failure)]],
    ["a refresh", refreshForm, (failure) => [endpoint("POST", WHICH, () => named()), endpoint("POST", REFRESH, failure)]],
  ];

  it.each(steps)("tells the app to come back when we switched it off: %s", async (_name, form, endpoints) => {
    const { response } = await post(await form(), { endpoints: endpoints(() => fails("LXOFF")) });
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("300");
    await expect(response.json()).resolves.toEqual({
      error: "temporarily_unavailable",
      error_description: "This app is switched off for now. Try again later.",
    });
  });

  it.each(steps.flatMap((step) => ["55P03", "57014"].map((code) => [code, ...step] as const)))(
    "tells the app to ask again in a moment when the database was busy (%s): %s",
    async (code, _name, form, endpoints) => {
      const { response } = await post(await form(), { endpoints: endpoints(() => fails(code)) });
      expect(response.status).toBe(503);
      expect(response.headers.get("Retry-After")).toBe("5");
      await expect(response.json()).resolves.toMatchObject({ error: "temporarily_unavailable" });
    },
  );

  it.each(steps)("never calls it a bad code or token, which would end the connection for the app: %s", async (_name, form, endpoints) => {
    for (const code of ["LXOFF", "55P03", "57014", "23505", "42501", "PGRST202", "XX000"]) {
      const { response } = await post(await form(), { endpoints: endpoints(() => fails(code)) });
      expect(response.status, code).toBeGreaterThanOrEqual(500);
      await expect(response.text(), code).resolves.not.toContain("invalid_grant");
    }
  });

  it.each(steps)("is our own failure for anything else, and waiting is not counted as a refusal: %s", async (_name, form, endpoints) => {
    const ten = counter();
    const failed = await post(await form(), { endpoints: endpoints(() => fails("23505")), bindings: { APP_COUNT_10_PER_MINUTE: ten } });
    expect(failed.response.status).toBe(500);
    const off = await post(await form(), { endpoints: endpoints(() => fails("LXOFF")), bindings: { APP_COUNT_10_PER_MINUTE: ten } });
    expect(off.response.status).toBe(503);
    expect(keysOf(ten).filter((key) => key.startsWith("failed_token_requests:"))).toEqual([]);
  });
});

describe("refusals are counted", () => {
  const FROM = { "cf-connecting-ip": "203.0.113.7" };

  it("for the address they come from, ten a minute", async () => {
    const ten = counter();
    const { response } = await post("grant_type=nothing", { headers: FROM, bindings: { APP_COUNT_10_PER_MINUTE: ten } });
    await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "unsupported_grant_type" });
    expect(keysOf(ten)).toEqual(["failed_token_requests:203_0_113_7"]);
  });

  it.each([
    ["a newer address, by its network", "2001:db8:12:34:aaaa:bbbb:cccc:dddd", "2001_db8_12_34___64"],
    ["an older address inside a newer one", "::ffff:203.0.113.9", "203_0_113_9"],
    ["no address", undefined, "unknown"],
    ["something that is no address", "<script>", "_script_"],
  ])("under a name made of letters, digits and lines only: %s", async (_name, address, key) => {
    const ten = counter();
    await post("grant_type=nothing", {
      headers: address === undefined ? {} : { "cf-connecting-ip": address },
      bindings: { APP_COUNT_10_PER_MINUTE: ten },
    });
    expect(keysOf(ten)).toEqual([`failed_token_requests:${key}`]);
  });

  it("whatever was wrong with the request, once each", async () => {
    const requests: [string, Record<string, string> | string, Options][] = [
      ["no form", await codeForm(), { headers: { "Content-Type": "application/json" } }],
      ["no app", await codeForm({ client_id: "nobody" }), {}],
      ["a guessed code", await codeForm({ code: "a-guess" }), {}],
      ["a refused code", await codeForm(), { endpoints: [endpoint("POST", REDEEM, () => REFUSED)] }],
      ["a wrong resource", await codeForm({ resource: "https://stranger.example" }), {}],
      ["a guessed refresh token", await refreshForm({ refresh_token: "a-guess" }), {}],
      ["a refresh token of no connection", await refreshForm(), { endpoints: [endpoint("POST", WHICH, () => NAMES_NONE)] }],
      [
        "a refused refresh",
        await refreshForm(),
        { endpoints: [endpoint("POST", WHICH, () => named()), endpoint("POST", REFRESH, () => REFUSED)] },
      ],
    ];
    for (const [name, form, options] of requests) {
      const ten = counter();
      const { response } = await post(form, {
        ...options,
        headers: { ...FROM, ...options.headers },
        bindings: { APP_COUNT_10_PER_MINUTE: ten },
      });
      expect(response.status, name).toBeGreaterThanOrEqual(400);
      expect(keysOf(ten).filter((key) => key.startsWith("failed_token_requests:")), name).toEqual([
        "failed_token_requests:203_0_113_7",
      ]);
    }
  });

  it("and past ten the address is told to wait, whatever it sends that would be refused", async () => {
    const ten = counter((key) => !key.startsWith("failed_token_requests:"));
    const { response } = await post(await codeForm({ code: "a-guess" }), { headers: FROM, bindings: { APP_COUNT_10_PER_MINUTE: ten } });
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    await expect(response.json()).resolves.toEqual({
      error: "temporarily_unavailable",
      error_description: "Too many requests. Try again in a minute.",
    });
  });

  it.each([
    ["a code the database refused", codeForm, () => [endpoint("POST", REDEEM, () => REFUSED)]],
    ["a refresh token that names no connection", refreshForm, () => [endpoint("POST", WHICH, () => NAMES_NONE)]],
    ["a refresh the database refused", refreshForm, () => [endpoint("POST", WHICH, () => named()), endpoint("POST", REFRESH, () => REFUSED)]],
  ])("but what the database decided is told as it is past ten, never as try again: %s", async (_name, form, endpoints) => {
    const ten = counter((key) => !key.startsWith("failed_token_requests:"));
    const { response } = await post(await form(), { headers: FROM, bindings: { APP_COUNT_10_PER_MINUTE: ten }, endpoints: endpoints() });
    expect(response.headers.get("Retry-After")).toBeNull();
    await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "invalid_grant" });
    expect(keysOf(ten)).toContain("failed_token_requests:203_0_113_7");
  });

  it("but a request that is answered with tokens counts against nobody", async () => {
    const ten = counter();
    const { response } = await post(await codeForm(), {
      headers: FROM,
      endpoints: [endpoint("POST", REDEEM, () => issued())],
      bindings: { APP_COUNT_10_PER_MINUTE: ten },
    });
    expect(response.status).toBe(200);
    expect(keysOf(ten)).toEqual([]);
  });

  it("for the app and not the address once the app showed its secret", async () => {
    const { secret, bindings } = await botSecret();
    const ten = counter();
    const threeHundred = counter();
    const { response } = await post(
      await codeForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret, redirect_uri: BOT_BACK, code: "a-guess" }),
      { headers: FROM, bindings: { ...bindings, APP_COUNT_10_PER_MINUTE: ten, APP_COUNT_300_PER_MINUTE: threeHundred } },
    );
    await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "invalid_grant" });
    expect(keysOf(threeHundred)).toEqual([`proven_app_failed_token_requests:${SAMPLE_BOT.id}`]);
    expect(keysOf(ten)).toEqual([]);
  });

  it("for the address when a public client is named, since anybody can name it", async () => {
    const ten = counter();
    const threeHundred = counter();
    await post(await codeForm({ code: "a-guess" }), {
      headers: FROM,
      bindings: { APP_COUNT_10_PER_MINUTE: ten, APP_COUNT_300_PER_MINUTE: threeHundred },
    });
    expect(keysOf(ten)).toEqual(["failed_token_requests:203_0_113_7"]);
    expect(keysOf(threeHundred)).toEqual([]);
  });

  it("and past its number an app with a secret is told to wait with a refresh token that is not ours too", async () => {
    const { secret, bindings } = await botSecret();
    const threeHundred = counter((key) => !key.startsWith("proven_app_failed_token_requests:"));
    const { response, harness } = await post(
      await refreshForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret, refresh_token: "a-guess" }),
      { bindings: { ...bindings, APP_COUNT_300_PER_MINUTE: threeHundred } },
    );
    expect(response.status).toBe(429);
    expect(harness.calls).toHaveLength(0);
  });

  it("and past its number an app with a secret is told to wait with what this server refuses, and we are told", async () => {
    const { secret, bindings } = await botSecret();
    const threeHundred = counter((key) => !key.startsWith("proven_app_failed_token_requests:"));
    const { response } = await post(
      await codeForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret, redirect_uri: BOT_BACK, code: "a-guess" }),
      { bindings: { ...bindings, APP_COUNT_300_PER_MINUTE: threeHundred } },
    );
    expect(response.status).toBe(429);
    expect(alert).toHaveBeenCalledExactlyOnceWith(
      `[app tokens] ${SAMPLE_BOT.id} is past its failed token requests for this minute`,
    );
  });

  it("while what the database refused it is still told as it is, and we are told again", async () => {
    const { secret, bindings } = await botSecret();
    const threeHundred = counter((key) => !key.startsWith("proven_app_failed_token_requests:"));
    const { response } = await post(
      await refreshForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret }),
      {
        bindings: { ...bindings, APP_COUNT_300_PER_MINUTE: threeHundred },
        endpoints: [endpoint("POST", WHICH, () => named()), endpoint("POST", REFRESH, () => REFUSED)],
      },
    );
    await expect(refusal(response)).resolves.toMatchObject({ status: 400, error: "invalid_grant" });
    expect(alert).toHaveBeenCalledOnce();
  });

  it("and a count that cannot be kept, anywhere but on a laptop, answers nothing", async () => {
    const { response, harness } = await post(await codeForm(), {
      bindings: { DEPLOY_ENV: "production", POSTHOG_API_KEY: "phc_production_test_key" },
      endpoints: [endpoint("POST", ANY_RPC, () => issued())],
    });
    expect(response.status).toBe(500);
    expect(harness.calls).toHaveLength(0);
    expect(alerts()).toContain("APP_COUNT_300_PER_MINUTE is not bound");
  });
});

describe("what goes into our own logs", () => {
  it("is nothing at all for a request that names no app of ours", async () => {
    await post(await codeForm({ client_id: "nobody" }));
    await post("grant_type=nothing");
    await post(await codeForm(), { headers: { "Content-Type": "application/json" } });
    await post(await codeForm({ client_id: "nobody" }), { bindings: { APP_COUNT_10_PER_MINUTE: counter(false) } });
    expect(warn).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });

  it("is nothing either for one that names an app by an id anybody can read, whatever the answer", async () => {
    await post(await codeForm(), { endpoints: [endpoint("POST", REDEEM, () => REFUSED)] });
    await post(await codeForm({ code: "a-guess" }));
    await post(await codeForm({ code: "a-guess" }), { bindings: { APP_COUNT_10_PER_MINUTE: counter(false) } });
    await post(await codeForm(), { endpoints: [endpoint("POST", REDEEM, () => fails("LXOFF"))] });
    await post(await codeForm(), { endpoints: [endpoint("POST", REDEEM, () => fails("55P03"))] });
    await post(await refreshForm(), { endpoints: [endpoint("POST", WHICH, () => NAMES_NONE)] });
    await post(await refreshForm(), { bindings: { APP_COUNT_300_PER_MINUTE: counter(false) } });
    await post(await refreshForm(), {
      bindings: { APP_COUNT_10_PER_MINUTE: counter((key) => !key.startsWith("token_requests:")) },
      endpoints: [endpoint("POST", WHICH, () => named())],
    });
    expect(warn).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });

  it("is one line that names the answer, the kind of request, the app and Cloudflare's own name for the request", async () => {
    const { secret, bindings } = await botSecret();
    await post(await codeForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret, redirect_uri: BOT_BACK }), {
      bindings,
      headers: { "cf-ray": "8f2a4c6e8a0b2d4f-YYZ" },
      endpoints: [endpoint("POST", REDEEM, () => REFUSED)],
    });
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      `[app tokens] invalid_grant: grant=authorization_code app=${SAMPLE_BOT.id} ray=8f2a4c6e8a0b2d4f-YYZ`,
    );
  });

  it("never holds a code, a secret, a token, a return address or anything else the request sent", async () => {
    const { secret, bindings } = await botSecret();
    const sentValues: string[] = [];
    const remember = (form: Record<string, string>) => {
      sentValues.push(...Object.values(form).filter((value) => value.length > 20));
      return form;
    };
    const ray = { "cf-ray": "a-ray-that-is-the-sender's-own" };
    const bot = { client_id: SAMPLE_BOT.client_id, client_secret: secret, redirect_uri: BOT_BACK };
    await post(remember(await codeForm(bot)), { bindings, headers: ray, endpoints: [endpoint("POST", REDEEM, () => REFUSED)] });
    await post(remember(await codeForm(bot)), { bindings, headers: ray, endpoints: [endpoint("POST", REDEEM, () => fails("LXOFF", secret))] });
    await post(remember(await codeForm({ ...bot, code: "a-guess-that-is-long-enough-to-be-looked-for" })), {
      bindings: { ...bindings, APP_COUNT_300_PER_MINUTE: counter(false) },
      headers: ray,
    });
    await post(remember(await refreshForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret })), {
      bindings,
      headers: ray,
      endpoints: [endpoint("POST", WHICH, () => named()), endpoint("POST", REFRESH, () => REFUSED)],
    });
    await post(remember(await refreshForm({ client_id: SAMPLE_BOT.client_id, client_secret: secret })), {
      bindings: { ...bindings, APP_COUNT_10_PER_MINUTE: counter(false) },
      headers: ray,
      endpoints: [endpoint("POST", WHICH, () => named())],
    });

    const lines = [...warn.mock.calls, ...alert.mock.calls].map((call) => call.join(" "));
    expect(lines).toHaveLength(6);
    for (const line of lines) {
      expect(line).toMatch(/^\[app tokens\] /);
      expect(line).not.toContain("sender");
      for (const value of sentValues) expect(line).not.toContain(value);
    }
  });

  it("and a failure of ours names the step and the database's own code, never its sentence", async () => {
    const form = await codeForm();
    const { response } = await post(form, {
      endpoints: [endpoint("POST", REDEEM, () => fails("23505", `duplicate key (${form.code_verifier})`))],
    });
    expect(response.status).toBe(500);
    const logged = alerts();
    expect(logged).toContain("app_code_redeem failed (23505)");
    expect(logged).not.toContain(form.code_verifier);
    expect(logged).not.toContain("duplicate key");
  });

  it("and a code of the database's that is no code is not repeated either", async () => {
    const { response } = await post(await codeForm(), {
      endpoints: [endpoint("POST", REDEEM, () => fails("a secret, perhaps"))],
    });
    expect(response.status).toBe(500);
    expect(alerts()).toContain("app_code_redeem failed (unknown)");
  });
});
