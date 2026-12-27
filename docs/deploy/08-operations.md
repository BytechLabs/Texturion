# 08 — Operations

**Status: CURRENT DIRECTION (#323).** Step 8 of the production deploy runbook: crons, rotation, backups, incidents. `docs/ROLLBACK.md` is the authority during an incident.

Ongoing operation of the live system: how the crons work and how to verify them,
dunning/grace behavior, monitoring, key rotation, backups/restore, and incident
basics.

---

## 1. Cron jobs — what runs and how to verify

Nine cron triggers on `loonext-api`, registered automatically on `wrangler deploy`
(`apps/api/wrangler.jsonc:11-21`), mapped to jobs at `apps/api/src/index.ts:156-200`.
Jobs sharing a trigger run **sequentially but fail independently**; each failure
is reported to PostHog as an exception naming its job, and the whole run still
rejects as an `AggregateError` (`runScheduledJobs`, `apps/api/src/index.ts`).
Cloudflare records every scheduled invocation, and its "loonext-api cron
triggers stopped" monitor watches that record (D147, [docs/MONITORING.md](../MONITORING.md)).

| Cron (UTC) | Jobs | What it does |
|------------|------|--------------|
| `*/5 * * * *` | `sweepWebhookEvents` | Replays `webhook_events` rows still unprocessed after 2 min, up to 5 attempts; the 5th failure is reported as an exception (`apps/api/src/messaging/crons.ts`). Both providers, through the same dispatch as the live routes. |
| `*/15 * * * *` | `reconcileNumbers`, `retryCampaignAssignments`, `sweepDeletedAttachments`, `reconcileTextEnablement`, `reconcileVoiceEnablement` | Resumes stuck provisioning, adopts crash-after-buy orphans, retries §4.4 campaign number-assignments; reclaims soft-deleted attachment objects past the signed-URL grace window; polls in-flight keep-your-number hosted-SMS orders (`/v1/text-enablements`, webhooks primary); binds voice on active numbers whose company has missed-call text-back on (`apps/api/src/index.ts:167-178`, `apps/api/src/telnyx/voice.ts:160-205`). |
| `0 * * * *` | `reportUnreportedUsage`, `runUsageAlertsJob`, `startNextVisits` | Re-POSTs Stripe meter events for `usage_events` where `stripe_reported_at IS NULL`, then checks 80%/100% usage alerts (`apps/api/src/index.ts:181`, `apps/api/src/messaging/crons.ts:102`). Moves a task on to its next booked visit once the last one is over, so its reminder is planned. |
| `30 * * * *` | `nudgeSoleProprietorOtp` | Nudges sole-prop OTP outstanding ≥12h, once per submission (`apps/api/src/index.ts:183`). |
| `20 * * * *` | `geocodeContactsJob` | Contact address lookup is paused. The job logs `geocode_status: not_geocoded` without reading address rows. |
| `40 * * * *` | `geocodeTasksJob` | Task address lookup is paused and logs the same status. |
| `0 13 * * *` | `pollRegistrations` | Daily 10DLC registration poller (fallback; webhooks are primary). Also migrates already-approved campaigns' declared content — review-ask `sample3` + description, once per campaign (`apps/api/src/index.ts:189`, `apps/api/src/telnyx/registration.ts` `pollRegistrations`/`updateCampaignContent`). |
| `10 13 * * *` | `pollPortRequests` | Daily port reconcile & resume (PORTING.md §5.2): polls in-flight porting orders, applies missed transitions, resumes stalled sagas (webhooks primary) (`apps/api/src/index.ts:193`). |
| `0 14 * * *` | `runGraceJob` | Grace warnings (day 1/15/27) + day-30 number release + campaign deactivation (`apps/api/src/index.ts:196`). |
| `0 15 * * *` | `runSubscriptionReconcileJob`, `runReferralMonthsJob` | Re-mirrors non-active companies from Stripe; reports stale invites; pays the referral months that are due (`apps/api/src/index.ts`). |

### Verify the crons

- **Cloudflare dashboard** → `loonext-api` → **Triggers → Cron Triggers**: all 9
  expressions listed with last-run status. **Workers & Pages → loonext-api →
  Observability** filters the invocation logs to `cron`.
- **Live logs:** `pnpm --filter @loonext/api exec wrangler tail` and watch a
  `*/5` window, or Cloudflare → Worker → Logs.
- **Sanity checks in data:** after an hour, `usage_events.stripe_reported_at` should
  be non-null for reported rows; `webhook_events` should have no rows with
  `processed_at IS NULL` older than ~10 minutes (the sweeper clears them).

> The `apps/api/src/mount.test.ts` suite asserts `wrangler.jsonc` and the
> `CRON_JOBS` map stay in lockstep — if you add/remove a cron, update both or CI
> fails.

---

## 2. Billing lifecycle: dunning & grace

- **Payment fails** → `invoice.payment_failed` → company `past_due`, outbound
  texting blocked, owner+admins emailed; Stripe Smart Retries run ~8 attempts over
  ~2 weeks (`apps/api/src/webhooks/stripe.ts:704`).
- **Retries exhausted** → (dashboard action = **cancel**, [03](./03-stripe.md) §5) →
  `customer.subscription.deleted` → company `canceled`, `canceled_at` stamped,
  numbers **suspended** (inbound still received), grace clock starts, day-1 warning
  sent (`apps/api/src/webhooks/stripe.ts:630`).
- **Grace period = 30 days** (`apps/api/src/billing/grace.ts:13`). The `0 14 * * *`
  cron sends warnings on **day 1 / 15 / 27** and on **day 30 releases** the numbers +
  deactivates the campaign (`apps/api/src/billing/grace.ts:8-13`). All notices go
  through the `grace_notices` ledger so the cron and the webhook can never
  double-send.
- **Resubscribe within grace** → checkout un-suspends the existing number instead of
  provisioning a new one (`apps/api/src/webhooks/stripe.ts:252-262`).

Invoices requiring bank confirmation (`invoice.payment_action_required`) trigger an
email with the hosted invoice link; no state change
(`apps/api/src/webhooks/stripe.ts:435-468`).

---

## 3. Monitoring

- **PostHog** — everything is there (D146, [docs/MONITORING.md](../MONITORING.md)).
  Unhandled `/v1` errors, each failing cron job and every ops notice are exceptions
  in Error tracking, sent through `apps/api/src/observability/capture.ts`, which
  scrubs them first: message bodies, phone numbers and addresses never leave.
  The Loonext dashboards show exceptions and outcome events, and PostHog's
  alerts email the founder's PostHog login. Nothing in our code sends an alert
  email, schedules a check or keeps monitoring state (D147).
- **Cloudflare monitors**: cron triggers that stopped, invocations the platform
  failed and webhook signature refusals, plus Cloudflare Status incidents for the
  Workers components, all emailed by Cloudflare Notifications
  ([docs/MONITORING.md](../MONITORING.md), "In Cloudflare").
- **`/health`** — `GET https://api.loonext.com/health` re-runs env validation; a 500
  naming a key means a secret is missing/invalid (`apps/api/src/index.ts:88-92`).
  Nothing polls it: no vendor we use offers an uptime check on this plan
  ([docs/MONITORING.md](../MONITORING.md), "What we deliberately do not have"). A
  keyword check should match `"ok":true`, not the whole body: the body is
  `{"ok":true,"capabilities":["telnyx-partition-v1"]}` and the capability list grows.
- **PostHog's key** — `POSTHOG_API_KEY` ([06](./06-env-reference.md) §E). Captures
  are best-effort: a PostHog failure never breaks the send/webhook path, it is
  only logged. With the key unset nothing is sent at all.
- **Cloudflare Workers Logs**: request volume, error rate and cron invocations for
  both `loonext-api` and `loonext-web`, persisted by each Worker's `observability`
  block.

---

## 4. Storage — allowance, caps, and accounting (D30)

Supabase Pro includes **100 GB** of storage; beyond it the marginal cost is
~$0.021/GB-month (`SPEC.md:1157-1162`, `docs/DECISIONS.md` D30). Loonext's
storage splits into two arms that are governed **differently on purpose**:

- **Generic (note/task) attachments — a budgeted allowance, enforced at upload.**
  Each company gets **Starter 5 GB / Pro 25 GB** of live attachments
  (`STORAGE_BUDGET_BYTES`, `apps/api/src/billing/plans.ts:43-45`). `POST
  /v1/attachments` claims the space through the atomic advisory-lock RPC
  `claim_attachment_storage`, which re-sums the company's live bytes under a
  per-company `pg_advisory_xact_lock` and inserts in one transaction — the claim
  is the **sole** budget authority (no check-then-write TOCTOU). Over budget →
  **409 `conflict`** with plain copy; freeing space means deleting files
  (`supabase/migrations/20260704030000_attach_fixes.sql:178-235`,
  `apps/api/src/routes/attachments.ts:254-319`). The per-file (25 MB) and
  per-owner (10) caps still stand. A maxed tenant costs ~$0.11 (Starter) / ~$0.53
  (Pro) per month — inside plan margin.
- **MMS media — bounded by metering + a per-message item cap, never
  budget-blocked.** Outbound MMS is already priced (3 segments) and rate/overage
  capped; inbound MMS is customer content and is **never** blocked on a budget —
  it is bounded per message at the first **≤10 items × ≤5 MB each**
  (`MAX_INBOUND_MEDIA_ITEMS`/`MAX_INBOUND_MEDIA_BYTES`,
  `apps/api/src/messaging/media.ts:32,41`).

**Accounting:** per-company stored bytes for both arms (generic
`attachments_bytes` + display-only `mms_bytes`) come from the exact-sum RPC
`api_storage_usage` (`supabase/migrations/20260704050000_storage_accounting.sql:29-50`),
surfaced by `GET /v1/usage` (`apps/api/src/routes/usage.ts`) and the
**`/settings/usage`** page (`apps/web/src/app/(app)/settings/usage/page.tsx`), so
an owner sees storage the way they see segments. Retention is unchanged
(conversation history + media kept while the account exists and through
grace/release); the soft-delete → 15-min hard-delete sweep (§1, `*/15` cron) is
the only reclamation path.

---

## 4b. Email authentication posture (#252)

**Verified 2026-08-02 by public DNS lookup** (`nslookup -type=TXT … 8.8.8.8`).
Recorded as a checked fact with a date rather than an assumed one, and
re-checkable by anyone — it needs no zone access, which matters because neither
Cloudflare token in this project can read zone settings.

| Record | Host | Status |
|---|---|---|
| SPF (sending) | `send.loonext.com` | ✅ `v=spf1 include:amazonses.com ~all` — Resend sends through SES, and this subdomain is the envelope sender, so SPF is checked here rather than at the root |
| SPF (root) | `loonext.com` | ✅ `v=spf1 include:_spf.mx.cloudflare.net ~all` — Cloudflare Email Routing, for inbound. Not a Resend path and correctly does not list SES |
| DKIM | `resend._domainkey.loonext.com` | ✅ present, 1024-bit RSA. Aligns on `loonext.com`, which is what `RESEND_FROM` (`noreply@loonext.com`) sends as |
| DMARC | `_dmarc.loonext.com` | ❌ **ABSENT** |

**The gap is DMARC, and it is a founder action** — adding a TXT record needs
zone access this project's tokens do not have. Start at monitor-only, which
changes nothing about delivery and begins collecting reports:

```
_dmarc.loonext.com  TXT  "v=DMARC1; p=none; rua=mailto:dmarc@loonext.com"
```

Why it matters even below Gmail/Yahoo's 5,000/day bulk threshold: without a
policy, a receiver deciding what to do with mail that fails alignment has
nothing from us to go on, and we get no aggregate reports — so the first sign
of a deliverability problem would be a customer saying they never got the
grace-period warning. SPF and DKIM both pass and align today, so `p=none`
should show clean reports immediately; tighten to `quarantine` once it does.

Re-check any time with:

```bash
nslookup -type=TXT _dmarc.loonext.com 8.8.8.8
```

**Nothing re-checks this for you any more.** The daily DNS check that used to
mail about a missing record was homemade monitoring and went with D146; the
domain's authentication status is now only in Resend's dashboard (Domains), and
the bounce and complaint rates are PostHog's "Limits and rates" alert. A dated
line in this document is only true on the day it was written: DNS is edited by
hand, at a registrar, by one person, so look at Resend's domain page after any
DNS change.

It never alerts on its own failure: a resolver that times out or answers badly
says nothing about our DNS, and "absent" and "could not ask" are kept as
different answers. Once a day rather than hourly, because adding a DNS record
takes days at best and twenty-four identical messages before anybody can act on
the first is how a mailbox stops being read.

### The second founder action: a critical sending subdomain

Separate from DMARC, and also DNS. `RESEND_FROM_CRITICAL` is wired through the
send path and already classified against the messages that need it — the
cancellation notice and the day-1/15/27 number-release ladder. It is unset, so
today everything sends from `RESEND_FROM` and nothing has changed.

Setting it needs a SECOND authenticated subdomain (its own SPF and DKIM in
Resend), because sending reputation is judged per DOMAIN. That is the whole
point: routine notification volume — "a customer texted you", firing all day —
is the stream whose bounces and complaints accumulate, and it must not be able
to take down the message that tells somebody their business number is about to
be released.

```
RESEND_FROM_CRITICAL = "Loonext <billing@send2.loonext.com>"
```

## 5. Rotating a leaked key

Set the new value, then invalidate the old at the vendor. No redeploy is needed for
the Worker to pick up a new secret; re-hit `/health` after.

| Key | Rotate at | Then |
|-----|-----------|------|
| `SUPABASE_SECRET_KEY` | Supabase → API → roll the `sb_secret_` key | `wrangler secret put SUPABASE_SECRET_KEY` |
| `STRIPE_SECRET_KEY` | Stripe → API keys → roll the restricted key | `wrangler secret put STRIPE_SECRET_KEY` |
| `STRIPE_WEBHOOK_SECRET` | Stripe → Webhooks → roll signing secret | `wrangler secret put STRIPE_WEBHOOK_SECRET` |
| `TELNYX_API_KEY` | Telnyx → API Keys → new V2 key, delete old | `wrangler secret put TELNYX_API_KEY` |
| `TELNYX_PUBLIC_KEY` | Only if Telnyx rotates the signing key | `wrangler secret put TELNYX_PUBLIC_KEY` |
| `TELNYX_VOICE_CONNECTION_ID` | n/a — an application **id**, not a credential; nothing to leak. Changes only if you recreate the Call-Control app ([04](./04-telnyx.md) §1) | `wrangler secret put TELNYX_VOICE_CONNECTION_ID` (only after recreating the app) |
| `POSTHOG_API_KEY` | PostHog → Project Settings → roll the project API key | `wrangler secret put POSTHOG_API_KEY` |
| `RESEND_API_KEY` | Resend → API Keys → new key, revoke old | `wrangler secret put RESEND_API_KEY` |
| `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY` | AWS, project loonext.email → IAM → Users → `loonext-email-sender` → create a new access key, then deactivate and delete the old one | `wrangler secret put` both |
| `SES_EVENTS_KEY` | `openssl rand -hex 32` | `wrangler secret put SES_EVENTS_KEY`, then update the stack `loonext-email` with the same value under `EventsKey` |
| `CLOUDFLARE_API_TOKEN` | Cloudflare → API Tokens | Update the GitHub Actions secret |
| Supabase **ES256 signing key** | Supabase → Auth → Signing Keys → rotate | JWKS auto-updates (~10 min edge cache); no Worker change |

> **Do NOT rotate `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`** except in a real
> compromise — rotation invalidates **every** existing push subscription
> (`apps/api/src/env.ts:44-50`). If you must, users re-subscribe on next visit.

After rotating any secret, run the [07](./07-go-live-checklist.md) §C smoke test's
affected leg (e.g. a Stripe test event after rotating the webhook secret).

---

## 6. Backups & restore (Supabase)

> **The runbook is `docs/DISASTER-RECOVERY.md`.** What follows is the Supabase
> half only. Postgres is **not** all our state — R2, Durable Object call state,
> Stripe and Telnyx do not roll back with it, and restoring the database alone
> leaves us inconsistent with all four. The runbook covers the reconciliation,
> the RPO/RTO targets (D74), the migration-after-restore question, and the
> measured drill. Read it before restoring anything.

- **Automated backups** ship with Supabase **Pro** — daily backups, with
  **Point-in-Time Recovery (PITR)** available as a paid add-on. **Checked
  2026-07-29: PITR is OFF**, so the real RPO is **up to 24 hours**, not D74's
  original 5 minutes. Recorded as a dated fact in `docs/DISASTER-RECOVERY.md` §2.
- **Check it rather than assume it:** `node scripts/ops/verify-backup-posture.mjs`
  asks the Management API directly (read-only, needs `SUPABASE_ACCESS_TOKEN` and
  `SUPABASE_PROJECT_REF`) and prints PITR status, the backup count and the age of
  the newest snapshot. It **exits non-zero while PITR is off**, so the tighter
  claim cannot drift back into a document. Run it before answering any question
  about RPO — including a security questionnaire.
- **Drill it:** `node scripts/ops/backup-drill.mjs` dumps, restores into a
  scratch database and verifies every per-table row count, timing each phase.
  Last run 2026-07-30: 2.0s for the full schema, all counts matched. An
  untested backup is a belief.
- **Restore: there is no restore-to-a-timestamp.** PITR is **off** on production
  (verified; `scripts/ops/verify-backup-posture.mjs`), so the restore points are
  the daily physical snapshots and the real RPO is up to 24 hours.
  `docs/DISASTER-RECOVERY.md` is the runbook; this bullet is only the pointer.
  For a full environment rebuild, migrations are the source of truth — a fresh
  project + `supabase db push` reproduces the schema exactly (CI proves this on
  every run via `supabase db reset`, `.github/workflows/checks.yml:49-50` in the
  SQL-tests job, repeated by the E2E job).
- **Object storage** (the `mms-media` bucket and the generic `attachments`
  bucket, §4) is not covered by DB PITR. Treat MMS media as reconstructable from
  Telnyx where possible; the generic attachments bucket holds note/task files
  with no upstream source, so for critical retention configure separate object
  backup if your compliance posture requires it.
- **Do not** manually edit the schema in the dashboard — always add a migration under
  `supabase/migrations/` so `db push` and CI stay authoritative.

---

## 7. Incident basics

1. **Triage with `/health`** — if it 500s, a secret is missing/invalid; the error
   names the key. Fix and re-check.
2. **Webhooks look stuck** — check `webhook_events` for rows with `processed_at IS
   NULL`. The `*/5` sweeper retries up to 5×; a row with `attempts=5` and a
   `last_error` needs manual attention (inspect `last_error`,
   `apps/api/src/webhooks/stripe.ts:104-109`). The signature is the auth — a spike of
   400s at `/webhooks/*` usually means a wrong `STRIPE_WEBHOOK_SECRET` /
   `TELNYX_PUBLIC_KEY` or clock skew (>5 min kills Telnyx verification,
   `apps/api/src/telnyx/verify.ts:17,68`).
3. **All authenticated requests 401** — the ES256 signing key was disabled/rotated
   away or `SUPABASE_JWKS_URL`/`SUPABASE_URL` is wrong. Confirm the JWKS URL serves
   keys and `iss` matches `<SUPABASE_URL>/auth/v1`
   (`apps/api/src/auth/jwt.ts:41-44`).
4. **Outbound texting blocked for one company** — expected when `past_due`/`canceled`
   (§2). Check `subscription_status`.
5. **CORS failures in the browser** — `APP_ORIGIN` on the Worker must exactly equal
   the web origin, no trailing slash mismatch (`apps/api/src/index.ts:75`).
6. **Rollback** — deploys are per-Worker; redeploy the previous commit
   (`pnpm --filter @loonext/api exec wrangler deploy --var GIT_SHA:<sha> --var DEPLOY_ENV:production`
   / the web deploy; without `DEPLOY_ENV` the Worker runs as `local`, see
   [05](./05-workers-deploy.md) §3) or use Cloudflare's version rollback. Migrations are **forward-only** — never `db push` a
   destructive change without a reviewed migration.
7. **Escalation** — PostHog Error tracking issue → identify the failing call
   (Supabase / Stripe / Telnyx / Resend), check that vendor's status page, and
   confirm the relevant secret.

---

Back to the [README index](./README.md).
