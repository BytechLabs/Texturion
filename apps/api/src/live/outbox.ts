import { AsyncLocalStorage } from "node:async_hooks";

import type { Env } from "../env";
import { errorLogText } from "../observability/capture";
import { askDirectly } from "./ask";
import { wayOf } from "./connect";
import type { Way } from "./connect";
import type { LiveUpdate } from "./room";

/**
 * Hands the notices a change left behind to the rooms they are for.
 *
 * A trigger writes its notice in the same transaction as the change, so there
 * is one for every change that was saved and none for one that wasn't. After
 * each write the server takes what waits (20261231220000), passes it on, and says
 * what arrived. A job every minute takes the rest, also what a server took and
 * never said arrived, so an update can come twice but doesn't go missing.
 */
const BATCH = 500;
const COMPANY = /^company:([\da-f-]{36})/iu;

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
        if (await handOver(this.way)) this.hasMore = true;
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
  while (await handOver(way));
}

interface Taken extends LiveUpdate {
  id: string;
}

/** Takes one batch and passes it on. True when more may wait. */
async function handOver({ connectionString, rooms }: Way): Promise<boolean> {
  const updates = JSON.parse(
    await askDirectly(connectionString, "select public.take_live_updates($1::int)::text as body", [
      String(BATCH),
    ]),
  ) as Taken[];
  if (updates.length === 0) return false;

  const arrived: string[] = [];
  const byCompany = new Map<string, Taken[]>();
  for (const update of updates) {
    const companyId = COMPANY.exec(update.topic)?.[1].toLowerCase();
    if (companyId === undefined) {
      arrived.push(update.id);
      continue;
    }
    const list = byCompany.get(companyId) ?? [];
    list.push(update);
    byCompany.set(companyId, list);
  }
  await Promise.all(
    [...byCompany].map(async ([companyId, list]) => {
      try {
        await rooms
          .get(rooms.idFromName(companyId))
          .publish(list.map(({ topic, event, payload }) => ({ topic, event, payload })));
        arrived.push(...list.map(({ id }) => id));
      } catch (error) {
        console.error(`live room ${companyId} not reached:`, errorLogText(error));
      }
    }),
  );
  if (arrived.length > 0) {
    await askDirectly(
      connectionString,
      `select public.live_updates_delivered(
         array(select jsonb_array_elements_text($1::jsonb)::uuid)
       )::text as body`,
      [JSON.stringify(arrived)],
    );
  }
  return updates.length === BATCH;
}
