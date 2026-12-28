import { DEFAULT_LOCALE, handoverConfirmationKind, INTERNAL_ERROR_CODE } from "@loonext/shared";

import { makeTranslate } from '@/i18n/translate';
import type { Translate } from '@/i18n/translate';
import { recordClientError } from "@/lib/observability/recent-errors";

import { ApiError, parseErrorBody } from "./error";
import type { ProofAnswer, ProofDemand } from "./proof";

/**
 * Environment-free API client factory (G12). The singleton in `client.ts`
 * wires it to the real base URL and Supabase session; tests construct their
 * own with a stubbed token getter and `fetch`.
 */
export interface ApiClientConfig {
  baseUrl: string;
  /**
   * Resolve the current Supabase access token; null = signed out. It throws
   * auth-js's AuthRetryableFetchError when a refresh was lost to the network.
   */
  getAccessToken: () => Promise<string | null>;
  /**
   * A fresh token to replace one the API refused, or null when the session is
   * over. It throws when that could not be found out.
   */
  renewAccessToken?: (refused: string) => Promise<string | null>;
  /** The API will not accept this session again. */
  onSessionEnded?: () => void;
  /** Asks for the proof a refusal names. */
  askForProof?: (demand: ProofDemand) => Promise<ProofAnswer | null>;
  /** Injectable fetch for tests; defaults to the global. */
  fetch?: typeof fetch;
  /**
   * #228 — the reader's words, injected like everything else this client
   * needs. Every sentence a failure carries comes through it: the server's own
   * key, or its code when the reader doesn't read English (`parseErrorBody`).
   *
   * It has to follow the reader, because the client is constructed once at
   * module load, before anybody's locale is known (`i18n/reader.ts`).
   */
  t?: Translate;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** X-Company-Id — required on every route except the company-exempt three (SPEC §7). */
  companyId?: string;
  /** JSON body (mutually exclusive with formData). */
  body?: unknown;
  /** Multipart body (CSV import). */
  formData?: FormData;
  /** Idempotency-Key header (sends, compose, provision — SPEC §7). */
  idempotencyKey?: string;
  /** Query string parameters; undefined values are dropped. */
  searchParams?: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
  /** The answer is a file, so it comes back as the Response itself. */
  isFile?: boolean;
}

export type ApiRequest = <T>(path: string, options?: RequestOptions) => Promise<T>;

/** A `.` or `..` path segment, which the URL parser would resolve into another route. */
const DOT_SEGMENT = /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i;

/** Whose token this is, or null when it can't be read. */
function personOf(token: string): string | null {
  try {
    const claims = (token.split(".")[1] ?? "").replaceAll("-", "+").replaceAll("_", "/");
    const { sub } = JSON.parse(atob(claims)) as { sub?: unknown };
    return typeof sub === "string" ? sub : null;
  } catch {
    return null;
  }
}

export function createApiClient(config: ApiClientConfig): ApiRequest {
  const fetchImpl = config.fetch ?? fetch;
  const baseUrl = config.baseUrl.replace(/\/$/, "");

  async function send<T>(
    path: string,
    options: RequestOptions,
    asker: { person?: string | null },
  ): Promise<T> {
    // Resolved per request, never at module load: `makeTranslate` comes from a
    // `"use client"` module, and calling a client reference while rendering on
    // the server is a build failure rather than a fallback.
    const t = config.t ?? makeTranslate(DEFAULT_LOCALE);

    if (DOT_SEGMENT.test(path.split(/[?#]/, 1)[0] ?? "")) {
      throw new ApiError("not_found", t("misc.notFoundHeading"), 404);
    }

    let token: string | null;
    try {
      token = await config.getAccessToken();
    } catch (error) {
      // auth-js wraps a failed fetch and a 5xx from /token in this one error.
      if (error instanceof Error && error.name === "AuthRetryableFetchError") {
        throw new ApiError(INTERNAL_ERROR_CODE, t("misc.apiServerError"), 0);
      }
      throw error;
    }
    if (!token) {
      throw new ApiError("unauthorized", t("misc.apiSignedOut"), 401);
    }
    // Another tab may have signed somebody else in while the code was being entered.
    const person = personOf(token);
    asker.person ??= person;
    if (asker.person !== person) {
      throw new ApiError("unauthorized", t("misc.apiSignedOut"), 401);
    }

    const url = new URL(baseUrl + path);
    if (options.searchParams) {
      for (const [key, value] of Object.entries(options.searchParams)) {
        if (value !== undefined) url.searchParams.set(key, String(value));
      }
    }

    // Injected at build time from package.json (next.config.ts), so it cannot
    // drift from the build it describes the way a hand-maintained constant can.
    const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION;

    const headers: Record<string, string> = {
      // #236: which app is calling, so the signed-in-devices list can say
      // "Web browser" instead of guessing from a user agent string. Set here
      // rather than per-call — a request that skipped it would show up in
      // somebody's security screen as an unrecognised device.
      "X-Client": "web",
    };
    // #339: which build. Set here for the same reason as X-Client — a request
    // that skipped it would report as "no version", which is the bucket a
    // floor blocks. Omitted rather than sent empty when the build has no
    // version, so "we do not know" stays distinguishable from a claim.
    if (APP_VERSION) headers["X-App-Version"] = APP_VERSION;
    if (options.companyId) headers["X-Company-Id"] = options.companyId;
    if (options.idempotencyKey) {
      headers["Idempotency-Key"] = options.idempotencyKey;
    }

    let body: BodyInit | undefined;
    if (options.formData) {
      body = options.formData; // browser sets the multipart boundary
    } else if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    const sendAs = (accessToken: string) =>
      fetchImpl(url.toString(), {
        method: options.method ?? "GET",
        headers: { ...headers, Authorization: `Bearer ${accessToken}` },
        body,
        signal: options.signal,
      });

    let response = await sendAs(token);
    if (response.status === 401 && config.renewAccessToken) {
      // Also what a device with a slow clock gets for an expired token, so one
      // renewal decides whether the session itself is over. The API refused
      // before doing anything, so sending again cannot repeat an action.
      let renewed: string | null | undefined;
      try {
        renewed = await config.renewAccessToken(token);
      } catch {
        // Offline. The next request asks again.
      }
      if (renewed) response = await sendAs(renewed);
      if (renewed === null || (renewed && response.status === 401)) config.onSessionEnded?.();
    }

    if (options.isFile && response.ok) return response as T;
    if (response.status === 204) {
      return undefined as T;
    }

    let payload: unknown = null;
    const text = await response.text();
    if (text.length > 0) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }

    if (!response.ok) {
      const error = parseErrorBody(response.status, payload, t);
      // #253: every API failure the app ever sees passes through here, which
      // makes this the one place a recent-errors ring can be filled without
      // asking three hundred call sites to remember. The method and path go in
      // with it — "500" alone cannot be looked up, and `/v1/messages/send 500`
      // can be found in the logs in one search.
      recordClientError(
        `${options.method ?? "GET"} ${path} ${response.status} ${error.code}`,
      );
      throw error;
    }
    return payload as T;
  }

  return async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    let given: string | undefined;
    const asker = {};
    for (;;) {
      try {
        return await send<T>(path, options, asker);
      } catch (error) {
        if (!(error instanceof ApiError) || !error.prove || !options.companyId) throw error;
        const kind = handoverConfirmationKind(error.code);
        // The proof just given was not enough. Asking for the same one again would never end.
        if (kind === null || kind === given) throw error;
        const answer = await config.askForProof?.({
          kind,
          action: error.prove,
          companyId: options.companyId,
        });
        if (!answer) throw error;
        if (answer !== true) throw new ApiError(error.code, answer, error.status);
        given = kind;
      }
    }
  };
}
