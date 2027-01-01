/**
 * The steps of bringing one company back (D334, docs/RESTORE.md), one at a time.
 *
 * Amazon's state machine (docs/deploy/amazon-restore.yaml) opens a copy of the database,
 * calls these in order, and deletes the copy. What is done to the records is decided in the
 * database, by the functions of the schema `restore`. This only carries rows from one
 * database to the other, and never logs or returns what is in them.
 */

/** What this needs of a connection. `pg`'s Client has it. */
export interface Database {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  escapeLiteral(value: string): string;
  end(): Promise<void>;
}

export interface Databases {
  /** The real one, as restore_job, which may run the functions of `restore` and nothing else. */
  live(): Promise<Database>;
  /** A copy, as its owner. */
  copy(host: string): Promise<Database>;
  /** How long this run may still take. */
  msLeft: () => number;
}

export type Step =
  | { step: "next"; run: string; by: string }
  | { step: "compare" | "write" | "take_back"; run: string }
  | { step: "opened"; run: string; at: string }
  | { step: "catch_up"; run: string; host: string }
  | { step: "read"; run: string; host: string; table?: string | null; after?: string | null }
  | { step: "ended"; run: string; problem?: string | null }
  | { step: "tidy" };

/** Stops in time to say how far it came, so that the next call goes on from there. */
const ENOUGH_LEFT_MS = 150_000;
const ROWS_READ = 5000;
const ROWS_TAKEN = 1000;

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

/** Worth another try in a moment. The state machine knows it by its name. */
export class TryAgainError extends Error {
  override name = "TryAgainError";
}

/** A release came in between. The copy needs its migrations too, and the steps go back for them. */
export class OtherMigrationsError extends Error {
  override name = "OtherMigrationsError";
}

/** For a person to look at. Its words are ours or Postgres's code, never a record's. */
export class RestoreStoppedError extends Error {
  override name = "RestoreStoppedError";
}

/** What changed at the same moment, a lock, or a connection that broke or isn't there yet. */
const PASSES = /^(?:40001|40P01|55P03|08...|57P0.|53300|ECONN.*|ETIMEDOUT|EPIPE)$/;

function inOurWords(error: unknown): Error {
  if (error instanceof TryAgainError || error instanceof RestoreStoppedError) return error;
  const { code, message } = error as { code?: unknown; message?: unknown };
  const name = typeof code === "string" ? code : "none";
  const said = typeof message === "string" && message.startsWith("restore: ") ? message : `Postgres or the network said ${name}`;
  if (name === "RS001") return new OtherMigrationsError(said);
  if (PASSES.test(name) || /^Connection terminated|^timeout expired/.test(String(message))) return new TryAgainError(said);
  return new RestoreStoppedError(said);
}

/**
 * The same index, built in one go: the copy has no one else to wait for, and a transaction
 * can't build one "concurrently" (scripts/plain-postgres/migrations.mjs reads it the same way).
 */
const inOnePiece = (text: string) => text.replaceAll(/^([^-\n]*\bindex) concurrently\b/gim, "$1");

async function catchUp(live: Database, copy: Database, run: string, msLeft: () => number): Promise<{ done: boolean }> {
  // A copy from before migrations kept their text (D305's weekly ones may be).
  await copy.query("alter table migrations.applied add column if not exists text text");
  const have = await copy.query("select file from migrations.applied");
  const missing = await live.query("select file, body from restore.migrations_missing($1)", [have.rows.map((row) => row.file)]);
  for (const { file, body } of missing.rows) {
    if (msLeft() < ENOUGH_LEFT_MS) return { done: false };
    if (typeof body !== "string") throw new RestoreStoppedError(`The text of ${String(file)} isn't kept`);
    await copy.query("begin");
    try {
      await copy.query(inOnePiece(body));
      await copy.query("insert into migrations.applied (file, text) values ($1, $2)", [file, body]);
      await copy.query("commit");
    } catch (error) {
      const {code} = (error as { code?: unknown });
      throw new RestoreStoppedError(`${String(file)} doesn't run on the copy: ${typeof code === "string" ? code : "no code"}`, { cause: error });
    }
    // As if each came in a session of its own, which is how they ran on the real one.
    await copy.query("discard all");
  }
  const [version] = (await copy.query("select restore.version() as version")).rows;
  await live.query("select restore.caught_up($1, $2)", [run, version?.version]);
  return { done: true };
}

async function read(
  live: Database, copy: Database, { run, table, after }: Extract<Step, { step: "read" }>, msLeft: () => number,
): Promise<{ done: boolean; table?: string; after?: string | null }> {
  const tables = (await live.query("select company_id, table_name from restore.to_read($1)", [run])).rows;
  if (tables.length === 0) throw new RestoreStoppedError("There is nothing to read");
  const first = table == null ? 0 : tables.findIndex((row) => row.table_name === table);
  if (first < 0) throw new RestoreStoppedError("That table isn't read");
  for (const [index, row] of tables.entries()) {
    if (index < first) continue;
    const name = String(row.table_name);
    const company = String(row.company_id);
    let last = index === first ? (after ?? null) : null;
    await copy.query("begin read only");
    const from = last === null ? "null" : copy.escapeLiteral(last);
    await copy.query(
      `declare reading no scroll cursor for select key, record::text as record
         from restore.rows_of(${copy.escapeLiteral(company)}, ${copy.escapeLiteral(name)}, ${from})`,
    );
    for (;;) {
      if (msLeft() < ENOUGH_LEFT_MS) return { done: false, table: name, after: last };
      const { rows } = await copy.query(`fetch ${ROWS_READ} from reading`);
      for (let at = 0; at < rows.length; at += ROWS_TAKEN) {
        // Postgres's own text, because a number here would lose its last digits.
        const some = rows.slice(at, at + ROWS_TAKEN).map((one) => `{"key":${JSON.stringify(one.key)},"record":${String(one.record)}}`);
        await live.query("select restore.take($1, $2, $3::jsonb)", [run, name, `[${some.join(",")}]`]);
      }
      const end = rows.at(-1);
      if (end !== undefined) last = String(end.key);
      if (rows.length < ROWS_READ) break;
    }
    await copy.query("commit");
  }
  return { done: true };
}

/** Runs one step. The answer goes into the state machine's history, so it holds no record. */
export async function restoreStep(event: Step, databases: Databases): Promise<unknown> {
  const open: Database[] = [];
  const opened = async (database: Promise<Database>) => {
    const client = await database;
    open.push(client);
    return client;
  };
  try {
    if (event.step !== "tidy" && !UUID.test(event.run)) throw new RestoreStoppedError("That is no restore");
    const live = await opened(databases.live());
    const ask = async (text: string, ...values: unknown[]) => (await live.query(`select ${text} as answer`, values)).rows[0]?.answer;
    switch (event.step) {
      case "next": {
        return await ask("restore.what_next($1, $2)", event.run, event.by);
      }
      case "opened": {
        await ask("restore.opened($1, $2)", event.run, event.at);
        return {};
      }
      case "catch_up": {
        return await catchUp(live, await opened(databases.copy(event.host)), event.run, databases.msLeft);
      }
      case "read": {
        return await read(live, await opened(databases.copy(event.host)), event, databases.msLeft);
      }
      case "compare": {
        await ask("restore.compare($1)", event.run);
        return {};
      }
      case "write": {
        const answer = (await ask("restore.apply($1)", event.run)) as { look_again?: boolean } | null;
        return { look_again: answer?.look_again === true };
      }
      case "take_back": {
        await ask("restore.undo($1)", event.run);
        return {};
      }
      case "ended": {
        await ask("restore.ended($1, $2)", event.run, event.problem ?? null);
        return {};
      }
      case "tidy": {
        await ask("restore.tidy()");
        return {};
      }
      default: {
        throw new RestoreStoppedError("That is no step");
      }
    }
  } catch (error) {
    throw inOurWords(error);
  } finally {
    // A transaction that is still open ends with its connection.
    await Promise.all(open.map(async (client) => client.end().catch(() => undefined)));
  }
}
