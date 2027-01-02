import { DEFAULT_LOCALE, ERROR_CODES, INTERNAL_ERROR_CODE } from '@loonext/shared';
import type { ApiErrorCode } from '@loonext/shared';

import { makeTranslate } from '@/i18n/translate';
import type { MessageKey, Translate } from '@/i18n/translate';

/**
 * Typed error for every non-2xx API response (SPEC §7 envelope
 * `{ error: { code, message } }`, optionally with a catalogue key and values.
 * `code` is one of the stable SPEC codes, or `internal_error` for a 5xx /
 * unparseable body. `message` is the backwards-compatible customer-facing
 * sentence (G10: what happened + what to do).
 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  /**
   * #555 — the server's own reference for this failure, when it sent one.
   *
   * Only 5xx bodies carry it. Both phones already showed it and web did not,
   * so the one client a founder is most likely to be looking at during an
   * incident was the one that could not quote the line to search for.
   */
  readonly requestId?: string;

  readonly messageVars?: Readonly<Record<string, string>>;

  /** The server's own English, for code that reads it. `message` is for the reader. */
  readonly serverMessage?: string;

  /** What has to be proved before the server does this. See lib/api/proof.ts. */
  readonly prove?: string;

  /** The one word a route answers its own page with, in place of a sentence. See lib/api/app-requests.ts. */
  readonly refused?: string;

  constructor(
    code: ApiErrorCode,
    message: string,
    status: number,
    requestId?: string,
    messageVars?: Readonly<Record<string, string>>,
    serverMessage?: string,
    prove?: string,
    refused?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.requestId = requestId;
    this.messageVars = messageVars;
    this.serverMessage = serverMessage;
    this.prove = prove;
    this.refused = refused;
  }

  /**
   * Whether an automatic retry could ever succeed. Auth, validation, role,
   * and state-conflict failures are deterministic — retrying wastes requests.
   */
  get retryable(): boolean {
    return this.code === INTERNAL_ERROR_CODE || this.code === "rate_limited";
  }
}

const KNOWN_CODES = new Set<string>([...ERROR_CODES, INTERNAL_ERROR_CODE]);

/**
 * A field name in front of a sentence we wrote: "requested_area_code: 613 is…".
 * The schema library's own wording ("Invalid input: expected string") keeps its
 * field name, which is the only part of it that says what to fix.
 */
const FIELD_NAME_BEFORE_SENTENCE =
  /(^|; )[a-z_][\w.]*: (?=[A-Z\d])(?!Invalid |Too |Unrecognized |Expected |Required)/g;

/** Drops internal field names from the server's English, for display. */
function withoutFieldNames(message: string): string {
  return message.replaceAll(FIELD_NAME_BEFORE_SENTENCE, "$1").replaceAll(".; ", ". ");
}

/**
 * Parse a failed response body into an ApiError. Tolerates non-envelope
 * bodies (proxies, panics): anything unparseable becomes `internal_error`
 * with a calm generic sentence.
 *
 * #228: the SERVER's `message` reaches an English reader without its internal
 * field names, and only an English reader. See `readerFacing` below — the
 * server composes in one language, and a sentence the reader cannot use is not
 * a message.
 *
 * `t` is resolved at CALL time rather than at module load: this file is
 * imported by modules a server component may pull in, and `makeTranslate` is a
 * client reference — calling one while rendering on the server is a build
 * failure, not a fallback.
 */
/**
 * The sentence this reader can actually use.
 *
 * The API writes one English sentence per call site — 370 of them — and they
 * are specific in a way no per-code sentence can be: "No such API key", "This
 * company already has a subscription". An English-reading crew keeps every one
 * of them, unchanged.
 *
 * A member reading in French does not, and the comparison that decides this is
 * not against that sentence as READ. It is against that sentence as MET by
 * somebody who does not read English, which carries nothing but the fact that
 * something failed — in the moment of the product with the least patience for
 * it, on a workspace we sell to Quebec on purpose. The code's own sentence in
 * their language is less specific and strictly more informative.
 *
 * So this only ever replaces a sentence the reader could not use. It is not the
 * end state: the codes whose message is an INSTRUCTION rather than a
 * description — `conflict`, `validation_failed` — want the server to emit an
 * optional message key beside its text so each site can opt in without
 * flattening. This is the floor under that, not a substitute for it.
 */
function readerFacing(
  code: ApiErrorCode,
  serverMessage: string,
  t: Translate,
  requestId?: string,
  messageKey?: string,
  messageVars?: Record<string, string>,
): string {
  const keyed = messageKey
    ? t(messageKey as MessageKey, messageVars)
    : undefined;
  // A refused webhook address arrives as the key alone, and its screen translates it.
  const isKeyItself = t(serverMessage as MessageKey) !== serverMessage;
  const sentence = keyed && keyed !== messageKey
    ? keyed
    : (t.locale === DEFAULT_LOCALE || isKeyItself
      ? withoutFieldNames(serverMessage)
      : t(`apiErrors.${code}`));
  // Only on a 5xx, which is the only body that carries one. Appending a
  // reference to a 422 that already names the wrong field would be noise on
  // copy that is doing its job.
  if (!requestId) return sentence;
  return t("apiErrors.withReference", { message: sentence, id: requestId });
}

export function parseErrorBody(
  status: number,
  body: unknown,
  t: Translate = makeTranslate(DEFAULT_LOCALE),
): ApiError {
  if (typeof body === "object" && body !== null && "error" in body) {
    const inner = (body).error;
    if (
      typeof inner === "object" &&
      inner !== null &&
      "code" in inner &&
      "message" in inner &&
      typeof (inner as { code: unknown }).code === "string" &&
      typeof (inner as { message: unknown }).message === "string"
    ) {
      const {code} = (inner as { code: string });
      const {message} = (inner as { message: string });
      const rawId = (inner as { request_id?: unknown }).request_id;
      const requestId = typeof rawId === "string" && rawId.length > 0 ? rawId : undefined;
      const rawKey = (inner as { message_key?: unknown }).message_key;
      const messageKey = typeof rawKey === "string" && rawKey.length > 0
        ? rawKey
        : undefined;
      const rawVars = (inner as { message_vars?: unknown }).message_vars;
      const messageVars = typeof rawVars === "object" && rawVars !== null
        ? Object.fromEntries(
            Object.entries(rawVars).filter(
              (entry): entry is [string, string] => typeof entry[1] === "string",
            ),
          )
        : undefined;
      const rawProve = (inner as { prove?: unknown }).prove;
      const errorCode = KNOWN_CODES.has(code) ? (code as ApiErrorCode) : INTERNAL_ERROR_CODE;
      return new ApiError(
        errorCode,
        readerFacing(
          errorCode,
          message,
          t,
          requestId,
          messageKey,
          messageVars,
        ),
        status,
        requestId,
        messageVars,
        message,
        typeof rawProve === "string" ? rawProve : undefined,
      );
    }
  }
  const refused = typeof body === "object" && body !== null && "refused" in body ? body.refused : undefined;
  return new ApiError(
    INTERNAL_ERROR_CODE,
    t("misc.apiServerError"),
    status,
    undefined,
    undefined,
    undefined,
    undefined,
    typeof refused === "string" ? refused : undefined,
  );
}
