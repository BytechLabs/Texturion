/**
 * Shared request/response helpers for the /v1 route sub-apps (SPEC §7
 * conventions). Everything here throws ApiError so the app-level onError hook
 * renders the stable `{ error: { code, message } }` envelope.
 */
import type { Context, Next } from "hono";
import { z } from "zod";

import { parseWhole } from "@loonext/shared";

import { ApiError } from "../../http/errors";
import { decodeCursor } from '../../http/pagination';
import type { Cursor } from '../../http/pagination';

export function optionalIdempotencyKey(c: Context): string | null {
  const header = c.req.header("Idempotency-Key");
  if (header === undefined) return null;
  const key = header.trim();
  if (!key || key.length > 255) {
    throw new ApiError("validation_failed", "Idempotency-Key must contain 1 to 255 characters.", {
      key: "apiRefusals.idempotencyKeyLength",
    });
  }
  return key;
}

/**
 * The most a JSON body may hold. A route that takes more, such as one with a photo in
 * the body, calls `assertBodyWithinLimit` with its own size first.
 */
export const MAX_JSON_BODY_BYTES = 1024 * 1024;

const requestsWithOwnLimit = new WeakSet<Request>();

/** Parse and zod-validate a JSON body; any failure is 422 `validation_failed`. */
export async function parseJsonBody<S extends z.ZodType>(
  c: Context,
  schema: S,
): Promise<z.output<S>> {
  assertJsonBodyWithinLimit(c);
  let raw: unknown;
  try {
    raw = parseWhole(await c.req.text());
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("validation_failed", "Request body must be valid JSON.");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new ApiError("validation_failed", summarizeIssues(result.error));
  }
  return result.data;
}

/**
 * The same, but NO body is the same as an empty one.
 *
 * For a route whose body carries nothing but an optional extra — the #537
 * confirmation code on a DELETE, say. The first call legitimately has no code to
 * send, and an installed app build from before the field existed sends no body at
 * all; both must reach the handler and be told what is missing, not be turned away
 * with "request body must be valid JSON".
 *
 * A body that IS present and malformed still fails, because that is a client bug
 * worth reporting rather than silently ignoring.
 */
export async function parseOptionalJsonBody<S extends z.ZodType>(
  c: Context,
  schema: S,
): Promise<z.output<S>> {
  assertJsonBodyWithinLimit(c);
  const text = (await c.req.text()).trim();
  let raw: unknown = {};
  if (text.length > 0) {
    try {
      raw = parseWhole(text);
    } catch {
      throw new ApiError("validation_failed", "Request body must be valid JSON.");
    }
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new ApiError("validation_failed", summarizeIssues(result.error));
  }
  return result.data;
}

/** Zod-validate an already-parsed value (query params etc.) — 422 on failure. */
export function parseWith<S extends z.ZodType>(
  schema: S,
  value: unknown,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError("validation_failed", summarizeIssues(result.error));
  }
  return result.data;
}

function summarizeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
    .join("; ");
}

/**
 * Keep a request body under `maxBytes`. Call it before anything reads the body.
 *
 * A declared Content-Length over the limit is refused without reading a byte. When
 * no length is declared, the body is counted as it is read, and reading stops with
 * the same refusal once it passes the limit.
 */
export function assertBodyWithinLimit(c: Context, maxBytes: number): void {
  const declared = Number(c.req.header("Content-Length") ?? Number.NaN);
  if (declared > maxBytes) throw bodyTooLarge(maxBytes);

  const request = c.req.raw;
  if (Number.isNaN(declared) && request.body && !request.bodyUsed) {
    let received = 0;
    const counted = request.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          received += chunk.byteLength;
          if (received > maxBytes) controller.error(bodyTooLarge(maxBytes));
          else controller.enqueue(chunk);
        },
      }),
    );
    // Node needs `duplex` for a streamed body; the Workers types leave it out.
    c.req.raw = new Request(request, { body: counted, duplex: "half" } as RequestInit);
  }
  requestsWithOwnLimit.add(c.req.raw);
}

export function assertJsonBodyWithinLimit(c: Context): void {
  if (!requestsWithOwnLimit.has(c.req.raw)) assertBodyWithinLimit(c, MAX_JSON_BODY_BYTES);
}

/** `assertJsonBodyWithinLimit` for every route under a path. */
export async function limitJsonBody(c: Context, next: Next): Promise<void> {
  assertJsonBodyWithinLimit(c);
  await next();
}

function bodyTooLarge(maxBytes: number): ApiError {
  return new ApiError(
    "validation_failed",
    `Request body exceeds the ${Math.ceil(maxBytes / (1024 * 1024))} MB upload limit.`,
  );
}

/**
 * `limit` query param: a canonical positive integer 1..max; `fallback` when
 * absent, and a 422 for anything out of range or non-canonical (SPEC §7:
 * conversations default 25; messages default 50, max 100). Matches the strict
 * UUID/enum/cursor validation elsewhere in this layer.
 */
export function parseLimit(c: Context, fallback: number, max: number): number {
  const raw = c.req.query("limit");
  if (raw === undefined) return fallback;
  // Only accept a plain run of digits — reject "1e2", "0x1f", "25.0", padded
  // forms that Number() would silently coerce (a strict API surface, not a
  // lenient one).
  if (!/^\d+$/.test(raw)) {
    throw new ApiError(
      "validation_failed",
      `limit must be an integer between 1 and ${max}.`,
    );
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new ApiError(
      "validation_failed",
      `limit must be an integer between 1 and ${max}.`,
    );
  }
  return value;
}

/** Optional opaque cursor query param → decoded sort key (422 on garbage). */
export function parseCursor(c: Context): Cursor | null {
  const raw = c.req.query("cursor");
  return raw === undefined ? null : decodeCursor(raw);
}

const uuidSchema = z.uuid();

/**
 * Path :id params. A malformed UUID names a resource that cannot exist, so it
 * is 404 `not_found` (and never reaches PostgREST, which would 500 on an
 * unparsable uuid input).
 */
export function pathUuid(c: Context, name: string): string {
  const raw = c.req.param(name);
  const result = uuidSchema.safeParse(raw);
  if (!result.success) {
    throw new ApiError("not_found", "No such resource.");
  }
  return result.data;
}

/**
 * The parts of a Supabase result used to check and unwrap a query.
 * Callers assert the row shape when Supabase cannot infer a computed select.
 */
export interface DbResult<T = unknown> {
  data: T | null | undefined;
  error: { message: string; code?: string } | null;
}

/** Postgres unique_violation — the SPEC §7 `conflict` trigger. */
export function isUniqueViolation(error: {
  code?: string;
} | null): boolean {
  return error?.code === "23505";
}

/**
 * Unwrap a supabase-js result. Database errors are infrastructure failures
 * (500 via onError), EXCEPT unique violations when the caller names a
 * `conflictMessage` — those are the SPEC §7 409 `conflict` outcome.
 */
export function unwrap<T>(
  result: DbResult<T>,
  what: string,
  conflictMessage?: string,
): T {
  if (result.error) {
    if (conflictMessage !== undefined && isUniqueViolation(result.error)) {
      throw new ApiError("conflict", conflictMessage);
    }
    throw new Error(`${what} failed: ${result.error.message}`);
  }
  if (result.data === null || result.data === undefined) {
    throw new Error(`${what} failed: no data returned`);
  }
  return result.data;
}

/**
 * Unwrap a `.maybeSingle()` read, where `data` is null when no row matched.
 * `unwrap` would report that as a failure.
 */
export function unwrapOptional<T>(result: DbResult<T>, what: string): T | null {
  if (result.error) {
    throw new Error(`${what} failed: ${result.error.message}`);
  }
  return result.data ?? null;
}

/**
 * Check a supabase-js mutation result that returns no representation
 * (no `.select()` — `data` is legitimately null): only the error matters.
 */
export function expectOk(
  result: { error: { message: string } | null },
  what: string,
): void {
  if (result.error) {
    throw new Error(`${what} failed: ${result.error.message}`);
  }
}

/**
 * PostgREST `or=` filter implementing keyset pagination over the composite
 * sort key `(timestampColumn, id) < (cursor.ts, cursor.id)` for DESC lists
 * (SPEC §7 cursor convention).
 */
export function keysetFilter(timestampColumn: string, cursor: Cursor): string {
  return `${timestampColumn}.lt.${cursor.ts},and(${timestampColumn}.eq.${cursor.ts},id.lt.${cursor.id})`;
}

/**
 * Escape LIKE/ILIKE wildcards in user-supplied search text so `q` matches
 * literally (used by the trgm-backed ilike filters). Strips PostgREST's `*`
 * wildcard first — PostgREST maps `*`→`%` at the URL layer BEFORE SQL, so a
 * backslash can't escape it; leaving it in let a user `*` over-match — then
 * backslash-escapes the SQL LIKE metacharacters.
 */
export function escapeLike(q: string): string {
  return q.replaceAll("*", "").replaceAll(/[\\%_]/g, String.raw`\$&`);
}

/** What people typed as the database's `unaccent` reads it, for a column that holds the words that way. */
export function withoutAccents(q: string): string {
  return q
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036F]/g, "")
    .replaceAll("œ", "oe")
    .replaceAll("Œ", "OE")
    .replaceAll("æ", "ae")
    .replaceAll("Æ", "AE")
    .replaceAll("’", "'");
}

/**
 * Sanitize user text for embedding in a PostgREST `or=(...)` logic tree as an
 * ilike value: strips the characters PostgREST's tree parser reserves
 * (quotes, backslashes, commas, parens) and the LIKE wildcards themselves —
 * none of which occur in the names/phones this filter targets — so the rest
 * matches literally.
 */
export function orIlikeValue(q: string): string {
  // Includes `*` — PostgREST's URL-level ilike wildcard (maps to `%`) — so a
  // user `*` can't over-match through the `name.ilike.*<q>*` filter.
  return q.replaceAll(/["\\%_(),*]/g, "");
}

/**
 * The Worker's execution context, or null where there isn't one (unit tests,
 * and any runtime that does not provide it). Reading it can throw, which is why
 * this exists rather than a property access at each call site.
 *
 * Used to hand best-effort background work to `waitUntil` so a slow or failing
 * side effect does not hold up (or fail) the caller's response.
 */
export function executionCtxOf(c: {
  executionCtx: { waitUntil(p: Promise<unknown>): void };
}): { waitUntil(p: Promise<unknown>): void } | null {
  try {
    return c.executionCtx;
  } catch {
    return null;
  }
}
