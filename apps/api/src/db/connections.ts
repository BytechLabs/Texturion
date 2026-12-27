import { AsyncLocalStorage } from "node:async_hooks";

import { Client } from "pg";

import type { RunStatement } from "./rest";

/**
 * Connections to Postgres through Hyperdrive, which keeps the real ones open.
 *
 * A Worker may not use one request's socket in another, so each request opens
 * its own to Hyperdrive, which is next door, and uses them again until it ends.
 * A request that asks for many things at once takes turns over a few of them: a
 * Worker holds six connections at a time, and its calls to other services need
 * some of those.
 */
const MOST_AT_ONCE = 4;

class Connections {
  private readonly idle: Client[] = [];
  private readonly waiting: ((client: Client | null) => void)[] = [];
  private open = 0;
  private over = false;
  private readonly most: number;

  constructor(most: number) {
    this.most = most;
  }

  /** An idle connection, a turn to open one (null), or a wait for either. */
  async take(): Promise<Client | null> {
    const client = this.idle.pop();
    if (client !== undefined) return client;
    if (this.open < this.most) {
      this.open += 1;
      return null;
    }
    return new Promise((resolve) => {
      this.waiting.push(resolve);
    });
  }

  /** Give back a connection that still works, or null for one that doesn't. */
  give(client: Client | null): void {
    const next = this.waiting.shift();
    if (next !== undefined) {
      next(client);
      return;
    }
    if (client !== null && !this.over) {
      this.idle.push(client);
      return;
    }
    this.open -= 1;
    if (client !== null) discard(client);
  }

  /** The answer is out. Work it left behind keeps a connection only while it uses it. */
  finish(): void {
    this.over = true;
    for (const client of this.idle.splice(0)) {
      this.open -= 1;
      discard(client);
    }
  }
}

/** Each way into the database has connections of its own: they sign in as different people. */
type Shared = Map<string, Connections>;

const scope = new AsyncLocalStorage<Shared>();

function sharedFor(connectionString: string, most: number): Connections | undefined {
  const shared = scope.getStore();
  if (shared === undefined) return undefined;
  let connections = shared.get(connectionString);
  if (connections === undefined) {
    connections = new Connections(most);
    shared.set(connectionString, connections);
  }
  return connections;
}

/** Lets everything `work` asks the database share a few connections. */
export async function shareConnections<T>(work: () => Promise<T>): Promise<T> {
  const shared: Shared = new Map();
  try {
    return await scope.run(shared, work);
  } finally {
    for (const connections of shared.values()) connections.finish();
  }
}

async function connect(connectionString: string): Promise<Client> {
  const client = new Client({ connectionString });
  // A connection that drops while idle is found out by the next statement.
  client.on("error", () => undefined);
  await client.connect();
  return client;
}

function discard(client: Client): void {
  client.end().catch(() => undefined);
}

/**
 * Settles with `work`, or rejects as soon as the signal aborts. `late` then gets
 * what `work` still comes up with, so nothing is left open.
 */
async function until<T>(
  signal: AbortSignal,
  work: Promise<T>,
  late: (value: T) => void = () => undefined,
): Promise<T> {
  let stop: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    stop = () => reject(signal.reason as Error);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
  try {
    return await Promise.race([aborted, work]);
  } catch (error) {
    if (signal.aborted) work.then(late).catch(() => undefined);
    throw error;
  } finally {
    if (stop !== undefined) signal.removeEventListener("abort", stop);
  }
}

/** A refused statement leaves its connection as good as new. Anything else may not. */
function wasRefused(error: unknown): boolean {
  const severity = (error as { severity?: unknown } | null)?.severity;
  return severity === "ERROR";
}

/**
 * Runs one statement. Work outside a request (crons, Durable Object alarms) has
 * nothing to share with, so it opens a connection and closes it again.
 */
export function runner(
  connectionString: string,
  signal: AbortSignal,
  most: number = MOST_AT_ONCE,
): RunStatement {
  return async (text, values) => {
    const shared = sharedFor(connectionString, most);
    let client =
      shared === undefined
        ? null
        : await until(signal, shared.take(), (late) => {
            shared.give(late);
          });
    let usable = false;
    try {
      client ??= await until(signal, connect(connectionString), discard);
      const { rows } = await until(signal, client.query<Record<string, string | null>>(text, values));
      usable = true;
      return rows[0];
    } catch (error) {
      usable = client !== null && wasRefused(error);
      throw error;
    } finally {
      const kept = usable && shared !== undefined ? client : null;
      if (client !== null && kept === null) discard(client);
      shared?.give(kept);
    }
  };
}
