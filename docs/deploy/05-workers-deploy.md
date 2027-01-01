# 05 — Deploy the Workers

**Status: CURRENT DIRECTION (#323).** Step 5 of the production deploy runbook. `wrangler.jsonc` and the deploy workflow are the authority on what actually ships.

Set the API Worker's secrets, configure GitHub Actions, deploy both Workers, bind
custom domains, and register the now-live webhook URLs back into Stripe and Telnyx.

Both Workers pin `compatibility_date = "2026-06-01"` and
`compatibility_flags = ["nodejs_compat"]`
(`apps/api/wrangler.jsonc:5-6`, `apps/web/wrangler.jsonc:5-6`).

---

## 1. Prerequisites before deploying

You should already have (from [02](./02-supabase.md)–[04](./04-telnyx.md)):

- Supabase URL, `sb_secret_` key, JWKS URL, publishable key; migrations applied.
- 10 `STRIPE_*` catalog IDs (6 plan/meter + the 4 `STRIPE_MODULE_*_PRICE_ID`
  add-on prices), `STRIPE_WEBHOOK_SECRET` (can be set after the webhook endpoint
  exists in §4), restricted `STRIPE_SECRET_KEY`.
- `TELNYX_API_KEY`, `TELNYX_PUBLIC_KEY`, `TELNYX_VOICE_CONNECTION_ID` (the
  Call-Control application id from [04](./04-telnyx.md) §1).
- The four Amazon email secrets ([12](./12-amazon-email.md)); the PostHog project key.
- The two chosen origins: `APP_ORIGIN=https://app.loonext.com`,
  `API_ORIGIN=https://api.loonext.com` (PLACEHOLDERS).
- Optionally a PostHog project API key (`POSTHOG_API_KEY`) — analytics are a
  silent no-op without it ([06](./06-env-reference.md) §E).

### Generate the VAPID pair (once, keep forever)

Web Push keys are Worker secrets, generated once and **never rotated** (rotation
invalidates all push subscriptions — `apps/api/src/env.ts:44-50`,
`apps/api/.dev.vars.example:19`):

```bash
npx web-push generate-vapid-keys
```

Take the printed **Public Key** → `VAPID_PUBLIC_KEY` (base64url uncompressed P-256
point, 65 bytes) and **Private Key** → `VAPID_PRIVATE_KEY` (base64url scalar, 32
bytes).

---

## 2. Set the 25 API Worker secrets (before the first deploy)

CI does **not** set these — `ship.yml` only runs `wrangler deploy`
(`.github/workflows/ship.yml` → the `backend` job's “Push database migrations” step). The Worker validates the schema at startup
and `/health` re-validates, naming any missing key
(`apps/api/src/env.ts:22-104,119-135`, `apps/api/src/index.ts:88-92`). Set every
one on `loonext-api`. A 26th, `POSTHOG_API_KEY`, is **optional** — set it only if
you want product analytics (`apps/api/src/env.ts:75`).

> **The four `STRIPE_MODULE_*_PRICE_ID` secrets are launch-required even though
> the schema marks them optional** (`apps/api/src/env.ts:64-67` — optional only
> so the Worker can boot before the Stripe catalog exists). With any of them
> unset, that opt-in add-on (Picture messages $5/mo, Calling $8/mo,
> Extra storage $5/mo) is refused at checkout and in the module toggle as
> "isn't available yet" (`apps/api/src/routes/billing.ts:190-200,553-559`) —
> skipping them silently disables sellable revenue. Set all four; `regions_ca`
> additionally stays coming-soon in the product regardless of its price id
> (`apps/api/src/billing/company-modules.ts:26-33`).

### Option A — bulk (recommended)

Create a local, **uncommitted** JSON of `KEY: value` pairs (e.g.
`secrets.prod.json`), then:

```bash
# from the repo root; do NOT commit secrets.prod.json
pnpm --filter @loonext/api exec wrangler secret bulk ./secrets.prod.json
```

### Option B — one at a time

Each command prompts for the value (paste, Enter):

```bash
cd apps/api   # or prefix each with: pnpm --filter @loonext/api exec

pnpm exec wrangler secret put SUPABASE_URL
pnpm exec wrangler secret put SUPABASE_SECRET_KEY
pnpm exec wrangler secret put SUPABASE_JWKS_URL
pnpm exec wrangler secret put TELNYX_API_KEY
pnpm exec wrangler secret put TELNYX_PUBLIC_KEY
pnpm exec wrangler secret put TELNYX_VOICE_CONNECTION_ID
pnpm exec wrangler secret put STRIPE_SECRET_KEY
pnpm exec wrangler secret put STRIPE_WEBHOOK_SECRET
pnpm exec wrangler secret put SES_REGION
pnpm exec wrangler secret put SES_ACCESS_KEY_ID
pnpm exec wrangler secret put SES_SECRET_ACCESS_KEY
pnpm exec wrangler secret put SES_EVENTS_KEY
pnpm exec wrangler secret put POSTHOG_API_KEY
pnpm exec wrangler secret put APP_ORIGIN
pnpm exec wrangler secret put API_ORIGIN
pnpm exec wrangler secret put VAPID_PUBLIC_KEY
pnpm exec wrangler secret put VAPID_PRIVATE_KEY
pnpm exec wrangler secret put STRIPE_STARTER_PRICE_ID
pnpm exec wrangler secret put STRIPE_PRO_PRICE_ID
pnpm exec wrangler secret put STRIPE_STARTER_OVERAGE_PRICE_ID
pnpm exec wrangler secret put STRIPE_PRO_OVERAGE_PRICE_ID
pnpm exec wrangler secret put STRIPE_US_FEE_PRICE_ID
pnpm exec wrangler secret put STRIPE_SMS_METER_EVENT_NAME

# Module add-on prices (launch-required — modules are unsellable without them):
pnpm exec wrangler secret put STRIPE_MODULE_MMS_PRICE_ID
pnpm exec wrangler secret put STRIPE_MODULE_VOICE_PRICE_ID
pnpm exec wrangler secret put STRIPE_MODULE_EXTRA_STORAGE_PRICE_ID
pnpm exec wrangler secret put STRIPE_MODULE_REGIONS_CA_PRICE_ID

# OPTIONAL — only if you use PostHog product analytics:
pnpm exec wrangler secret put POSTHOG_API_KEY
```

That's the **complete set of 25 required for launch** (`apps/api/src/env.ts:22-104`).
Full descriptions and formats are in [06 — env reference](./06-env-reference.md).
`wrangler.jsonc`'s `vars` is intentionally empty — every credential is a secret
(`apps/api/wrangler.jsonc:64`).

> **Not secrets:** the **two** rate-limiter bindings — `SEND_RATE_LIMITER` (the
> per-company outbound limiter, limit 10 per 10 s ≈ 1 msg/s) and
> `VERIFY_RATE_LIMITER` (the keep-your-number verification limiter, limit 3 per
> 60 s per target number) — are Workers rate-limiting bindings declared in
> `apps/api/wrangler.jsonc:23-54` and ship with `wrangler deploy`, nothing to
> `secret put`. Each `namespace_id` (`"1001"` / `"1002"`) must be unique within
> your Cloudflare account ([06](./06-env-reference.md) §A.1).

> **Chicken-and-egg with `STRIPE_WEBHOOK_SECRET`:** you only get the `whsec_` after
> creating the Stripe endpoint in §4 (which needs the live API domain). It's fine to
> deploy first with a placeholder, then set the real secret and re-verify `/health`.
> `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `APP_ORIGIN`, `API_ORIGIN` must
> all be valid **URLs** (zod `z.url()`, `apps/api/src/env.ts:23,25,38,39,41`) or
> startup fails.

---

## 3. Deploy the Workers

The pipeline does this when the release PR merges, not on every push to `main` (§5). To deploy **manually**:

### API Worker (`loonext-api`)

```bash
pnpm --filter @loonext/api exec wrangler deploy \
  --var GIT_SHA:"$(git rev-parse HEAD)" \
  --var DEPLOY_ENV:production \
  --var "STRIPE_OWNER_PORTAL_CONFIG_ID:${STRIPE_OWNER_PORTAL_CONFIG_ID:?Set the live owner portal ID}" \
  --var "STRIPE_PAYMENT_INVOICES_PORTAL_CONFIG_ID:${STRIPE_PAYMENT_INVOICES_PORTAL_CONFIG_ID:?Set the live bookkeeper portal ID}"
```

This runs `wrangler deploy` (`apps/api/package.json:8`), which also **registers the
cron triggers** (§6) — no dashboard action needed.

**Keep the `--var` flags that `ship.yml` passes.** `wrangler.jsonc` declares no
vars, so a deploy without them drops what the last one stamped. The release
workflow reads both Stripe portal IDs from the GitHub `production` environment.
Without `DEPLOY_ENV` the Worker runs as `local` (D142): production's start-up
refusals (a stub `TELNYX_API_BASE`, a database on the rig) stop applying, and
PostHog files its events under `local`, which no alert reads. Without `GIT_SHA`
PostHog loses the release. `wrangler rollback` restores a previous version with its vars, so a
rollback needs neither flag.

### Keeper Worker (`loonext-keeper`)

It copies each deleted file into locked storage and then deletes it (D312), and copies them back
after a restore (D337). Deploy it before
the API Worker, which hands it the files:

```bash
pnpm --filter @loonext/api exec wrangler deploy --config wrangler.keeper.jsonc
```

Its bucket and queues exist once per account:

```bash
cd apps/api
npx wrangler r2 bucket create loonext-deleted-files --location enam
npx wrangler r2 bucket lock add loonext-deleted-files kept-90-days --retention-days 90
npx wrangler r2 bucket lifecycle add loonext-deleted-files gone-after-90-days --expire-days 90
npx wrangler queues create loonext-removed-files --message-retention-period-secs 1209600
npx wrangler queues create loonext-files-back --message-retention-period-secs 1209600
```

Give the bucket no public address, and no other Worker or key access to it. The release only
needs to read R2. Before it changes anything, it checks the rules and the address with `scripts/ops/verify-locked-files.mjs`, and the keeper checks the lock on every
copy before it deletes the file.

### Support portal (`loonext-ops`)

`docs/SUPPORT-PORTAL.md` says how it is set up. Until it is, nothing deploys it.

### Web Worker (`loonext-web`) — MUST build on Linux/WSL

```bash
# The NEXT_PUBLIC_* vars are inlined at build time and MUST be in the shell env.
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co \
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
NEXT_PUBLIC_API_URL=https://api.loonext.com \
  pnpm --filter @loonext/web run deploy
```

`run deploy` = `opennextjs-cloudflare build && opennextjs-cloudflare deploy`
(`apps/web/package.json:11`). **The OpenNext Cloudflare build must run on Linux or
WSL** (`SPEC.md:88,96`) — run it from CI or a WSL shell, not native Windows. If any
of the three required `NEXT_PUBLIC_*` are missing, the build throws
(`apps/web/src/env.ts:3-17,22-38`). If Supabase Auth captcha is enabled, also set
the optional `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in the build env; for the D27
marketing/app host split in production, also set `NEXT_PUBLIC_APP_ORIGIN`
([06](./06-env-reference.md) §B).

---

## 4. Custom domains / routes

Bind each Worker to its hostname (Cloudflare dashboard → Workers & Pages → the
Worker → **Settings → Domains & Routes → Add Custom Domain**, or `wrangler`):

| Worker | Custom domain(s) |
|--------|------------------|
| `loonext-api` | `api.loonext.com` |
| `loonext-web` | `app.loonext.com` **and** `loonext.com` **and** `www.loonext.com` — all three on the one Worker (D27) |

Adding a custom domain creates the proxied DNS record automatically (see
[01](./01-accounts-and-domain.md) §3). With the optional `NEXT_PUBLIC_APP_ORIGIN`
build var set (§5), the middleware enforces the D27 host split across those three
hostnames: marketing only on the apex (`www` → apex), the product only on `app.`
(`apps/web/src/lib/hosts.ts`). After this, confirm:

- `https://api.loonext.com/health` returns `{"ok":true,"capabilities":["telnyx-partition-v1"]}` (`apps/api/src/index.ts:88-92`).
- `https://app.loonext.com` loads the app.

The origins must match the secrets exactly: CORS is `APP_ORIGIN` with **no wildcard**
(`apps/api/src/index.ts:75`); the Telnyx/Stripe webhook URLs derive from `API_ORIGIN`.

---

## 5. GitHub Actions secrets + the CI/Deploy pipeline

### Set these repo/environment secrets

| Secret | Used by |
|--------|---------|
| `CLOUDFLARE_API_TOKEN` | `.github/workflows/ship.yml` → the `backend` job's `env:` block — needs **Workers Scripts + Queues + Workers R2 Storage (read only) + Hyperdrive (read only) + DNS + Cache Purge** |
| `CLOUDFLARE_ACCOUNT_ID` | `.github/workflows/ship.yml` → the `backend` job's `env:` block |
| `CLOUDFLARE_ZONE_ID` | the `backend` job's “Purge Cloudflare cache” step in `ship.yml` (loonext.com zone → Overview → Zone ID) |
| `NEXT_PUBLIC_SUPABASE_URL` | web build — the `backend` job's `env:` block in `ship.yml` (CI uses a fixed placeholder — the `build` job's `env:` block in `checks.yml`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | web build — the `backend` job's `env:` block in `ship.yml` (CI uses a fixed placeholder — the `build` job's `env:` block in `checks.yml`) |
| `NEXT_PUBLIC_API_URL` | web build — the `backend` job's `env:` block in `ship.yml` (set to your API origin) |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` *(optional)* | web build — the `backend` job's `env:` block in `ship.yml` (only if Supabase captcha is enabled; see below) |
| `NEXT_PUBLIC_APP_ORIGIN` *(optional)* | web build — the `backend` job's `env:` block in `ship.yml` (the D27 host split; production value `https://app.loonext.com`, blank = no split) |

### RESOLVED — `NEXT_PUBLIC_API_URL` is wired into both the gate and the deploy

The previously documented gap is closed. the `build` job in `checks.yml` builds with **fixed
placeholders for all three required `NEXT_PUBLIC_*` vars**
(`.github/workflows/checks.yml` → the `build` job's `env:` block) — safe because `apps/web/src/env.ts` only
validates shape and the CI build artifact is never deployed; CI reads no repo
secrets at all. the `backend` job in `ship.yml` rebuilds with the real values from the GitHub
secrets (`.github/workflows/ship.yml` → the `backend` job's `env:` block) — set them (table above) or the
automated web deploy builds against a missing var and fails.

> **Captcha ordering:** the deploy job passes the optional
> `NEXT_PUBLIC_TURNSTILE_SITE_KEY` secret into the web build
> (`.github/workflows/ship.yml` → the `backend` job's `env:` block). If you plan to enable Supabase Auth
> captcha, **set this secret and redeploy web first** — enabling the dashboard
> setting against a build with no site key breaks every email/password signup,
> login, and password reset ([06](./06-env-reference.md) §B).

### What the pipeline does on merge to `main`

> **Read this first: merging to `main` does NOT deploy.** This section used to say
> the deploy ran on `workflow_run` of a successful CI on `main`, which described
> the four-workflow chain that `main.yml` replaced. Shipping and merging are
> deliberately different events (D50), and an operator who believes otherwise will
> wait for a deploy that is not coming.

**One pipeline, `.github/workflows/main.yml`, three jobs ordered by `needs:`.**

- **`gate`** calls `.github/workflows/checks.yml` — the same file a pull request
  runs, so a PR and a merge cannot be checked differently. It runs **all SQL
  suites** against a from-zero `supabase db reset` via the root `db:test:ci` script
  (which delegates to `db:test:all` — `.github/workflows/checks.yml` → the `schema`
  job's “Run SQL assertion suites” step), the hermetic launch-pass E2E job
  (→ the `e2e` job), typecheck/lint/test plus the migration, env-reference,
  document-citation and commit-message guards (→ the `verify` job), and
  `next build`, the OpenNext build and `wrangler deploy --dry-run` for the API
  (→ the `build` job).
- **`release`** (`needs: gate`) keeps ONE release-please pull request open and
  rewrites it on every push. **A red gate stops this**, which means a failing check
  also freezes the release PR — that is how production came to sit 45 migrations
  behind `main` on 2026-07-30.
- **`ship`** runs from `main`, after a green gate, and **only when the release PR was
  the thing that merged**, or on a manual `workflow_dispatch` with a stated reason. That is the
  door for chore/docs/ci changes, which produce no release PR at all.

So a green merge to `main` updates the release PR and ships nothing. **Merging that
PR is what reaches customers.**

Steps in the deploy itself (`.github/workflows/ship.yml` → the `backend` job):

1. Checkout. A plain `actions/checkout@v4` on the ref that ran — no `head_sha`
   pinning, because `ship` is a job inside the same run as `gate` rather than a
   separate workflow reacting to one, so there is no other commit it could get.
2. `pnpm install --frozen-lockfile`.
3. Nothing here touches the database: the `amazon` job before this one has already
   applied the migrations (**migrations first**).
4. The keeper Worker, then the API Worker: `wrangler deploy --dry-run --outdir=dist` builds it,
   `scripts/ci/chunk-ids.mjs` stamps it with a chunk id and sets its source map
   aside, and
   `wrangler deploy dist/index.js --no-bundle` deploys it as built with the Git
   SHA, deployment environment, and both Stripe portal IDs as Worker variables.
5. The website: the OpenNext build, the same stamping, then the deploy.
6. Purge the Cloudflare cache — the marketing apex is edge-cached for an hour, so
   a deploy stays hidden behind stale HTML without it.

The `symbols` job then uploads both sets of source maps to PostHog. It runs apart
from the deploy, holds no Cloudflare token, and prints a warning instead when
`POSTHOG_CLI_TOKEN` is unset. Errors in the few minutes before it finishes show
bundled stacks.

`CLOUDFLARE_API_TOKEN` is given only to the steps that deploy, purge the cache or
read Cloudflare. A program the lockfile does not cover is installed by
`.github/scripts/install-tool.sh`, which checks it against a SHA-256 in that file.

**Starting a deploy by hand** (Actions → Main → Run workflow) works from `main`
only and runs the whole gate first, so it takes as long as a release does.

The phone apps build in the same run (`ship.yml` → the `android` and `ios` jobs),
alongside the backend rather than after it: a store review takes days, so there is
nothing to sequence.

---

## 6. Cron triggers (registered on API deploy)

Declared in `apps/api/wrangler.jsonc:11-21` (9 expressions), mapped to jobs in
`apps/api/src/index.ts:156-200`. Cloudflare registers them automatically on
`wrangler deploy` — no dashboard step. `scheduled()` throws on any unmapped cron
(`apps/api/src/index.ts:215-219`).

| Cron (UTC) | Jobs |
|------------|------|
| `*/5 * * * *` | Webhook sweeper — replay unprocessed `webhook_events` (both providers) |
| `*/15 * * * *` | `reconcileNumbers` + `retryCampaignAssignments` + `sweepDeletedAttachments` + `reconcileTextEnablement` + `reconcileVoiceEnablement` (provisioning retry/reconcile, attachment sweep, hosted-SMS order polling, voice binding) |
| `0 * * * *` | `reportUnreportedUsage` + `runUsageAlertsJob` + `startNextVisits` (hourly usage re-report + 80%/100% alerts, next booked visits) |
| `30 * * * *` | `nudgeSoleProprietorOtp` (hourly) |
| `20 * * * *` | `geocodeContactsJob` (hourly, address lookup paused with `GEOCODER_PROVIDER=none`, the default) |
| `40 * * * *` | `geocodeTasksJob` (hourly, address lookup paused) |
| `0 13 * * *` | `pollRegistrations` (daily 10DLC registration poller + approved-campaign content migration) |
| `10 13 * * *` | `pollPortRequests` (daily port reconcile & resume) |
| `0 14 * * *` | `runGraceJob` (daily grace warnings + day-30 release) |
| `0 15 * * *` | `runSubscriptionReconcileJob` (daily subscription reconcile), `runReferralMonthsJob` |

Operational details in [08 — operations](./08-operations.md).

---

## 7. PostHog wiring

- **API Worker and call Durable Object:** setting `POSTHOG_API_KEY` (§2) is the
  entire integration, and production refuses to boot without it
  (`apps/api/src/environments/policy.ts`). Exceptions, ops notices and events
  go through `apps/api/src/observability/capture.ts`, which scrubs
  them first. The product funnel events use `distinct_id = company_id` only
  (no PII; `apps/api/src/analytics/posthog.ts`). What is sent, the dashboards
  and the alerts are in [docs/MONITORING.md](../MONITORING.md).
- **Web app:** `NEXT_PUBLIC_POSTHOG_KEY` (section B of the env reference).

---

## 8. Register the live webhook URLs back into the vendors

Now that `api.loonext.com` is live:

- **Stripe:** create/confirm the webhook endpoint at
  `https://api.loonext.com/webhooks/stripe` with the 7 events, and set its `whsec_`
  as `STRIPE_WEBHOOK_SECRET` (re-run the relevant `wrangler secret put`). See
  [03](./03-stripe.md) §3.
- **Telnyx:** messaging needs nothing registered — the webhook URL is set
  **programmatically** per messaging profile from `API_ORIGIN`
  (`apps/api/src/telnyx/wizard.ts:140-142`). Just confirm `API_ORIGIN` on the
  Worker is `https://api.loonext.com`, and that the **Call-Control application's**
  webhook + failover URL (entered once in the portal, [04](./04-telnyx.md) §1)
  point at the same live `https://api.loonext.com/webhooks/telnyx`. See
  [04](./04-telnyx.md) §3.

After changing any secret, redeploy is **not** required for secret pickup, but
re-hit `GET https://api.loonext.com/health` to confirm validation passes.

Next: [06 — env reference](./06-env-reference.md).
