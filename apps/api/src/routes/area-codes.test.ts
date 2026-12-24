import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { areaCodesRoutes } from "./area-codes";

const env = completeEnv();
const mounted = new Hono<AppEnv>();
mounted.route("/area-codes", areaCodesRoutes);
const app = buildTestApp(mounted);

let auth: TestAuth;

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function find(query: string, cf?: Record<string, string>) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder("member", "owner"));
  stubFetch(jwksRoute(auth), sb.route);
  const request = new Request(`https://api.test/v1/area-codes${query}`, {
    headers: { Authorization: `Bearer ${await auth.token()}` },
  });
  Object.defineProperty(request, "cf", { value: cf });
  return app.request(request, undefined, env);
}

describe("GET /v1/area-codes", () => {
  it("finds a city in the reader's language", async () => {
    const response = await find("?q=montreal&locale=fr-CA");
    expect(response.status).toBe(200);
    const { data } = await response.json<{ data: unknown[] }>();
    expect(data).toContainEqual({ code: "514", country: "CA", region: "Québec" });
  });

  it("answers with the caller's own area code before a search", async () => {
    const response = await find("", { country: "CA", regionCode: "NS", city: "Halifax" });
    await expect(response.json()).resolves.toEqual({
      data: [{ code: "902", country: "CA", region: "Nova Scotia" }],
    });
  });

  it("answers with nothing when it can't tell where the caller is", async () => {
    const response = await find("", { country: "FR", regionCode: "IDF", city: "Paris" });
    await expect(response.json()).resolves.toEqual({ data: [] });
  });

  it("keeps to the country a workspace already has", async () => {
    const response = await find("?country=US", { country: "CA", regionCode: "NS", city: "Halifax" });
    await expect(response.json()).resolves.toEqual({ data: [] });
  });

  it("refuses a country it doesn't sell numbers in", async () => {
    const response = await find("?q=london&country=GB");
    expect(response.status).toBe(422);
  });
});
