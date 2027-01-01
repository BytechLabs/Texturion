/**
 * The sweep of Lou's old proposals asks the database for exactly its own
 * function, says when it failed, and is on a trigger. A function that is
 * defined and called by nothing removes nothing.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { CRON_JOBS } from "../index";
import { rpcMatch, stubRoute } from "../test/messaging-support";
import { completeEnv, stubFetch } from "../test/support";
import { TRASH_KINDS } from "../trash/purge";
import { LOU_SWEEP_ASKS, sweepLouProposals } from "./lou-sweep";

const env = completeEnv();
const NAME = "api_lou_sweep_proposals";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the sweep of Lou's old proposals", () => {
  it("is asked with nothing, again while rows still went, and answers how many went in all", async () => {
    const said = vi.spyOn(console, "log").mockImplementation(() => {});
    const answers = [5000, 7, 0, 99];
    const rpc = stubRoute(rpcMatch(env, NAME), () => answers.shift());
    stubFetch(rpc.route);
    await expect(sweepLouProposals(env)).resolves.toBe(5007);
    expect(rpc.calls).toHaveLength(3);
    expect(rpc.calls.map((call) => call.body)).toEqual([{}, {}, {}]);
    expect(said.mock.calls).toEqual([["[lou] api_lou_sweep_proposals: 5007 rows removed"]]);
  });

  it("asks once and says nothing when nothing went", async () => {
    const said = vi.spyOn(console, "log").mockImplementation(() => {});
    const rpc = stubRoute(rpcMatch(env, NAME), () => 0);
    stubFetch(rpc.route);
    await expect(sweepLouProposals(env)).resolves.toBe(0);
    expect(rpc.calls).toHaveLength(1);
    expect(said).not.toHaveBeenCalled();
  });

  it("stops after twenty asks and leaves the rest for the next run", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const rpc = stubRoute(rpcMatch(env, NAME), () => 5000);
    stubFetch(rpc.route);
    await expect(sweepLouProposals(env)).resolves.toBe(LOU_SWEEP_ASKS * 5000);
    expect(rpc.calls).toHaveLength(20);
  });

  it("names itself when the database refuses", async () => {
    stubFetch(
      stubRoute(rpcMatch(env, NAME), () =>
        Response.json({ code: "42501", message: "permission denied", details: null, hint: null }, { status: 403 }),
      ).route,
    );
    await expect(sweepLouProposals(env)).rejects.toThrow("api_lou_sweep_proposals failed: permission denied");
  });

  it("fails when a later ask fails, and still says what the earlier ones removed", async () => {
    const said = vi.spyOn(console, "log").mockImplementation(() => {});
    const answers: unknown[] = [
      5000,
      Response.json({ code: "57014", message: "canceling statement due to statement timeout", details: null, hint: null }, { status: 500 }),
    ];
    stubFetch(stubRoute(rpcMatch(env, NAME), () => answers.shift()).route);
    await expect(sweepLouProposals(env)).rejects.toThrow("api_lou_sweep_proposals failed: canceling statement due to statement timeout");
    expect(said.mock.calls).toEqual([["[lou] api_lou_sweep_proposals: 5000 rows removed"]]);
  });

  it.each([[null], ["7"], [-1], [1.5], [[7]], [{ gone: 7 }]])("does not take %j for a count", async (answer) => {
    stubFetch(stubRoute(rpcMatch(env, NAME), () => answer).route);
    await expect(sweepLouProposals(env)).rejects.toThrow("api_lou_sweep_proposals answered something that is no count");
  });

  it("does not take a later answer that is no count", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const answers: unknown[] = [5000, "7"];
    stubFetch(stubRoute(rpcMatch(env, NAME), () => answers.shift()).route);
    await expect(sweepLouProposals(env)).rejects.toThrow("api_lou_sweep_proposals answered something that is no count");
  });

  it("runs once a day, with the other things that are kept for a set time, and on that trigger only", () => {
    expect(CRON_JOBS["30 15 * * *"]).toContainEqual({ key: "job:sweep-lou-proposals", run: sweepLouProposals });
    const keys = Object.values(CRON_JOBS).flatMap((jobs) => jobs.map((job) => job.key));
    expect(keys.filter((key) => key === "job:sweep-lou-proposals")).toHaveLength(1);
  });
});

describe("what is deleted for good takes Lou's earlier proposals with it", () => {
  it("for every kind of thing the Trash holds", () => {
    // The database does this by a trigger for each kind (supabase/tests/lou_proposals.test.sql, LQ-14 and
    // LQ-15). A new kind in the Trash needs its trigger before it is added here.
    expect([...TRASH_KINDS]).toEqual(["message", "conversation", "call", "voicemail", "contact", "file", "task"]);
  });
});
