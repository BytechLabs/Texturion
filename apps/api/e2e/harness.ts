/**
 * D31 launch-pass harness — orchestration.
 *
 * Boots the four fake vendor servers (Telnyx, Stripe, Amazon, JWKS), resolves the
 * REAL local Supabase from `supabase status`, and wires the REAL loonext-api
 * Worker (`app.fetch`) at them. Provides:
 *   - buildEnv()      → the Bindings object the Worker validates (env.ts)
 *   - service client  → supabase-js over the sb_secret_ key, for seed/assert
 *   - token(sub)      → a Supabase-shaped ES256 access token
 *   - call(...)       → app.fetch + waitUntil flush → { status, json }
 *   - injectTelnyx()  → sign (Ed25519) + POST /webhooks/telnyx + flush
 *   - injectStripe()  → sign (HMAC) + POST /webhooks/stripe + flush
 *   - sql()/seed      → docker psql fixtures under a unique run prefix
 *   - close()         → shut the fakes down
 *
 * `CALL_SESSIONS` is bound to the real CallSessionDO class (call-sessions.ts),
 * building its runtime from this env, so a call follows the same path through
 * the Durable Object that it does in production.
 *
 * Lives under apps/api/e2e/ ONLY; never imported by src/ (no mocks in product
 * code — the hard rule). The ONLY thing "faked" is the vendor HTTP boundary;
 * fetch is NOT stubbed, so supabase-js talks to the real 54321 PostgREST.
 */
import { execFileSync } from "node:child_process";

import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Stripe } from "stripe";

import { app } from "../src/index";
import { expectedIssuer } from "../src/auth/jwt";
import { generateVapidPair } from "../src/test/vapid-keys";
import { createCallSessions } from './call-sessions';
import type { CallSessionsDouble } from './call-sessions';
import { startFakeJwks } from './fake-jwks';
import type { JwksAuth } from './fake-jwks';
import { startFakeAmazon } from './fake-amazon';
import type { FakeAmazon, SentEmail } from './fake-amazon';
import { startFakeStripe } from './fake-stripe';
import type { FakeStripe } from './fake-stripe';
import { startFakeTelnyx } from './fake-telnyx';
import type { FakeTelnyx } from './fake-telnyx';

// Literal fallbacks (the CLI defaults) if `supabase status` cannot be parsed.
const FALLBACK_SUPABASE_URL = "http://127.0.0.1:54321";
const FALLBACK_SECRET_KEY = "sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz";
const DB_CONTAINER = "supabase_db_Loonext";
const STRIPE_WEBHOOK_SECRET = "whsec_e2e_launch_pass_secret";

interface SupabaseStatus {
  apiUrl: string;
  secretKey: string;
  dbContainer: string;
}

/** Isolated runs supply the API and database settings together. */
function resolveSupabase(): SupabaseStatus {
  const isolatedUrl = process.env.LOONEXT_E2E_SUPABASE_URL;
  const isolatedKey = process.env.LOONEXT_E2E_SUPABASE_SECRET_KEY;
  const isolatedContainer = process.env.LOONEXT_E2E_DB_CONTAINER;
  if (isolatedUrl || isolatedKey || isolatedContainer) {
    if (!isolatedUrl || !isolatedKey || !isolatedContainer) {
      throw new Error("An isolated E2E stack requires its Supabase URL, secret key, and database container");
    }
    return { apiUrl: isolatedUrl, secretKey: isolatedKey, dbContainer: isolatedContainer };
  }
  try {
    const out = execFileSync("npx", ["supabase", "status", "-o", "json"], {
      cwd: new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const parsed = JSON.parse(out) as Record<string, string>;
    const apiUrl = parsed.API_URL ?? parsed.api_url;
    const secretKey =
      parsed.SECRET_KEY ?? parsed.secret_key ?? parsed.SERVICE_ROLE_KEY;
    if (apiUrl && secretKey) return { apiUrl, secretKey, dbContainer: DB_CONTAINER };
  } catch {
    // fall through to literals
  }
  return { apiUrl: FALLBACK_SUPABASE_URL, secretKey: FALLBACK_SECRET_KEY, dbContainer: DB_CONTAINER };
}

export interface CallOptions {
  token?: string;
  companyId?: string;
  body?: unknown;
  idempotencyKey?: string;
  headers?: Record<string, string>;
}

export interface CallResult {
  status: number;
  json: unknown;
  text: string;
}

export type { SentEmail } from "./fake-amazon";

export interface Harness {
  env: Record<string, unknown>;
  supabaseUrl: string;
  db: SupabaseClient;
  telnyx: FakeTelnyx;
  stripe: FakeStripe;
  amazon: FakeAmazon;
  jwks: JwksAuth;
  /** What `env.CALL_SESSIONS` is: one real CallSessionDO per session id. */
  sessions: CallSessionsDouble;
  /**
   * Emails the Worker sent, as the fake Amazon received them (the same array
   * as `amazon.emails`). Reached through `SES_API_BASE`, so fetch is
   * never patched.
   */
  emails: SentEmail[];
  /** Unique per-run prefix for ids/emails so reruns are idempotent. */
  runId: string;
  /** Mint a Supabase-shaped access token for the given auth.users id. */
  token(sub: string): Promise<string>;
  /** app.fetch a /v1 (or any) request, flushing waitUntil before returning. */
  call(
    method: string,
    path: string,
    options?: CallOptions,
  ): Promise<CallResult>;
  /**
   * The Worker's own Response to a request built elsewhere, headers and all,
   * after its background work: for a real browser behind a local server.
   */
  fetch(request: Request): Promise<Response>;
  /** Sign + POST a Telnyx webhook event, flushing background work. */
  injectTelnyx(event: unknown): Promise<CallResult>;
  /** Sign + POST a Stripe webhook event, flushing background work. */
  injectStripe(event: Record<string, unknown>): Promise<CallResult>;
  /** Run raw SQL against the docker Postgres (seeding + assertions). */
  sql(text: string): string;
  /**
   * SQL that inserts a GoTrue-compatible `auth.users` row. A bare
   * `insert into auth.users(id,email,...)` is NOT enough — GoTrue's admin API
   * (getUserById, used by the notification pipeline) 404s/500s unless `aud`,
   * `role`, `instance_id`, `email_confirmed_at`, and the NOT-scannable token
   * text columns are set (empty strings, not NULL). The `on_auth_user_created`
   * trigger then creates public.profiles from raw_user_meta_data.display_name.
   */
  seedUserSql(id: string, email: string, displayName?: string): string;
  /**
   * SQL that removes a test company's audit rows. The audit log refuses
   * deletes and its rows block deleting the company and its members, so a
   * test whose actions are audited runs this before deleting them.
   */
  clearAuditSql(companyId: string): string;
  close(): Promise<void>;
}

/** A waitUntil-capturing ExecutionContext (testExecutionContext idiom). */
function makeCtx(): { ctx: ExecutionContext; flush: () => Promise<unknown> } {
  const tasks: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(p: Promise<unknown>) {
      tasks.push(p);
    },
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;
  // Drain iteratively: a flushed task may itself schedule more waitUntil work.
  return {
    ctx,
    flush: async () => {
      while (tasks.length > 0) {
        const batch = tasks.splice(0);
        await Promise.allSettled(batch);
      }
    },
  };
}

/** Ed25519 signature over `${timestamp}|${body}` (Telnyx webhook contract). */
async function signTelnyx(
  privateKey: CryptoKey,
  body: string,
): Promise<{ signature: string; timestamp: string }> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "Ed25519" },
      privateKey,
      new TextEncoder().encode(`${timestamp}|${body}`),
    ),
  );
  return { signature: Buffer.from(sig).toString("base64"), timestamp };
}

/** Where Node's fetch looks for the client that makes its requests. */
const NODE_HTTP_CLIENT = Symbol.for("undici.globalDispatcher.1");

const API_ORIGIN = "https://api.loonext.com";

/**
 * With LOONEXT_E2E_DATABASE_URL and LOONEXT_E2E_SIGN_IN_DATABASE_URL set, the server
 * signs in to Postgres itself, keeps files in R2 (a local one) and signs people in.
 */
async function startDirect(): Promise<{
  bindings: Record<string, unknown>;
  close: () => Promise<void>;
}> {
  const connectionString = process.env.LOONEXT_E2E_DATABASE_URL;
  const signInDatabase = process.env.LOONEXT_E2E_SIGN_IN_DATABASE_URL;
  if (!connectionString || !signInDatabase) return { bindings: {}, close: async () => {} };
  // Loading Miniflare puts its own HTTP client behind every fetch in this
  // process, and that one refuses Stripe's requests. Put Node's back.
  await fetch("data:,");
  const fetchedBy = Reflect.get(globalThis, NODE_HTTP_CLIENT) as unknown;
  const { Miniflare } = await import("miniflare");
  Reflect.set(globalThis, NODE_HTTP_CLIENT, fetchedBy);
  const local = new Miniflare({
    workers: [
      {
        config: {
          name: "files",
          compatibilityDate: "2026-06-01",
          manifest: {
            mainModule: "index.mjs",
            modulesRoot: "/",
            modules: { "index.mjs": { type: "esm", contents: "export default {}" } },
          },
          env: { FILES: { type: "r2", name: "files" } },
        },
      },
    ],
  });
  return {
    bindings: {
      SUPABASE_URL: API_ORIGIN,
      DB: { connectionString },
      FILES: await local.getR2Bucket("FILES"),
      AUTH_DB: { connectionString: signInDatabase },
    },
    close: () => local.dispose(),
  };
}

export async function startHarness(): Promise<Harness> {
  const { apiUrl, secretKey, dbContainer } = resolveSupabase();
  const [telnyx, stripe, amazon, jwks] = await Promise.all([
    startFakeTelnyx(),
    startFakeStripe(),
    startFakeAmazon(),
    startFakeJwks(),
  ]);

  const runId = `e2e_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  // The full Bindings object the Worker validates (env.ts). Non-vendor secrets
  // are the completeEnv()-style literals; vendor bases point at the fakes.
  // The VAPID pair is generated per run (vapid-keys.ts), not a committed literal.
  const vapid = generateVapidPair();
  const direct = await startDirect();
  const env: Record<string, unknown> = {
    SUPABASE_URL: apiUrl,
    ...direct.bindings,
    SUPABASE_SECRET_KEY: secretKey,
    SUPABASE_JWKS_URL: jwks.jwksUrl,
    SIGN_IN_KEYS: jwks.signInKeys,
    SIGN_IN_SECRET: `${crypto.randomUUID()} signs nobody in anywhere else`,
    TELNYX_API_KEY: "KEY_E2E_TELNYX",
    TELNYX_PUBLIC_KEY: telnyx.publicKeyB64,
    TELNYX_VOICE_CONNECTION_ID: "2000000000000000001",
    TELNYX_WEBRTC_CONNECTION_ID: "3000000000000000002",
    STRIPE_SECRET_KEY: "sk_test_e2e",
    STRIPE_WEBHOOK_SECRET,
    SES_REGION: "us-east-2",
    SES_ACCESS_KEY_ID: "e2e-sample-id",
    SES_SECRET_ACCESS_KEY: "e2e-sample-secret",
    APP_ORIGIN: "https://app.loonext.com",
    API_ORIGIN,
    EMAIL_FROM: "Loonext <notifications@loonext.com>",
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    STRIPE_STARTER_PRICE_ID: "price_starter_licensed_0001",
    STRIPE_PRO_PRICE_ID: "price_pro_licensed_0001",
    STRIPE_STARTER_OVERAGE_PRICE_ID: "price_starter_overage_0001",
    STRIPE_PRO_OVERAGE_PRICE_ID: "price_pro_overage_0001",
    STRIPE_US_FEE_PRICE_ID: "price_us_registration_0001",
    STRIPE_SMS_METER_EVENT_NAME: "sms_segments",
    TELNYX_API_BASE: telnyx.origin,
    STRIPE_API_BASE: stripe.origin,
    SES_API_BASE: amazon.origin,
  };
  const sessions = createCallSessions(env);
  env.CALL_SESSIONS = sessions.namespace;

  const db = createClient(apiUrl, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const issuer = expectedIssuer(env.SUPABASE_URL as string);
  const stripeSigner = new Stripe("sk_test_e2e_signer");

  async function call(
    method: string,
    path: string,
    options: CallOptions = {},
  ): Promise<CallResult> {
    const { ctx, flush } = makeCtx();
    const headers: Record<string, string> = { ...options.headers };
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.companyId) headers["X-Company-Id"] = options.companyId;
    if (options.idempotencyKey)
      {headers["Idempotency-Key"] = options.idempotencyKey;}
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    const request = new Request(`https://api.loonext.com${path}`, {
      method,
      headers,
      body,
    });
    const response = await app.fetch(request, env, ctx);
    const text = await response.text();
    await flush();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json, text };
  }

  async function fetchRaw(request: Request): Promise<Response> {
    const { ctx, flush } = makeCtx();
    const response = await app.fetch(request, env, ctx);
    // A 204 (a CORS preflight's answer) or 304 must be rebuilt with no body at all.
    const body = [204, 304].includes(response.status) ? null : await response.arrayBuffer();
    await flush();
    return new Response(body, { status: response.status, headers: response.headers });
  }

  async function injectTelnyx(event: unknown): Promise<CallResult> {
    const { ctx, flush } = makeCtx();
    const bodyText = JSON.stringify(event);
    const { signature, timestamp } = await signTelnyx(
      telnyx.privateKey,
      bodyText,
    );
    const request = new Request("https://api.loonext.com/webhooks/telnyx", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "telnyx-signature-ed25519": signature,
        "telnyx-timestamp": timestamp,
      },
      body: bodyText,
    });
    const response = await app.fetch(request, env, ctx);
    const text = await response.text();
    await flush();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json, text };
  }

  async function injectStripe(
    event: Record<string, unknown>,
  ): Promise<CallResult> {
    const { ctx, flush } = makeCtx();
    const bodyText = JSON.stringify(event);
    const header = stripeSigner.webhooks.generateTestHeaderString({
      payload: bodyText,
      secret: STRIPE_WEBHOOK_SECRET,
    });
    const request = new Request("https://api.loonext.com/webhooks/stripe", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": header,
      },
      body: bodyText,
    });
    const response = await app.fetch(request, env, ctx);
    const text = await response.text();
    await flush();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json, text };
  }

  function sql(text: string): string {
    return execFileSync(
      "docker",
      [
        "exec",
        "-i",
        dbContainer,
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-t",
        "-A",
      ],
      { input: text, encoding: "utf8" },
    );
  }

  return {
    env,
    supabaseUrl: env.SUPABASE_URL as string,
    db,
    telnyx,
    stripe,
    amazon,
    jwks,
    sessions,
    emails: amazon.emails,
    runId,
    token: (sub: string) => jwks.token({ sub, issuer }),
    seedUserSql: (id, email, displayName = "E2E User") =>
      `insert into auth.users
         (instance_id, id, aud, role, email,
          raw_user_meta_data, raw_app_meta_data,
          created_at, updated_at, email_confirmed_at,
          confirmation_token, recovery_token, email_change_token_new,
          email_change, email_change_token_current, phone_change,
          phone_change_token, reauthentication_token)
       values
         ('00000000-0000-0000-0000-000000000000', '${id}',
          'authenticated', 'authenticated', '${email}',
          '{"display_name":${JSON.stringify(displayName)}}'::jsonb,
          '{"provider":"email","providers":["email"]}'::jsonb,
          now(), now(), now(),
          '', '', '', '', '', '', '', '');`,
    clearAuditSql: (companyId) =>
      `begin;
       alter table public.audit_log disable trigger audit_log_append_only;
       delete from public.audit_log where company_id = '${companyId}';
       alter table public.audit_log enable trigger audit_log_append_only;
       commit;`,
    call,
    fetch: fetchRaw,
    injectTelnyx,
    injectStripe,
    sql,
    close: async () => {
      await Promise.allSettled([
        telnyx.close(),
        stripe.close(),
        amazon.close(),
        jwks.close(),
        direct.close(),
      ]);
    },
  };
}
