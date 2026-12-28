import type { Env } from "../env";
import { keepsDeletedFiles } from "../environments/policy";

/** What the keeper Worker (src/keeper) is asked to do: copy these files, then delete them. */
export interface RemovedFiles {
  /** Keys in the bucket of stored files. */
  keys: string[];
}

/** Keys of up to 1 KB each, in a message that may hold 128 KB. */
const KEYS_IN_A_MESSAGE = 100;

/**
 * Asks for files to be deleted. The keeper copies each one into locked storage first
 * and deletes it only then, so this Worker never deletes a customer's file itself.
 * Once this returns the request is kept until it is done.
 */
export async function removeFiles(
  env: Env,
  bucket: Pick<R2Bucket, "delete">,
  keys: string[],
): Promise<void> {
  const { REMOVED_FILES: queue } = env;
  if (queue === undefined && keepsDeletedFiles(env)) {
    throw new Error("No file was deleted, because the REMOVED_FILES queue is missing");
  }
  for (let start = 0; start < keys.length; start += KEYS_IN_A_MESSAGE) {
    const some = keys.slice(start, start + KEYS_IN_A_MESSAGE);
    // oxlint-disable-next-line no-await-in-loop -- one after another, so a failure stops the rest
    await (queue === undefined ? bucket.delete(some) : queue.send({ keys: some }));
  }
}
