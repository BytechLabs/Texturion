/**
 * The ticket `/oauth/authorize` hands the Allow page: what this server takes as
 * its own, and for how long.
 */
import { describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import { completeEnv } from "../test/support";
import { checkAllowRequest } from "./allow-request";
import type { AllowRequestAsked } from "./allow-request";
import { ALLOW_TICKET_LASTS_SECONDS, makeAllowTicket, readAllowTicket } from "./allow-ticket";
import { appKeySignature, appTokenKeyring, mintAppToken } from "./token";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  const person = {
    ...structuredClone(sample.SAMPLE_PERSON_APP),
    redirect_uris: [...sample.SAMPLE_PERSON_APP.redirect_uris, "https://second.sample-assistant.com/api/mcp/callback"],
  };
  return { default: [person, structuredClone(sample.SAMPLE_BOT)] };
});

/** A second return address for the sample app for one person, so "the one it sent" is not "the first one it has". */
const SECOND_BACK = "https://second.sample-assistant.com/api/mcp/callback";

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));
const ring = (keys: Record<string, string>, active: string) =>
  appTokenKeyring({ APP_TOKEN_CHECK_KEYS: JSON.stringify(keys), APP_TOKEN_CHECK_ACTIVE_KEY: active })!;

const keyring = ring({ "1": sample(1) }, "1");
const env = completeEnv();
/** What an app sends for PKCE: 43 characters. Sample text, not a secret. */
const CHALLENGE = "sample-challenge-".padEnd(43, "x");

const asked: AllowRequestAsked = {
  response_type: "code",
  client_id: SAMPLE_PERSON_APP.client_id,
  redirect_uri: SAMPLE_PERSON_APP.redirect_uris[0],
  scope: "tasks:read conversations:read",
  state: "sample state & more",
  code_challenge: CHALLENGE,
  code_challenge_method: "S256",
};

function checked(request: AllowRequestAsked = asked) {
  const answer = checkAllowRequest(env, request);
  if (answer.outcome !== "ask") throw new Error("the sample request is right");
  return answer;
}

const NOW = new Date("2027-01-02T10:00:00.400Z");
const later = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const NOT_OURS = { ours: false };
const RAN_OUT = { ours: true, ranOut: true };

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A ticket signed as ours that holds whatever the test says: what only a mistake of our own could write. */
async function signed(held: unknown, with_ = keyring): Promise<string> {
  const body = spelled(new TextEncoder().encode(typeof held === "string" ? held : JSON.stringify(held)));
  return `${with_.active}.${body}.${await appKeySignature(with_, "allow-ticket", with_.active, body)}`;
}
/** Stands for a ticket whose bytes are not UTF-8, which no string here can spell. */
const NO_TEXT = Symbol("bytes that are no text");
const WRITTEN = {
  v: 1,
  at: Math.floor(NOW.getTime() / 1000),
  id: "sample-ticket-id-00001",
  client_id: asked.client_id,
  redirect_uri: asked.redirect_uri,
  scope: asked.scope,
  state: asked.state,
  code_challenge: asked.code_challenge,
};

describe("a ticket for the Allow page", () => {
  it("is read back as what was checked, when it was made, and what the database keeps of it", async () => {
    const ticket = await makeAllowTicket(keyring, checked(), NOW);
    expect(ticket).toMatch(/^1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    const read = await readAllowTicket(keyring, ticket, NOW);
    expect(read).toEqual({
      ours: true,
      ranOut: false,
      // In the one order the check gives them, as the page will show them.
      asked: { ...asked, scope: "conversations:read tasks:read" },
      askedAt: new Date("2027-01-02T10:00:00.000Z"),
      hash: await sha256(ticket),
    });
    expect(Object.isFrozen(read)).toBe(true);
    expect(read.ours && !read.ranOut && Object.isFrozen(read.asked)).toBe(true);
  });

  it.each([
    ["an app for one person", asked],
    ["an app that named no permission", { ...asked, scope: undefined }],
    ["an app that sent the second of its return addresses", { ...asked, redirect_uri: SECOND_BACK }],
    ["a bot", { ...asked, client_id: SAMPLE_BOT.client_id, redirect_uri: SAMPLE_BOT.redirect_uris[0], scope: "contacts:read made:up" }],
    ["a state of every printable kind", { ...asked, state: " !\"#$%&'()*+,-./09:;<=>?@AZ[\\]^_`az{|}~" }],
  ])("holds the request of %s so that it checks to the same answer when it comes back", async (_what, request) => {
    const first = checked(request);
    const read = await readAllowTicket(keyring, await makeAllowTicket(keyring, first, NOW), NOW);
    if (!read.ours || read.ranOut) throw new Error("the ticket was made just now");
    expect(checkAllowRequest(env, read.asked)).toEqual(first);
  });

  it("is another ticket each time, also for one request in one second", async () => {
    const tickets = await Promise.all([1, 2, 3].map(() => makeAllowTicket(keyring, checked(), NOW)));
    expect(new Set(tickets).size).toBe(3);
  });

  it("lasts ten minutes from when it was made, to the second", async () => {
    expect(ALLOW_TICKET_LASTS_SECONDS).toBe(600);
    const ticket = await makeAllowTicket(keyring, checked(), NOW);
    // Made at 10:00:00 and some, which counts as 10:00:00.
    await expect(readAllowTicket(keyring, ticket, new Date("2027-01-02T10:09:59.999Z"))).resolves.toMatchObject({ ranOut: false });
    await expect(readAllowTicket(keyring, ticket, new Date("2027-01-02T10:10:00.000Z"))).resolves.toEqual(RAN_OUT);
    await expect(readAllowTicket(keyring, ticket, later(86_400))).resolves.toEqual(RAN_OUT);
  });

  it("is taken from a clock half a minute ahead of this one, and from no further", async () => {
    const ticket = await makeAllowTicket(keyring, checked(), NOW);
    await expect(readAllowTicket(keyring, ticket, new Date("2027-01-02T09:59:30.000Z"))).resolves.toMatchObject({ ranOut: false });
    await expect(readAllowTicket(keyring, ticket, new Date("2027-01-02T09:59:29.999Z"))).resolves.toEqual(NOT_OURS);
  });

  it("is made with the key in use and read with any key still in the list", async () => {
    const both = ring({ "1": sample(1), "2": sample(2) }, "2");
    const older = await makeAllowTicket(keyring, checked(), NOW);
    const newer = await makeAllowTicket(both, checked(), NOW);
    expect(newer.startsWith("2.")).toBe(true);
    await expect(readAllowTicket(both, older, NOW)).resolves.toMatchObject({ ours: true, ranOut: false });
    await expect(readAllowTicket(both, newer, NOW)).resolves.toMatchObject({ ours: true, ranOut: false });
    // The key is gone from the list: so is everything it signed.
    await expect(readAllowTicket(keyring, newer, NOW)).resolves.toEqual(NOT_OURS);
    await expect(readAllowTicket(ring({ "2": sample(2) }, "2"), older, NOW)).resolves.toEqual(NOT_OURS);
  });

  it("is not ours with anything about it changed", async () => {
    const ticket = await makeAllowTicket(keyring, checked(), NOW);
    const [number, body, signature] = ticket.split(".");
    const other = (text: string, at: number) => `${text.slice(0, at)}${text[at] === "A" ? "B" : "A"}${text.slice(at + 1)}`;
    const changed = [
      other(ticket, 2),
      other(ticket, 2 + Math.floor(body.length / 2)),
      other(ticket, ticket.length - 1),
      other(ticket, ticket.length - 43),
      `${number}.${body}.${signature.slice(1)}`,
      `${number}.${body}.${signature}A`,
      `${number}.${body}`,
      `${number}.${body}.${signature}.${signature}`,
      `${body}.${signature}`,
      `01.${body}.${signature}`,
      `2.${body}.${signature}`,
      `${ticket}\n`,
      ` ${ticket}`,
      ticket.replaceAll(".", "_"),
      // The signature in other letters: it is compared as it is written.
      `${number}.${body}.${signature.replace(/[a-z]/, (letter) => letter.toUpperCase())}`,
      `${number}.${body}.${signature.replace(/[A-Z]/, (letter) => letter.toLowerCase())}`,
      // The same values under a signature for another ticket.
      `${number}.${body}.${(await makeAllowTicket(keyring, checked(), NOW)).split(".")[2]}`,
      // Signed with a key that is not ours, under a number that is.
      await makeAllowTicket(ring({ "1": sample(3) }, "1"), checked(), NOW),
    ];
    for (const one of changed) await expect(readAllowTicket(keyring, one, NOW), one).resolves.toEqual(NOT_OURS);
    await expect(readAllowTicket(keyring, ticket, NOW)).resolves.toMatchObject({ ours: true });
  });

  it.each([[undefined], [null], [""], [0], [["1.a.b"]], [{ ticket: "1.a.b" }], ["sample"], ["1..".padEnd(46, "A")]])(
    "is not %j",
    async (presented) => {
      await expect(readAllowTicket(keyring, presented, NOW)).resolves.toEqual(NOT_OURS);
    },
  );

  it("is not a token's check, nor a token", async () => {
    const code = await mintAppToken(keyring, "code");
    await expect(readAllowTicket(keyring, code.token, NOW)).resolves.toEqual(NOT_OURS);
    // A token carries a check made with the same key over other words: it signs no ticket.
    const body = spelled(new TextEncoder().encode(JSON.stringify(WRITTEN)));
    await expect(readAllowTicket(keyring, `1.${body}.${code.token.slice(-43)}`, NOW)).resolves.toEqual(NOT_OURS);
  });

  it("reads none at a time that is no time", async () => {
    const ticket = await makeAllowTicket(keyring, checked(), NOW);
    await expect(readAllowTicket(keyring, ticket, new Date(Number.NaN))).resolves.toEqual(NOT_OURS);
  });

  it("reads one it signed that holds what it writes", async () => {
    await expect(readAllowTicket(keyring, await signed(WRITTEN), NOW)).resolves.toMatchObject({
      ours: true,
      ranOut: false,
      asked: { client_id: asked.client_id, scope: asked.scope, state: asked.state },
    });
  });

  // Signed by us and not what this server writes: another version's, or a mistake. Never taken for a request.
  it.each([
    ["words that are not JSON", "sample words"],
    ["bytes that are no text", NO_TEXT],
    ["a list", [WRITTEN]],
    ["nothing", null],
    ["another version", { ...WRITTEN, v: 2 }],
    ["no version", { ...WRITTEN, v: undefined }],
    ["a name more", { ...WRITTEN, resource: "https://elsewhere.example/mcp" }],
    ["no time", { ...WRITTEN, at: undefined }],
    ["a time that is a word", { ...WRITTEN, at: String(WRITTEN.at) }],
    ["a time with a fraction", { ...WRITTEN, at: WRITTEN.at + 0.5 }],
    ["a time before there was any", { ...WRITTEN, at: 0 }],
    ["no id of its own", { ...WRITTEN, id: undefined }],
    ["an id of another length", { ...WRITTEN, id: "short" }],
    ["no app", { ...WRITTEN, client_id: undefined }],
    ["no return address", { ...WRITTEN, redirect_uri: undefined }],
    ["no permission, which checked again would be every one the app may hold", { ...WRITTEN, scope: "" }],
    ["permissions left out", { ...WRITTEN, scope: undefined }],
    ["permissions as a list", { ...WRITTEN, scope: ["tasks:read"] }],
    ["no state", { ...WRITTEN, state: undefined }],
    ["no challenge", { ...WRITTEN, code_challenge: undefined }],
  ])("does not read one it signed that holds %s", async (_what, held) => {
    const ticket = held === NO_TEXT ? await signedBytes(Uint8Array.of(0xFF, 0xFE)) : await signed(held);
    await expect(readAllowTicket(keyring, ticket, NOW)).resolves.toEqual(NOT_OURS);
  });

  // The values are right and the spelling is not the one this server writes.
  it.each([
    ["a space before the values", ` ${JSON.stringify(WRITTEN)}`],
    ["a line end after them", `${JSON.stringify(WRITTEN)}\n`],
    ["a space between two of them", JSON.stringify(WRITTEN).replace(",", ", ")],
    ["a mark in front that says which way the bytes go", `\uFEFF${JSON.stringify(WRITTEN)}`],
    ["a name twice, where the last one would win", JSON.stringify(WRITTEN).replace('"scope":', '"scope":"contacts:write","scope":')],
    ["the values in another order", JSON.stringify(Object.fromEntries(Object.entries(WRITTEN).toReversed()))],
    ["the time written another way", JSON.stringify(WRITTEN).replace(`"at":${WRITTEN.at}`, `"at":${WRITTEN.at}.0`)],
  ])("does not read one it signed with %s", async (_what, text) => {
    // The mark is no part of the values: a reader that lets it pass reads them as they are.
    expect(JSON.parse(text.replace(/^\uFEFF/, ""))).toEqual(WRITTEN);
    await expect(readAllowTicket(keyring, await signed(text), NOW)).resolves.toEqual(NOT_OURS);
  });

  it("does not read one it signed that holds a name more than it writes", async () => {
    const text = JSON.stringify({ ...WRITTEN, for_person: "true" });
    await expect(readAllowTicket(keyring, await signed(text), NOW)).resolves.toEqual(NOT_OURS);
  });

  it("does not read one whose words are not all text, however right the rest is", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ ...WRITTEN, state: "sample?state" }));
    const at = bytes.indexOf("?".charCodeAt(0));
    await expect(readAllowTicket(keyring, await signedBytes(bytes), NOW)).resolves.toMatchObject({ ours: true });
    bytes[at] = 0xFF;
    await expect(readAllowTicket(keyring, await signedBytes(bytes), NOW)).resolves.toEqual(NOT_OURS);
  });

  it("does not read one longer than any request can be", async () => {
    const long = { ...WRITTEN, state: "s".repeat(6200) };
    expect((await signed(long)).split(".")[1].length).toBeGreaterThan(8192);
    await expect(readAllowTicket(keyring, await signed(long), NOW)).resolves.toEqual(NOT_OURS);
    // The longest values the check lets through still fit.
    const fits = { ...WRITTEN, state: "s".repeat(1024), redirect_uri: `https://sample.example/${"r".repeat(2000)}`, client_id: `https://sample.example/${"c".repeat(2000)}` };
    await expect(readAllowTicket(keyring, await signed(fits), NOW)).resolves.toMatchObject({ ours: true, ranOut: false });
  });
});

async function signedBytes(bytes: Uint8Array): Promise<string> {
  const body = spelled(bytes);
  return `1.${body}.${await appKeySignature(keyring, "allow-ticket", "1", body)}`;
}

describe("a signature with a key of the check", () => {
  it("is the same for the same words, and another for another key, number or text", async () => {
    const both = ring({ "1": sample(1), "2": sample(2) }, "1");
    const one = await appKeySignature(both, "allow-ticket", "1", "sample words");
    expect(one).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await expect(appKeySignature(keyring, "allow-ticket", "1", "sample words")).resolves.toBe(one);
    await expect(appKeySignature(both, "allow-ticket", "2", "sample words")).resolves.not.toBe(one);
    await expect(appKeySignature(both, "allow-ticket", "1", "sample words.")).resolves.not.toBe(one);
    // The number is part of what is signed, not only which key signs.
    const moved = ring({ "2": sample(1) }, "2");
    await expect(appKeySignature(moved, "allow-ticket", "2", "sample words")).resolves.not.toBe(one);
  });

  it("signs words that say what it is for, under which number, and then the text", async () => {
    // Worked out here from the key itself, so the words signed are these and no others:
    // a token's check is made with the same key, over words that begin another way.
    const raw = Uint8Array.from(atob(sample(1).replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
    const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const words = new TextEncoder().encode(["loonext-allow-ticket", "v1", "1", "sample words"].join("\0"));
    const expected = spelled(new Uint8Array(await crypto.subtle.sign("HMAC", key, words)));
    await expect(appKeySignature(keyring, "allow-ticket", "1", "sample words")).resolves.toBe(expected);
  });

  it("is made with no key that is not in the list, and with no list put together by hand", async () => {
    await expect(appKeySignature(keyring, "allow-ticket", "2", "sample words")).resolves.toBeNull();
    await expect(appKeySignature(keyring, "allow-ticket", "constructor", "sample words")).resolves.toBeNull();
    const byHand = { active: "1", keys: { "1": sample(1) } };
    await expect(appKeySignature(byHand, "allow-ticket", "1", "sample words")).rejects.toThrow("did not come from appTokenKeyring");
  });
});
