/**
 * Where an app sends somebody's browser to connect. The router alone: it
 * talks to no database, so anything it fetched would fail the test.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import { completeEnv } from "../test/support";
import { readAllowTicket } from "./allow-ticket";
import { appAuthorizeRoutes } from "./oauth-authorize";
import { appTokenKeyring } from "./token";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  return { default: [structuredClone(sample.SAMPLE_PERSON_APP), structuredClone(sample.SAMPLE_BOT)] };
});

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));
const settings = { APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(1) }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" };
const keyring = appTokenKeyring(settings)!;

const { APP_ORIGIN, API_ORIGIN } = completeEnv();
const [PERSON_BACK] = SAMPLE_PERSON_APP.redirect_uris;
/** What an app sends for PKCE: 43 characters. Sample text, not a secret. */
const CHALLENGE = "sample-challenge-".padEnd(43, "x");
const STATE = "sample state & more";

const asked = {
  response_type: "code",
  client_id: SAMPLE_PERSON_APP.client_id,
  redirect_uri: PERSON_BACK,
  scope: "tasks:read",
  state: STATE,
  code_challenge: CHALLENGE,
  code_challenge_method: "S256",
};

type Counter = { limit: ReturnType<typeof vi.fn<(asked: { key: string }) => Promise<{ success: boolean }>>> };
const counter = (answer = true): Counter => ({ limit: vi.fn(async () => ({ success: answer })) });

interface Options {
  bindings?: object;
  headers?: Record<string, string>;
  switchedOff?: boolean;
}

async function open(query: Record<string, string> | string, options: Options = {}) {
  const fetched = vi.fn(() => Promise.reject(new Error("this route fetches nothing")));
  vi.stubGlobal("fetch", fetched);
  const env = { ...completeEnv(), ...(options.switchedOff ? {} : settings), ...options.bindings };
  const search = typeof query === "string" ? query : new URLSearchParams(query).toString();
  const response = await appAuthorizeRoutes.request(`http://localhost/oauth/authorize?${search}`, { headers: options.headers }, env);
  expect(fetched).not.toHaveBeenCalled();
  return response;
}

const goesTo = (response: Response) => new URL(response.headers.get("Location")!);
/** What rides after the `#` of the page's address, which no server is sent. */
const afterTheHash = (page: URL) => new URLSearchParams(page.hash.slice(1));
/** What the ticket in the page's address holds, read the way the page's own request is read. */
async function held(page: URL) {
  // Nothing of it is in the part of the address a server or a log sees.
  expect(page.search).toBe("");
  expect(page.hash.startsWith("#ticket=")).toBe(true);
  expect([...afterTheHash(page).keys()]).toEqual(["ticket"]);
  const read = await readAllowTicket(keyring, afterTheHash(page).get("ticket"), new Date());
  if (!read.ours || read.ranOut) throw new Error("the page was handed no ticket of ours");
  return read;
}
/** Nothing keeps the address, and no page it leads to learns where the browser came from. */
function kept(response: Response) {
  return [response.status, response.headers.get("Cache-Control"), response.headers.get("Referrer-Policy")];
}
const KEPT_NOWHERE = [302, "no-store", "no-referrer"];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /oauth/authorize", () => {
  it("is not there without the keys of the check, and counts nothing", async () => {
    const ten = counter();
    const response = await open(asked, { switchedOff: true, bindings: { APP_COUNT_10_PER_MINUTE: ten } });
    expect(response.status).toBe(404);
    expect(response.headers.get("Location")).toBeNull();
    expect(ten.limit).not.toHaveBeenCalled();
  });

  it("passes a right request on to the Allow page as a ticket, made now, that holds it as it was checked", async () => {
    const before = Date.now();
    const response = await open(asked);
    expect(kept(response)).toEqual(KEPT_NOWHERE);
    const page = goesTo(response);
    expect(`${page.origin}${page.pathname}`).toBe(`${APP_ORIGIN}/connect`);
    const ticket = await held(page);
    expect(ticket.asked).toEqual(asked);
    expect(ticket.askedAt.getTime()).toBeGreaterThan(before - 1000);
    expect(ticket.askedAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("puts none of the app's values into the page's address beside the ticket", async () => {
    const page = goesTo(await open({ ...asked, problem: "wait", next: "https://elsewhere.example", resource: `${API_ORIGIN}/mcp` }));
    // Where it works was the app's own, or the browser would not be here, so that is not said again.
    expect((await held(page)).asked).toEqual(asked);
    expect(page.href).not.toContain("elsewhere");
  });

  it("hands over the permissions as they were read: each once, in one order, and none the app may not hold", async () => {
    const page = goesTo(await open({ ...asked, scope: "tasks:read made:up conversations:read tasks:read" }));
    expect((await held(page)).asked.scope).toBe("conversations:read tasks:read");
  });

  it("makes another ticket for the same request every time", async () => {
    const tickets = await Promise.all([open(asked), open(asked)].map(async (one) => afterTheHash(goesTo(await one)).get("ticket")));
    expect(new Set(tickets).size).toBe(2);
  });

  it("is not answered to a POST", async () => {
    const response = await appAuthorizeRoutes.request("http://localhost/oauth/authorize", { method: "POST" }, { ...completeEnv(), ...settings });
    expect(response.status).toBe(404);
  });

  it.each([
    ["an app that is not on our list", { client_id: "https://elsewhere.example/client.json" }],
    ["an address that is not the app's own", { redirect_uri: SAMPLE_BOT.redirect_uris[0] }],
    ["an address that only starts like the app's own", { redirect_uri: `${PERSON_BACK}/more` }],
    ["no address", { redirect_uri: "" }],
  ])("tells the person, and never the app, about %s", async (_what, change) => {
    const response = await open({ ...asked, ...change });
    expect(kept(response)).toEqual(KEPT_NOWHERE);
    expect(goesTo(response).href).toBe(`${APP_ORIGIN}/connect?problem=link`);
  });

  it.each(["client_id", "redirect_uri"])("tells the person about a %s sent twice, whichever is ours", async (name) => {
    const twice = `${new URLSearchParams(asked).toString()}&${name}=${encodeURIComponent(asked[name as keyof typeof asked])}`;
    expect(goesTo(await open(twice)).href).toBe(`${APP_ORIGIN}/connect?problem=link`);
  });

  it.each([
    ["a permission the app may not hold", { scope: "contacts:write" }, "invalid_scope"],
    ["no way to check the code afterwards", { code_challenge: "" }, "invalid_request"],
    ["a weaker way to check the code", { code_challenge_method: "plain" }, "invalid_request"],
    ["another kind of answer", { response_type: "token" }, "unsupported_response_type"],
    ["another place to work at", { resource: "https://elsewhere.example/mcp" }, "invalid_target"],
  ])("tells the app about %s, at its own address, with its state and who answers", async (_what, change, error) => {
    const response = await open({ ...asked, ...change });
    expect(kept(response)).toEqual(KEPT_NOWHERE);
    const back = goesTo(response);
    expect(`${back.origin}${back.pathname}`).toBe(PERSON_BACK);
    expect(Object.fromEntries(back.searchParams)).toEqual({ error, state: STATE, iss: API_ORIGIN });
  });

  it.each([
    ["no state", (({ state: _none, ...rest }) => rest)(asked)],
    ["a state of nothing", { ...asked, state: "" }],
    ["a state that cannot be given back as it came", { ...asked, state: "two\nlines" }],
  ])("tells the app about %s, and gives none back", async (_what, query) => {
    const back = goesTo(await open(query));
    expect(back.href).toBe(`${PERSON_BACK}?${new URLSearchParams({ error: "invalid_request", iss: API_ORIGIN }).toString()}`);
  });

  it("tells the app about a value sent twice, and gives back no state that came twice", async () => {
    const back = goesTo(await open(`${new URLSearchParams(asked).toString()}&state=another`));
    expect(`${back.origin}${back.pathname}`).toBe(PERSON_BACK);
    expect(Object.fromEntries(back.searchParams)).toEqual({ error: "invalid_request", iss: API_ORIGIN });
  });

  it("counts every open for the network it came from, before it reads the request", async () => {
    const ten = counter();
    await open(asked, { bindings: { APP_COUNT_10_PER_MINUTE: ten }, headers: { "cf-connecting-ip": "203.0.113.7" } });
    await open({ client_id: "nobody" }, { bindings: { APP_COUNT_10_PER_MINUTE: ten }, headers: { "cf-connecting-ip": "203.0.113.7" } });
    expect(ten.limit.mock.calls.map(([one]) => one.key)).toEqual(["allow_page_opens:203_0_113_7", "allow_page_opens:203_0_113_7"]);
  });

  it.each([
    ["a right request", asked],
    ["a request for an app that is not ours", { ...asked, client_id: "nobody" }],
    ["a request the app would be told about", { ...asked, scope: "contacts:write" }],
  ])("past the count, sends %s to the page to wait, and not to the app", async (_what, query) => {
    const response = await open(query, { bindings: { APP_COUNT_10_PER_MINUTE: counter(false) } });
    expect(kept(response)).toEqual(KEPT_NOWHERE);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(goesTo(response).href).toBe(`${APP_ORIGIN}/connect?problem=wait`);
  });
});
