/**
 * Which app is asking for tokens: one way for each app, and nobody otherwise.
 * The list holds the two sample apps.
 */
import { describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import { appClientSecretHashes, TOKEN_ENDPOINT_AUTH_METHODS, tokenAsker } from "./oauth-client";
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
const keyring = appTokenKeyring(settings)!;

/** What a SHA-256 in hex looks like, made from one letter. */
const hashLike = (letter: string) => letter.repeat(64);
const kept = (byApp: Record<string, string[]>) => ({ APP_CLIENT_SECRET_HASHES: JSON.stringify(byApp) });

describe(appClientSecretHashes, () => {
  it("holds nothing when the setting is not there", () => {
    expect(appClientSecretHashes({}).size).toBe(0);
    expect(appClientSecretHashes({ APP_CLIENT_SECRET_HASHES: "" }).size).toBe(0);
  });

  it("reads one or two hashes for each app, and freezes them", () => {
    const read = appClientSecretHashes(kept({ sample_connector: [hashLike("a"), hashLike("b")], other_app: [hashLike("c")] }));
    expect([...read.entries()]).toEqual([
      ["sample_connector", [hashLike("a"), hashLike("b")]],
      ["other_app", [hashLike("c")]],
    ]);
    expect(Object.isFrozen(read.get("sample_connector"))).toBe(true);
  });

  it.each([
    ["not JSON", "{"],
    ["a list", "[]"],
    ["a word", '"x"'],
    ["nothing", "null"],
    ["an id that is no app's", JSON.stringify({ "Sample Connector": [hashLike("a")] })],
    ["an id made of digits", JSON.stringify({ "1": [hashLike("a")] })],
    ["a hash that is not a list", JSON.stringify({ sample_connector: hashLike("a") })],
    ["no hash", JSON.stringify({ sample_connector: [] })],
    ["three hashes", JSON.stringify({ sample_connector: [hashLike("a"), hashLike("b"), hashLike("c")] })],
    ["a short hash", JSON.stringify({ sample_connector: ["a".repeat(63)] })],
    ["a hash in capitals", JSON.stringify({ sample_connector: ["A".repeat(64)] })],
    ["a hash that is a number", JSON.stringify({ sample_connector: [1] })],
    ["the secret itself", JSON.stringify({ sample_connector: ["loonext_cs_1_shown-once"] })],
    ["one hash twice for one app", JSON.stringify({ sample_connector: [hashLike("a"), hashLike("a")] })],
    ["one hash for two apps", JSON.stringify({ sample_connector: [hashLike("a")], other_app: [hashLike("a")] })],
    ["one app twice", `{"sample_connector":["${hashLike("a")}"],"sample_connector":["${hashLike("b")}"]}`],
  ])("throws for %s, and is never read as no secret", (_name, encoded) => {
    expect(() => appClientSecretHashes({ APP_CLIENT_SECRET_HASHES: encoded })).toThrow(/APP_CLIENT_SECRET_HASHES/);
  });
});

describe(tokenAsker, () => {
  const secretOf = async () => mintAppToken(keyring, "client_secret");
  const said = (clientId?: string, clientSecret?: string, authorization?: string) => ({ clientId, clientSecret, authorization });

  it("names its two ways as the metadata lists them", () => {
    expect([...TOKEN_ENDPOINT_AUTH_METHODS]).toEqual(["none", "client_secret_post"]);
  });

  it("takes a public client by its client id alone, and never calls it proven", async () => {
    const asker = await tokenAsker({}, keyring, said(SAMPLE_PERSON_APP.client_id));
    expect(asker).toEqual({ app: expect.objectContaining({ id: SAMPLE_PERSON_APP.id }), proven: false });
  });

  it("refuses a public client that sends a secret, even a real one of another app", async () => {
    const secret = await secretOf();
    const env = kept({ [SAMPLE_BOT.id]: [secret.hash] });
    await expect(tokenAsker(env, keyring, said(SAMPLE_PERSON_APP.client_id, secret.token))).resolves.toBeNull();
    await expect(tokenAsker(env, keyring, said(SAMPLE_PERSON_APP.client_id, "anything"))).resolves.toBeNull();
  });

  it("takes an app with a secret only with a secret we keep for that app", async () => {
    const secret = await secretOf();
    const asker = await tokenAsker(kept({ [SAMPLE_BOT.id]: [secret.hash] }), keyring, said(SAMPLE_BOT.client_id, secret.token));
    expect(asker).toEqual({ app: expect.objectContaining({ id: SAMPLE_BOT.id }), proven: true });
  });

  it("takes the old and the new secret while one is being replaced", async () => {
    const old = await secretOf();
    const next = await secretOf();
    const env = kept({ [SAMPLE_BOT.id]: [old.hash, next.hash] });
    expect((await tokenAsker(env, keyring, said(SAMPLE_BOT.client_id, old.token)))?.proven).toBe(true);
    expect((await tokenAsker(env, keyring, said(SAMPLE_BOT.client_id, next.token)))?.proven).toBe(true);
  });

  it("never takes that app's client id without its secret", async () => {
    const secret = await secretOf();
    const env = kept({ [SAMPLE_BOT.id]: [secret.hash] });
    await expect(tokenAsker(env, keyring, said(SAMPLE_BOT.client_id))).resolves.toBeNull();
    await expect(tokenAsker(env, keyring, said(SAMPLE_BOT.client_id, ""))).resolves.toBeNull();
  });

  it("refuses a secret that is ours by its check and kept for nobody, or for another app", async () => {
    const secret = await secretOf();
    const other = await secretOf();
    await expect(tokenAsker({}, keyring, said(SAMPLE_BOT.client_id, secret.token))).resolves.toBeNull();
    await expect(tokenAsker(kept({ [SAMPLE_BOT.id]: [other.hash] }), keyring, said(SAMPLE_BOT.client_id, secret.token))).resolves.toBeNull();
    await expect(tokenAsker(kept({ other_app: [secret.hash] }), keyring, said(SAMPLE_BOT.client_id, secret.token))).resolves.toBeNull();
  });

  it("refuses a token of ours of another kind in the place of the secret, even when its hash is kept", async () => {
    for (const kind of ["access", "refresh", "app", "code"] as const) {
      const token = await mintAppToken(keyring, kind);
      const env = kept({ [SAMPLE_BOT.id]: [token.hash] });
      await expect(tokenAsker(env, keyring, said(SAMPLE_BOT.client_id, token.token)), kind).resolves.toBeNull();
    }
  });

  it("refuses a string we never issued without reading the setting, so a guess costs one check", async () => {
    // The setting is broken here: reading it would throw.
    const env = { APP_CLIENT_SECRET_HASHES: "{" };
    const real = (await secretOf()).token;
    for (const guess of ["a guess", `${real}x`, real.slice(0, -1), `${real.slice(0, -1)}${real.endsWith("0") ? "1" : "0"}`]) {
      await expect(tokenAsker(env, keyring, said(SAMPLE_BOT.client_id, guess)), guess.slice(0, 12)).resolves.toBeNull();
    }
    await expect(tokenAsker(env, keyring, said(SAMPLE_BOT.client_id, real))).rejects.toThrow(/APP_CLIENT_SECRET_HASHES/);
  });

  it("refuses anything sent in the Authorization header, with or without the body's own", async () => {
    const secret = await secretOf();
    const env = kept({ [SAMPLE_BOT.id]: [secret.hash] });
    const basic = `Basic ${btoa(`${SAMPLE_BOT.client_id}:${secret.token}`)}`;
    await expect(tokenAsker(env, keyring, said(SAMPLE_BOT.client_id, secret.token, basic))).resolves.toBeNull();
    await expect(tokenAsker(env, keyring, said(undefined, undefined, basic))).resolves.toBeNull();
    await expect(tokenAsker(env, keyring, said(SAMPLE_PERSON_APP.client_id, undefined, "Bearer x"))).resolves.toBeNull();
    await expect(tokenAsker(env, keyring, said(SAMPLE_PERSON_APP.client_id, undefined, ""))).resolves.toBeNull();
  });

  it.each([
    ["no client id", undefined],
    ["an empty one", ""],
    ["one that is on no list", "https://stranger.example/client.json"],
    ["ours in another case", SAMPLE_PERSON_APP.client_id.toUpperCase()],
    ["ours with a space after it", `${SAMPLE_PERSON_APP.client_id} `],
    ["ours with a query", `${SAMPLE_PERSON_APP.client_id}?x=1`],
    ["the app's id of ours in the place of its client id", SAMPLE_PERSON_APP.id],
  ])("is nobody for %s", async (_name, clientId) => {
    await expect(tokenAsker({}, keyring, said(clientId))).resolves.toBeNull();
  });

  it("is nobody for every app once the list is broken", async () => {
    vi.resetModules();
    vi.doMock("../../../../packages/shared/data/registered-apps.json", () => ({
      default: [structuredClone(SAMPLE_PERSON_APP), structuredClone(SAMPLE_BOT), { ...structuredClone(SAMPLE_BOT), id: "sample_copy" }],
    }));
    try {
      const fresh = await import("./oauth-client");
      const tokens = await import("./token");
      const ring = tokens.appTokenKeyring(settings)!;
      const secret = await tokens.mintAppToken(ring, "client_secret");
      const env = kept({ [SAMPLE_BOT.id]: [secret.hash] });
      await expect(fresh.tokenAsker(env, ring, said(SAMPLE_PERSON_APP.client_id))).resolves.toBeNull();
      await expect(fresh.tokenAsker(env, ring, said(SAMPLE_BOT.client_id, secret.token))).resolves.toBeNull();
    } finally {
      vi.doUnmock("../../../../packages/shared/data/registered-apps.json");
      vi.resetModules();
    }
  });
});
