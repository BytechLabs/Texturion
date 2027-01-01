import type { LiveRoomDO } from "./live/room";
import { isTollFreeDestination, trimTrailingCharacters } from "@loonext/shared";
import { z } from "zod";

import { deployPostureRefusals } from "./environments/policy";
import { inUse } from "./moving";
import type { FilesToBringBack } from "./auth/support-requests";
import type { RemovedFiles } from "./storage/removal";

/**
 * The Workers rate-limiting binding surface (wrangler's "ratelimit" unsafe
 * binding — not importable from a package, so typed here). `success: false`
 * means the key is over its configured limit for the current period.
 */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

const rateLimiterSchema = z.custom<RateLimiter>(
  (value) => typeof (value as RateLimiter | null | undefined)?.limit === "function",
);

/**
 * Calls v3 (#170, docs/CALLS-V3.md §2.1): the CallSessionDO namespace. Typed
 * via the same z.custom pattern as rateLimiterSchema — the envSchema strips
 * unknown keys, so a binding added to a TS type alone would be silently
 * discarded. Declared .optional() because required would break every existing
 * test env fixture / completeEnv; the webhook router and live-calls routes
 * guard at runtime and fail loudly (an exception) if it is absent in production.
 */
const callSessionsSchema = z.custom<DurableObjectNamespace>(
  (value) => typeof (value as DurableObjectNamespace | null | undefined)?.idFromName === "function",
);

/**
 * #214: the Cloudflare Workers AI binding surface — the narrow slice the
 * task-enrichment path uses (a single text-generation `run`). Typed locally (not
 * from the strict global `Ai` union) so we depend only on `.run(model, inputs)`
 * and treat every model output as untrusted `unknown` (parsed + schema-validated
 * downstream). The envSchema strips unknown keys, so the z.custom is required.
 */
export interface WorkersAi {
  run(
    model: string,
    inputs: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
}

/** The rooms live updates go out from, one Durable Object for each workspace. */
const liveRoomsSchema = z.custom<DurableObjectNamespace<LiveRoomDO>>(
  (value) => typeof (value as DurableObjectNamespace | null | undefined)?.idFromName === "function",
);

/** A Hyperdrive binding: a pooled way to one Postgres sign-in. */
export interface HyperdriveBinding {
  connectionString: string;
}

const hyperdriveSchema = z.custom<HyperdriveBinding>(
  (value) => typeof (value as HyperdriveBinding | null | undefined)?.connectionString === "string",
);

const filesSchema = z.custom<R2Bucket>(
  (value) => typeof (value as R2Bucket | null | undefined)?.put === "function",
);

const removedFilesSchema = z.custom<Queue<RemovedFiles>>(
  (value) => typeof (value as Queue | null | undefined)?.send === "function",
);

const filesBackSchema = z.custom<Queue<FilesToBringBack>>(
  (value) => typeof (value as Queue | null | undefined)?.sendBatch === "function",
);

const workersAiSchema = z.custom<WorkersAi>(
  (value) => typeof (value as WorkersAi | null | undefined)?.run === "function",
);

/**
 * An origin URL with any trailing slash stripped. Browsers send the `Origin`
 * request header WITHOUT a trailing slash, so origin-equality checks (CORS:
 * `origin === APP_ORIGIN`, the contact-form allow-list) silently reject every
 * request if a config value carries one — and `z.url()` happily accepts
 * `https://app.loonext.com/`. Normalizing here, where every origin var flows
 * through, makes a stray slash a non-issue instead of a total outage.
 */
const originUrl = () => z.url().transform((value) => trimTrailingCharacters(value, "/"));

/**
 * Every binding the api Worker requires (SPEC §10). All of these are Worker
 * encrypted secrets in production (`wrangler secret put`) and `.dev.vars`
 * entries locally — see .dev.vars.example.
 */
const envSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_SECRET_KEY: z.string().min(1),
  SUPABASE_JWKS_URL: z.url(),
  /**
   * Lou's read-only way into the database (ai/lou-reader.ts). BOTH OPTIONAL,
   * and that is the switch: with either unset Lou cannot read the database at
   * all. There is no fallback to the server's own connection.
   *
   * LOU_DB is a Hyperdrive binding that signs in to Postgres as `lou_reader`,
   * with query caching OFF: a cached answer would be handed to the next
   * workspace that asked the same question. LOU_PASS_SIGNING_KEY signs the
   * pass that names the one workspace, and the database holds the same key to
   * check it (lou_private.pass_keys).
   */
  LOU_DB: hyperdriveSchema.optional(),
  LOU_PASS_SIGNING_KEY: z.string().min(1).optional(),
  /**
   * The server's own way into Postgres, as `api_server`, with query caching OFF:
   * a screen has to show what was saved a moment ago. Unset, database calls go
   * over HTTP to SUPABASE_URL instead (db.ts).
   */
  DB: hyperdriveSchema.optional(),
  /**
   * Every stored file, one R2 bucket with the old bucket's name first in each
   * key. Needs `DB`, which holds the list of them (storage/files.ts). Unset,
   * files go over HTTP to SUPABASE_URL instead.
   */
  FILES: filesSchema.optional(),
  /**
   * With FILES: where files are handed in to be deleted. The keeper Worker reads it and
   * keeps a locked copy for 90 days (src/keeper). Production deletes no file without it.
   */
  REMOVED_FILES: removedFilesSchema.optional(),
  /** To the keeper: files of a workspace that support brought back (D337). */
  FILES_BACK: filesBackSchema.optional(),
  /**
   * Sign-in's own way into Postgres, as `auth_server`, with query caching OFF. It can
   * run the functions in the `sign_in` schema and read no table. Unset, people sign in
   * at SUPABASE_URL instead (sign-in/routes.ts).
   */
  AUTH_DB: hyperdriveSchema.optional(),
  /**
   * With AUTH_DB: a JSON list of private P-256 keys, each a JWK with a `kid`. The first
   * signs access tokens. Keep an old one after it for an hour when putting in a new one.
   */
  SIGN_IN_KEYS: z.string().min(1).optional(),
  /**
   * With AUTH_DB: what passwords, refresh tokens and authenticator secrets are protected
   * with besides the database. Changing it signs everybody out and undoes every password.
   */
  SIGN_IN_SECRET: z.string().min(32).optional(),
  /** "Continue with Google". Both, or the button says it isn't available. */
  GOOGLE_SIGN_IN_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_SIGN_IN_CLIENT_SECRET: z.string().min(1).optional(),
  TELNYX_API_KEY: z.string().min(1),
  TELNYX_PUBLIC_KEY: z.string().min(1),
  /**
   * The Telnyx Call-Control application id (a.k.a. voice "connection"), created
   * once at account setup, that per-company numbers are bound to for inbound
   * voice — the target of the missed-call text-back's Call-Control webhooks.
   * Enabling voice on an SMS-only number points its voice settings at this app.
   */
  TELNYX_VOICE_CONNECTION_ID: z.string().min(1),
  /**
   * D43 (#135): the shared WebRTC CREDENTIAL connection per-member telephony
   * credentials are minted on (browser softphone identities). Optional so
   * dev/test boot without it — the token endpoint 503s honestly when unset.
   */
  TELNYX_WEBRTC_CONNECTION_ID: z.string().min(1).optional(),
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1),
  STRIPE_OWNER_PORTAL_CONFIG_ID: z.string().startsWith("bpc_").optional(),
  STRIPE_PAYMENT_INVOICES_PORTAL_CONFIG_ID: z.string().startsWith("bpc_").optional(),
  /**
   * #224/D133: the signing secret for the CONNECT endpoint — events about a
   * customer's own Stripe account rather than about ours.
   *
   * Stripe registers "events on your account" and "events on connected
   * accounts" as separate endpoints with separate secrets, even when both point
   * at the same URL, so text-to-pay needs a second one. Optional, and that is
   * deliberate: unset means the Worker refuses connected-account deliveries
   * exactly as it did before this feature existed, rather than starting up in a
   * state where it would accept them unverified.
   */
  STRIPE_CONNECT_WEBHOOK_SECRET: z.string().min(1).optional(),
  /**
   * The git SHA this Worker was built from — stamped by the Deploy workflow
   * (`wrangler deploy --var GIT_SHA:<head_sha>`) and sent with every PostHog
   * exception and event as `release`, so a production error maps to the exact
   * commit that shipped it. Optional: local dev, tests, and a manual
   * `wrangler deploy` boot without it, and the release is simply untagged
   * rather than the Worker failing to start.
   */
  GIT_SHA: z.string().min(1).optional(),
  GEOCODER_PROVIDER: z.literal("none").optional(),
  /**
   * Set to "1" only in `.dev.vars`, which nothing but `wrangler dev` loads, to
   * mark this Worker as somebody's laptop. It silences crash reporting: a local
   * failure is already on the terminal in front of the person causing it, and a
   * developer mid-migration produces errors that read exactly like a production
   * incident in the issue stream.
   *
   * Deliberately a POSITIVE marker rather than inferring local from a missing
   * GIT_SHA: a manual `wrangler deploy` also has no SHA, and inferring would
   * silently take production's error reporting down with it. Absent means
   * report.
   */
  LOCAL_DEV: z.literal("1").optional(),
  /**
   * D142: which deployment this Worker is. The deploy workflow stamps
   * `production` beside GIT_SHA, the rig sets `rig`, and unset means `local`
   * (wrangler dev, CI, the e2e harness).
   *
   * Only `src/environments/` reads it (scripts/check-deploy-env-branches.mjs),
   * and that module may only ADD restrictions, so no value relaxes a runtime
   * rule. A missing value runs as local, without production's start-up
   * refusals, which is why every deploy path stamps it. An unknown value fails
   * validation rather than falling back to something permissive.
   */
  DEPLOY_ENV: z.enum(["local", "rig", "production"]).optional(),
  /**
   * D142 rig mode only: the numbers the rig may text, dial, and accept calls
   * and texts from. Comma- or space-separated E.164, generated from the guard's
   * live listing and never committed. Unset in rig mode means every number is
   * refused. Production ignores it, and a Worker with no DEPLOY_ENV refuses to
   * start with it set: there it means a rig configuration lost its flag.
   */
  RIG_OWNED_E164: z.string().min(1).optional(),
  /** A single automated toll-free destination for the rig's voice check. */
  RIG_QA_TOLL_FREE_CALL: z.string().refine(isTollFreeDestination).optional(),
  /**
   * D142 rig mode only: the robot's webhook sink. Customer webhooks are
   * delivered to this origin and nowhere else; unset in rig mode means none
   * are delivered. Refused without DEPLOY_ENV, like RIG_OWNED_E164.
   */
  RIG_ROBOT_WEBHOOK_ORIGIN: originUrl().optional(),
  APP_ORIGIN: originUrl(),
  /** Public origin of THIS Worker (webhook callback URLs, e.g. Telnyx profiles). */
  API_ORIGIN: originUrl(),
  /**
   * Canonical MARKETING origin (D27 host split), e.g. `https://loonext.com`.
   * The public /contact form is served from here, a DIFFERENT origin than the
   * app (APP_ORIGIN = app.loonext.com), so the contact CORS must allow it or
   * every real submission is blocked. Optional: unset (single-host dev/deploy,
   * where marketing is same-origin with APP_ORIGIN) falls back to APP_ORIGIN.
   */
  SITE_ORIGIN: originUrl().optional(),
  /** The sender, e.g. `Loonext <noreply@loonext.com>`. Amazon's key may use no other. */
  EMAIL_FROM: z.string().min(1),
  /**
   * #252: the separate sender for mail a customer cannot afford to miss.
   * Optional — unset falls back to EMAIL_FROM and nothing changes. Setting it
   * requires a second authenticated subdomain, which is a DNS action.
   */
  EMAIL_FROM_CRITICAL: z.string().min(1).optional(),
  /**
   * Reply-To stamped on EVERY send (email-hardening: alert copy says
   * "just reply to this email", so replies must land in a monitored inbox
   * rather than the unmonitored sender). Production sets it to
   * `support@loonext.com` (docs/deploy/10-email-inbox.md routes that address).
   *
   * OPTIONAL, but unset no longer means NO Reply-To (#252): `email/send.ts` falls
   * back to the shared SUPPORT_EMAIL. It used to send none, which quietly made
   * five customer-facing emails false — including the workspace-deletion pair,
   * whose only stated way to undo an irreversible close is to reply. Whether
   * that instruction worked depended on whether somebody had wired a secret,
   * and nothing failed or warned when they had not.
   *
   * So this variable now OVERRIDES a working default rather than enabling the
   * feature. Set it when support is routed somewhere other than support@.
   * Per-send `replyTo` (contact form → submitter) still overrides both.
   */
  EMAIL_REPLY_TO: z.string().min(1).optional(),
  /** Amazon SES, which sends every email (D266). The key may only send email. */
  SES_REGION: z.string().regex(/^[a-z]{2}(-[a-z]+)+-\d$/),
  SES_ACCESS_KEY_ID: z.string().min(1),
  SES_SECRET_ACCESS_KEY: z.string().min(1),
  /** The password Amazon sends with each bounce and complaint. Unset refuses them all. */
  SES_EVENTS_KEY: z.string().min(32).optional(),
  /**
   * Cloudflare Turnstile SECRET key for server-side verification on the
   * public POST /contact endpoint (the sibling of the web app's
   * NEXT_PUBLIC_TURNSTILE_SITE_KEY). OPTIONAL: unset = the endpoint relies on
   * its honeypot + rate limits + daily cap only and requires no token.
   */
  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
  /**
   * A Turnstile widget used only by the website "Text us" button. Both or
   * neither: with one missing the button shares the sign-in captcha.
   */
  TURNSTILE_WIDGET_SITE_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  TURNSTILE_WIDGET_SECRET_KEY: z.string().min(1).optional(),
  /**
   * Web Push VAPID key pair as Worker secrets (SPEC §8). Standard encoding
   * (`npx web-push generate-vapid-keys`): base64url uncompressed P-256 point
   * (65 bytes) and base64url private scalar (32 bytes).
   */
  VAPID_PUBLIC_KEY: z.string().min(1),
  VAPID_PRIVATE_KEY: z.string().min(1),
  /**
   * #151 native device push: the Firebase service-account key JSON
   * (project_id + client_email + private_key) used for FCM HTTP v1 sends to
   * registered Android/iOS devices (notifications/fcm.ts). OPTIONAL so deploys
   * stay green until the founder provisions Firebase: unset, every native send
   * is a logged no-op — Web Push is unaffected.
   */
  FCM_SERVICE_ACCOUNT_JSON: z.string().min(1).optional(),
  /**
   * #245/D137 — two-way Google Calendar and Microsoft 365 connectors.
   *
   * Optional as a group so ordinary local/test deployments boot without a
   * provider application. Connector routes fail closed as "not configured"
   * unless the selected provider pair and both encryption settings exist.
   * OAuth refresh tokens are never stored with these secrets or in plaintext:
   * `CALENDAR_TOKEN_ENCRYPTION_KEYS` is a JSON object of
   * `{ "version": "base64url-32-byte-AES-key" }`, and ACTIVE names the
   * version used for new writes while old versions remain available to read
   * during rotation.
   */
  GOOGLE_CALENDAR_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CALENDAR_CLIENT_SECRET: z.string().min(1).optional(),
  MICROSOFT_CALENDAR_CLIENT_ID: z.string().min(1).optional(),
  MICROSOFT_CALENDAR_CLIENT_SECRET: z.string().min(1).optional(),
  /** `common` permits organizational and personal Microsoft accounts. */
  MICROSOFT_CALENDAR_TENANT: z.string().min(1).optional(),
  CALENDAR_TOKEN_ENCRYPTION_KEYS: z.string().min(2).optional(),
  CALENDAR_TOKEN_ENCRYPTION_ACTIVE_KEY: z.string().min(1).optional(),
  /**
   * D275: the keys of the check every connected app's token carries
   * (connected-apps/token.ts), so a token we never issued is refused before
   * anything is looked up. KEYS is a JSON object of
   * `{ "1": "base64url-32-byte-key" }`, numbered from 1, and ACTIVE names the
   * number new tokens are made with. A number stays in the list for as long as
   * tokens made with it should keep working. Unset means connected apps are
   * switched off.
   */
  APP_TOKEN_CHECK_KEYS: z.string().min(2).optional(),
  APP_TOKEN_CHECK_ACTIVE_KEY: z.string().min(1).optional(),
  /**
   * D275: what we keep of the secrets we gave to the apps on our list that
   * prove themselves with one (connected-apps/oauth-client.ts). A JSON object
   * of `{ "<the app's id of ours>": ["<SHA-256 of the secret, in hex>"] }`,
   * with a second hash only while a secret is being replaced. The secrets
   * themselves are kept nowhere on our side. Unset means no app can prove
   * itself with a secret.
   */
  APP_CLIENT_SECRET_HASHES: z.string().min(2).optional(),
  // Stripe catalog ids printed by `pnpm stripe:setup` (SPEC §9: the catalog is
  // created by a checked-in setup script, ids stored as env config).
  STRIPE_STARTER_PRICE_ID: z.string().min(1),
  STRIPE_PRO_PRICE_ID: z.string().min(1),
  STRIPE_STARTER_OVERAGE_PRICE_ID: z.string().min(1),
  STRIPE_PRO_OVERAGE_PRICE_ID: z.string().min(1),
  STRIPE_US_FEE_PRICE_ID: z.string().min(1),
  /**
   * #400/D107 — the prepaid year. A ONE-TIME price plus a 100%-off coupon
   * applied to the licensed subscription item for twelve months; see D107 for
   * why the three obvious alternatives (an annual interval, a customer-balance
   * credit, two subscriptions) are each wrong for a metered subscription.
   *
   * ALL THREE OPTIONAL, and that is the feature flag: with any of them unset
   * the offer does not exist — eligibility reports not_provisioned and the
   * route 409s. A half-provisioned catalog must not sell a year it cannot
   * deliver, and the coupon is as load-bearing as the price.
   */
  STRIPE_STARTER_YEAR_PRICE_ID: z.string().min(1).optional(),
  STRIPE_PRO_YEAR_PRICE_ID: z.string().min(1).optional(),
  STRIPE_PREPAID_YEAR_COUPON_ID: z.string().min(1).optional(),
  /**
   * #277 — the seasonal pause. A recurring LICENSED price that replaces the
   * plan's licensed price on the same subscription: the workspace keeps its
   * number, its history and its 10DLC registration, stops being able to send,
   * and pays a holding fee instead of a plan.
   *
   * OPTIONAL, and that is the feature flag, exactly as the prepaid year above:
   * with it unset the offer does not exist — eligibility reports
   * not_provisioned and the route 409s. It FAILS CLOSED in the strong sense —
   * no price means no pause, never a free one — because the alternative
   * ("pause them anyway and sort the billing out later") is a workspace holding
   * a number and a campaign we pay FIXED_MONTHLY_COST_CENTS for, every month,
   * against no revenue at all.
   *
   * ONE price, not one per plan. The pause is a hold on the number, and a
   * paused Starter and a paused Pro cost us the same thing to hold; `plan` is
   * untouched throughout and is what they resume onto.
   *
   * The AMOUNT is not ours to pick — the founder provisions the price and this
   * variable names it. Nothing in this codebase hardcodes what a pause costs.
   */
  STRIPE_PAUSE_PRICE_ID: z.string().min(1).optional(),
  /**
   * #399 — the free month a referral earns, for each side. 100% off the
   * LICENSED line once, exactly like the prepaid year but for a single month,
   * so a free month covers the plan fee and never the metered overage the
   * carrier already charged us for.
   *
   * OPTIONAL: unset means referrals still record and still show, but nothing
   * pays out. That is the honest half-state for a feature whose accounting
   * should exist before its money does.
   */
  STRIPE_REFERRAL_MONTH_COUPON_ID: z.string().min(1).optional(),
  /**
   * #12 plan-builder module add-on prices (created by `pnpm stripe:setup`).
   * OPTIONAL so the Worker boots before the module catalog is provisioned;
   * checkout validates presence only when a customer actually selects the
   * module (billing/modules.ts modulePrice()).
   *
   * MMS is RETIRED (#103) — its price no longer sells or maps to a catalog
   * module. Keep the env var SET where it was ever provisioned: the daily
   * reconcile uses it (billing/modules.ts retiredModulePrices) to strip stale
   * $5 items off live subscriptions with a prorated credit. Unset = never
   * provisioned = the sweep is a no-op. #121: EXTRA_STORAGE is retired the
   * same way — its env var must STAY SET in production so the sweep can
   * identify and strip the price from existing subscribers.
   */
  STRIPE_MODULE_MMS_PRICE_ID: z.string().min(1).optional(),
  STRIPE_MODULE_VOICE_PRICE_ID: z.string().min(1).optional(),
  STRIPE_MODULE_EXTRA_STORAGE_PRICE_ID: z.string().min(1).optional(),
  STRIPE_MODULE_REGIONS_CA_PRICE_ID: z.string().min(1).optional(),
  /**
   * #105 (#80) extra-number prices: one licensed price per plan ($5 Starter /
   * $4 Pro), quantity = paid extras beyond the plan's included numbers.
   * OPTIONAL: unset means extras are not purchasable in this environment
   * (billing/extra-numbers.ts fails CLOSED — never a free extra number).
   */
  STRIPE_EXTRA_NUMBER_STARTER_PRICE_ID: z.string().min(1).optional(),
  STRIPE_EXTRA_NUMBER_PRO_PRICE_ID: z.string().min(1).optional(),
  /** Billing Meter `event_name` (SPEC §9: 'sms_segments'). */
  STRIPE_SMS_METER_EVENT_NAME: z.string().min(1),
  /**
   * D36 (#128) voice fair-use overage: the voice Billing Meter's `event_name`
   * ('voice_seconds') plus the per-plan graduated metered prices bound to it
   * (tier 1 at $0 up to the plan's included minutes, then 1¢/min), all printed
   * by `pnpm stripe:setup`. OPTIONAL so the Worker boots before the catalog is
   * provisioned: with the event name unset, forward legs are stamped
   * non-reportable at insert (no retroactive backlog can ever build up and
   * dump old minutes into a later invoice); with a price unset, checkout and
   * the module toggle simply don't attach the metered item (minutes go
   * unbilled, never over-billed). The fair-use gate in voice-webhook.ts caps
   * forwarding at the spending cap regardless, so cost stays bounded either
   * way.
   */
  STRIPE_VOICE_METER_EVENT_NAME: z.string().min(1).optional(),
  STRIPE_STARTER_VOICE_OVERAGE_PRICE_ID: z.string().min(1).optional(),
  STRIPE_PRO_VOICE_OVERAGE_PRICE_ID: z.string().min(1).optional(),
  /**
   * PostHog Cloud project API key: product analytics (SPEC §12 step 18) and
   * everything observability sends (D146, observability/capture.ts).
   * OPTIONAL in the schema because local dev and tests send nothing without
   * it, and every capture is then a no-op. Production refuses to boot
   * without it (environments/policy.ts), because nothing else would notice a
   * Worker that reports nothing.
   */
  POSTHOG_API_KEY: z.string().min(1).optional(),
  /**
   * #163 store-rules kill-switch: set to "1" (or "true") to flip
   * `billing_writes_enabled` to false on the company views, telling native
   * apps to hide in-app billing WRITES (plan change, module toggles) and fall
   * back to the external-browser Stripe surfaces. OPTIONAL: unset = writes
   * enabled (the default posture). Reads are never gated.
   */
  BILLING_WRITES_DISABLED: z.string().optional(),
  /**
   * The per-company outbound rate limiter (SPEC §10 layer 3: ~1 msg/s),
   * declared in wrangler.jsonc as a "ratelimit" unsafe binding. Workers rate
   * limiting only supports 10s/60s periods, so 1 msg/s is configured as
   * limit=10 per period=10s — the same average rate with small bursts.
   * OPTIONAL: absent in local dev/tests → the dispatch-time gate is skipped.
   */
  SEND_RATE_LIMITER: rateLimiterSchema.optional(),
  /**
   * #243 item 4: the per-KEY ceiling on the public API.
   *
   * "An integration that polls every second must cost the workspace something
   * or it costs us." Keyed on the api_key id rather than the company, so one
   * runaway connector cannot starve the workspace's other integrations — the
   * blast radius of a bad script is the script.
   *
   * OPTIONAL, like its neighbours: absent in local dev and tests, where the
   * gate is skipped. Production does not answer a public API request without
   * it (`requiresRequestCounters`).
   */
  PUBLIC_API_RATE_LIMITER: rateLimiterSchema.optional(),
  /**
   * D275: the counters for connected apps, one for each step a limit counted
   * where the request arrives can take. Which limit uses which is worked out
   * from packages/shared/data/app-limits.json in connected-apps/edge-count.ts.
   * Optional like their neighbours; production does not answer a connected app
   * without the one a limit needs.
   */
  APP_COUNT_10_PER_MINUTE: rateLimiterSchema.optional(),
  APP_COUNT_60_PER_MINUTE: rateLimiterSchema.optional(),
  APP_COUNT_300_PER_MINUTE: rateLimiterSchema.optional(),
  APP_COUNT_600_PER_MINUTE: rateLimiterSchema.optional(),
  /**
   * Per-number limiter for the keep-your-number ownership-verification
   * endpoints (SPEC §10 DoS posture), declared in wrangler.jsonc like
   * SEND_RATE_LIMITER. POST /v1/text-enablements/:id/verification-codes makes
   * Telnyx SMS or CALL the target number — a number the company has NOT yet
   * proven it owns — and .../verify accepts code guesses, so both are bounded
   * per target number (limit=3 per 60s). OPTIONAL: absent in local dev/tests
   * → the gate is skipped.
   */
  VERIFY_RATE_LIMITER: rateLimiterSchema.optional(),

  /** New tasks per member, keyed on company + user. Optional, like the others. */
  TASK_CREATE_RATE_LIMITER: rateLimiterSchema.optional(),

  /** Google and Microsoft calendar notices, keyed on IP. Optional, like the others. */
  CALENDAR_WEBHOOK_RATE_LIMITER: rateLimiterSchema.optional(),

  /**
   * #513: the number picker's own limiter, separate from VERIFY's 3/minute.
   *
   * Browsing for a number is a read; an OTP send is money. Sharing one budget
   * meant three refreshes locked somebody out mid-purchase.
   */
  NUMBER_SEARCH_RATE_LIMITER: rateLimiterSchema.optional(),
  /**
   * #251: the same searches, bounded across the whole ACCOUNT.
   *
   * The limiter above bounds one caller and does nothing about the aggregate,
   * because two customers shopping in the same second are not one caller —
   * while Telnyx's number-management bucket is shared by all of them. Measured
   * at 5 requests per second, the tightest bucket we touch anywhere.
   *
   * Optional like every other limiter: absent in dev and tests, where there is
   * no fleet to bound.
   */
  NUMBER_SEARCH_FLEET_LIMITER: rateLimiterSchema.optional(),
  /**
   * OPTIONAL vendor base-URL overrides — production leaves them UNSET so the
   * clients hit the real vendor hosts (Telnyx `api.telnyx.com`, Stripe
   * `api.stripe.com`). The hermetic E2E launch-pass harness (SPEC §12 step 19,
   * D31) points them at in-process fake servers so both golden paths run with
   * no external network and no live keys. Must be a full origin, e.g.
   * `http://127.0.0.1:8791`. A production Worker refuses to start with
   * TELNYX_API_BASE set (D142): production must never send its customers'
   * calls and texts to a stub or to the rig's relay.
   */
  TELNYX_API_BASE: z.url().optional(),
  STRIPE_API_BASE: z.url().optional(),
  /**
   * D142 seams: the rig points each of these at its edge relay, because
   * nothing on the rig is reachable from the internet and its vendor keys live
   * behind the guard. All unset in production, where each falls back to the
   * value production has always used, and a production Worker refuses to
   * start with any of them set.
   *
   * TELNYX_WEBHOOK_URL replaces `${API_ORIGIN}/webhooks/telnyx` wherever we
   * hand Telnyx a webhook URL. TELNYX_MEDIA_PUBLIC_BASE replaces the Supabase
   * storage prefix of a signed URL Telnyx must fetch (MMS media, greetings).
   * SES_API_BASE replaces Amazon's email address. The two FCM bases
   * replace Google's send host and OAuth token endpoint.
   */
  TELNYX_WEBHOOK_URL: z.url().optional(),
  TELNYX_MEDIA_PUBLIC_BASE: z
    .url()
    .transform((value) => trimTrailingCharacters(value, "/"))
    .optional(),
  SES_API_BASE: originUrl().optional(),
  FCM_API_BASE: originUrl().optional(),
  FCM_OAUTH_TOKEN_URL: z.url().optional(),
  /**
   * D142: the Telnyx billing group that marks this environment's numbers in
   * the account production shares with the rig (telnyx/ownership.ts). UNSET in
   * production, which then owns only numbers with NO billing group; set, the
   * environment owns only numbers in this group and orders into it.
   */
  TELNYX_BILLING_GROUP_ID: z.string().min(1).optional(),
  /**
   * D267: a Telnyx key for Lou's model and nothing else, so the key that buys
   * numbers and sends texts is never the one that goes out with a prompt. UNSET,
   * Lou's Telnyx model is not asked and the one at Cloudflare answers.
   */
  TELNYX_AI_API_KEY: z.string().min(1).optional(),
  /**
   * Calls v3 (#170) — the per-call session Durable Object namespace
   * (wrangler.jsonc `CALL_SESSIONS` → class CallSessionDO). Optional so every
   * existing test fixture boots without it; the v3 inbound path guards on its
   * presence and fails loudly in production (§2.1).
   */
  CALL_SESSIONS: callSessionsSchema.optional(),
  /**
   * Live updates (live/room.ts). Needs `DB`, where they wait to go out. Unset,
   * the apps get them from SUPABASE_URL instead.
   */
  LIVE_ROOMS: liveRoomsSchema.optional(),
  /**
   * #214 task enrichment: the Cloudflare Workers AI binding (wrangler.jsonc
   * `"ai": { "binding": "AI" }`). OPTIONAL so every existing test fixture and
   * local dev boot without it — the enrichment endpoint degrades to "no
   * enrichment" when absent and NEVER blocks task creation.
   */
  AI: workersAiSchema.optional(),
  /**
   * #214: per-company burst limiter on the AI enrichment endpoint (a
   * "ratelimit" unsafe binding like SEND_RATE_LIMITER). Enrichment also has a
   * hard monthly cap in the DB (company_ai_usage); this bounds bursts. OPTIONAL:
   * absent in local dev/tests → the burst gate is skipped (the monthly cap still
   * applies).
   */
  AI_ENRICH_RATE_LIMITER: rateLimiterSchema.optional(),
  /**
   * Per-company burst limiter on the reply-suggestion endpoint (POST
   * /v1/conversations/:id/reply-suggestions). Suggestions also have a hard
   * monthly cap in the DB (company_ai_usage); this bounds bursts. OPTIONAL:
   * absent in local dev/tests → the burst gate is skipped (the cap still
   * applies).
   */
  AI_REPLY_RATE_LIMITER: rateLimiterSchema.optional(),
  /**
   * The same AI spend bounded per MEMBER, keyed on company + user.
   *
   * The monthly caps are a COMPANY ceiling, which is right, but they let one
   * member spend the whole crew's month: a runaway client, a stuck retry, or a
   * stolen token could exhaust every draft and enrichment for everyone else,
   * and the cap notice was the first anyone heard of it. OPTIONAL, like the
   * others.
   */
  AI_MEMBER_RATE_LIMITER: rateLimiterSchema.optional(),
  /**
   * Burst limiter for voicemail transcription, keyed on company + user. It is
   * the most expensive AI call in the product (a whole recording, a 20s
   * timeout) and had no burst gate at all: only the monthly cap and the
   * once-per-recording guard stood between opening voicemails in a row and the
   * cap. OPTIONAL, like the others.
   */
  AI_TRANSCRIBE_RATE_LIMITER: rateLimiterSchema.optional(),
  /**
   * #261: burst limiter on the signed-URL mint routes, keyed on company + user.
   * The egress ledger is now per object rather than per request, so looping one
   * attachment no longer spends the workspace's allowance — but a mint is still
   * a lookup, an access check and a claim RPC per call, and nothing bounded how
   * fast one member could ask. This bounds the request rate; the per-object
   * claim bounds the cost. OPTIONAL, like the others.
   */
  ATTACHMENT_URL_RATE_LIMITER: rateLimiterSchema.optional(),

  /**
   * #581/#586 — the checkout burst limit, keyed on IP, brought into the repo.
   *
   * `SPEC.md` §"Front door" has documented "Cloudflare WAF rate-limiting rule on
   * `/v1/billing/checkout` (10 req/min/IP)" for months. On 2026-08-09 I sent 40
   * back-to-back unauthenticated POSTs to that path from one IP: 39 answered 401
   * and one connection reset. No 429, ever. The rule is not in effect.
   *
   * The point is not the missing rule; it is that nobody could tell. A control that
   * lives only in a dashboard cannot be read from a clone, cannot be reviewed in a
   * diff, and cannot be tested — so a documented protection and an absent one look
   * identical from here, which is how this went unnoticed. The Worker's own limiter
   * bindings are the opposite of that in every respect, so the limit lives here now
   * and the doc says what the code does.
   *
   * 10/60s matches the number the spec already promised. Keyed on IP rather than on
   * the company, because a checkout attempt is how somebody who has no subscription
   * yet gets one — the account exists but there is nothing per-tenant to bound.
   *
   * OPTIONAL, like every other limiter here: absent binding → gate skipped, so dev
   * and tests behave as they always have.
   */
  CHECKOUT_RATE_LIMITER: rateLimiterSchema.optional(),

  /** Bounds invite bursts independently for the workspace and the inviter. */
  INVITE_RATE_LIMITER: rateLimiterSchema.optional(),

  /** Bounds the test button on a webhook, keyed on the workspace. */
  WEBHOOK_TEST_RATE_LIMITER: rateLimiterSchema.optional(),

  /**
   * #335: the public-link surface (D75). Unauthenticated by design, so keyed
   * on IP — there is no account to key on. Optional in src/env.ts → dev/tests
   * skip it, like every other limiter here.
   */
  PUBLIC_LINK_RATE_LIMITER: rateLimiterSchema.optional(),

  /** How often one stored file may be opened from its links, keyed on the file. */
  FILE_LINK_RATE_LIMITER: rateLimiterSchema.optional(),
  /** GET /realtime/v1/websocket, keyed on the address it comes from. */
  LIVE_CONNECT_RATE_LIMITER: rateLimiterSchema.optional(),
  /** Passwords, codes and emails asked for under /auth/v1, keyed on the address they come from. */
  SIGN_IN_RATE_LIMITER: rateLimiterSchema.optional(),

  /** Signed-out calendar feed and unsubscribe requests, per connection. */
  CALENDAR_FEED_RATE_LIMITER: rateLimiterSchema.optional(),
  UNSUBSCRIBE_RATE_LIMITER: rateLimiterSchema.optional(),

  /**
   * #248: the contact importers (CSV and vCard), keyed on company.
   *
   * Import is the one route where a customer hands us unbounded input. Rows
   * and bytes were capped per request and the REQUESTS were not, so two
   * thousand rows of reads-plus-upserts could be replayed as fast as the
   * network allowed. Optional, like every other limiter here.
   */
  CONTACT_IMPORT_RATE_LIMITER: rateLimiterSchema.optional(),

  /** Uploads and contact exports, one limit per member and one per workspace. */
  ATTACHMENT_UPLOAD_MEMBER_RATE_LIMITER: rateLimiterSchema.optional(),
  ATTACHMENT_UPLOAD_RATE_LIMITER: rateLimiterSchema.optional(),
  CONTACT_EXPORT_MEMBER_RATE_LIMITER: rateLimiterSchema.optional(),
  CONTACT_EXPORT_RATE_LIMITER: rateLimiterSchema.optional(),

  /**
   * D142: the ring-beacon relay, keyed on company + user. Each beacon becomes a
   * PostHog event, so this bounds what one looping client can send. Optional,
   * like every other limiter here.
   */
  RING_BEACON_RATE_LIMITER: rateLimiterSchema.optional(),

  /** Text-enablement orders, papers and codes, per workspace and action. */
  TEXT_ENABLEMENT_RATE_LIMITER: rateLimiterSchema.optional(),
  /** Calls placed from the apps, per workspace. */
  CALL_RATE_LIMITER: rateLimiterSchema.optional(),
  /** Voicemail greetings recorded in the app, per workspace. */
  GREETING_RATE_LIMITER: rateLimiterSchema.optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Raw bindings exactly as the Workers runtime hands them to `fetch`/`scheduled`. */
export type Bindings = Record<string, unknown>;

const validated = new WeakMap<object, Env>();

/**
 * Validate and return the Worker environment. The runtime passes the same
 * bindings object to every invocation within an isolate, so keying the cache
 * on that object makes validation once-per-isolate. Missing or invalid
 * configuration fails loudly, naming every offending key (SPEC §3).
 */
export function getEnv(bindings: Bindings): Env {
  const cached = validated.get(bindings);
  if (cached !== undefined) return cached;

  const result = envSchema.safeParse(bindings);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
    throw new Error(
      `Environment validation failed. Missing or invalid bindings: ${keys.join(", ")}`,
    );
  }

  // D142: a well-formed configuration can still be the wrong one for where it
  // runs — a live Stripe key on the rig, a stub Telnyx host in production.
  // Refused here, before any request or cron can act on it.
  const env = inUse(result.data);
  const refusals = deployPostureRefusals(env);
  if (refusals.length > 0) {
    throw new Error(
      `Environment validation failed. Refused for this deployment: ${refusals.join("; ")}`,
    );
  }

  validated.set(bindings, env);
  return env;
}
