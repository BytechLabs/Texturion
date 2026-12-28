/**
 * The two clean-ups for connected apps: each asks the database for exactly its
 * own function, says which one failed, and is on a trigger. A function that is
 * defined and called by nothing removes nothing.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { CRON_JOBS } from "../index";
import { rpcMatch, stubRoute } from "../test/messaging-support";
import { completeEnv, stubFetch } from "../test/support";
import { APP_SWEEP_ASKS, sweepAppCounts, sweepAppTokens } from "./sweeps";

const env = completeEnv();

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each([
  ["app_tokens_sweep", sweepAppTokens],
  ["app_counts_sweep", sweepAppCounts],
] as const)("%s", (name, run) => {
  it("is asked with nothing, again while rows still went, and answers how many went in all", async () => {
    const said = vi.spyOn(console, "log").mockImplementation(() => {});
    const answers = [5000, 7, 0, 99];
    const rpc = stubRoute(rpcMatch(env, name), () => answers.shift());
    stubFetch(rpc.route);
    await expect(run(env)).resolves.toBe(5007);
    expect(rpc.calls).toHaveLength(3);
    expect(rpc.calls.map((call) => call.body)).toEqual([{}, {}, {}]);
    expect(said.mock.calls).toEqual([[`[connected apps] ${name}: 5007 rows removed`]]);
  });

  it("asks once and says nothing when nothing went", async () => {
    const said = vi.spyOn(console, "log").mockImplementation(() => {});
    const rpc = stubRoute(rpcMatch(env, name), () => 0);
    stubFetch(rpc.route);
    await expect(run(env)).resolves.toBe(0);
    expect(rpc.calls).toHaveLength(1);
    expect(said).not.toHaveBeenCalled();
  });

  it("stops after twenty asks and leaves the rest for the next run", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const rpc = stubRoute(rpcMatch(env, name), () => 5000);
    stubFetch(rpc.route);
    await expect(run(env)).resolves.toBe(APP_SWEEP_ASKS * 5000);
    expect(rpc.calls).toHaveLength(20);
  });

  it("names itself when the database refuses", async () => {
    stubFetch(
      stubRoute(rpcMatch(env, name), () =>
        Response.json({ code: "42501", message: "permission denied", details: null, hint: null }, { status: 403 }),
      ).route,
    );
    await expect(run(env)).rejects.toThrow(`${name} failed: permission denied`);
  });

  it("fails when a later ask fails, and still says what the earlier ones removed", async () => {
    const said = vi.spyOn(console, "log").mockImplementation(() => {});
    const answers: unknown[] = [
      5000,
      Response.json({ code: "57014", message: "canceling statement due to statement timeout", details: null, hint: null }, { status: 500 }),
    ];
    stubFetch(stubRoute(rpcMatch(env, name), () => answers.shift()).route);
    await expect(run(env)).rejects.toThrow(`${name} failed: canceling statement due to statement timeout`);
    expect(said.mock.calls).toEqual([[`[connected apps] ${name}: 5000 rows removed`]]);
  });

  it("does not take a later answer that is no count", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const answers: unknown[] = [5000, "7"];
    stubFetch(stubRoute(rpcMatch(env, name), () => answers.shift()).route);
    await expect(run(env)).rejects.toThrow(`${name} answered something that is no count`);
  });

  it.each([[null], ["7"], [-1], [1.5], [[7]], [{ gone: 7 }]])("does not take %j for a count", async (answer) => {
    stubFetch(stubRoute(rpcMatch(env, name), () => answer).route);
    await expect(run(env)).rejects.toThrow(`${name} answered something that is no count`);
  });
});

describe("each clean-up is on a trigger", () => {
  it("tokens every hour, because a token lasts an hour", () => {
    expect(CRON_JOBS["25 * * * *"]).toContainEqual({ key: "job:sweep-app-tokens", run: sweepAppTokens });
  });

  it("counts once a day, with the other things that are kept for a set time", () => {
    expect(CRON_JOBS["30 15 * * *"]).toContainEqual({ key: "job:sweep-app-counts", run: sweepAppCounts });
  });

  it("and each on one trigger only", () => {
    const keys = Object.values(CRON_JOBS).flatMap((jobs) => jobs.map((job) => job.key));
    expect(keys.filter((key) => key === "job:sweep-app-tokens")).toHaveLength(1);
    expect(keys.filter((key) => key === "job:sweep-app-counts")).toHaveLength(1);
  });
});
