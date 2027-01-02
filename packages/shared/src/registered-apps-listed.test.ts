/**
 * The real list registers nobody yet. This runs the lookups over a list that
 * holds the two sample apps.
 */
import { describe, expect, it, vi } from "vitest";

import {
  isReservedAppName,
  REGISTERED_APPS,
  registeredApp,
  registeredAppOfId,
  registeredAppProblems,
  registeredAppRedirects,
  registeredAppsOffered,
  registeredAppWebhookHost,
} from "./registered-apps";
import type { RegisteredApp } from "./registered-apps";
import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "./registered-apps-sample";

vi.mock("../data/registered-apps.json", async () => {
  const sample = await import("./registered-apps-sample");
  return { default: [structuredClone(sample.SAMPLE_PERSON_APP), structuredClone(sample.SAMPLE_BOT)] };
});

const CLIENT = SAMPLE_PERSON_APP.client_id;
const [REDIRECT] = SAMPLE_PERSON_APP.redirect_uris;

describe("a registered app", () => {
  it("is what this file is reading", () => {
    expect(REGISTERED_APPS).toHaveLength(2);
    expect(registeredAppProblems(REGISTERED_APPS)).toEqual([]);
  });

  it("is found by exactly its client id", () => {
    expect(registeredApp(CLIENT)?.id).toBe("sample_assistant");
    expect(registeredApp(SAMPLE_BOT.client_id)?.id).toBe("sample_connector");
  });

  it.each([
    CLIENT.toUpperCase(),
    `${CLIENT} `,
    ` ${CLIENT}`,
    `${CLIENT}/`,
    `${CLIENT}?`,
    `${CLIENT}#`,
    CLIENT.replace("https://", "http://"),
    CLIENT.replace("sample-assistant.com", "sample-assistant.com."),
    CLIENT.replace("sample-assistant.com", "sample-assistant.com.attacker.net"),
    CLIENT.replace("sample-assistant", "sample-assistаnt"),
    CLIENT.replace("/oauth/", "/oauth/../oauth/"),
    "https://sample-assistant.com/oauth/",
    "sample_assistant",
    "Sample Assistant",
    "LNXAPP_SAMPLE_CONNECTOR",
    "lnxapp_sample_connector2",
    "lnxapp_sample",
    "*",
    "",
  ])("is not found by %j", (id) => {
    expect(registeredApp(id)).toBeNull();
    expect(registeredAppRedirects(id, REDIRECT)).toBe(false);
  });

  it("is not found by something that is not text", () => {
    for (const id of [undefined, null, 5, {}, [CLIENT], { toString: () => CLIENT }]) {
      expect(registeredApp(id)).toBeNull();
    }
  });

  it("is found again by exactly our own id for it", () => {
    expect(registeredAppOfId("sample_assistant")?.client_id).toBe(CLIENT);
    expect(registeredAppOfId("sample_connector")?.client_id).toBe(SAMPLE_BOT.client_id);
  });

  it.each([
    "Sample_Assistant",
    "sample_assistant ",
    " sample_assistant",
    "sample_assistan",
    "sample_assistant2",
    "sample",
    "Sample Assistant",
    CLIENT,
    SAMPLE_BOT.client_id,
    "everything",
    "*",
    "",
    undefined,
    null,
    5,
    ["sample_assistant"],
    { toString: () => "sample_assistant" },
  ])("is not found again by %j", (id) => {
    expect(registeredAppOfId(id)).toBeNull();
  });

  it("is sent back only to exactly its own redirect address", () => {
    expect(registeredAppRedirects(CLIENT, REDIRECT)).toBe(true);
    const others = [
      `${REDIRECT}/`,
      `${REDIRECT}?next=https://attacker.net`,
      `${REDIRECT}#`,
      REDIRECT.toUpperCase(),
      REDIRECT.replace("https://", "http://"),
      REDIRECT.replace("sample-assistant.com", "sample-assistant.com.attacker.net"),
      REDIRECT.replace("sample-assistant.com", "attacker.net/sample-assistant.com"),
      REDIRECT.replace("/api/", "/api/../api/"),
      SAMPLE_BOT.redirect_uris[0],
      "http://localhost:3000/callback",
      "",
      undefined,
      null,
      [REDIRECT],
    ];
    for (const uri of others) expect(registeredAppRedirects(CLIENT, uri), String(uri)).toBe(false);
    expect(registeredAppRedirects(SAMPLE_BOT.client_id, REDIRECT)).toBe(false);
  });

  it("gets webhooks only at exactly its own host", () => {
    const [host] = SAMPLE_BOT.webhook_hosts;
    expect(registeredAppWebhookHost(SAMPLE_BOT.client_id, host)).toBe(true);
    for (const other of [
      `x.${host}`,
      `evil-${host}`,
      host.slice(host.indexOf(".") + 1),
      `${host}.`,
      `${host}.evil.example.com`,
      host.toUpperCase(),
      ` ${host}`,
      `https://${host}`,
      `${host}:443`,
      "",
      "*",
    ]) {
      expect(registeredAppWebhookHost(SAMPLE_BOT.client_id, other), other).toBe(false);
    }
    for (const other of [undefined, null, 0, [host], { host }]) expect(registeredAppWebhookHost(SAMPLE_BOT.client_id, other)).toBe(false);
    // An app for one person never subscribes, whatever host is asked.
    expect(registeredAppWebhookHost(SAMPLE_PERSON_APP.client_id, host)).toBe(false);
    expect(registeredAppWebhookHost("someone-else", host)).toBe(false);
  });

  it("is offered with where it is connected and nothing else of it", () => {
    expect(registeredAppsOffered()).toEqual([
      { id: "sample_assistant", name: "Sample Assistant", works_at: "mcp", connect_at: SAMPLE_PERSON_APP.connect_at },
      { id: "sample_connector", name: "Sample Connector", works_at: "public_api", connect_at: SAMPLE_BOT.connect_at },
    ]);
  });

  it("is offered in a list nobody can add to", () => {
    const offered = registeredAppsOffered();
    expect(() => (offered as unknown[]).push({ ...offered[0], connect_at: "https://attacker.net/" })).toThrow(TypeError);
    expect(() => {
      (offered[0] as { connect_at: string }).connect_at = "https://attacker.net/";
    }).toThrow(TypeError);
    expect(registeredAppsOffered()[0]?.connect_at).toBe(SAMPLE_PERSON_APP.connect_at);
  });

  it("has its name reserved", () => {
    expect(isReservedAppName("Sample Assistant")).toBe(true);
    expect(isReservedAppName("sample-assistant")).toBe(true);
    expect(isReservedAppName("SampIe Connector")).toBe(true);
  });

  it("cannot be changed while the program runs, nor can what the lookup hands back change the list", () => {
    const listed = REGISTERED_APPS[0] as RegisteredApp;
    expect(() => {
      listed.largest_scopes.push("messages:send");
    }).toThrow(TypeError);
    expect(() => {
      listed.redirect_uris[0] = "https://attacker.net/callback";
    }).toThrow(TypeError);
    expect(() => {
      listed.subscribes_webhooks = true;
    }).toThrow(TypeError);
    expect(() => {
      listed.maker_hosts.push("attacker.net");
    }).toThrow(TypeError);
    expect(() => {
      listed.webhook_hosts.push("hooks.attacker.net");
    }).toThrow(TypeError);
    const found = registeredApp(CLIENT)!;
    found.redirect_uris.push("https://attacker.net/callback");
    expect(registeredAppRedirects(CLIENT, "https://attacker.net/callback")).toBe(false);
  });
});
