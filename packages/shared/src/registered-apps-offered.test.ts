/**
 * An app we register is offered on the Connections page only when its entry
 * says where it is connected. This runs the lookup over a list where one does
 * and one does not.
 */
import { describe, expect, it, vi } from "vitest";

import { REGISTERED_APPS, registeredApp, registeredAppProblems, registeredAppsOffered } from "./registered-apps";
import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "./registered-apps-sample";

vi.mock("../data/registered-apps.json", async () => {
  const sample = await import("./registered-apps-sample");
  return { default: [{ ...structuredClone(sample.SAMPLE_PERSON_APP), connect_at: null }, structuredClone(sample.SAMPLE_BOT)] };
});

describe("a list where one app says where it is connected and one does not", () => {
  it("is what this file is reading, and is sound", () => {
    expect(REGISTERED_APPS).toHaveLength(2);
    expect(registeredAppProblems(REGISTERED_APPS)).toEqual([]);
  });

  it("offers only the one that says where", () => {
    expect(registeredAppsOffered().map(({ id }) => id)).toEqual(["sample_connector"]);
  });

  it("still registers the one that is not offered", () => {
    expect(registeredApp(SAMPLE_PERSON_APP.client_id)?.connect_at).toBeNull();
    expect(registeredApp(SAMPLE_BOT.client_id)?.connect_at).toBe(SAMPLE_BOT.connect_at);
  });
});
