/**
 * The list of registered apps is checked in the build. This is the second
 * line: a list that is broken anywhere registers nobody.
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
import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "./registered-apps-sample";

vi.mock("../data/registered-apps.json", async () => {
  const sample = await import("./registered-apps-sample");
  return {
    default: [
      structuredClone(sample.SAMPLE_PERSON_APP),
      structuredClone(sample.SAMPLE_BOT),
      {
        ...structuredClone(sample.SAMPLE_PERSON_APP),
        id: "greedy_assistant",
        name: "Greedy",
        client_id: "https://greedy-assistant.com/oauth/client.json",
        largest_scopes: ["tasks:read", "messages:send"],
      },
      null,
    ],
  };
});

describe("a broken list of registered apps", () => {
  it("is what this file is reading", () => {
    expect(REGISTERED_APPS).toHaveLength(4);
    expect(registeredAppProblems(REGISTERED_APPS).length).toBeGreaterThan(1);
  });

  it("registers nobody, the sound entries included", () => {
    for (const id of [SAMPLE_PERSON_APP.client_id, SAMPLE_BOT.client_id, "https://greedy-assistant.com/oauth/client.json"]) {
      expect(registeredApp(id), id).toBeNull();
      expect(registeredAppRedirects(id, SAMPLE_PERSON_APP.redirect_uris[0]), id).toBe(false);
      expect(registeredAppWebhookHost(id, SAMPLE_BOT.webhook_hosts[0]), id).toBe(false);
    }
  });

  it("finds nobody again by our id either", () => {
    for (const id of [SAMPLE_PERSON_APP.id, SAMPLE_BOT.id, "greedy_assistant"]) {
      expect(registeredAppOfId(id), id).toBeNull();
    }
  });

  it("offers nobody, the sound entries included", () => {
    expect(registeredAppsOffered()).toEqual([]);
  });

  it("still reserves the names it can read", () => {
    expect(isReservedAppName("Sample Assistant")).toBe(true);
    expect(isReservedAppName("Greedy")).toBe(true);
    expect(isReservedAppName("Loonext")).toBe(true);
  });
});
