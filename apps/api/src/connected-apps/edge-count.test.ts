/**
 * The counters for connected apps where the request arrives: which limit uses
 * which, held to the list of limits and to what is deployed.
 */
import { readFileSync } from "node:fs";

import { APP_LIMITS, EDGE_STEPS_PER_MINUTE } from "@loonext/shared";
import { describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { completeEnv } from "../test/support";
import { APP_COUNTER_OF_STEP, APP_EDGE_WINDOW_SECONDS, appEdgeTake } from "./edge-count";

const CONNECTION = "c0000000-0000-4000-8000-00000000000c";

const counter = (success: boolean) => ({ limit: vi.fn(async () => ({ success })) });

/** An environment with a counter for every step, each saying yes. */
function counted() {
  const counters = Object.fromEntries(Object.values(APP_COUNTER_OF_STEP).map((name) => [name, counter(true)]));
  return { env: { ...completeEnv(), ...counters }, counters };
}

const production = (): Env => ({
  ...completeEnv(),
  DEPLOY_ENV: "production",
  POSTHOG_API_KEY: "phc_production_test_key",
});

const byTheMinute = APP_LIMITS.filter((limit) => limit.counted_in === "edge" && limit.per === "minute");

describe("a limit counted where the request arrives", () => {
  it("is in the list, so this file tries something", () => {
    expect(byTheMinute.length).toBeGreaterThan(5);
  });

  it.each(byTheMinute.map((limit) => [limit.id, limit.starts_at] as const))(
    "%s is counted by the counter with its own number, %i a minute",
    async (id, startsAt) => {
      const { env, counters } = counted();
      await expect(appEdgeTake(env, id, CONNECTION)).resolves.toEqual({ allowed: true });
      for (const [step, name] of Object.entries(APP_COUNTER_OF_STEP)) {
        expect(counters[name].limit, name).toHaveBeenCalledTimes(Number(step) === startsAt ? 1 : 0);
      }
    },
  );

  it("is counted under its own name and for whom, so two limits of one step never share a count", async () => {
    const { env, counters } = counted();
    await appEdgeTake(env, "connection_requests", CONNECTION);
    await appEdgeTake(env, "ai_lookups", CONNECTION);
    expect(counters.APP_COUNT_60_PER_MINUTE.limit.mock.calls).toEqual([
      [{ key: `connection_requests:${CONNECTION}` }],
      [{ key: `ai_lookups:${CONNECTION}` }],
    ]);
  });

  it("refuses with the whole minute to wait when the counter says no", async () => {
    const env = { ...completeEnv(), APP_COUNT_60_PER_MINUTE: counter(false) } as Env;
    await expect(appEdgeTake(env, "connection_requests", CONNECTION)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: APP_EDGE_WINDOW_SECONDS,
    });
  });

  it.each([
    ["a row that raises it to a step uses that step's counter", 300, "APP_COUNT_300_PER_MINUTE"],
    ["a row above its highest number gets the highest", 600, "APP_COUNT_300_PER_MINUTE"],
    ["a row that lowers it uses the lower counter", 10, "APP_COUNT_10_PER_MINUTE"],
    ["a row that is not a step is not believed", 61, "APP_COUNT_60_PER_MINUTE"],
    ["a row that is not a number is not believed", "300", "APP_COUNT_60_PER_MINUTE"],
  ] as const)("%s", async (_name, row, name) => {
    const { env, counters } = counted();
    await appEdgeTake(env, "connection_requests", CONNECTION, row);
    for (const other of Object.values(APP_COUNTER_OF_STEP)) {
      expect(counters[other].limit, other).toHaveBeenCalledTimes(other === name ? 1 : 0);
    }
  });

  it("a row of zero means none: it refuses without a count, as in the database", async () => {
    const { env, counters } = counted();
    await expect(appEdgeTake(env, "connection_requests", CONNECTION, 0)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: APP_EDGE_WINDOW_SECONDS,
    });
    for (const name of Object.values(APP_COUNTER_OF_STEP)) expect(counters[name].limit, name).not.toHaveBeenCalled();
  });

  it.each([["no word", {}], ["a word that is not yes", { success: "no" }], ["nothing", null], ["a one", { success: 1 }]])(
    "takes only a plain yes from a counter: %s",
    async (_name, answer) => {
      const env = { ...completeEnv(), APP_COUNT_60_PER_MINUTE: { limit: async () => answer } } as unknown as Env;
      await expect(appEdgeTake(env, "connection_requests", CONNECTION)).resolves.toMatchObject({ allowed: false });
    },
  );

  it("with a fixed number is not moved by a row", async () => {
    const { env, counters } = counted();
    await appEdgeTake(env, "token_requests_before_lookup", "a".repeat(64), 600);
    expect(counters.APP_COUNT_300_PER_MINUTE.limit).toHaveBeenCalledOnce();
    expect(counters.APP_COUNT_600_PER_MINUTE.limit).not.toHaveBeenCalled();
  });

  it.each([
    ["a limit counted in the database", "app_texts", /not counted where the request arrives/],
    ["a limit counted here over ten seconds", "app_text_burst", /not counted where the request arrives/],
    ["a limit by the minute that is not counted here", "company_events", /not counted where the request arrives/],
    ["something that is not a limit", "requests", /no such limit/],
  ])("throws for %s", async (_name, id, message) => {
    await expect(appEdgeTake(counted().env, id, CONNECTION)).rejects.toThrow(message);
  });

  it.each([["nobody", ""], ["somebody with a space", "a b"], ["a name with a colon", "x:y"], ["a very long name", "a".repeat(101)]])(
    "throws when it is counted for %s",
    async (_name, whose) => {
      await expect(appEdgeTake(counted().env, "connection_requests", whose)).rejects.toThrow(/names nobody/);
    },
  );

  it("lets a laptop run without counters, and nothing that is deployed", async () => {
    await expect(appEdgeTake(completeEnv(), "connection_requests", CONNECTION)).resolves.toEqual({ allowed: true });
    await expect(appEdgeTake({ ...completeEnv(), DEPLOY_ENV: "local" }, "connection_requests", CONNECTION)).resolves.toEqual({
      allowed: true,
    });
    for (const deployed of [production(), { ...completeEnv(), DEPLOY_ENV: "rig" as const }]) {
      await expect(appEdgeTake(deployed, "connection_requests", CONNECTION)).rejects.toThrow(
        /APP_COUNT_60_PER_MINUTE is not bound/,
      );
    }
  });
});

describe("the counters", () => {
  const wrangler = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");

  it("are one for each step, and no more", () => {
    expect(Object.keys(APP_COUNTER_OF_STEP).map(Number)).toEqual([...EDGE_STEPS_PER_MINUTE]);
    expect(new Set(Object.values(APP_COUNTER_OF_STEP)).size).toBe(EDGE_STEPS_PER_MINUTE.length);
  });

  it.each(Object.entries(APP_COUNTER_OF_STEP))("for %s a minute is deployed with that number and that minute", (step, name) => {
    const binding = new RegExp(
      String.raw`"name":\s*"${name}",\s*"type":\s*"ratelimit",\s*"namespace_id":\s*"(\d+)",\s*"simple":\s*\{\s*"limit":\s*(\d+),\s*"period":\s*(\d+)`,
    ).exec(wrangler);
    expect(binding?.slice(2).map(Number)).toEqual([Number(step), APP_EDGE_WINDOW_SECONDS]);
  });

  it("each count in a place of their own", () => {
    const ids = [...wrangler.matchAll(/"namespace_id":\s*"(\d+)"/g)].map(([, id]) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
