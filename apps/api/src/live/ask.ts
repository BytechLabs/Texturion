import { runner } from "../db/connections";
import { deadline } from "../http/deadline";

const TIMEOUT_MS = 10_000;

/** One question to the database that is not about anything a request saved (outbox.ts). */
export async function askDirectly(
  connectionString: string,
  text: string,
  values: (string | null)[],
): Promise<string> {
  const limit = deadline(TIMEOUT_MS);
  try {
    const row = await runner(connectionString, limit.signal)(text, values);
    return row?.body ?? "";
  } finally {
    limit.clear();
  }
}
