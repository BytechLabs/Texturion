import { AsyncLocalStorage } from "node:async_hooks";

import { runner } from "../db/connections";
import type { Env } from "../env";
import { deadline } from "../http/deadline";
import { errorLogText } from "../observability/capture";
import type { LiveRooms } from "./connect";
import type { LiveUpdate } from "./room";

/**
 * Hands the notices a change left behind to the rooms they are for.
 *
 * A trigger writes its notice in the same transaction as the change, so there
 * is one for every change that was saved and none for one that wasn't. After
 * each write the server takes what waits (20261231220000) and passes it on. A
 * job every minute takes whatever a server left behind.
 */
const BATCH = 500;
const TIMEOUT_MS = 10_000;
const COMPANY = /^company:([\da-f-]{36})/iu;

/** Where notices wait, and where they go. */
interface Way {
  connectionString: string;
  rooms: LiveRooms;
}

/** Null where live updates still go through SUPABASE_URL. */
function wayOf(env: Env): Way | null {
  if (env.DB === undefined || env.LIVE_ROOMS === undefined) return null;
  return { connectionString: env.DB.connectionString, rooms: env.LIVE_ROOMS };
}

class Work {
  private isBusy = false;
  private hasMore = false;
  private readonly way: Way;

  constructor(way: Way) {
    this.way = way;
  }

  /** Writes close together are handed over together. */
  async run(): Promise<void> {
    this.hasMore = true;
    if (this.isBusy) return;
    this.isBusy = true;
    try {
      while (this.hasMore) {
        this.hasMore = false;
        // oxlint-disable-next-line no-await-in-loop -- one batch after another
        if ((await handOver(this.way)) === BATCH) this.hasMore = true;
      }
    } catch (error) {
      // The change itself is saved. The job tries again within a minute.
      console.error("live updates wait for the next try:", errorLogText(error));
    } finally {
      this.isBusy = false;
    }
  }
}

interface Scope {
  waitUntil: (promise: Promise<unknown>) => void;
  work?: Work;
}

const scope = new AsyncLocalStorage<Scope>();

/** Lets `work` answer without waiting for its live updates to go out. */
export function withLiveUpdates<T>(waitUntil: Scope["waitUntil"], work: () => T): T {
  return scope.run({ waitUntil }, work);
}

/** Something was saved. Outside a request there is nobody to keep waiting, so it waits. */
export async function announceSaved(env: Env): Promise<void> {
  const way = wayOf(env);
  if (way === null) return;
  const current = scope.getStore();
  if (current === undefined) {
    await new Work(way).run();
    return;
  }
  current.work ??= new Work(way);
  current.waitUntil(current.work.run());
}

/** The job: whatever still waits. */
export async function sweepLiveUpdates(env: Env): Promise<void> {
  const way = wayOf(env);
  if (way === null) return;
  // oxlint-disable-next-line no-await-in-loop -- one batch after another
  while ((await handOver(way)) === BATCH);
}

async function ask(way: Way, text: string, values: string[]): Promise<string> {
  const limit = deadline(TIMEOUT_MS);
  try {
    const row = await runner(way.connectionString, limit.signal)(text, values);
    return row?.body ?? "";
  } finally {
    limit.clear();
  }
}

/** Takes one batch and passes it on. Answers how many there were. */
async function handOver(way: Way): Promise<number> {
  const updates = JSON.parse(
    await ask(way, "select public.take_live_updates($1::int)::text as body", [String(BATCH)]),
  ) as LiveUpdate[];

  const byCompany = new Map<string, LiveUpdate[]>();
  for (const update of updates) {
    const companyId = COMPANY.exec(update.topic)?.[1].toLowerCase();
    if (companyId === undefined) continue;
    const list = byCompany.get(companyId) ?? [];
    list.push(update);
    byCompany.set(companyId, list);
  }
  const failed: LiveUpdate[] = [];
  await Promise.all(
    [...byCompany].map(async ([companyId, list]) => {
      try {
        await way.rooms.get(way.rooms.idFromName(companyId)).publish(list);
      } catch (error) {
        console.error(`live room ${companyId} not reached:`, errorLogText(error));
        failed.push(...list);
      }
    }),
  );
  if (failed.length > 0) {
    await ask(way, "select public.return_live_updates($1::jsonb)::text as body", [
      JSON.stringify(failed),
    ]);
  }
  return updates.length;
}
