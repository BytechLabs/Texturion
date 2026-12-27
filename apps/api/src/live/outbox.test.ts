import { beforeEach, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { announceSaved, sweepLiveUpdates, withLiveUpdates } from "./outbox";
import type { LiveUpdate } from "./room";

const { waiting } = vi.hoisted(() => ({
  waiting: { updates: [] as unknown[], delivered: [] as string[], taken: 0 },
}));

vi.mock("../db/connections", () => ({
  runner: () => async (text: string, values: string[]) => {
    if (text.includes("take_live_updates")) {
      waiting.taken += 1;
      return { body: JSON.stringify(waiting.updates.splice(0, Number(values[0]))) };
    }
    waiting.delivered.push(...(JSON.parse(values[0]) as string[]));
    return { body: "" };
  },
}));

const ONE = "11111111-1111-4111-8111-111111111111";
const TWO = "22222222-2222-4222-8222-222222222222";
const update = (companyId: string, event: string): LiveUpdate => ({
  topic: `company:${companyId}`,
  event,
  payload: {},
});
const waits = (companyId: string, event: string) => ({ id: event, ...update(companyId, event) });

const publish = vi.fn<(companyId: string, updates: LiveUpdate[]) => Promise<void>>();
const rooms = {
  idFromName: (name: string) => name,
  get: (name: string) => ({ publish: (updates: LiveUpdate[]) => publish(name, updates) }),
};
const env = { DB: { connectionString: "postgres://db" }, LIVE_ROOMS: rooms } as unknown as Env;

beforeEach(() => {
  Object.assign(waiting, { updates: [], delivered: [], taken: 0 });
  publish.mockReset().mockResolvedValue();
});

it("gives each workspace its own updates and nobody else's", async () => {
  waiting.updates = [waits(ONE, "a"), waits(TWO, "b"), waits(ONE, "c")];
  await announceSaved(env);
  expect(publish.mock.calls).toEqual([
    [ONE, [update(ONE, "a"), update(ONE, "c")]],
    [TWO, [update(TWO, "b")]],
  ]);
  expect(waiting.delivered.toSorted()).toEqual(["a", "b", "c"]);
});

it("says only what arrived, so the rest is tried again", async () => {
  vi.spyOn(console, "error").mockReturnValue();
  publish.mockImplementation(async (companyId) => {
    if (companyId === ONE) throw new Error("away");
  });
  waiting.updates = [waits(ONE, "a"), waits(TWO, "b")];
  await sweepLiveUpdates(env);
  expect(waiting.delivered).toEqual(["b"]);
});

it("lets a request answer first, and hands over what was saved close together once", async () => {
  const later: Promise<unknown>[] = [];
  await withLiveUpdates(
    (promise) => later.push(promise),
    async () => {
      waiting.updates = [waits(ONE, "a"), waits(ONE, "b")];
      await Promise.all([announceSaved(env), announceSaved(env), announceSaved(env)]);
    },
  );
  await Promise.all(later);
  expect(publish).toHaveBeenCalledOnce();
  expect(waiting.taken).toBeLessThanOrEqual(2);
});

it("takes everything that waits, a batch at a time", async () => {
  waiting.updates = Array.from({ length: 501 }, () => waits(ONE, "a"));
  await sweepLiveUpdates(env);
  expect(publish.mock.calls.map(([, updates]) => updates.length)).toEqual([500, 1]);
});

it("does nothing where live updates still come from elsewhere", async () => {
  await announceSaved({ DB: env.DB } as Env);
  await sweepLiveUpdates({ LIVE_ROOMS: env.LIVE_ROOMS } as Env);
  expect(waiting.taken).toBe(0);
});
