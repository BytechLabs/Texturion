/**
 * The name an app goes by where a member's name would stand (D275).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT } from "../../../../packages/shared/src/registered-apps-sample";
import { getDb } from "../db";
import { endpoint, makeHarness } from "../test/billing-support";
import { completeEnv, stubFetch } from "../test/support";
import { appNamesOfConnections } from "./names";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  return { default: [structuredClone(sample.SAMPLE_PERSON_APP), structuredClone(sample.SAMPLE_BOT)] };
});

const env = completeEnv();
const COMPANY = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const OWN = "c0000000-0000-4000-8000-00000000000a";
const LISTED = "c0000000-0000-4000-8000-00000000000b";
const UNLISTED = "c0000000-0000-4000-8000-00000000000d";
const NAMELESS = "c0000000-0000-4000-8000-00000000000e";
const OWN_APP = "0a000000-0000-4000-8000-0000000000a0";
const GONE_APP = "0a000000-0000-4000-8000-0000000000a1";
const CONNECTIONS = /\/rest\/v1\/app_connections/;
const APPS = /\/rest\/v1\/company_apps/;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe(appNamesOfConnections, () => {
  it("is a workspace's own app's name, and our list's name for an app of our list", async () => {
    const harness = makeHarness([
      endpoint("GET", CONNECTIONS, () => [
        { id: OWN, registered_app: null, company_app_id: OWN_APP },
        { id: LISTED, registered_app: SAMPLE_BOT.id, company_app_id: null },
        { id: UNLISTED, registered_app: "gone-from-the-list", company_app_id: null },
        { id: NAMELESS, registered_app: null, company_app_id: GONE_APP },
      ]),
      endpoint("GET", APPS, () => [{ id: OWN_APP, name: "Dispatch" }]),
    ]);
    stubFetch(harness.route);

    const names = await appNamesOfConnections(getDb(env), COMPANY, [OWN, LISTED, null, UNLISTED, OWN, undefined, NAMELESS]);
    // An app without a name is left out, so the screen says "an app" in its own words.
    expect([...names]).toEqual([
      [OWN, "Dispatch"],
      [LISTED, SAMPLE_BOT.name],
    ]);

    const [connections] = harness.callsTo("GET", CONNECTIONS);
    expect(connections.url.searchParams.get("company_id")).toBe(`eq.${COMPANY}`);
    expect(connections.url.searchParams.get("id")).toBe(`in.(${OWN},${LISTED},${UNLISTED},${NAMELESS})`);
    const [apps] = harness.callsTo("GET", APPS);
    expect(apps.url.searchParams.get("company_id")).toBe(`eq.${COMPANY}`);
    expect(apps.url.searchParams.get("id")).toBe(`in.(${OWN_APP},${GONE_APP})`);
  });

  it("asks nothing when no connection is named", async () => {
    const harness = makeHarness([]);
    stubFetch(harness.route);
    await expect(appNamesOfConnections(getDb(env), COMPANY, [null, undefined])).resolves.toEqual(new Map());
    expect(harness.calls).toEqual([]);
  });

  it("asks for no own app when every connection is of our list", async () => {
    const harness = makeHarness([
      endpoint("GET", CONNECTIONS, () => [{ id: LISTED, registered_app: SAMPLE_BOT.id, company_app_id: null }]),
    ]);
    stubFetch(harness.route);
    const names = await appNamesOfConnections(getDb(env), COMPANY, [LISTED]);
    expect(names.get(LISTED)).toBe(SAMPLE_BOT.name);
    expect(harness.callsTo("GET", APPS)).toEqual([]);
  });
});
