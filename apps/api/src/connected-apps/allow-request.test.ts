/**
 * What an app asks when it sends somebody to the Allow page: the one check,
 * over a list that holds the two sample apps.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import { completeEnv } from "../test/support";
import { ALLOW_REQUEST_NAMES, allowRequestAsChecked, backToTheApp, checkAllowRequest, checkAllowRequestQuery } from "./allow-request";
import type { AllowRequestAsked } from "./allow-request";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  const person = {
    ...structuredClone(sample.SAMPLE_PERSON_APP),
    redirect_uris: [...sample.SAMPLE_PERSON_APP.redirect_uris, "https://sample-assistant.com/return?from=loonext"],
  };
  return { default: [person, structuredClone(sample.SAMPLE_BOT)] };
});

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));

const settings = { APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(1) }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" };
const env = { ...completeEnv(), ...settings };
const API = env.API_ORIGIN;

const [PERSON_BACK] = SAMPLE_PERSON_APP.redirect_uris;
const BACK_WITH_A_QUERY = "https://sample-assistant.com/return?from=loonext";
const [BOT_BACK] = SAMPLE_BOT.redirect_uris;
/** The SHA-256 an app sends for PKCE: 43 characters. Sample text. */
const CHALLENGE = sample(7);

const whole = (over: AllowRequestAsked = {}): AllowRequestAsked => ({
  response_type: "code",
  client_id: SAMPLE_PERSON_APP.client_id,
  redirect_uri: PERSON_BACK,
  scope: "tasks:read conversations:read",
  state: "sample-state",
  code_challenge: CHALLENGE,
  code_challenge_method: "S256",
  ...over,
});
const bot = (over: AllowRequestAsked = {}) => whole({ client_id: SAMPLE_BOT.client_id, redirect_uri: BOT_BACK, scope: "contacts:read", ...over });
const without = (name: keyof AllowRequestAsked, from = whole()): AllowRequestAsked => {
  const { [name]: _left, ...rest } = from;
  return rest;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a request to connect that is right", () => {
  it("is asked of the person: the app, its return address, what it would hold, the challenge and the state", () => {
    expect(checkAllowRequest(env, whole())).toEqual({
      outcome: "ask",
      app: expect.objectContaining({ id: SAMPLE_PERSON_APP.id }),
      redirectUri: PERSON_BACK,
      // In the order of our own list, whatever order the app wrote them in.
      scopes: ["conversations:read", "tasks:read"],
      codeChallenge: CHALLENGE,
      state: "sample-state",
    });
  });

  it("takes any of the app's own return addresses", () => {
    const checked = checkAllowRequest(env, whole({ redirect_uri: BACK_WITH_A_QUERY }));
    expect(checked).toMatchObject({ outcome: "ask", redirectUri: BACK_WITH_A_QUERY, state: "sample-state" });
  });

  it("tells the app when it sent no state, which is how it knows an answer is to its own question", () => {
    const told = { outcome: "tell_the_app", redirectUri: PERSON_BACK, state: null, error: "invalid_request" };
    expect(checkAllowRequest(env, without("state"))).toEqual(told);
    expect(checkAllowRequest(env, whole({ state: "" }))).toEqual(told);
  });

  it("asks for all the app's record holds when it names no permission", () => {
    expect(checkAllowRequest(env, without("scope"))).toMatchObject({ outcome: "ask", scopes: [...SAMPLE_PERSON_APP.largest_scopes] });
    expect(checkAllowRequest(env, whole({ scope: "" }))).toMatchObject({ outcome: "ask", scopes: [...SAMPLE_PERSON_APP.largest_scopes] });
  });

  it("gives an app that asks for more only what its kind and its record may hold, and says each once", () => {
    const asked = "tasks:read tasks:read contacts:read contacts:write messages:send made:up drafts:write";
    expect(checkAllowRequest(env, whole({ scope: asked }))).toMatchObject({ outcome: "ask", scopes: ["tasks:read", "drafts:write"] });
    expect(checkAllowRequest(env, bot({ scope: "contacts:read tasks:read drafts:write webhooks:manage" }))).toMatchObject({
      outcome: "ask",
      scopes: ["contacts:read", "webhooks:manage"],
    });
  });

  it("takes the app's own place when the app says where its tokens are for", () => {
    expect(checkAllowRequest(env, whole({ resource: `${API}/mcp` }))).toMatchObject({ outcome: "ask" });
    expect(checkAllowRequest(env, bot({ resource: `${API}/public/v1` }))).toMatchObject({ outcome: "ask" });
  });

  it("is frozen, and so is what it would hold", () => {
    const checked = checkAllowRequest(env, whole());
    expect(Object.isFrozen(checked)).toBe(true);
    expect(checked.outcome === "ask" && Object.isFrozen(checked.scopes)).toBe(true);
  });
});

describe("an app or a return address that is not ours", () => {
  it.each([
    ["no app", without("client_id")],
    ["an empty app", whole({ client_id: "" })],
    ["an app nobody listed", whole({ client_id: "https://stranger.example/client.json" })],
    ["an app's id in capitals", whole({ client_id: SAMPLE_PERSON_APP.client_id.toUpperCase() })],
    ["an app's id with something after it", whole({ client_id: `${SAMPLE_PERSON_APP.client_id}?x=1` })],
    ["no return address", without("redirect_uri")],
    ["an empty return address", whole({ redirect_uri: "" })],
    ["another app's return address", whole({ redirect_uri: BOT_BACK })],
    ["a return address with something after it", whole({ redirect_uri: `${PERSON_BACK}/` })],
    ["a return address with a query added", whole({ redirect_uri: `${PERSON_BACK}?next=https://stranger.example` })],
    ["a return address in capitals", whole({ redirect_uri: PERSON_BACK.toUpperCase() })],
    ["a stranger's address", whole({ redirect_uri: "https://stranger.example/back" })],
    ["everything wrong at once", { client_id: "nobody", redirect_uri: "https://stranger.example/back", response_type: "token" }],
  ])("is told to the person, and the browser is sent nowhere: %s", (_name, asked) => {
    expect(checkAllowRequest(env, asked)).toEqual({ outcome: "tell_the_person" });
  });
});

describe("anything else that is wrong", () => {
  it.each([
    ["no kind of answer", without("response_type"), "invalid_request"],
    ["a kind of answer that is no code", whole({ response_type: "token" }), "unsupported_response_type"],
    ["a code and more", whole({ response_type: "code token" }), "unsupported_response_type"],
    ["no challenge", without("code_challenge"), "invalid_request"],
    ["a challenge that is too short", whole({ code_challenge: CHALLENGE.slice(1) }), "invalid_request"],
    ["a challenge that is too long", whole({ code_challenge: `${CHALLENGE}a` }), "invalid_request"],
    ["a challenge with another character", whole({ code_challenge: `${CHALLENGE.slice(1)}+` }), "invalid_request"],
    ["no way of checking the challenge", without("code_challenge_method"), "invalid_request"],
    ["the challenge as plain text", whole({ code_challenge_method: "plain" }), "invalid_request"],
    ["the way of checking in small letters", whole({ code_challenge_method: "s256" }), "invalid_request"],
    ["another app's place", whole({ resource: `${API}/public/v1` }), "invalid_target"],
    ["a place with something after it", whole({ resource: `${API}/mcp/` }), "invalid_target"],
    ["a stranger's place", whole({ resource: "https://stranger.example/mcp" }), "invalid_target"],
    ["permissions that are no list", whole({ scope: "tasks:read  conversations:read" }), "invalid_scope"],
    ["permissions with a line break", whole({ scope: "tasks:read\nconversations:read" }), "invalid_scope"],
    ["permissions in quotes", whole({ scope: '"tasks:read"' }), "invalid_scope"],
    ["only permissions its kind may not hold", whole({ scope: "contacts:write messages:send" }), "invalid_scope"],
    ["only a permission its record lacks", whole({ scope: "contacts:read" }), "invalid_scope"],
    ["only a permission nobody knows", whole({ scope: "made:up" }), "invalid_scope"],
  ])("is told to the app at its own return address, with its state: %s", (_name, asked, error) => {
    expect(checkAllowRequest(env, asked)).toEqual({ outcome: "tell_the_app", redirectUri: PERSON_BACK, state: "sample-state", error });
  });

  it.each([
    ["longer than we keep", "s".repeat(1025)],
    ["with a line break", "sample\nstate"],
    ["with a letter outside plain ASCII", "sample-\u00E9tat"],
  ])("is told to the app without a state when the state cannot be kept: %s", (_name, state) => {
    expect(checkAllowRequest(env, whole({ state }))).toEqual({ outcome: "tell_the_app", redirectUri: PERSON_BACK, state: null, error: "invalid_request" });
  });

  it("keeps a state of the longest length, with every kind of plain character", () => {
    const state = ` ~!"#%&+/=?`.padEnd(1024, "s");
    expect(checkAllowRequest(env, whole({ state }))).toMatchObject({ outcome: "ask", state });
  });

  it("says first what the app cannot mend by asking for less", () => {
    const asked = whole({ response_type: "token", code_challenge: "short", resource: "https://stranger.example", scope: "made:up" });
    expect(checkAllowRequest(env, asked)).toMatchObject({ error: "unsupported_response_type" });
    expect(checkAllowRequest(env, { ...asked, response_type: "code" })).toMatchObject({ error: "invalid_request" });
    expect(checkAllowRequest(env, { ...asked, response_type: "code", code_challenge: CHALLENGE })).toMatchObject({ error: "invalid_target" });
  });
});

describe("a query where a name comes twice", () => {
  const query = (asked: AllowRequestAsked, again: [string, string][]) => {
    const params = new URLSearchParams(asked);
    for (const [name, value] of again) params.append(name, value);
    return params;
  };

  it("is the same check when every name comes once, and other names are the app's own business", () => {
    const params = query(whole(), [["prompt", "consent"], ["prompt", "login"]]);
    expect(checkAllowRequestQuery(env, params)).toEqual(checkAllowRequest(env, whole()));
  });

  it.each([
    ["the app", "client_id", SAMPLE_PERSON_APP.client_id],
    ["the return address", "redirect_uri", PERSON_BACK],
    ["the return address, a stranger's the second time", "redirect_uri", "https://stranger.example/back"],
  ])("is told to the person when it is %s", (_name, name, value) => {
    expect(checkAllowRequestQuery(env, query(whole(), [[name, value]]))).toEqual({ outcome: "tell_the_person" });
  });

  it.each(ALLOW_REQUEST_NAMES.filter((name) => name !== "client_id" && name !== "redirect_uri" && name !== "state"))(
    "is told to the app when it is %s, even with the same value again",
    (name) => {
      const asked = whole({ resource: `${API}/mcp` });
      expect(checkAllowRequestQuery(env, query(asked, [[name, asked[name]!]]))).toEqual({
        outcome: "tell_the_app",
        redirectUri: PERSON_BACK,
        state: "sample-state",
        error: "invalid_request",
      });
    },
  );

  it("is told to the app without a state when it is the state", () => {
    expect(checkAllowRequestQuery(env, query(whole(), [["state", "another"]]))).toEqual({
      outcome: "tell_the_app",
      redirectUri: PERSON_BACK,
      state: null,
      error: "invalid_request",
    });
  });

  it("is still told to the person when the app is not ours", () => {
    expect(checkAllowRequestQuery(env, query(whole({ client_id: "nobody" }), [["scope", "tasks:read"]]))).toEqual({ outcome: "tell_the_person" });
  });
});

describe("the answer on the app's return address", () => {
  it("is a code with the state and who it is from", () => {
    const url = new URL(backToTheApp(env, PERSON_BACK, { code: "sample-code" }, "sample state&more"));
    expect(`${url.origin}${url.pathname}`).toBe(PERSON_BACK);
    expect([...url.searchParams]).toEqual([["code", "sample-code"], ["state", "sample state&more"], ["iss", API]]);
  });

  it("is a refusal that says who it is from too, with no state when there was none", () => {
    const url = new URL(backToTheApp(env, PERSON_BACK, { error: "access_denied" }, null));
    expect([...url.searchParams]).toEqual([["error", "access_denied"], ["iss", API]]);
  });

  it("keeps what the return address already carries", () => {
    const url = new URL(backToTheApp(env, BACK_WITH_A_QUERY, { code: "sample-code" }, "s"));
    expect([...url.searchParams]).toEqual([["from", "loonext"], ["code", "sample-code"], ["state", "s"], ["iss", API]]);
  });
});

describe("what the Allow page is handed", () => {
  it("checks to the same answer when it is handed back", () => {
    for (const asked of [whole(), without("scope"), bot({ scope: "contacts:read made:up" }), whole({ resource: `${API}/mcp` })]) {
      const checked = checkAllowRequest(env, asked);
      if (checked.outcome !== "ask") throw new Error("the sample request is right");
      expect(checkAllowRequest(env, allowRequestAsChecked(checked))).toEqual(checked);
    }
  });
});
