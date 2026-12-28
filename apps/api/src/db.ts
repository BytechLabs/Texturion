import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";

import { mendJson } from "@loonext/shared";

import {
  databaseOverloaded,
  DatabaseOverloadedError,
  markDatabaseOverloaded,
  markDatabaseReachable,
  markDatabaseUnreachable,
} from "./db-pressure";
import { runner } from "./db/connections";
import { answerFromDatabase, isRestRequest, maySave } from "./db/rest";
import type { Env } from "./env";
import { deadline, fetchWithDeadline } from "./http/deadline";
import { announceSaved } from "./live/outbox";
import { answerAdmin, isAdminRequest } from "./sign-in/admin";
import { signInOf } from "./sign-in/secrets";
import { answerFromFiles, isFileRequest } from "./storage/files";

/**
 * One client per isolate: `getEnv` memoizes the validated Env per bindings
 * object, so keying on it gives exactly one client per Worker isolate.
 */
const clients = new WeakMap<Env, SupabaseClient>();

/**
 * How long a single database call may take before it is abandoned.
 *
 * Not a latency budget — see the note at the call site. The other outbound
 * calls in this API use the same 10 s.
 */
export const DB_TIMEOUT_MS = 10_000;

/**
 * Whether a database response is the database saying it is out of room, rather
 * than saying no to one query.
 *
 * PostgREST answers 503 when it cannot get a connection or a schema cache and
 * 504 when the pool wait times out, and the gateway in front of it answers 502
 * or 504 for an upstream that is not there. A Postgres out-of-connections error
 * (SQLSTATE 53300) is the same condition reaching us through a stack that
 * reports it as a 500 with the code in the body, so that one body is read.
 *
 * So is the gateway running out of its own connections: Kong answers a bare
 * 500 {"message":"An unexpected error occurred"} when its workers cannot open
 * another upstream connection (the rig logged "512 worker_connections are not
 * enough" for every one). A query that failed carries a SQLSTATE `code`; this
 * has none, which is what tells the two apart.
 *
 * Every other 5xx is a failed query and stays an ordinary failure.
 */
export async function isDatabaseOverload(response: Response): Promise<boolean> {
  if ([502, 503, 504].includes(response.status)) return true;
  if (response.status !== 500) return false;
  try {
    const body = await response.clone().json<{
      code?: unknown;
      message?: unknown;
    } | null>();
    if (body?.code === "53300") return true;
    return body?.code === undefined && body?.message === GATEWAY_FAILURE_MESSAGE;
  } catch {
    return false;
  }
}

/** The sentence Kong puts in the body of a 500 it generated itself. */
const GATEWAY_FAILURE_MESSAGE = "An unexpected error occurred";

/** The caller's own signal, from .abortSignal(), rejects with an AbortError. */
function isCallerAbort(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "AbortError";
}

/** A deadline from AbortSignal.timeout rejects with a TimeoutError. */
function isDeadline(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "TimeoutError";
}

/** What is written, without the half emojis and zero characters Postgres refuses. */
function storable(input: RequestInfo | URL, init?: RequestInit): RequestInit | undefined {
  if (typeof init?.body !== "string" || input instanceof Request || !isRestRequest(new URL(input))) return init;
  const body = mendJson(init.body);
  return body === init.body ? init : { ...init, body };
}

/**
 * One request, answered by Postgres itself when the Worker has a way there
 * (the `DB` binding), and over HTTP when it hasn't. Files come from R2 the same
 * way (`FILES`), and questions about people from our own sign-in (`AUTH_DB`).
 */
async function ask(env: Env, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (input instanceof Request) return fetchWithDeadline(input, init, DB_TIMEOUT_MS);
  const url = new URL(input);
  const signIn = signInOf(env);
  if (signIn !== null && isAdminRequest(url)) return answerAdmin(signIn, url, init ?? {});
  if (env.DB === undefined) return fetchWithDeadline(input, init, DB_TIMEOUT_MS);
  const files = isFileRequest(url) ? env.FILES : undefined;
  if (files === undefined && !isRestRequest(url)) {
    return fetchWithDeadline(input, init, DB_TIMEOUT_MS);
  }
  const limit = deadline(DB_TIMEOUT_MS, init?.signal);
  const run = runner(env.DB.connectionString, limit.signal);
  try {
    if (files !== undefined) {
      return await answerFromFiles(env, files, { url, init: init ?? {} }, run);
    }
    const response = await answerFromDatabase(url, init ?? {}, run);
    if (response.ok && maySave(url, init ?? {})) await announceSaved(env);
    return response;
  } finally {
    limit.clear();
  }
}

/**
 * Supabase client for the Worker (SPEC §3, §10): talks to Supabase over HTTP
 * (PostgREST) with the `sb_secret_` key — zero Postgres connections consumed.
 * No session persistence or token refresh (there is no user session on the
 * server; the secret key is the credential), and `fetch` is resolved from the
 * runtime at call time, which is the Workers-safe transport (no Node sockets).
 * A response observer gets its own client so concurrent requests cannot share it.
 */
export function getDb(env: Env, observeResponse?: (response: Response) => void): SupabaseClient {
  const cached = observeResponse ? undefined : clients.get(env);
  if (cached) return cached;

  const client = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: async (input, init) => {
        /*
         * #251 — a DEADLINE, so a stalled pooler fails instead of hanging.
         *
         * A stalled database connection can hold up any request until the
         * caller disconnects. Bound the query and response body here.
         *
         * #251's third acceptance criterion is that crossing a ceiling
         * "produces a truthful failure rather than a hang". That is a property
         * of this line, not of a load test, which is why it can be fixed
         * before the ceiling itself is ever measured.
         *
         * TEN SECONDS, and the size is the argument. `docs/CAPACITY.md` §1
         * measured the hot queries on a seeded 50,000-conversation workspace:
         * 0.9 ms for the inbox list, under 1 ms for a thread, 39 ms for
         * `api_for_you`, 159 ms for the whole of `api_search`, and 282 ms for
         * the worst end-to-end figure before the index work landed. Ten
         * seconds is roughly thirty-five times the worst legitimate case, so
         * this cannot fire on a slow query — which is the failure that would
         * matter, because turning a working page into an error to prevent a
         * hang nobody has hit is the worse trade. It is a hang-breaker, not a
         * latency budget, and it matches the 10 s the other vendor calls use.
         *
         * The caller's own signal is PRESERVED rather than replaced. Supabase
         * passes one for `.abortSignal()`, and clobbering it would silently
         * un-cancel a request the caller had already given up on.
         */
        // The deadline stops with the response (http/deadline.ts), so a request
        // that has been answered leaves no timer running.
        // A request that has seen the database refuse stops asking it (db-pressure.ts).
        if (databaseOverloaded()) throw new DatabaseOverloadedError();
        let response: Response;
        try {
          response = await ask(env, input, storable(input, init));
        } catch (error) {
          if (isDeadline(error) && markDatabaseOverloaded()) {
            throw new DatabaseOverloadedError({ cause: error });
          }
          // Caller cancellation leaves database health unchanged. PostgREST
          // can retry transport failures before the API returns a 503.
          if (!isCallerAbort(error)) markDatabaseUnreachable();
          throw error;
        }
        if ((await isDatabaseOverload(response)) && markDatabaseOverloaded()) {
          throw new DatabaseOverloadedError();
        }
        markDatabaseReachable();
        observeResponse?.(response);
        return response;
      },
    },
  });
  if (!observeResponse) clients.set(env, client);
  return client;
}
