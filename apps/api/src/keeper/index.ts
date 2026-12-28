import { EXPORTS_BUCKET } from "../storage/buckets";
import type { RemovedFiles } from "../storage/removal";

/**
 * The keeper: a Worker of its own that deletes stored files, after copying each one into
 * a second bucket. Cloudflare refuses to change or delete anything there for 90 days, and
 * removes it after that. No other Worker is connected to that bucket, and this one has no
 * address: it only reads the queue.
 */
export interface KeeperEnv {
  FILES: R2Bucket;
  DELETED_FILES: R2Bucket;
}

/** Each file being copied holds two connections, and a Worker has six. */
const AT_ONCE = 3;
const LONGEST_WAIT_S = 12 * 3600;

/** Where the copy goes. One name can be used again for another file, so the version is in it. */
export const copyKey = (file: Pick<R2Object, "key" | "version">) => `${file.key}@${file.version}`;

/**
 * Trying to delete the copy is how to find out that Cloudflare still locks this bucket:
 * a Worker can't read the bucket's rules. If it works, the file itself is not deleted.
 */
async function isLocked(env: KeeperEnv, name: string): Promise<boolean> {
  try {
    await env.DELETED_FILES.delete(name);
  } catch {
    return (await env.DELETED_FILES.head(name)) !== null;
  }
  return false;
}

async function copy(env: KeeperEnv, file: R2ObjectBody, removedAt: Date): Promise<void> {
  const name = copyKey(file);
  const before = await env.DELETED_FILES.head(name);
  if (before !== null) await file.body.cancel();
  // With the checksum, R2 stores the copy only if every byte arrived.
  const copied = before ?? await env.DELETED_FILES.put(name, file.body, {
    ...(file.checksums.md5 === undefined ? {} : { md5: file.checksums.md5 }),
    ...(file.httpMetadata === undefined ? {} : { httpMetadata: file.httpMetadata }),
    customMetadata: { uploaded: file.uploaded.toISOString(), removed: removedAt.toISOString() },
  });
  if (copied.size !== file.size) throw new Error("the copy has another size");
  if (!(await isLocked(env, name))) throw new Error("the copy is not locked");
}

async function remove(env: KeeperEnv, key: string, removedAt: Date): Promise<void> {
  const file = await env.FILES.get(key);
  if (file === null) return;
  if (file.uploaded > removedAt) {
    // Another file was stored under this name since.
    await file.body.cancel();
    return;
  }
  // The owner can make a new export at any time.
  const isExport = key.startsWith(`${EXPORTS_BUCKET}/`);
  await (isExport ? file.body.cancel() : copy(env, file, removedAt));
  const now = await env.FILES.head(key);
  if (now?.version === file.version) await env.FILES.delete(key);
}

/** Every file is tried, also after one failed. Those already done are skipped the next time. */
async function removeAll(env: KeeperEnv, keys: string[], removedAt: Date): Promise<unknown[]> {
  const left = [...keys];
  const failures: unknown[] = [];
  const worker = async () => {
    for (let key = left.pop(); key !== undefined; key = left.pop()) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- each worker takes one at a time
        await remove(env, key, removedAt);
      } catch (error) {
        failures.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return failures;
}

export default {
  async queue(batch, env) {
    for (const message of batch.messages) {
      // oxlint-disable-next-line no-await-in-loop -- one message holds a hundred files
      const failures = await removeAll(env, message.body.keys, message.timestamp);
      if (failures.length === 0) {
        message.ack();
        continue;
      }
      // Without the names, because they can say whose file it was.
      console.error(`${failures.length} of ${message.body.keys.length} files were not removed`, String(failures[0]));
      message.retry({ delaySeconds: Math.min(60 * 2 ** (message.attempts - 1), LONGEST_WAIT_S) });
    }
  },
} satisfies ExportedHandler<KeeperEnv, RemovedFiles>;
