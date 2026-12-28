import type { Env } from "../env";
import { askDirectly } from "../live/ask";
import { reportHandledFailure } from "../observability/capture";
import { removeFiles } from "./removal";

/**
 * Compares the files in R2 with the list of them in `storage.objects`, a page at a
 * time and in both directions. On an ordinary day nothing differs. After the database
 * went back to an earlier minute (docs/DISASTER-RECOVERY.md) the list is older than
 * the files:
 *
 * - An entry whose file is gone leaves the list. The sweeps then see that the
 *   attachment or voicemail has no file, and do what they always do.
 * - A file that isn't on the list is deleted once it is 30 days old. Until then it can
 *   still be put back by hand. It is reported from its second day, because it can also be
 *   a file the keeper Worker (src/keeper) was asked to delete and couldn't.
 */

const DAY_MS = 86_400_000;
const KEEP_UNLISTED_MS = 30 * DAY_MS;
/** A file is listed a moment before it is written, so a new entry is left alone. */
const SETTLED = "interval '1 day'";
/** A sweep deletes what belongs to a lost file for good, so a person looks at more than these. */
const MOST_AT_ONCE = 100;

/** The entries and the files that differ, among everything after $1 and up to $2. */
const DIFFERENCES = `
with listed as (
  select bucket_id || '/' || name as key, created_at from storage.objects
  where (bucket_id || '/' || name) collate "C" > $1 and ($2::text is null or (bucket_id || '/' || name) collate "C" <= $2)
), stored as (
  select value as key from json_array_elements_text($3::json)
)
select json_build_object(
  'listed', (select count(*) from listed),
  'without_file', (select coalesce(json_agg(key order by key), '[]') from listed
                   where created_at < now() - ${SETTLED} and not exists (select from stored where stored.key = listed.key)),
  'unlisted', (select coalesce(json_agg(key), '[]') from stored
               where not exists (select from storage.objects as file
                                 where file.bucket_id = split_part(stored.key, '/', 1)
                                   and file.name = substr(stored.key, strpos(stored.key, '/') + 1)))
)::text as body`;

const TAKE_OFF_THE_LIST = `
with gone as (
  delete from storage.objects as file
  using json_array_elements_text($1::json) as lost (key)
  where file.bucket_id = split_part(lost.key, '/', 1)
    and file.name = substr(lost.key, strpos(lost.key, '/') + 1)
    and file.created_at < now() - ${SETTLED}
  returning (file.metadata->>'size')::bigint as size
), counted as (
  update public.stored_files_total
  set stored_bytes = greatest(0, stored_bytes - (select coalesce(sum(size), 0) from gone))
  where exists (select from gone)
)
select count(*)::text as body from gone`;

interface Differences {
  listed: number;
  without_file: string[];
  unlisted: string[];
}

export async function matchStoredFiles(env: Env): Promise<void> {
  const { DB: database, FILES: bucket } = env;
  if (database === undefined || bucket === undefined) return;

  let listed = 0;
  let stored = 0;
  const withoutFile: string[] = [];
  const unlisted: string[] = [];
  let waiting = 0;
  let after = "";
  let cursor: string | undefined;
  do {
    // oxlint-disable-next-line no-await-in-loop -- each page starts where the last one ended
    const page = await bucket.list({ limit: 1000, cursor });
    const { objects } = page;
    const uploaded = new Map(objects.map((file) => [file.key, file.uploaded.getTime()]));
    const last = page.truncated ? (objects.at(-1)?.key ?? after) : null;
    const found = JSON.parse(
      // oxlint-disable-next-line no-await-in-loop -- as above
      await askPage(database.connectionString, after, last, [...uploaded.keys()]),
    ) as Differences;
    listed += found.listed;
    stored += objects.length;
    withoutFile.push(...found.without_file);
    const olderThan = (ms: number) =>
      found.unlisted.filter((key) => (uploaded.get(key) ?? Infinity) < Date.now() - ms);
    unlisted.push(...olderThan(KEEP_UNLISTED_MS));
    waiting += olderThan(DAY_MS).length;
    after = last ?? after;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined);

  refuseTooMany("entries without a file", withoutFile.length, listed);
  refuseTooMany("files that aren't on the list", unlisted.length, stored);

  // Asked one by one, because an upload may have replaced the file since the page was read.
  const lost: string[] = [];
  for (const key of withoutFile) {
    // oxlint-disable-next-line no-await-in-loop -- a hundred at most
    if ((await bucket.head(key)) === null) lost.push(key);
  }
  if (lost.length > 0) {
    await askDirectly(database.connectionString, TAKE_OFF_THE_LIST, [JSON.stringify(lost)]);
  }
  for (const key of unlisted) {
    // Asked again right before, because the same name may have been uploaded since.
    // oxlint-disable-next-line no-await-in-loop -- a hundred at most
    const now = JSON.parse(await askPage(database.connectionString, key, key, [key])) as Differences;
    // oxlint-disable-next-line no-await-in-loop -- as above
    if (now.unlisted.length > 0) await removeFiles(env, bucket, [key]);
  }
  if (lost.length + waiting > 0) {
    await reportHandledFailure(
      env,
      "stored-files-differ",
      new Error(`stored files: ${lost.length} entries had no file, ${waiting} files were on no list and ${unlisted.length} of them go now`),
    );
  }
}

const askPage = (connectionString: string, after: string, last: string | null, keys: string[]) =>
  askDirectly(connectionString, DIFFERENCES, [after, last, JSON.stringify(keys)]);

/** When most of them differ, the server has the wrong bucket or the wrong database. */
function refuseTooMany(what: string, count: number, all: number): void {
  if (count > MOST_AT_ONCE || (count > 1 && count > all / 2)) {
    throw new Error(`${count} of ${all}: ${what}. Nothing was changed. See docs/DISASTER-RECOVERY.md`);
  }
}
