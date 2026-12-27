import { trimTrailingCharacters } from "@loonext/shared";

import type { Env } from "../env";
import { fetchWithDeadline } from "../http/deadline";
import {
  allowsRigTollFreeTestCall,
  outboundDestinationRefusal,
  restrictTelnyxBody,
  RIG_DESTINATION_REFUSED,
  RIG_ENDPOINT_REFUSED,
  telnyxRequestRefusal,
} from "../environments/policy";

/**
 * Typed fetch client for the Telnyx v2 REST API (SPEC §3, §4.3, §4.4).
 * Plain `fetch` — no SDK — bearer auth from TELNYX_API_KEY, JSON in/out.
 * Non-2xx responses become {@link TelnyxApiError} with the Telnyx error
 * codes surfaced, so callers can branch on carrier/vendor error codes
 * (e.g. 40300 opt-out blocks, 10DLC validation failures) without string
 * matching.
 *
 * The base URL is `api.telnyx.com` unless `env.TELNYX_API_BASE` overrides it
 * (refused in production; the E2E launch-pass harness points it at a fake —
 * D31 — and the rig at its guard — D142).
 */

/**
 * Not exported, on purpose (D142). A module holding its own copy of the host
 * is a module that keeps talking to Telnyx when the rig points this client
 * at the guard. Ask {@link telnyxUrl} instead; `base-url.test.ts` keeps the
 * host from reappearing elsewhere.
 */
const DEFAULT_TELNYX_API_BASE = "https://api.telnyx.com";

/** The Telnyx base this deployment talks to, without a trailing slash. */
function telnyxApiBase(env: Env): string {
  return trimTrailingCharacters(env.TELNYX_API_BASE ?? DEFAULT_TELNYX_API_BASE, "/");
}

/**
 * A Telnyx API URL. Joined as text rather than resolved with `new URL(path,
 * base)`, which drops a base path: the rig reaches its guard under a prefix on
 * the edge, and resolving `/v2/...` against that prefix would skip the guard.
 */
export function telnyxUrl(env: Env, path: string): URL {
  return new URL(`${telnyxApiBase(env)}${path}`);
}

/**
 * A URL of ours that Telnyx must fetch (MMS media, a recorded greeting).
 *
 * Unchanged unless TELNYX_MEDIA_PUBLIC_BASE is set: the rig's storage is not
 * on the internet, so its edge relays Telnyx's fetch, and the storage prefix
 * of a signed URL is swapped for the edge's media path.
 */
export function telnyxMediaUrl(env: Env, url: string): string {
  const base = env.TELNYX_MEDIA_PUBLIC_BASE;
  if (base === undefined) return url;
  const storage = `${trimTrailingCharacters(env.SUPABASE_URL, "/")}/storage/v1/`;
  return url.startsWith(storage) ? `${base}/${url.slice(storage.length)}` : url;
}

const WEBHOOK_URL_FIELDS = [
  "webhook_url",
  "webhook_failover_url",
  "webhookURL",
  "webhookFailoverURL",
] as const;

/**
 * The D142 seams, applied where every Telnyx-bound body passes rather than at
 * each place that builds one, so a new caller cannot forget them. With
 * neither variable set the body is returned as the same object, untouched.
 */
function withSeams(env: Env, body: unknown): unknown {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return body;
  }
  if (
    env.TELNYX_WEBHOOK_URL === undefined &&
    env.TELNYX_MEDIA_PUBLIC_BASE === undefined
  ) {
    return body;
  }
  const next: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  if (env.TELNYX_WEBHOOK_URL !== undefined) {
    for (const field of WEBHOOK_URL_FIELDS) {
      if (typeof next[field] === "string") next[field] = env.TELNYX_WEBHOOK_URL;
    }
  }
  if (typeof next.audio_url === "string") {
    next.audio_url = telnyxMediaUrl(env, next.audio_url);
  }
  if (Array.isArray(next.media_urls)) {
    next.media_urls = next.media_urls.map((url: unknown) =>
      typeof url === "string" ? telnyxMediaUrl(env, url) : url,
    );
  }
  return next;
}

/**
 * A dial, or any command on a leg. Every action is judged rather than only
 * `transfer`, because one call site sends whichever action it was handed.
 */
const CALL_PATH = /^\/v2\/calls(?:\/[^/]+\/actions\/[^/]+)?$/;
const DIAL_PATH = /^\/v2\/calls$/;
const MESSAGE_PATH = /^\/v2\/messages(?:\/|$)/;
const VERIFICATION_CODE_SUFFIX = "/verification_codes";

function asDestinations(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string");
  }
  return [];
}

/**
 * Who a request would make Telnyx call or text: a dial, a transfer or SIP
 * REFER, a message, or a hosted-number verification code (Telnyx texts or
 * calls the number).
 */
export function telnyxDestinations(options: {
  method: string;
  path: string;
  body?: unknown;
}): string[] {
  if (options.method !== "POST") return [];
  const body =
    options.body !== null && typeof options.body === "object"
      ? (options.body as Record<string, unknown>)
      : {};
  if (CALL_PATH.test(options.path)) {
    return [...asDestinations(body.to), ...asDestinations(body.sip_address)];
  }
  if (MESSAGE_PATH.test(options.path)) return asDestinations(body.to);
  if (options.path.endsWith(VERIFICATION_CODE_SUFFIX)) {
    return asDestinations(body.phone_numbers);
  }
  return [];
}

/**
 * Hard ceiling on a single Telnyx REST call. Without it a stalled Telnyx
 * endpoint would hang the caller up to the Worker's own wall-clock limit —
 * inside a webhook's waitUntil that silently burns the isolate; on a
 * user-facing route it hangs the request. A timeout surfaces as a normal
 * fetch abort the callers already handle (and, for provisioning, retry).
 */
export const TELNYX_TIMEOUT_MS = 20_000;

/** Telnyx answered, and the fault was on its side. */
const PASSING_STATUSES = new Set([500, 502, 503, 504]);

/**
 * How long a read waits before each further try. Only a GET is asked again:
 * repeating a command could dial, text or buy twice. A 429 is left out, because
 * more requests are what caused it, and so is a timeout, which has already used
 * its twenty seconds. A fault that outlasts these waits is thrown as before, so
 * a real outage still reaches PostHog.
 */
export const READ_RETRY_DELAYS_MS = [500, 2000] as const;

/** One entry of a Telnyx `{ errors: [...] }` body (their JSON:API-ish shape). */
export interface TelnyxErrorItem {
  code?: string;
  title?: string;
  detail?: string;
}

export class TelnyxApiError extends Error {
  /** HTTP status Telnyx returned. */
  readonly status: number;
  /** Parsed `errors` array (empty when the body was not parseable). */
  readonly errors: TelnyxErrorItem[];
  /** The Telnyx error codes, e.g. ['40300'] — the stable branching surface. */
  readonly codes: string[];

  constructor(status: number, errors: TelnyxErrorItem[], requestLabel: string) {
    const codes = errors
      .map((item) => item.code)
      .filter((code): code is string => typeof code === "string");
    const summary = errors
      .map((item) => [item.title, item.detail].filter(Boolean).join(": "))
      .filter((text) => text.length > 0)
      .join("; ");
    super(
      `Telnyx ${status} on ${requestLabel}${codes.length > 0 ? ` [codes ${codes.join(", ")}]` : ""}${summary ? ` — ${summary}` : ""}`,
    );
    this.name = "TelnyxApiError";
    this.status = status;
    this.errors = errors;
    this.codes = codes;
  }

  /** True when any error entry carries the given Telnyx code. */
  hasCode(code: string): boolean {
    return this.codes.includes(code);
  }
}

/**
 * #616 — is this failure a statement about the REQUEST, or about US?
 *
 * Five places in the call path treated "status < 500" as a definite refusal:
 * this leg is gone, this command will never work, stop trying. For most 4xx
 * that is right — a 404 on a call control id means the leg really has ended.
 *
 * A 429 is not one of them. It is caused by our AGGREGATE load against one
 * shared Telnyx account, which means it is caused by OTHER calls, and it says
 * nothing whatever about the leg in the request. Reading it as a refusal
 * inverted the meaning at every site: a technician's phone was marked dead
 * because the workspace next door was busy, and on an outbound call that hung
 * up on a live customer.
 *
 * A 408 joins it for the same reason — a timeout is an unanswered question, not
 * an answer.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO is invent a new branch. Every one of those
 * five sites already has a correct path for "we could not find out" — it is the
 * one they take on a 5xx — and "not now" belongs on it. A 429 and a 503 mean the
 * same thing to a caller: ask again, do not conclude.
 */
export function isDefiniteRefusal(cause: unknown): cause is TelnyxApiError {
  if (!(cause instanceof TelnyxApiError)) return false;
  if (cause.status >= 500) return false;
  // Rate limited, or timed out. Both are about the attempt, not the subject.
  return cause.status !== 429 && cause.status !== 408;
}

export function isEndedCall(cause: unknown): boolean {
  return cause instanceof TelnyxApiError && (cause.status === 404 || cause.hasCode("90018"));
}

export interface TelnyxRequestOptions {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Path under the API base, e.g. "/v2/number_orders". */
  path: string;
  /** Query string params, appended verbatim (caller writes `filter[...]` keys). */
  query?: Record<string, string>;
  /** JSON body; omitted entirely when undefined. */
  body?: unknown;
  /**
   * Telnyx `Idempotency-Key` header. On a repeated POST with the same key Telnyx
   * REPLAYS the first response instead of acting twice — the §4.3 backstop that
   * stops a crashed-then-retried number order from buying a second number.
   */
  idempotencyKey?: string;
  /**
   * Answer after one try, for a read made while somebody is on the line and
   * whose caller has its own way to try again.
   */
  once?: boolean;
}

/**
 * D142: the rig never sends an account-wide request. Exported for the raw
 * fetches that cannot go through telnyxRequest (a file download or upload).
 */
export function refuseAccountWide(env: Env, path: string, label: string): void {
  const refusal = telnyxRequestRefusal(env, { path });
  if (refusal) {
    throw new TelnyxApiError(
      403,
      [{ code: RIG_ENDPOINT_REFUSED, title: "Endpoint refused", detail: refusal }],
      label,
    );
  }
}

/**
 * Perform one Telnyx v2 API call. Returns the parsed JSON body (Telnyx wraps
 * results in `{ data: ... }`; callers type `T` accordingly), or `undefined`
 * for empty 2xx bodies (e.g. DELETE 204). Throws {@link TelnyxApiError} on any
 * non-2xx, and a plain Error on transport failure (fetch reject).
 */
export async function telnyxRequest<T = unknown>(
  env: Env,
  options: TelnyxRequestOptions,
): Promise<T> {
  const label = `${options.method} ${options.path}`;

  // D142: the rig's destination gate, then the endpoints the guard never
  // forwards from the rig. A refusal is the 403 the guard would have answered,
  // so each caller takes the path it already has for "Telnyx refused this",
  // and no request leaves.
  const dialBody = options.body as { to?: unknown; sip_address?: unknown } | undefined;
  for (const destination of telnyxDestinations(options)) {
    if (
      DIAL_PATH.test(options.path) && dialBody?.to === destination &&
      dialBody.sip_address === undefined && allowsRigTollFreeTestCall(env, destination)
    ) continue;
    const refusal = outboundDestinationRefusal(env, destination);
    if (refusal) {
      throw new TelnyxApiError(
        403,
        [{ code: RIG_DESTINATION_REFUSED, title: "Destination refused", detail: refusal.detail }],
        label,
      );
    }
  }
  refuseAccountWide(env, options.path, label);

  const url = telnyxUrl(env, options.path);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    url.searchParams.set(key, value);
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.TELNYX_API_KEY}`,
    Accept: "application/json",
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  const body = restrictTelnyxBody(env, options, withSeams(env, options.body));
  const send = () =>
    // Bound the call so a stalled Telnyx endpoint can't hang the request/isolate.
    fetchWithDeadline(
      url.toString(),
      {
        method: options.method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      TELNYX_TIMEOUT_MS,
    );
  let response = await send();
  if (options.method === "GET" && !options.once) {
    for (const delayMs of READ_RETRY_DELAYS_MS) {
      if (!PASSING_STATUSES.has(response.status)) break;
      await new Promise<void>((resolve) => { setTimeout(resolve, delayMs); });
      response = await send();
    }
  }

  if (!response.ok) {
    let errors: TelnyxErrorItem[] = [];
    try {
      const parsed = await response.json<{ errors?: unknown }>();
      if (Array.isArray(parsed.errors)) {
        errors = parsed.errors.filter(
          (item): item is TelnyxErrorItem =>
            item !== null && typeof item === "object",
        );
      }
    } catch {
      // Non-JSON error body — status alone still identifies the failure.
    }
    throw new TelnyxApiError(response.status, errors, label);
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (text.length === 0) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Telnyx returned unparseable JSON on ${label}`);
  }
}

export interface TelnyxUploadOptions {
  /** Path under the API base, e.g. "/v2/documents". */
  path: string;
  /** File bytes. */
  file: ArrayBuffer | Uint8Array | Blob;
  /** Filename part of the multipart body. */
  filename: string;
  /** MIME type of the file (e.g. "application/pdf"). */
  contentType: string;
  /** Extra text form fields (e.g. { document_type: 'loa' }). */
  fields?: Record<string, string>;
}

/**
 * Multipart sibling of {@link telnyxRequest} for `POST /v2/documents`
 * (PORTING.md §3.2) — the one Telnyx shape the JSON client doesn't cover.
 * Uses Workers-native `FormData`/`Blob`; deliberately sets NO `Content-Type`
 * header so `fetch` writes the multipart boundary itself. Same bearer auth and
 * {@link TelnyxApiError} contract as the JSON client.
 */
export async function telnyxUpload<T = unknown>(
  env: Env,
  options: TelnyxUploadOptions,
): Promise<T> {
  refuseAccountWide(env, options.path, `POST ${options.path}`);
  const url = telnyxUrl(env, options.path);
  const form = new FormData();
  const blob =
    options.file instanceof Blob
      ? options.file
      : new Blob([options.file], {
          type: options.contentType,
        });
  form.append("file", blob, options.filename);
  for (const [key, value] of Object.entries(options.fields ?? {})) {
    form.append(key, value);
  }

  // Bound the upload like telnyxRequest does — without a deadline a hung
  // Telnyx connection would pin the Worker request until the platform kills
  // it, never surfacing an honest failure.
  const response = await fetchWithDeadline(
    url.toString(),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.TELNYX_API_KEY}`,
        Accept: "application/json",
        // No Content-Type: fetch sets multipart/form-data + boundary.
      },
      body: form,
    },
    TELNYX_TIMEOUT_MS,
  );

  const label = `POST ${options.path}`;
  if (!response.ok) {
    let errors: TelnyxErrorItem[] = [];
    try {
      const parsed = await response.json<{ errors?: unknown }>();
      if (Array.isArray(parsed.errors)) {
        errors = parsed.errors.filter(
          (item): item is TelnyxErrorItem =>
            item !== null && typeof item === "object",
        );
      }
    } catch {
      // Non-JSON error body — status alone still identifies the failure.
    }
    throw new TelnyxApiError(response.status, errors, label);
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (text.length === 0) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Telnyx returned unparseable JSON on ${label}`);
  }
}
