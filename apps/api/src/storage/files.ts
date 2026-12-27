import type { RunStatement } from "../db/rest";
import type { Env } from "../env";
import { signLink } from "../public-links/signature";

/**
 * Answers the storage requests supabase-js writes, with the files themselves in
 * R2 (the `FILES` binding) and the list of them in `storage.objects`.
 *
 * The list stays in Postgres because the storage limits, the sweeps and the
 * erasures all read it there. A file is listed before it is written and taken
 * off the list after it is deleted, so a step that fails half way leaves an
 * entry the sweeps can see, and never a file nobody knows about.
 */

const PREFIX = "/storage/v1/object/";
const LONGEST_KEY = 1024;
/** What one call to R2 deletes at most. */
const DELETE_BATCH = 1000;

export const FILE_LINK_PURPOSE = "loonext:file:v1";
/** Where a signed link is opened (routes/files.ts). */
export const SIGNED_FILE_PATH = `${PREFIX}sign/`;

export function isFileRequest(url: URL): boolean {
  return url.pathname.startsWith(PREFIX);
}

/** What the signature in a file's link covers. */
export function signedFile(key: string, until: string): string {
  return `${until}/${key}`;
}

class FileRefusalError extends Error {
  readonly code: string;
  readonly reason: string;

  constructor(code: string, reason: string, message: string) {
    super(message);
    this.name = "FileRefusalError";
    this.code = code;
    this.reason = reason;
  }
}

const NOT_FOUND = () => new FileRefusalError("404", "not_found", "Object not found");

interface Place {
  bucket: string;
  path: string;
}

/** "bucket/a/b.jpg" as its two parts. The path is empty for a request about the bucket. */
function placeOf(rest: string): Place {
  const key = decodeURIComponent(rest);
  const slash = key.indexOf("/");
  const place =
    slash === -1
      ? { bucket: key, path: "" }
      : { bucket: key.slice(0, slash), path: key.slice(slash + 1) };
  if (place.bucket === "" || new TextEncoder().encode(key).byteLength > LONGEST_KEY) {
    throw new FileRefusalError("400", "InvalidKey", `Invalid key: ${key.slice(0, 100)}`);
  }
  return place;
}

function fileOf(rest: string): Place {
  const place = placeOf(rest);
  if (place.path === "") throw new FileRefusalError("400", "InvalidKey", "Invalid key: no file named");
  return place;
}

const keyOf = ({ bucket, path }: Place) => `${bucket}/${path}`;

interface Upload {
  bytes: ArrayBuffer | ArrayBufferView | Blob;
  size: number;
  contentType: string;
  cacheControl: string;
}

/** supabase-js sends a Blob inside a form and any other bytes as they are. */
function uploadOf(headers: Headers, body: unknown): Upload {
  if (body instanceof FormData) {
    const file = [...body.values()].find((value): value is File => value instanceof Blob);
    if (file === undefined) throw new FileRefusalError("400", "InvalidRequest", "no file in the form");
    const age = body.get("cacheControl");
    return {
      bytes: file,
      size: file.size,
      contentType: file.type,
      cacheControl: `max-age=${typeof age === "string" ? age : "3600"}`,
    };
  }
  if (!(body instanceof ArrayBuffer) && !ArrayBuffer.isView(body)) {
    throw new FileRefusalError("400", "InvalidRequest", "a file is sent as bytes or as a Blob");
  }
  return {
    bytes: body,
    size: body.byteLength,
    contentType: headers.get("content-type") ?? "",
    cacheControl: headers.get("cache-control") ?? "max-age=3600",
  };
}

/** What customers send in keeps coming for a while when other uploads have to stop. */
const ROOM = "case when $1 in ('mms-media', 'voicemails') then 1.25 else 1 end";
/** Asked before anything is counted, and again as it is. */
const HAS_ROOM = `stored_bytes + $4::bigint <= most_bytes * ${ROOM}
    and (uploads < most_uploads * ${ROOM} or month <> date_trunc('month', now())::date)`;

/**
 * Lists one file and counts it towards the ceilings, or does neither
 * (20261231210000), and a workspace's own share of them (20261231230000).
 * `counts` says when a file already listed may be replaced.
 */
const LIST_FILE = (onConflict: string, counts: string) => `
with bucket as (
  select file_size_limit as most, allowed_mime_types as types from storage.buckets where id = $1
), before as (
  select (metadata->>'size')::bigint as size from storage.objects where bucket_id = $1 and name = $2
), fine as (
  select from bucket
  where (most is null or $4::bigint <= most) and (types is null or $5 = any (types)) and ${counts}
    and exists (select from public.stored_files_total where ${HAS_ROOM})
), share as (
  insert into public.stored_files_month as own (folder, month, uploads, stored_bytes)
  select split_part($2, '/', 1), date_trunc('month', now())::date, 1, $4::bigint from fine
  on conflict (folder, month) do update
  set uploads = own.uploads + 1, stored_bytes = own.stored_bytes + excluded.stored_bytes
  where exists (
    select from public.stored_files_total as every
    where own.uploads < every.most_uploads_each * ${ROOM}
      and own.stored_bytes + excluded.stored_bytes <= every.most_bytes_each * ${ROOM}
  )
  returning true
), counted as (
  update public.stored_files_total set
    stored_bytes = stored_bytes + $4::bigint - coalesce((select size from before), 0),
    uploads = case when month = date_trunc('month', now())::date then uploads + 1 else 1 end,
    month = date_trunc('month', now())::date
  where ${HAS_ROOM} and exists (select from share)
  returning true
), saved as (
  insert into storage.objects (bucket_id, name, metadata, version)
  select $1, $2, $3::jsonb, gen_random_uuid()::text from counted
  on conflict (bucket_id, name) do ${onConflict}
  returning id, version, xmax = 0 as is_new
)
select (select count(*) from bucket)::text as buckets,
       (select $4::bigint <= most from bucket)::text as fits,
       (select $5 = any (types) from bucket)::text as allowed,
       (select count(*) from before)::text as before,
       (select count(*) from counted)::text as counted,
       (select id from saved)::text as id,
       (select version from saved)::text as version,
       (select is_new from saved)::text as is_new`;

const ONLY_NEW = LIST_FILE("nothing", "not exists (select from before)");
const NEW_OR_REPLACED = LIST_FILE(
  "update set metadata = excluded.metadata, version = excluded.version, updated_at = now()",
  "true",
);

/** Off the list go the files as they were seen, not one that replaced them since. */
const FORGET_FILES = `
with gone as (
  delete from storage.objects as file
  using json_to_recordset($2::json) as seen (name text, version text)
  where file.bucket_id = $1 and file.name = seen.name
    and file.version is not distinct from seen.version
  returning file.id, file.bucket_id, file.name, (file.metadata->>'size')::bigint as size
), counted as (
  update public.stored_files_total
  set stored_bytes = greatest(0, stored_bytes - (select coalesce(sum(size), 0) from gone))
  where exists (select from gone)
)
select coalesce(json_agg(gone), '[]')::text as body from gone`;

const KNOWN_FILES = `
select coalesce(json_agg(json_build_object('name', name, 'version', version)), '[]')::text as body
from storage.objects
where bucket_id = $1 and name in (select json_array_elements_text($2::json))`;

/** One folder: its files, and the folders in it as entries without an id. */
const folderQuery = (direction: "asc" | "desc") => `
with inside as (
  select id, created_at, updated_at, last_accessed_at, metadata,
         substr(name, length($2) + 1) as rest
  from storage.objects where bucket_id = $1 and starts_with(name, $2)
), entries as (
  select rest as name, id, created_at, updated_at, last_accessed_at, metadata
  from inside where strpos(rest, '/') = 0
  union all
  select distinct split_part(rest, '/', 1), null::uuid, null::timestamptz, null::timestamptz, null::timestamptz, null::jsonb
  from inside where strpos(rest, '/') > 0
), page as (
  select * from entries where starts_with(lower(name), lower($3))
  order by name collate "C" ${direction} limit $4::int offset $5::int
)
select coalesce(json_agg(page order by name collate "C" ${direction}), '[]')::text as body from page`;

/** A file on the list, and which upload of it. */
interface Listed {
  name: string;
  version: string | null;
}

class Files {
  private readonly env: Env;
  private readonly bucket: R2Bucket;
  private readonly run: RunStatement;

  constructor(env: Env, bucket: R2Bucket, run: RunStatement) {
    this.env = env;
    this.bucket = bucket;
    this.run = run;
  }

  async upload(place: Place, file: Upload, replace: boolean): Promise<Response> {
    const contentType = file.contentType.split(";")[0].trim().toLowerCase();
    const listed = await this.run(replace ? NEW_OR_REPLACED : ONLY_NEW, [
      place.bucket,
      place.path,
      JSON.stringify({
        size: file.size,
        contentLength: file.size,
        mimetype: contentType,
        cacheControl: file.cacheControl,
        lastModified: new Date().toISOString(),
        httpStatusCode: 200,
      }),
      String(file.size),
      contentType,
    ]);
    if (listed === undefined || listed.buckets === "0") {
      throw new FileRefusalError("404", "Bucket not found", "Bucket not found");
    }
    if (listed.fits === "false") {
      throw new FileRefusalError(
        "413",
        "Payload too large",
        "The object exceeded the maximum allowed size",
      );
    }
    if (listed.allowed === "false") {
      throw new FileRefusalError(
        "415",
        "invalid_mime_type",
        `mime type ${contentType} is not supported`,
      );
    }
    if (listed.counted === "0" && (replace || listed.before === "0")) {
      throw new FileRefusalError("507", "Insufficient Storage", "No more files are taken for now");
    }
    if (listed.id === null) {
      throw new FileRefusalError("409", "Duplicate", "The resource already exists");
    }
    try {
      await this.bucket.put(keyOf(place), file.bytes, {
        httpMetadata: { contentType, cacheControl: file.cacheControl },
      });
    } catch (error) {
      if (listed.is_new === "true") await this.undo(place, listed.version ?? null);
      throw error;
    }
    return Response.json({ Id: listed.id, Key: keyOf(place) });
  }

  /**
   * Takes back an upload that failed. R2 can fail after it kept the file, so the
   * file goes first, and stays on the list if it can't be deleted.
   */
  private async undo(place: Place, version: string | null): Promise<void> {
    const [listed] = await this.seen(place.bucket, [place.path]);
    if (listed?.version !== version) return;
    await this.bucket.delete(keyOf(place));
    await this.forget(place.bucket, [listed]);
  }

  async download(place: Place): Promise<Response> {
    const file = await this.bucket.get(keyOf(place));
    if (file === null) throw NOT_FOUND();
    return new Response(file.body, {
      headers: {
        "content-type": file.httpMetadata?.contentType ?? "application/octet-stream",
        "content-length": String(file.size),
        etag: file.httpEtag,
      },
    });
  }

  async remove(bucket: string, paths: string[]): Promise<Response> {
    const seen = await this.seen(bucket, paths);
    for (let start = 0; start < paths.length; start += DELETE_BATCH) {
      const keys = paths
        .slice(start, start + DELETE_BATCH)
        .map((path) => keyOf({ bucket, path }));
      // oxlint-disable-next-line no-await-in-loop -- one batch at a time
      await this.bucket.delete(keys);
    }
    return answer(await this.forget(bucket, seen));
  }

  private async forget(bucket: string, seen: Listed[]): Promise<string> {
    const row = await this.run(FORGET_FILES, [bucket, JSON.stringify(seen)]);
    return row?.body ?? "[]";
  }

  async list(bucket: string, asked: ListRequest): Promise<Response> {
    const { column = "name", order = "asc" } = asked.sortBy ?? {};
    if (column !== "name") {
      throw new FileRefusalError("400", "InvalidRequest", "files are listed by name only");
    }
    const folder = (asked.prefix ?? "").replace(/\/+$/u, "");
    const row = await this.run(folderQuery(order === "desc" ? "desc" : "asc"), [
      bucket,
      folder === "" ? "" : `${folder}/`,
      asked.search ?? "",
      String(asked.limit ?? 100),
      String(asked.offset ?? 0),
    ]);
    return answer(row?.body ?? "[]");
  }

  async signOne(place: Place, seconds: number): Promise<Response> {
    const known = await this.known(place.bucket, [place.path]);
    if (!known.has(place.path)) throw NOT_FOUND();
    return Response.json({ signedURL: await this.link(place, seconds) });
  }

  async signMany(bucket: string, paths: string[], seconds: number): Promise<Response> {
    const known = await this.known(bucket, paths);
    return Response.json(
      await Promise.all(
        paths.map(async (path) =>
          known.has(path)
            ? { path, error: null, signedURL: await this.link({ bucket, path }, seconds) }
            : {
                path,
                error: "Either the object does not exist or you do not have access to it",
                signedURL: null,
              },
        ),
      ),
    );
  }

  private async seen(bucket: string, paths: string[]): Promise<Listed[]> {
    const row = await this.run(KNOWN_FILES, [bucket, JSON.stringify(paths)]);
    return JSON.parse(row?.body ?? "[]") as Listed[];
  }

  private async known(bucket: string, paths: string[]): Promise<Set<string>> {
    return new Set((await this.seen(bucket, paths)).map(({ name }) => name));
  }

  /** The part after "/storage/v1", which is what supabase-js expects back. */
  private async link(place: Place, seconds: number): Promise<string> {
    const until = String(Math.floor(Date.now() / 1000) + seconds);
    const signature = await signLink(
      this.env,
      FILE_LINK_PURPOSE,
      signedFile(keyOf(place), until),
    );
    return `/object/sign/${keyOf(place)}?token=${until}.${signature}`;
  }
}

interface ListRequest {
  prefix?: string;
  search?: string;
  limit?: number;
  offset?: number;
  sortBy?: { column?: string; order?: string };
}

const answer = (json: string) =>
  new Response(json, { headers: { "content-type": "application/json" } });

function sent(body: unknown): unknown {
  if (typeof body !== "string") throw new FileRefusalError("400", "InvalidRequest", "expected JSON");
  return JSON.parse(body);
}

/** Answer one request. Anything but a refusal the caller can read is thrown. */
export async function answerFromFiles(
  env: Env,
  bucket: R2Bucket,
  request: { url: URL; init: RequestInit },
  run: RunStatement,
): Promise<Response> {
  const { url, init } = request;
  const files = new Files(env, bucket, run);
  const method = init.method ?? "GET";
  const rest = url.pathname.slice(PREFIX.length);
  try {
    if (method === "GET") return await files.download(fileOf(rest));
    if (method === "DELETE") {
      return await files.remove(placeOf(rest).bucket, (sent(init.body) as { prefixes: string[] }).prefixes);
    }
    if (method === "POST" && rest.startsWith("list/")) {
      return await files.list(placeOf(rest.slice(5)).bucket, sent(init.body) as ListRequest);
    }
    if (method === "POST" && rest.startsWith("sign/")) {
      const place = placeOf(rest.slice(5));
      const asked = sent(init.body) as { expiresIn: number; paths?: string[] };
      return place.path === ""
        ? await files.signMany(place.bucket, asked.paths ?? [], asked.expiresIn)
        : await files.signOne(place, asked.expiresIn);
    }
    if (method === "POST") {
      const headers = new Headers(init.headers);
      return await files.upload(
        fileOf(rest),
        uploadOf(headers, init.body),
        headers.get("x-upsert") === "true",
      );
    }
    throw new FileRefusalError("405", "MethodNotAllowed", `${method} is not something files answer`);
  } catch (error) {
    if (!(error instanceof FileRefusalError)) throw error;
    return Response.json(
      { statusCode: error.code, error: error.reason, message: error.message },
      { status: 400 },
    );
  }
}
