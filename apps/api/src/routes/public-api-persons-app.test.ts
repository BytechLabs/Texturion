/**
 * An app that acts for a person, at the public API (D275, D314).
 *
 * Our list lets no such app work here, so the door refuses it and none of
 * this is reached today. These tests are for the day that changes by mistake:
 * the door is made to answer with a person's app, and every route of the
 * public API must still refuse it.
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PUBLIC_API_BASE } from "@loonext/shared";

import type { AppDoorAnswer } from "../connected-apps/door";
import { appTokenKeyring, mintAppToken } from "../connected-apps/token";
import type { AppEnv } from "../context";
import { makeHarness } from "../test/billing-support";
import { completeEnv, stubFetch } from "../test/support";
import { publicApiRoutes } from "./public-api";

const answered = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock("../connected-apps/door", () => ({ appAtTheDoor: () => Promise.resolve(answered.answer) }));

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));
const settings = { APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(1) }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" };
const env = { ...completeEnv(), ...settings };

const CONVERSATION = "dddddddd-1111-4222-8333-444444444444";
const personsApp: AppDoorAnswer = {
  answer: "holder",
  holder: {
    connectionId: "c0000000-0000-4000-8000-00000000000c",
    companyId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    registeredApp: "sample_assistant",
    companyAppId: null,
    person: {
      userId: "11111111-0000-4000-8000-000000000011",
      role: "owner",
      memberId: "22222222-0000-4000-8000-000000000022",
    },
    scopes: [
      "conversations:read",
      "messages:read",
      "messages:send",
      "contacts:read",
      "contacts:write",
      "tasks:read",
      "tasks:write",
      "webhooks:manage",
    ],
    numbers: "all",
  },
};

const served = publicApiRoutes.routes
  .filter((route) => route.path !== `${PUBLIC_API_BASE}/*`)
  .map((route) => [route.method, route.path] as const)
  .filter(([method, path], index, all) => all.findIndex(([m, p]) => m === method && p === path) === index);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("every route of the public API, asked by an app that acts for a person", () => {
  it("is in this walk, `/me` too", () => {
    expect(served.length).toBeGreaterThanOrEqual(10);
    expect(served).toContainEqual(["GET", `${PUBLIC_API_BASE}/me`]);
  });

  it.each(served)("%s %s refuses it, though it is an owner's and holds every permission", async (method, path) => {
    answered.answer = personsApp;
    // Nothing is stubbed: a route that read anything would fail here loudly.
    const harness = makeHarness([]);
    stubFetch(harness.route);
    const { token } = await mintAppToken(appTokenKeyring(settings)!, "access");
    const response = await new Hono<AppEnv>().route("/", publicApiRoutes).request(
      `http://localhost${path.replace(":id", CONVERSATION)}`,
      {
        method,
        headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: method === "GET" || method === "DELETE" ? undefined : "{}",
      },
      env,
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "forbidden", message: "A connected app cannot use this part of the API." },
    });
    expect(harness.calls).toEqual([]);
  });
});
