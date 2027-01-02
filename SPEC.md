# Loonext — Build Specification v2

**Status: authoritative.** This document is the single source of truth for the Loonext MVP build. It supersedes draft spec v1 and implements every binding decision in `docs/DECISIONS.md` (D1–D13). Where this spec states a value, API name, or behavior, it is final — build exactly this.

---

## 1. Overview & goals

Loonext is a shared SMS inbox for small service businesses. A company buys a subscription, gets a local business phone number, and every incoming text becomes a conversation that the whole team can see, reply to, assign, tag, note, and close — replacing the owner's personal cell as the business's texting front door.

**ICP (D12):** US and Canada home-service businesses — plumbing, landscaping, cleaning, HVAC, salons — with 1–10 field staff who currently text customers from a personal cell phone.

**Activation (D12):** a company sends its first outbound SMS **and** receives an inbound reply within 7 days of payment. Target: **60% of paying signups activated in week 1**; **week-4 logo retention ≥ 85%**.

**North-star onboarding metric (D12):** time from payment to first outbound send. The US 10DLC approval wait is the main threat to this metric; it is instrumented end-to-end in PostHog (event pair: `checkout_completed` → `first_outbound_sent`, plus `registration_submitted`, `registration_approved`).

**Positioning:** flat per-company pricing ("one price for your whole crew") against per-seat rivals (Quo at $15–19/user, Heymarket at ~$98/mo entry with 2-user minimum), and no-contract self-serve against Podium-style annual contracts. No sales calls, no onboarding calls, ever.

### Key rules (paid-first, updated for registration reality)

1. **No free trial that provisions a number.** A phone number exists only after a paid `checkout.session.completed` webhook with `payment_status == 'paid'`.
2. **No unpaid phone numbers.** Cancellation suspends the number; a daily cron releases it after a 30-day grace period.
3. **No outbound SMS unless the subscription is `active`.** `past_due`, `unpaid`, `canceled`, and `incomplete` all block outbound (HTTP 402 `subscription_inactive`). Inbound and the dashboard stay live through `past_due` and the cancellation grace period.
4. **Outbound to US destinations additionally requires an approved 10DLC campaign.** Gating is **per destination country**, never all-or-nothing: Canada-bound outbound works immediately after provisioning; US-bound outbound unlocks on campaign approval (~3–7 business days). Inbound works immediately for everyone. This expectation is stated **at checkout, before payment**.
5. **No manual onboarding.** Signup → checkout → number provisioning → 10DLC registration submission are fully automated. No human touches a customer account to activate it.
6. **No always-on servers.** Everything runs on Cloudflare Workers (request-driven + Cron Triggers), Supabase, and vendor webhooks. Idle cost is the fixed platform subscriptions only (§14).

---

## 2. Pricing & packaging (D5)

### Plans

| | **Starter — $29/mo** | **Pro — $79/mo** |
|---|---|---|
| Users (seats) | 3 | 15 |
| Phone numbers | 1 | 2 |
| Included **outbound** segments / month | 500 | 2,500 |
| Overage per extra outbound segment | $0.03 | $0.025 |
| Inbound SMS & MMS | Free, unmetered | Free, unmetered |

> **Enterprise (contact-sales, #83):** unlimited seats for crews larger than 15. Not a
> self-serve billable plan (`plan_id` stays `starter`/`pro`) — no Stripe price, no DB enum
> change; a "talk to us" tier that keeps the flat, no-per-user model at custom scale.

- **Metered:** outbound SMS segments, and calling minutes — INCLUDED on every plan since D42/#134 (D36 mechanics: billed-leg minutes both directions; 2,500 included on Starter / 6,000 on Pro, then 1¢/min under the same overage cap). Outbound **MMS meters as 3 segments**. Notes are free. Inbound SMS and MMS are free and unmetered (market table-stakes; COGS ~0.7¢/segment absorbed).
- **No per-seat add-ons in MVP.** The upgrade path is Starter → Pro. Seat and number limits are enforced server-side (§7, §10).
- **US registration fee: $29 one-time**, charged as a one-time line item on the first invoice (covers Telnyx's $4.50 brand fee + $15 campaign vetting + resubmission risk). It applies to every US company, and to Canadian companies that enable US texting (see §4.2). It is charged **at most once per company**: the line item is included only while `companies.registration_fee_paid_at IS NULL` — a company that cancels and resubscribes is never charged the fee again. Recurring 10DLC campaign fees ($1.50/mo Low Volume Mixed, $2/mo Sole Proprietor) are **absorbed into plan pricing** — there is never a visible monthly compliance line item.
- **Overage cap:** default **3× the included quota** (Starter: 1,500 total outbound segments/period; Pro: 7,500). Stored as `companies.overage_cap_multiplier` (default `3.00`; `NULL` = no cap). At the cap, `POST /v1/messages/send` returns `usage_cap_reached` and the owner gets a one-click raise in the usage screen. **Owner-only** setting (raise or remove). Email alerts fire at **80% and 100% of the included quota** (not of the cap).
- **Currency: USD only at launch.** CAD display prices via Stripe `currency_options` is a named fast-follow (§13).
- **Tax:** Stripe Tax enabled from day one — `automatic_tax` on Checkout and the subscription, SaaS product tax code set on both Stripe Products, prices tax-exclusive. Stripe Tax pay-as-you-go costs 0.5% per transaction. GST/HST registration is an operational runbook item (register at/before CAD $30,000 rolling-12-month revenue; Stripe Tax threshold monitoring watches US state nexus and Canadian thresholds).
- **UI copy rule (amended by D34/#121):** usage displays say "messages" with the segment count beside it and a plain-English explainer ("Long texts and emoji use more than one segment — 160 characters per segment for plain text, 70 with emoji"). Billing is always in segments internally. PUBLICATION of the concrete figures (included segments, overage rates, the MMS=3 rule, voice minutes) happens in exactly ONE public place: /legal/fair-use. Marketing and plan-picker surfaces carry the fair-use + spending-cap story with a link there and NO hard-limit numbers; the plan table above stays the internal billing spec.

### Unit-economics inputs (verified, used in §14)

$0.004/part Telnyx local SMS (each direction) + ~$0.003–0.0045/part US carrier passthrough; $1.10/mo per number ($1.00 number + $0.10 SMS capability); MMS $0.015/part out, $0.005/part in + $0.005–0.01 carrier; 10DLC $4.50 brand + $15/vetting-submission + $1.50–$2/mo campaign (billed 3 months upfront); Stripe 2.9% + $0.30 payments, 0.7% Billing, 0.5% Tax.

---

## 3. Architecture (D1, D13)

```
                         ┌──────────────────────────────────────────┐
Browser (desktop+mobile) │  apps/web — Cloudflare Worker            │
  Next.js UI, PWA,       │  Next.js 16 via @opennextjs/cloudflare   │
  service worker    ───► │  (OpenNext adapter, Node.js runtime)     │
        │                │  UI ONLY — no API routes, no webhooks    │
        │                └──────────────────────────────────────────┘
        │  Authorization: Bearer <Supabase JWT> + X-Company-Id
        ▼
┌──────────────────────────────────────────────────────────────────┐
│  apps/api — Cloudflare Worker (Hono, TypeScript)                 │
│  • /v1/*        JSON API (JWT-verified)                          │
│  • /webhooks/telnyx   (Ed25519-verified, single route)           │
│  • /webhooks/stripe   (HMAC-verified via constructEventAsync)    │
│  • Cron Triggers (all scheduled jobs, §11)                       │
└──────┬───────────────┬───────────────┬───────────────┬───────────┘
       │               │               │               │
       ▼               ▼               ▼               ▼
   Supabase         Telnyx          Stripe          Amazon SES
   Postgres+RLS     numbers, SMS/   Checkout,       transactional
   Auth (ES256)     MMS, 10DLC,     Billing Meters, email
   Storage (MMS)    msg profiles    Portal, Tax
   Realtime
   (Broadcast)

Browser ──(direct)── Supabase Auth (@supabase/ssr: signup/login/reset/invite-accept)
Browser ──(direct)── Supabase Realtime (private topic company:{id}, Broadcast)
Telnyx webhooks ───► apps/api /webhooks/telnyx
Stripe webhooks ───► apps/api /webhooks/stripe
PostHog (error tracking, health events and product events, D146)
GitHub Actions (Linux CI): typecheck, lint, vitest, build, wrangler deploy on main
```

### Components

- **Two Workers (D1).** `apps/web` serves the Next.js UI via `@opennextjs/cloudflare` (OpenNext adapter, **Node.js runtime**). `apps/api` is a plain Hono Worker owning the entire API, all webhooks, and all Cron Triggers. Webhook ingestion is thereby isolated from frontend deploys.
  - **No route may declare `export const runtime = 'edge'`** (OpenNext does not support the Edge runtime). **No Node.js middleware** — no `proxy.ts` and no `nodejs` runtime on the middleware: the adapter's Node middleware support is experimental and not officially maintained, so the middleware stays on the edge runtime.
  - **Workers Paid plan ($5/mo)** for cron CPU headroom (Paid: 10M requests + 30M CPU-ms included; cron allowance 250 triggers/account, 30s CPU for sub-hourly schedules; static asset requests free and unlimited).
  - Production builds and deploys run on **Linux CI (GitHub Actions)** — OpenNext does not guarantee Windows support locally; local development on Windows uses WSL.
  - `next/image` runs unoptimized (`images.unoptimized = true`) — Cloudflare Images is separately billed and the dashboard doesn't need it; keeps idle cost near zero.
- **Supabase (Pro plan, $25/mo, single US region `us-east-1`):**
  - **Postgres** — all tenant data, deny-by-default RLS (§6), FTS + pg_trgm search.
  - **Auth** — browser-direct via `@supabase/ssr`; **asymmetric ES256 signing keys enabled at project setup**; Worker verifies JWTs locally against `https://<project-id>.supabase.co/auth/v1/.well-known/jwks.json` (edge-cached 10 min). Sign-in emails, such as codes, go through Amazon like every other email (D274, D304).
  - **Storage** — private per-company-keyed bucket `mms-media` for MMS attachments; 5 MB per-bucket file limit; served via short-lived signed URLs minted by the API.
  - **Realtime** — **Broadcast-from-Database** (never `postgres_changes`), private topics authorized by RLS on `realtime.messages`. An event belonging to a number goes to `company:{id}:number:{n}`, admitted only to members whose effective access to that number is not `none`; company-wide events go to `company:{id}` — see §8, D85 and D88.
  - The Worker talks to Supabase with **supabase-js over HTTP using the `sb_secret_` key** (not the legacy service_role JWT); zero Postgres connections consumed. If raw SQL is ever required, Supavisor transaction mode on port 6543 — but the MVP uses PostgREST RPC (`security definer` SQL functions) for the multi-statement transactional paths (threading, send-gating).
- **Telnyx** — number search/orders, per-company messaging profiles, SMS/MMS, 10DLC registration, webhooks.
- **Stripe** — subscription-mode Checkout, Billing Meters, hosted portal (payment methods/invoices/cancellation only), Stripe Tax, Smart Retries.
- **Amazon SES** — all email (D266, D304, docs/deploy/12-amazon-email.md).
- **PostHog** (`posthog-node` in the API Worker and the call Durable Object, `posthog-js` and `posthog-node` in the web app, `posthog-android` and `posthog-ios` in the apps) for exceptions, health events and product events — with the PII policy in §10. What is sent, and what PostHog does with it, is `docs/MONITORING.md` (D146).
- **No-server rule:** all time-based work (grace-period release, webhook sweeping, usage re-reporting, registration polling) runs on **Workers Cron Triggers** in `apps/api` (§11). **Cloudflare Queues is explicitly not used in MVP** (D11): the `waitUntil` + `webhook_events` ledger + sweeper cron pattern is sufficient at MVP scale.

### Monorepo layout (D13)

```
loonext/
├── apps/
│   ├── web/            # Next.js 16 + Tailwind + shadcn/ui (OpenNext → CF Worker)
│   └── api/            # Hono Worker: /v1, /webhooks, cron handlers
├── packages/
│   └── shared/         # zod schemas, API types, error codes, segment estimator,
│                       # NANP area-code → {country, region, timezone} table
│                       # (region = USPS state / CA province code), constants
├── supabase/           # config.toml, migrations/
├── .github/workflows/  # checks.yml (the gate), main.yml (gate/release/ship), ship.yml (deploy)
├── pnpm-workspace.yaml
└── package.json
```

**Testing (D13):** vitest everywhere. Unit tests exercise real product code with only the network edge stubbed (Telnyx/Stripe HTTP via fetch mocks **in test code only**); integration tests run against local Supabase in CI. Dedicated suites required for: webhook signature verification (both providers), threading, quota/cap enforcement, opt-out enforcement, and the Stripe subscription state machine. **No mocks, stubs, simulations, or hardcoded values in product code paths.** All config via validated env bindings (zod schema evaluated at Worker startup; missing config fails loudly).

---

## 4. Onboarding & provisioning flow (D2, D6)

### 4.1 End-to-end sequence

```
1. Signup (browser ↔ Supabase Auth directly; email+password).
   Signup screen requires acceptance of the Acceptable Use Policy (checkbox;
   no SHAFT content, no purchased lists). Timestamp stored on company create.

2. POST /v1/companies
   { name, country ('US'|'CA'), requested_area_code, us_texting_enabled (CA only),
     aup_accepted: true }
   The number step sends it. The country is the area code's own, and a Canadian
   company starts with us_texting_enabled=false (D178).
   → creates company (subscription_status='incomplete'), creator becomes owner
     member, creates notification_prefs row.

3. POST /v1/billing/checkout { plan: 'starter'|'pro' } → Stripe Checkout
   (subscription mode).
   Gates (both return 409 `conflict`):
   • subscription_status already in ('active','past_due','unpaid') — one
     subscription per company, ever concurrent.
   • A canceled workspace owes US registration and has an incomplete rejected
     brand or campaign. A new workspace can check out with no drafts.
   Line items: licensed flat price (plan) + metered graduated price (NO quantity)
   + one-time $29 US-registration price when applicable (US company, or CA company
   with us_texting_enabled — AND registration_fee_paid_at IS NULL; see §2).
   client_reference_id = company_id. automatic_tax on.
   The plan step lets a Canadian company turn US texting on, with its fee, and
   says under the checkout button that it can be cancelled any time and that
   payments aren't refunded (D310).
   Before payment, explain when the number can receive texts, which registration
   details are needed after checkout, and that first US carrier approval
   typically takes 3 to 7 business days. The inbox stays available during US
   registration.

4. checkout.session.completed webhook (payment_status == 'paid') — THE ONLY
   provisioning trigger. Never provision from the redirect/success page.
   In waitUntil, atomically:
   a. Store stripe_customer_id, stripe_subscription_id, plan, period dates;
      subscription_status = 'active'; registration_fee_paid_at when fee line present.
   b. Start the provisioning saga (4.3).
   c. Submit an existing complete 10DLC registration once payment is recorded.
   Idempotent via webhook_events PK + phone_numbers.provisioning_key.

5. Business details (after checkout, for companies that owe US registration)
   Collects the brand draft if details are missing:
   • Legal business name, address and optional website
   • EIN (US) / BN (CA), or the sole proprietor's name and mobile number for OTP (D203)
   • Brand contact email and phone, and business vertical

6. Texting details (after checkout, for companies that owe US registration)
   Collects the campaign draft if details are missing:
   • Opt-in flow description (pre-filled truthful default, editable)
     "Customers text or call our business, ask us to text them in person or by
      phone, or request a text on our website. We never send marketing blasts."
   • Sample messages (pre-filled from ICP templates)
   Canadian companies with us_texting_enabled=false skip both registration steps.
   Saving the last draft triggers submission once the registration fee is paid.
   The registration poller retries a complete paid brand draft after a carrier outage.

7. Customer lands on the setup checklist, which live-renders the states:
   number provisioning → number active; US registration pending → approved.
   The app opens as soon as the workspace has paid, in both countries (D177).
   The owner can say how they heard about us here, once (D178).
```

### 4.2 Country/registration branches

| Company | Registration | $29 fee | Can send to CA | Can send to US |
|---|---|---|---|---|
| US | Brand + campaign, auto-submitted after payment | Yes, at checkout | Immediately after number active | After campaign `approved` |
| CA, `us_texting_enabled=true` | Same as US | Yes, at checkout | Immediately | After campaign `approved` |
| CA, `us_texting_enabled=false` | None submitted | No | Immediately (CASL rules apply, §5) | Blocked — `registration_pending` with an "Enable US texting" CTA |

"Enable US texting" later (CA companies): owner clicks the CTA → completes the wizard → `POST /v1/registration/enable-us` creates a one-off Stripe invoice for the $29 fee **with invoice metadata `{ purpose: 'us_registration', company_id }`** (auto-charged to the default payment method) → the §9 `invoice.paid` handler matches that metadata, stamps `registration_fee_paid_at`, and submits the registration (§4.4 R1). Same state machine from there.

**Sole Proprietor branch (D2):** brand is registered via Telnyx's Sole Proprietor path (mobile OTP that the brand contact must complete within 24 hours; limits: 1 campaign, 1 number, ~1,000 msgs/day). Mechanics: immediately after brand submission the API calls Telnyx `POST /v2/10dlc/brand/{brandId}/smsOtp`, which texts a 6-digit PIN (24-hour expiry) to the wizard's mobile number. The dashboard shows an explicit "Confirm your verification code" step while the OTP is outstanding (brand `identityStatus='PENDING'`): the input submits via `POST /v1/registration/otp { code }` → Telnyx `PUT /v2/10dlc/brand/{brandId}/smsOtp { otpPin }`; a "Resend code" action calls `POST /v1/registration/otp/resend` → Telnyx `POST /v2/10dlc/brand/{brandId}/smsOtp` (fresh PIN, new 24-hour window). PIN expiry never rejects the brand — the banner switches to "code expired" and Resend issues a new PIN. An hourly cron (§11) sends **one** nudge email at +12h if the OTP is still outstanding (`messaging_registrations.otp_nudged_at` records the send). Sole-prop campaign fee is $2/mo (absorbed). Sole-prop companies are capped to 1 number regardless of plan (UI states this at the wizard; `POST /v1/numbers/provision` returns 409 `conflict` when the brand row has `sole_proprietor=true` and a non-released number exists).

### 4.3 Number provisioning saga (idempotent)

One Telnyx **messaging profile per company** (D2) — isolates opt-out lists, throughput, and reputation per tenant. Saga steps, each independently retryable, keyed to a `phone_numbers` row inserted **first** with `status='provisioning'` and `provisioning_key` = Stripe checkout session id (initial number) or the request Idempotency-Key (Pro's 2nd number). Number columns are nullable until purchase succeeds. The initial insert copies `companies.requested_area_code` (collected at `POST /v1/companies`) into `phone_numbers.requested_area_code`; Pro's 2nd number takes it from the request body (§7).

```
S1. Ensure messaging profile:
    POST /v2/messaging_profiles { name: company_id, webhook_url:
      https://api.loonext.com/webhooks/telnyx, webhook_failover_url:
      https://api.loonext.com/webhooks/telnyx,   ← same route; enables Telnyx's
      whitelisted_destinations: ['US','CA'] }      3+3 delivery attempts (§7)
    Store companies.telnyx_messaging_profile_id. Skip if already set.
S2. Search: GET /v2/available_phone_numbers
      ?filter[country_code]=<company country>&filter[features]=sms
      &filter[phone_number_type]=local
      &filter[national_destination_code]=<requested_area_code>
    Fallback if the area code has no inventory: repeat the search with
      &filter[administrative_area]=<region> (the requested area code's state/
      province from the shared NANP table, §3) instead of the NDC filter
    (numbers must appear in a recent search to be orderable).
S3. Order: POST /v2/number_orders
      { phone_numbers: [{ phone_number }], messaging_profile_id,
        customer_reference: company_id }
    Persist telnyx_order_id IMMEDIATELY after the call returns (crash-after-buy
    protection), then number_e164 + telnyx_phone_number_id; status='active'.
```

**Failure handling:** any step error → `status='provision_failed'`, `last_provision_error` stored, PostHog exception. The 15-minute cron (§11) retries with backoff up to 5 attempts, and reconciles crash-after-buy windows by listing Telnyx numbers with `customer_reference = company_id` and adopting any orphan. After 5 failures, an ops notice (`ops:` fingerprint) reaches PostHog's alert (page the operator) — the customer-facing state stays "We're setting up your number — this is taking longer than usual. You don't need to do anything." The dashboard never shows a dead end.

Pro's second number: `POST /v1/numbers/provision` (owner/admin, active subscription, atomic count-vs-plan check, Idempotency-Key required) runs the same saga from S2.

### 4.4 Registration state machine (D2)

`messaging_registrations`: one **brand** row and one **campaign** row per company. Statuses: `draft → submitted → pending → approved | rejected`. Rejected → (customer edits in wizard) → `submitted` again (`submission_count` increments; resubmission vetting cost is absorbed — the $29 fee priced it in).

```
After payment and once both drafts are complete:
  R1. Submit brand: POST /v2/10dlc/brand (standard or sole-prop payload, field
      mapping below) → store telnyx_id (brandId) → brand: submitted.
      Sole-prop only: immediately trigger the OTP (POST /v2/10dlc/brand/
      {brandId}/smsOtp) — see §4.2.
  R2. On brand acceptance → submit campaign: POST /v2/10dlc/campaignBuilder
      (usecase LOW_VOLUME; SOLE_PROPRIETOR on the sole-prop path), declaring
      the STOP/HELP handling that §5 implements and the opt-in flow description
      from the wizard → store telnyx_id (campaignId) → campaign: submitted
  R3. Campaign approved → assign the company's number(s) to the campaign
      (POST /v2/10dlc/phoneNumberCampaign { phoneNumber, campaignId } per number)
      → registration complete; unlock US-bound sends; email:
      "US texting is live" ; PostHog `registration_approved`.
  R4. Campaign rejected → status 'rejected' + rejection_reason stored; an
      email with a link to the wizard's fix-and-resubmit form; dashboard banner.
```

A row transitions `submitted → pending` when the first Telnyx webhook or daily poll reports the brand/campaign in an in-review state (brand event `type` REGISTRATION with a non-final status, or campaign event `type` TELNYX_REVIEW / MNO_REVIEW); it stays `submitted` until Telnyx first acknowledges review.

**The US-send gate** (enforced by `POST /v1/messages/send` and `POST /v1/conversations`, and mirrored by the composer UI): US-bound outbound requires the company's campaign row to have `status='approved' AND deactivated_at IS NULL`; otherwise the send fails 403 `registration_pending`.

**Post-grace resubscribe (reactivation):** if `checkout.session.completed` arrives for a company whose campaign row has `deactivated_at` set (the grace-expiry cron deactivated it), the handler re-submits a new campaign against the existing approved brand via `POST /v2/10dlc/campaignBuilder` (campaign row → `submitted`, clear `deactivated_at`/`approved_at`/`rejected_at`, increment `submission_count`; brand row untouched). The US-send gate stays closed until the new campaign is approved (R3).

Status transitions are driven by **Telnyx webhooks** to `/webhooks/telnyx` — `event_type` values `10dlc.brand.update` and `10dlc.campaign.update` dispatch to the registration handler; unknown `event_type`s are acked and ignored — **plus a daily cron poll** of `GET /v2/10dlc/brand/{brandId}` and `GET /v2/10dlc/campaign/{campaignId}` as the authoritative fallback (D2): the poller compares remote status and applies any missed transition.

#### 10DLC API contract (Telnyx)

| Operation | Telnyx call |
|---|---|
| Create brand (standard & sole-prop) | `POST /v2/10dlc/brand` (payload includes `webhookURL` + `webhookFailoverURL` = `https://api.loonext.com/webhooks/telnyx`) |
| Brand status (poller) | `GET /v2/10dlc/brand/{brandId}` |
| Sole-prop OTP: trigger / resend | `POST /v2/10dlc/brand/{brandId}/smsOtp` |
| Sole-prop OTP: verify | `PUT /v2/10dlc/brand/{brandId}/smsOtp { otpPin }` |
| Sole-prop OTP: status | `GET /v2/10dlc/brand/{brandId}/smsOtp` |
| Create campaign | `POST /v2/10dlc/campaignBuilder` |
| Campaign status (poller) | `GET /v2/10dlc/campaign/{campaignId}` |
| Assign number to campaign | `POST /v2/10dlc/phoneNumberCampaign { phoneNumber, campaignId }` |
| Deactivate campaign (grace-expiry cron) | `DELETE /v2/10dlc/campaign/{campaignId}` |

**Webhook event mapping** (`data.event_type` → app transition):
- `10dlc.brand.update`: `type=REGISTRATION` in review → brand `pending`; brand accepted/verified (sole-prop: `identityStatus='VERIFIED'`) → brand `approved` (triggers R2); failed with `reasons` → brand `rejected` (reasons → `rejection_reason`).
- `10dlc.campaign.update`: `type=TELNYX_REVIEW`/`MNO_REVIEW` → campaign `pending`; `status=ACCEPTED` after MNO review → campaign `approved` (triggers R3); `status=REJECTED` → campaign `rejected` (reasons → `rejection_reason`).
- `10dlc.phone_number.update`: assignment `FAILED` → PostHog exception + provisioning-retry cron re-runs R3's assignment; `ADDED` → no-op (assignment already recorded).

**Wizard → Telnyx payload field mapping:**

| Wizard field (§4.1 step 5) | Brand payload (`POST /v2/10dlc/brand`) |
|---|---|
| Legal business name | `companyName` (standard) / `firstName`+`lastName` (sole-prop); `displayName` = company display name |
| EIN (US) / BN (CA) | `ein` (standard path; full identifier, stored — see §6) |
| Mobile (sole-prop) | `mobilePhone` = OTP target, `entityType='SOLE_PROPRIETOR'` |
| EIN present | `entityType='PRIVATE_PROFIT'` |
| Address | `street`, `city`, `state`, `postalCode`, `country` |
| Website | `website` (omitted for sole-prop without one) |
| Brand contact email / phone | `email`, `phone` |
| Vertical | `vertical` |

| Wizard field | Campaign payload (`POST /v2/10dlc/campaignBuilder`) |
|---|---|
| — | `brandId` (from R1), `usecase='LOW_VOLUME'` (`'SOLE_PROPRIETOR'` on sole-prop path), `autoRenewal=true` |
| Opt-in flow description | `messageFlow` |
| Sample messages | `sample1`, `sample2` |
| Generated samples | `sample3` covers review requests, `sample4` covers appointment reminders, and `sample5` covers missed-call follow-ups |
| — (fixed, matches §5) | `description` declares conversational service texts, appointment reminders, missed-call, away, help and emergency replies, number changes, ratings and reviews, quote and payment links, and website verification codes. `optinKeywords='START'`, `optoutKeywords='STOP'`, `helpKeywords='HELP'`, `helpMessage` = "{Business name}: reply STOP to opt out. Contact us at {brand contact phone}.", `embeddedLink=true`, `numberPool=false`, `ageGated=false` |

**Customer-facing states & copy (dashboard banner, exact strings):**

| State | Banner |
|---|---|
| Number provisioning | "Setting up your business number — usually under a minute." |
| Provisioning delayed/failed (internal) | "We're setting up your number — this is taking longer than usual. You don't need to do anything." |
| Registration submitted/pending | "US texting activates in ~3–7 business days (carrier approval). Receiving texts and texting Canadian numbers already work." |
| Sole-prop OTP outstanding | "One step left: enter the verification code we sent to {phone} to finish US registration." + input |
| Rejected | "US registration needs a fix: {rejection_reason}. Update and resubmit — it takes 2 minutes." + button |
| Approved (dismissible, 7 days) | "🎉 US texting is live." |

**Composer gating in the thread view:** attempting a US-bound send pre-approval disables the send button with inline text "US texting unlocks when carrier approval completes (~3–7 business days)." — the API independently enforces `registration_pending`.

**On cancellation:** the Telnyx campaign is **deactivated by the grace-expiry release cron** (§11, `DELETE /v2/10dlc/campaign/{campaignId}`, `deactivated_at` stamped on the campaign row) together with number release — this stops recurring campaign fees for churned customers (D2's requirement) while keeping the campaign alive during the 30-day grace so a resubscribe restores texting instantly. A post-grace resubscribe goes through the reactivation path above.

---

## 5. Messaging compliance (D3, D4)

### Opt-out model (D3)

- **Telnyx keyword auto-handling stays enabled** and maintains a profile-level block (sends to blocked numbers fail with Telnyx error **40300**). When Telnyx leaves HELP, INFO or AIDE to the app, it sends business-named help in the language of the keyword. A carrier auto-response marker prevents a duplicate. The app limits each help reply to once per hour per conversation and copy.
- **App-side mirror — `opt_outs` table** (`company_id`, `phone_e164`, `source: stop_keyword | manual | import | carrier`, `created_at`, `revoked_at`, UNIQUE(company_id, phone_e164)). The inbound webhook matches the standard standalone opt-out keywords (STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT) and the French requests `ARRET`, `ARRÊT` and `arrêtez de m’écrire`. It records the opt-out before sending a single French confirmation for a newly opted-out recipient. It skips the confirmation if Telnyx already answered. START/UNSTOP/YES revokes (`revoked_at` set). OUI can revoke once Telnyx has cleared any carrier block, and still confirms an appointment when there is no active opt-out. AIDE sends the French help reply when Telnyx has left it to the app.
- **Manual "Mark opted out"** staff action on every contact/conversation (FCC 2025 rule: honor *any reasonable* revocation phrasing, e.g. "please stop texting me" — Telnyx only catches exact standalone keywords). Manual opt-outs are enforced **solely app-side** by the send-time `recipient_opted_out` rejection below — no block rule is pushed to Telnyx (Telnyx exposes no write API for its opt-out list; its profile-level keyword block remains the carrier backstop for STOP-keyword opt-outs only). Revoke ("Mark opted in again") exists and is logged.
- Marking a contact opted out covers every saved number. A thread shows the opt-out for its own number. Staff can revoke an app-managed opt-out for the number in a thread or for a contact's primary number. Only the customer can lift a carrier STOP.
- **Send-time enforcement:** `POST /v1/messages/send` **hard-rejects** sends to opted-out numbers with error code `recipient_opted_out`. The conversation renders an "Opted out" banner and disables the composer. If a send ever slips through to Telnyx and comes back 40300, `messages.error_code = '40300'` is stored and displayed — blocked sends are never silent — **and (#331) an `opt_outs` row is recorded with `source='carrier'`**: the code is the carrier telling us this number opted out and we did not know, so the next send is blocked here rather than refused there again.
- **Outbound calling (D51):** `POST /v1/calls/browser` refuses outbound calls to numbers with an active workspace opt-out, using `recipient_opted_out`. The check covers conversation, contact and dialer calls and runs before line reservation and carrier dialing.
- All opt-out/opt-in changes write `conversation_events` rows (`opted_out` / `opt_out_revoked`), attached to the most recent conversation for the (company, phone) pair when one exists, with `conversation_id` null otherwise (§6 permits null for contact-level event types).
- CSV contact import supports an optional `opted_out` column → creates `opt_outs` rows with `source='import'`.
- **Carrier reconciliation (#331), daily.** Telnyx's opt-out list is READ-only to us, and the two lists diverge in both directions. A number Telnyx blocks that we have no record of is an inbound STOP whose webhook we missed: it is recorded with `source='carrier'` and reported to ops, because a run of them is a webhook-delivery failure rather than a change in customer behaviour. A number only WE hold is app-side enforcement working as designed and is never touched — deleting it would erase a manual opt-out on every run.
- **`carrier` and `stop_keyword` cannot be revoked in-app.** Both are enforced at the carrier, so clearing our row would leave the contact page claiming the person is textable while every send came back 40300. Only the customer texting START lifts either.
- **The gate is structural, and enforced by the compiler (#331).** `runPreSendGates` returns a `SendClearance` that only it can mint, and `dispatchOutbound` requires one for the destination it is about to text. A new outbound path that skips the gate does not compile; `messaging/send-paths.test.ts` additionally asserts nobody fabricates the proof.

### Consent attestation (D4)

- Replying within an existing **inbound** conversation: unrestricted.
- **Starting a new outbound conversation requires a consent attestation**: one mandatory checkbox in the compose flow — "**This customer asked us to text them**" — which writes `consent_source='attested'`, `consent_at`, `consent_attested_by` on the contact plus a `consent_attested` event. An inbound text or call records implied consent as `inbound_sms` or `inbound_call`. A call from a secondary number records consent on that number. Outbound calls leave consent unchanged.
- **Bulk compose, import-and-blast, and broadcast are explicitly out of scope** (D11) — deliberately, and for compliance. The API has no bulk-send surface.

### Quiet hours (soft, D4)

Composing a **new** outbound conversation between **8pm–8am destination local time** shows a confirm dialog: "It's {time} where this customer is. Send anyway?" Confirmed sends proceed and are logged (`quiet_hours_confirmed` event, `quiet_hours_confirmed: true` on the `POST /v1/conversations` request — the only route carrying the flag). Replies within existing conversations are exempt, so `POST /v1/messages/send` has no quiet-hours parameter. **No hard block.**

**The destination clock is a ladder (#292/D49), resolved at FIRE time**, in `apps/api/src/messaging/destination-clock.ts` — the ONE resolver, which compose uses too:

1. **`contacts.timezone`** — a person's correction. Area codes lie: a mobile number keeps its original code when its owner moves provinces, and a dispatcher who knows better can say so. Only the CORRECTION is stored; NULL means "infer", so the answer never goes stale when the NANP table is fixed.
2. **The destination area code**, via the static NANP table in `packages/shared`.
3. **`companies.timezone`** — the shop's own clock, when the area code has no region (a non-geographic US/CA code). A tradesperson's customers are overwhelmingly local to the business, so this is a far better estimate than treating the time as unknown, and it is a value the owner chose. It never runs out of rungs, which is what lets an automated path act rather than invent a policy.

The resolved `timezone_source` rides `GET /v1/contacts/:id` so a screen can say "from their area code" or "using your timezone" instead of presenting a guess as a fact, and it is recorded on the `quiet_hours_confirmed` event — a confirmation against the shop's clock is a weaker record than one against the customer's own. DST, including the hour that does not exist and the hour that happens twice, is the runtime's tzdata via `Intl`, never our own offset arithmetic.

### First-message identification (D4 — REVERSED 2026-07)

**Removed (owner direction, 2026-07).** The original D4 behavior — the first outbound-first message ever sent to a contact auto-appended `— {Business name}. Reply STOP to opt out` (CASL identification + CTIA), tracked via `contacts.first_identification_sent_at`, with a composer preview of the footer — no longer exists. No message is decorated; messages send exactly as typed. **The compliance trade-off was accepted knowingly:** first messages are no longer guaranteed to carry identification/opt-out text, which can weaken 10DLC standing and invite carrier filtering. Inbound STOP honoring and the `recipient_opted_out` send block (above) are unchanged. `contacts.first_identification_sent_at` remains in the schema but is never written (§6).

### AUP & records

- Signup requires accepting the Acceptable Use Policy: no SHAFT content, no purchased lists, no cold marketing. The same commitments appear in the 10DLC campaign descriptions.
- Consent records and message history are retained **at least 3 years** (CASL proof-of-consent). Nothing in the retention/soft-delete design (§6) deletes them earlier.
- Privacy policy discloses that personal information is stored/processed in the US (PIPEDA/Law 25 cross-border disclosure); Supabase region is US.

---

## 6. Database schema (D7, D8)

All tables live in `public`. Conventions: `uuid` PKs via `gen_random_uuid()`; **FKs declared explicitly, `ON DELETE RESTRICT` default** (CASCADE only on join/child tables noted); `updated_at` maintained by `moddatetime` on every mutable table; money customer-facing in **integer cents**, provider COGS in **`numeric` dollars** (per-segment costs are fractions of a cent). Companies are never hard-deleted; contacts and companies soft-delete via `deleted_at`; `messages`, `usage_events`, `opt_outs` are append-only (rows are never deleted; permitted column updates only).

### Extensions & enums

```sql
create extension if not exists moddatetime;
create extension if not exists pg_trgm;
create extension if not exists citext;

create type member_role         as enum ('owner','admin','member');
create type subscription_status as enum ('incomplete','incomplete_expired','active',
                                         'past_due','unpaid','canceled');
create type plan_id             as enum ('starter','pro');
create type number_status       as enum ('provisioning','active','suspended',
                                         'released','provision_failed');
create type registration_kind   as enum ('brand','campaign');
create type registration_status as enum ('draft','submitted','pending','approved','rejected');
create type conversation_status as enum ('new','open','waiting','closed');
create type message_direction   as enum ('inbound','outbound','note');
create type message_status      as enum ('received','queued','sent','delivered','failed');
create type opt_out_source      as enum ('stop_keyword','manual','import','carrier');  -- 'carrier' (#331): learned from Telnyx, not observed by us
create type consent_source_t    as enum ('inbound_sms','attested','widget_form','inbound_call');
create type usage_event_type    as enum ('sms_outbound','mms_outbound','adjustment');
create type conversation_event_type as enum
  ('status_changed','assigned','tag_added','tag_removed','opted_out',
   'opt_out_revoked','consent_attested','quiet_hours_confirmed',
   'spam_marked','spam_unmarked');
```

### Tables

```sql
-- Synced from auth.users by trigger (below).
create table public.profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.companies (
  id                          uuid primary key default gen_random_uuid(),
  name                        text not null,
  owner_user_id               uuid not null references auth.users(id) on delete restrict,
  country                     text not null check (country in ('US','CA')),
  us_texting_enabled          boolean not null default true,
  requested_area_code         text not null,                 -- collected at POST /v1/companies;
                                                             -- copied into phone_numbers by the saga (§4.3)
  stripe_customer_id          text unique,
  stripe_subscription_id      text unique,
  subscription_status         subscription_status not null default 'incomplete',
  plan                        plan_id,                       -- null until first checkout
  current_period_start        timestamptz,
  current_period_end          timestamptz,
  overage_cap_multiplier      numeric(6,2) default 3.00,     -- null = no cap (owner-set)
  telnyx_messaging_profile_id text unique,
  registration_fee_paid_at    timestamptz,
  aup_accepted_at             timestamptz not null,
  canceled_at                 timestamptz,
  deleted_at                  timestamptz,                   -- soft delete; never hard-deleted
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);

create table public.company_members (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete restrict,
  user_id        uuid not null references auth.users(id) on delete restrict,
  role           member_role not null default 'member',
  deactivated_at timestamptz,                                -- frees the seat
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (company_id, user_id)
);

create table public.invites (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete restrict,
  email       citext not null,
  role        member_role not null check (role <> 'owner'),  -- owner not assignable (D8)
  invited_by  uuid not null references auth.users(id) on delete restrict,
  expires_at  timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index invites_pending_uq on public.invites (company_id, email)
  where accepted_at is null and revoked_at is null;

create table public.phone_numbers (
  id                      uuid primary key default gen_random_uuid(),
  company_id              uuid not null references public.companies(id) on delete restrict,
  status                  number_status not null default 'provisioning',
  provisioning_key        text not null,        -- checkout session id | Idempotency-Key
  requested_area_code     text,
  country                 text not null check (country in ('US','CA')),
  number_e164             text,                 -- null until purchased
  telnyx_phone_number_id  text,
  telnyx_order_id         text,
  provision_attempts      int not null default 0,
  last_provision_error    text,
  suspended_at            timestamptz,
  released_at             timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create unique index phone_numbers_provkey_uq on public.phone_numbers (provisioning_key);
create unique index phone_numbers_e164_uq    on public.phone_numbers (number_e164)
  where status <> 'released';                   -- rows retained forever (status 'released')

create table public.messaging_registrations (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete restrict,
  kind             registration_kind not null,
  status           registration_status not null default 'draft',
  sole_proprietor  boolean not null default false,
  telnyx_id        text,                        -- Telnyx brand_id / campaign_id
  data             jsonb not null default '{}'::jsonb,  -- wizard payload. Stores the FULL EIN/BN
                                                        -- (business identifier — required for brand
                                                        -- submission, §4.4) for standard brands.
  rejection_reason text,
  submission_count int not null default 0,
  submitted_at     timestamptz,
  approved_at      timestamptz,
  rejected_at      timestamptz,
  deactivated_at   timestamptz,                 -- set by grace-expiry cron on churn (campaign row)
  otp_nudged_at    timestamptz,                 -- +12h sole-prop OTP nudge email sent (§4.2, §11)
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (company_id, kind)                     -- one brand + one campaign per company
);

create table public.contacts (
  id                           uuid primary key default gen_random_uuid(),
  company_id                   uuid not null references public.companies(id) on delete restrict,
  phone_e164                   text not null,
  name                         text,
  address                      text,
  notes                        text,
  consent_source               consent_source_t,
  consent_at                   timestamptz,
  consent_attested_by          uuid references auth.users(id) on delete restrict,
  timezone                     text,            -- #292/D49: a person's CORRECTION to the area-code inference; NULL = infer (never a cached copy)
  first_identification_sent_at timestamptz,     -- vestigial: footer removed (§5); never written now, kept to avoid a destructive drop
  deleted_at                   timestamptz,     -- soft delete
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now(),
  unique (company_id, phone_e164)
);
create index contacts_name_trgm  on public.contacts using gin (name gin_trgm_ops);
create index contacts_phone_trgm on public.contacts using gin (phone_e164 gin_trgm_ops);

create table public.conversations (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete restrict,
  contact_id       uuid not null references public.contacts(id) on delete restrict,
  phone_number_id  uuid not null references public.phone_numbers(id) on delete restrict,
  status           conversation_status not null default 'new',
  is_spam          boolean not null default false,
  assigned_user_id uuid references auth.users(id) on delete set null,
  last_message_at  timestamptz not null default now(),
  last_notified_at timestamptz,                 -- notification debounce (§8)
  closed_at        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint conversations_closed_consistency check ((status = 'closed') = (closed_at is not null))
);
-- THE THREADING INVARIANT: at most one open conversation per (company, number, contact).
create unique index conversations_open_uq on public.conversations
  (company_id, phone_number_id, contact_id) where closed_at is null;
create index conversations_inbox_idx    on public.conversations (company_id, status, last_message_at desc);
create index conversations_assigned_idx on public.conversations (assigned_user_id) where closed_at is null;

create table public.conversation_reads (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  last_read_at    timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- Notes are messages rows with direction='note' (they thread, search, paginate for free).
create table public.messages (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete restrict,
  conversation_id   uuid not null references public.conversations(id) on delete restrict,
  direction         message_direction not null,
  body              text not null default '',
  body_tsv          tsvector generated always as (to_tsvector('english', body)) stored,
  telnyx_message_id text,
  status            message_status,             -- null iff direction='note'
  segments          int,                        -- authoritative from Telnyx finalized `parts`
  encoding          text,                       -- 'GSM-7' | 'UCS-2' from Telnyx
  sent_by_user_id   uuid references auth.users(id) on delete restrict,
  error_code        text,                       -- e.g. Telnyx '40300' — never silent (D3)
  error_detail      text,
  idempotency_key   text,
  provider_cost     numeric(12,6),              -- COGS dollars (D7)
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint messages_note_status    check ((direction = 'note') = (status is null)),
  constraint messages_outbound_actor check (direction <> 'outbound' or sent_by_user_id is not null)
);
create unique index messages_telnyx_id_uq on public.messages (telnyx_message_id)
  where telnyx_message_id is not null;          -- webhook idempotency (D7)
create unique index messages_idem_uq on public.messages (company_id, idempotency_key)
  where idempotency_key is not null;            -- send idempotency (D10)
create index messages_conv_created_idx on public.messages (conversation_id, created_at);
create index messages_body_tsv_idx     on public.messages using gin (body_tsv);

create table public.message_attachments (
  id           uuid primary key default gen_random_uuid(),
  message_id   uuid not null references public.messages(id) on delete cascade,
  company_id   uuid not null references public.companies(id) on delete restrict,
  storage_path text not null,                   -- mms-media/{company_id}/{message_id}/{n} (both directions)
  content_type text not null,
  size_bytes   int,
  source_url   text,                            -- inbound: Telnyx media URL (expires ~30 days); outbound: NULL
  created_at   timestamptz not null default now(),
  unique (message_id, source_url)               -- idempotent inbound downloads (nulls are distinct,
);                                              -- so multiple outbound rows per message are allowed)

-- Audit timeline for status/assign/tag/opt-out/consent changes ONLY (notes live in messages).
create table public.conversation_events (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete restrict,
  conversation_id uuid references public.conversations(id) on delete cascade,
  actor_user_id   uuid references auth.users(id) on delete restrict,  -- null = system
  type            conversation_event_type not null,
  payload         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  -- conversation_id may be null only for contact-level events written when the
  -- contact has no conversation (POST /v1/contacts/:id/opt-out, CSV import, attest);
  -- when one exists, the event attaches to the most recent conversation for the pair.
  constraint conversation_events_conv_required check (
    conversation_id is not null
    or type in ('opted_out','opt_out_revoked','consent_attested'))
);
create index conversation_events_conv_idx on public.conversation_events (conversation_id, created_at);

create table public.tags (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  name       text not null,
  color      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index tags_name_uq on public.tags (company_id, lower(name));
-- Pre-seeded per company at creation: 'Quote sent', 'Scheduled', 'Won', 'Lost' (D7).

create table public.conversation_tags (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  tag_id          uuid not null references public.tags(id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (conversation_id, tag_id)
);

create table public.opt_outs (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  phone_e164 text not null,
  source     opt_out_source not null,
  created_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (company_id, phone_e164)               -- re-opt-out updates the row (never deleted)
);

create table public.usage_events (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete restrict,
  message_id         uuid references public.messages(id) on delete restrict,  -- null for 'adjustment'
  type               usage_event_type not null,
  quantity           int not null,              -- segments (MMS rows carry 3)
  meter_identifier   text,                      -- telnyx_message_id sent to Stripe
  stripe_reported_at timestamptz,               -- null = pending re-report by cron
  created_at         timestamptz not null default now()
);
create unique index usage_events_message_uq on public.usage_events (message_id)
  where message_id is not null;                 -- D7: nullable for non-message rows
create index usage_events_period_idx on public.usage_events (company_id, created_at);

create table public.webhook_events (
  provider    text not null check (provider in ('stripe','telnyx','resend')),
  event_id    text not null,
  event_type  text not null,
  payload     jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  claimed_at timestamptz,
  next_attempt_at timestamptz,
  abandoned_at timestamptz,
  attempts    int not null default 0,
  last_error  text,
  primary key (provider, event_id)              -- D7
);
create index webhook_events_unprocessed_idx on public.webhook_events (received_at)
  where processed_at is null;

create table public.templates (                  -- saved replies
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  name       text not null,
  body       text not null,
  created_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index templates_name_uq on public.templates (company_id, lower(name));

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  endpoint   text not null,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

create table public.notification_prefs (
  user_id       uuid not null references auth.users(id) on delete cascade,
  company_id    uuid not null references public.companies(id) on delete cascade,
  email_enabled boolean not null default true,
  push_enabled  boolean not null default true,
  updated_at    timestamptz not null default now(),
  primary key (user_id, company_id)
);

create table public.usage_alerts (               -- 80%/100% email idempotency
  company_id   uuid not null references public.companies(id) on delete restrict,
  period_start timestamptz not null,
  threshold    smallint not null check (threshold in (80,100)),
  sent_at      timestamptz not null default now(),
  primary key (company_id, period_start, threshold)
);

create table public.grace_notices (              -- day-1/15/27 grace-warning email idempotency (§9, §11)
  company_id    uuid not null references public.companies(id) on delete restrict,
  canceled_at   timestamptz not null,            -- the cancellation this notice belongs to
  threshold_day smallint not null check (threshold_day in (1,15,27)),
  sent_at       timestamptz not null default now(),
  primary key (company_id, canceled_at, threshold_day)
);
```

### Threading rule — the invariant (D7)

On inbound message from phone `P` to number `N` of company `C` (executed inside one transaction in a `security definer` SQL function; race-safe via the partial unique index + on-conflict re-select; message insert idempotent via `messages_telnyx_id_uq`):

1. **Upsert contact** on `UNIQUE(company_id, phone_e164)`; the upsert **clears `deleted_at`** — an inbound message resurrects a soft-deleted contact (soft delete hides a contact from lists; it never blocks the phone number).
2. If a conversation with `closed_at IS NULL` exists for `(C, N, contact)` → **append**. If its status is `waiting` → flip to `open`.
3. Else if the **most recent closed** conversation for the triple has `is_spam` → **append to it silently** (stays closed, stays spam, no notification — §8's notification pipeline checks `is_spam`; the `message.created` broadcast still fires, and clients ignore events for conversations with `is_spam=true` outside the spam filter view).
4. Else if closed **within 30 days** → **reopen it** (`closed_at = NULL`, status `new`).
5. Else **create a new conversation** (status `new`).

Close/reopen semantics: `status='closed'` sets `closed_at`; transitioning to any other status clears it (enforced by the CHECK constraint; API sets both atomically). "Mark as spam" sets `is_spam = true` **and** `status='closed'`; un-spam clears `is_spam`. Outbound-first conversations are created with status `open`. Pipeline stages ("Quote sent", "Scheduled", "Won", "Lost") are **pre-seeded conversation tags**, not statuses.

### RLS posture (D8)

- **RLS enabled, deny-by-default, on every table above.** No policies grant `anon`/`authenticated` any access to data tables, and **no GRANTs** are issued to those roles (the project's post-May-2026 no-auto-grant default is kept). The browser never touches PostgREST.
- The Worker uses the **`sb_secret_` key** (BYPASSRLS) and performs all authorization itself (§10).
- **What RLS here does and does not buy (#347).** It was previously described as "defense-in-depth", which overstates it in the direction that matters. Deny-by-default with no grants is genuinely strong against **a leaked publishable key or a stray PostgREST call** — those reach nothing. It is worth **nothing** against **a handler bug**, because the Worker's key bypasses it: an unscoped query in our own code is executed exactly as written. So tenant isolation is **one layer, not two**, and the §10 rule below is load-bearing rather than belt-and-braces. Calling it defence-in-depth is the kind of wording that leads a future reader to skip a check on the grounds that something else would catch it. Nothing else would.
- The **only** RLS policy for end users is on `realtime.messages`, authorizing private Broadcast topics (§8).
- Storage: `mms-media` bucket is private; no storage RLS policies for end users; the API mints signed URLs after membership checks.

### Triggers

```sql
-- updated_at on every mutable table:
create trigger set_updated_at before update on public.<table>
  for each row execute function moddatetime(updated_at);
-- (applied to: profiles, companies, company_members, invites, phone_numbers,
--  messaging_registrations, contacts, conversations, messages, tags, opt_outs,
--  templates, notification_prefs)

-- Profile sync from Supabase Auth:
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', ''))
  on conflict (user_id) do update set display_name = excluded.display_name;
  return new;
end $$;
create trigger on_auth_user_created after insert or update on auth.users
  for each row execute function public.handle_new_user();

-- Realtime broadcast triggers: see §8 (messages INSERT, messages UPDATE-of-status,
-- conversations UPDATE, phone_numbers UPDATE, messaging_registrations INSERT/UPDATE
-- → realtime.send(...) with ID-only payloads into company:{id}).
```

### Search (D7, scope extended by D29)

- **Messages (incl. notes):** generated `tsvector` column + GIN (`messages_body_tsv_idx`); queried with `websearch_to_tsquery('english', q)`; hits expose the matched message's `direction` so notes are labelable.
- **Contacts:** pg_trgm GIN on `name` and `phone_e164` (partial-name and partial-number matches).
- **Tasks / attachments / templates (D29):** pg_trgm GIN on `tasks.title`+`description`, `attachments.file_name`, and `templates.name`+`body` (partial indexes on the live-row predicates); fuzzy similarity-ranked arms in the same function. MMS media is deliberately not filename-searchable (carrier media carries no filename).
- No external search service. `GET /v1/search` (backed by `api_search_v2`) returns per-entity sections; conversations stay keyset-paginated, the palette arms are first-page-only.

---

## 7. API surface (D8, D10)

### Conventions (D10)

- Base prefix **`/v1`**; webhooks unversioned at **`/webhooks/*`**.
- Auth: `Authorization: Bearer <Supabase access token>` on every `/v1` route; **`X-Company-Id`** header on every route except `GET /v1/me`, `POST /v1/companies`, `POST /v1/invites/accept`. The Worker validates the header against `company_members` for the verified `sub` (§10).
- **Session revocation (#236):** the same round trip also checks the token's `session_id` claim against `user_sessions`, so a device that has been signed out fails its **next** request rather than when its access token expires. Applies to the company-exempt routes too. Clients send **`X-Client: web|android|ios`** so the signed-in-devices list can name the app.
- **Single resources:** bare JSON object, `200`/`201`. **Lists:** `{ "data": [...], "next_cursor": "…" | null }` — cursor-based only, opaque base64 of the sort key; **no offset pagination anywhere**. Conversations key on `(last_message_at, id) DESC` (mutable-key caveat: clients dedupe by `id`), default 25. Messages key on `(created_at, id) DESC`, default 50, max 100.
- **Errors:** `{ "error": { "code": "...", "message": "..." } }` with stable codes:

| Code | HTTP | Meaning |
|---|---|---|
| `unauthorized` | 401 | Missing/invalid JWT |
| `forbidden` | 403 | Role or membership insufficient |
| `subscription_inactive` | 402 | Company not `active` (send/provision paths) |
| `usage_cap_reached` | 402 | Overage cap hit; owner can raise |
| `registration_pending` | 403 | US-bound send without an `approved`, non-deactivated campaign (§4.4 gate) |
| `recipient_opted_out` | 403 | Destination is on the opt-out list |
| `validation_failed` | 422 | Body/param validation (zod) |
| `unsupported_service_code` | 422 | An N11 code dialed through the business line must be entered on a phone instead |
| `not_found` | 404 | — |
| `conflict` | 409 | Uniqueness/state conflict |
| `mfa_required` | 403 | #314 — the workspace requires a second factor, the grace window has passed, and this token has none. Its own code, not a `forbidden` with prose, because all three clients ROUTE on it to the enrolment screen |
| `mfa_challenge_required` | 403 | #496 — this USER holds a verified factor and this token is `aal1`. Enrolling is itself the demand: no workspace policy, no grace window. Distinct from `mfa_required` because the remedy is the opposite — that one says "go and enrol", this says "enter a code" |
| `rate_limited` | 429 | Per-company or per-IP limit |

- **`POST /v1/messages/send` and `POST /v1/conversations` require an `Idempotency-Key` header** (client UUID). The message row is inserted **before** the Telnyx call; a concurrent/duplicate request returns the existing row (and, on `POST /v1/conversations`, the existing conversation) with `200`.
- **CORS:** `apps/api` serves CORS for the exact web origin **`https://app.loonext.com` only** — allow methods `GET, POST, PATCH, PUT, DELETE`; allow headers `Authorization, X-Company-Id, Idempotency-Key, Content-Type`. No wildcard origins. `/webhooks/*` routes send **no** CORS headers.

### Routes

Roles: **O**=owner, **A**=admin, **M**=member. "O/A" = owner or admin. All conversation/message/contact/tag/template routes = any active member.

**#315 — roles are capability SETS, not ranks.** The table above reads as a
hierarchy because the first three are one; two more are not. Gates ask for an
axis (`billing.manage`, `team.manage`, `conversations.send`, …), and a role is
the set of axes it holds — see `packages/shared/src/capabilities.ts`, which all
three clients and the API read from (the phones hand-port it in
`MemberRole.has`).

| Role | Holds | Exists because |
|---|---|---|
| `read_only` | `workspace.access`, `conversations.read` | An owner's partner, an accountant, a consultant who should SEE the work and never text a customer as the business. Composer shows the view-only banner on all three clients. |
| `bookkeeper` | `workspace.access`, `billing.manage` | The bookkeeper or spouse doing the books. Before it, handing somebody billing meant making them an admin — which also handed them every customer conversation — so owners shared their own login instead, defeating #191 attribution, #231 audit and #314 MFA at once. |

Neither is on the owner ⊃ admin ⊃ member line, so `requireRole` refuses both at
every rank gate — the fail-closed property that made converting the 137 gates
incrementally safe. `bookkeeper` is the only role with no conversation access at
all, and every primary surface in every client is a conversation surface, so
each client gives it a landing of its own: web falls the sidebar back to
Billing and redirects `/inbox`; Android renders the Billing overlay instead of
the four-slot shell; iOS makes Settings the navigation root instead of the tab
shell.

| Method & path | Role | Purpose / shape |
|---|---|---|
| `GET /v1/me` | any | `{ user_id, display_name, memberships: [{company_id, name, role, subscription_status}] }` |
| `POST /v1/companies` | any | Create company: `{ name, country, requested_area_code, us_texting_enabled?, timezone?, aup_accepted: true }` → company; creator = owner. Signup accepts an IANA zone or browser offset (D15). |
| `GET /v1/company` | M | Company + plan, subscription_status, period, cap, numbers summary, registration summary |
| `PATCH /v1/company` | O/A | `{ name? }`; `{ overage_cap_multiplier? }` **owner only** (number or null) |
| `POST /v1/billing/checkout` | O/A | `{ plan: 'starter'\|'pro' }` → `{ url }` Stripe Checkout session (§9 composition); 409 `conflict` for a live subscription or an incomplete rejected US registration on resubscribe (§4.1 step 3) |
| `POST /v1/billing/portal` | O/A | → `{ url }` hosted portal (payment methods, invoices, cancellation only) |
| `POST /v1/billing/change-plan` | billing.manage | `{ plan: 'starter'\|'pro' }` — upgrades prorate immediately. Downgrades start at period end and require at most one number and three active or reserved seats. The pending Starter limit applies to new invites and numbers until the downgrade takes effect or is withdrawn. |
| `POST /v1/billing/cancel-plan-change` | billing.manage | Keep Pro by releasing the pending Stripe schedule before Starter takes effect. |
| `GET /v1/usage` | M | `{ period_start, period_end, included_segments, used_segments, overage_segments, cap_segments, projected_overage_cents }` from `usage_events` |
| `GET /v1/numbers` | M | List numbers with status |
| `POST /v1/numbers/provision` | O/A | Pro 2nd number: `{ requested_area_code }` (zod-validated against the shared NANP table; country fixed to the company's). Requires `Idempotency-Key`, active subscription, atomic count-vs-plan check; 409 `conflict` when the brand row has `sole_proprietor=true` and a non-released number exists (§4.2 cap) |
| `DELETE /v1/numbers/:id` | O | Release a number (type-to-confirm in UI); needed pre-downgrade; **never automatic** |
| `GET /v1/registration` | M | Brand + campaign rows (status, rejection_reason, timestamps) |
| `PUT /v1/registration` | O/A | Save/update wizard data after initial checkout (draft or rejected → resubmit) |
| `POST /v1/registration/submit` | O/A | Submit a completed `draft` (first-submission recovery path) or resubmit after a rejection fix |
| `POST /v1/registration/otp` | O/A | Sole-prop OTP: `{ code }` → Telnyx `PUT /v2/10dlc/brand/{brandId}/smsOtp { otpPin }` (§4.2); 422 `validation_failed` on a wrong/expired PIN |
| `POST /v1/registration/otp/resend` | O/A | Re-trigger the sole-prop OTP SMS (`POST /v2/10dlc/brand/{brandId}/smsOtp` — fresh PIN, new 24h window) |
| `POST /v1/registration/enable-us` | O | CA companies: one-off $29 invoice with metadata `{ purpose: 'us_registration', company_id }` → submit on `invoice.paid` (§4.2, §9) |
| `GET /v1/conversations` | M | Cursor list with `status`, `assigned_user_id`, `unassigned`, `phone_number_id`, `tag_id`, `is_spam`, and `q` filters. Choose one assignee filter. A specific line must belong to the workspace and be visible to the caller. |
| `POST /v1/calls` | M | D38 click-to-call bridge: `{ conversation_id }` → dials the member's own cell from the business number (AMD-gated), webhook bridges to the customer; 202 `{ status: 'dialing', call_session_id }`. Gates: #106 'text' level, live subscription (D42: no module — calling is included), `call_cell_e164` set AND VERIFIED (D40), no in-flight outbound session for the conversation (#133), D36 voice cap (`usage_cap_reached`). Dial-then-persist failures compensate with an agent-leg hangup |
| `GET`/`PUT /v1/calls/cell` | M | D38/D40: the member's OWN bridge cell (`company_members.call_cell_e164`, NANP; self-service per membership) → `{ call_cell_e164, verified, code_sent? }`. PUT of a new/unverified cell texts a 6-digit code from the business number (raw Telnyx send — no messages row, never metered; 60s cooldown, 6/24h window, VERIFY_RATE_LIMITER on the target cell, opt-out pre-checked) |
| `POST /v1/calls/cell/verify` | M | D40: `{ code }` → attempt-capped (5) hash check against the pending code (10 min TTL); success stamps `call_cell_verified_at`, unblocking the bridge |
| `GET /v1/calls` | M | #129 call log from the `calls` read model: `{ id, caller_e164, contact_name, phone_number_id, conversation_id, outcome ('answered'\|'voicemail'\|'missed'\|null), direction ('inbound'\|'outbound'), forward_seconds, started_at }`; `?outcome=` filter; cursor on `(started_at, id)`; #106 number-access deny list applied in-SQL |
| `POST /v1/conversations` | M | Start outbound-first: `{ contact_id \| phone_e164, phone_number_id, body, consent_attested: true, quiet_hours_confirmed? }` + `Idempotency-Key` → creates/attests contact, conversation (status `open`), sends first message (all send gates apply). If an open conversation already exists for the (contact, number) pair (`conversations_open_uq`), the message is appended to it instead — gates and consent attestation still apply and are recorded — and that conversation is returned (`200`) |
| `GET /v1/conversations/:id` | M | Conversation + contact + tags + **embedded first page of messages** (`messages: { data, next_cursor }`) |
| `PATCH /v1/conversations/:id` | M | `{ status?, assigned_user_id?, is_spam? }` — writes `conversation_events` per changed field; close/reopen = status transitions |
| `GET /v1/conversations/:id/messages` | M | Cursor list, newest-first. Message objects everywhere (here and the embedded page) carry `attachments: [{id, content_type, size_bytes}]` |
| `GET /v1/attachments/:id/url` | M | Mint a short-lived signed Storage URL (membership-checked) → `{ url, expires_at }`; TTL 1 hour |
| `POST /v1/conversations/:id/notes` | M | `{ body }` → messages row `direction='note'` |
| `GET /v1/conversations/:id/events` | M | Audit timeline, cursor list |
| `POST /v1/conversations/:id/tags` | M | `{ tag_id }` or `{ name }` (create-on-attach) |
| `DELETE /v1/conversations/:id/tags/:tag_id` | M | Detach |
| `POST /v1/conversations/:id/read` | M | Upsert `conversation_reads` for caller |
| `POST /v1/messages/send` | M | `{ conversation_id, body, media?: [{content_type, base64}] }` + `Idempotency-Key` → message row (status `queued`). Media limits (422 `validation_failed`): max 3 items, ≤1 MB each decoded, `content_type` in the #189 deliverable MMS set (images jpeg/png/gif/webp, audio mpeg/mp4/amr/wav/ogg/3gpp, video mp4/3gpp/quicktime, PDF, vCard, calendar, plain text — canonical list: packages/shared/src/mms.ts `MMS_OUTBOUND_MEDIA_TYPES`; SVG stays excluded). Gate order: membership → subscription `active` → destination is US/CA NANP area code → per-destination registration gate → opt-out check → cap check → rate limit → insert → Telnyx `POST /v2/messages` |
| `POST /v1/messages/:id/retry` | M | Re-send a `failed` outbound **only when `telnyx_message_id IS NULL`** (the Telnyx API call failed before an ID was assigned): new Telnyx call, same row. Carrier-finalized failures (e.g. 40300) are not retryable — 409 `conflict`; the user composes a new message |
| `GET /v1/contacts` | M | `q` via pg_trgm; cursor list |
| `POST /v1/contacts` | M | `{ phone_e164, name?, address?, notes? }` — updates or restores an existing contact with this primary number. An alternate number belonging to another contact returns 422 with `error.existing_contact_id`. |
| `GET /v1/contacts/:id` · `PATCH /v1/contacts/:id` | M | Read/update |
| `DELETE /v1/contacts/:id` | M | Soft delete (`deleted_at`) — hides the contact from lists only; any later upsert path (inbound message, `POST /v1/contacts`, CSV import) clears it |
| `POST /v1/contacts/import` | O/A | CSV multipart: columns `phone,name,address,notes,opted_out?`; upserts on phone (clears `deleted_at`); `opted_out=true` → opt_outs `source='import'`; returns `{ imported, updated, skipped, errors }` |
| `POST /v1/contacts/:id/opt-out` | M | Manual opt-out (`source='manual'`) + event; enforced app-side at send time only (§5 — no Telnyx push) |
| `POST /v1/contacts/:id/opt-out/revoke` | M | Revoke + event |
| `GET /v1/tags` | M | List (create happens on attach) |
| `DELETE /v1/tags/:id` | O/A | Delete tag (cascades from conversation_tags) |
| `GET /v1/templates` | M | Saved replies — using one is every member's |
| `POST /v1/templates` · `PATCH /v1/templates/:id` · `DELETE /v1/templates/:id` | O/A | #461: curating the shared set is admin's, like the away message |
| `GET /v1/search?q=` | M | `{ conversations: [...], contacts: [...] }` (FTS + trgm, §6) |
| `GET /v1/members` | M | Members + roles + profiles |
| `PATCH /v1/members/:id` | O/A | `{ role: 'admin'\|'member' }` — owner role never assignable; owner row immutable. Ownership moves only through the #332 handover below. With a role that can't answer customers, `reassign_to: <user id>\|null` hands their open work on (D348) |
| `GET /v1/company/ownership` | M | #332 — who owns it, who is named backup, what is in flight, and what THIS caller may do (`can_offer`, `can_claim`, `can_cancel`) |
| `POST /v1/company/ownership/backup` | **O** | #332 — `{ member_id \| null }`. Names the one person who may later claim ownership; null clears it. Never the owner themselves |
| `POST /v1/company/ownership/offer` | **O** | #332 — `{ member_id }`. Two-sided: nothing moves until the recipient accepts, and the offer expires in 7 days |
| `POST /v1/company/ownership/claim` | any member | #332 — the **named backup only** (gated in SQL, not by role: the backup may be a plain member). Starts a 7-day window during which the owner can veto with one click |
| `POST /v1/company/ownership/accept` | any member | #332 — the recipient takes it. Atomic swap: outgoing owner → admin, recipient → owner, backup nomination cleared. 409 `conflict` if a claim has not ripened |
| `POST /v1/company/ownership/cancel` | any member | #332 — the owner's veto and the recipient's decline are the same route. An uninvolved admin gets 403, so nobody can freeze a dead owner's workspace |
| `DELETE /v1/members/:id` | O/A | Remove (sets `deactivated_at`, frees seat). `?reassign_to=<user id>` takes over their open conversations, tasks and future visits (D184) |
| `GET /v1/sessions` | any | #236 — the caller's own signed-in devices: `{ id, client, user_agent, location, signed_in_at, last_active_at, current }`. Bearer-only (a session belongs to the person, not to a workspace) |
| `POST /v1/sessions/revoke` | any | #236 — `{ session_id }` signs one device out; `{ others: true }` signs out everywhere except the device asking. 409 `conflict` on the caller's own session (the sign-out button is the honest way to do that). Bearer-only |
| `GET /v1/members/sessions` | O/A | #236 — every active member's live devices, workspace-wide: `{ id, member_id, client, location, signed_in_at, last_active_at }`. Deliberately narrower than the self view — no user agent |
| `POST /v1/members/:id/sessions/revoke` | O/A | #236 — sign a member out everywhere. Admins may not sign the OWNER out (403 `forbidden`). Takes their push registrations with it; leaves a call in progress alone. Audited as `member.sessions_revoked` |
| `GET /v1/mfa` | any | #314 — enrolled factors, recovery codes remaining, and this token's `aal`. Bearer-only: a factor belongs to the person, and somebody being told to enrol must be able to reach this |
| `POST /v1/mfa/recovery-codes` | any | #314 — issue ten single-use codes. Plaintext is returned **once** and is never retrievable again. 409 `conflict` before a factor is verified. Bearer-only |
| `POST /v1/mfa/recover` | any | #314 — `{ code }` burns a code and **removes the factor**; it never elevates the session. 10 wrong tries → 429 `rate_limited` for an hour. Bearer-only |
| `PUT /v1/company/mfa` | **O** | #314 — `{ required, grace_days? }`. The grace deadline is fixed when it is set and a later save cannot move it. Enforcement answers `mfa_required` (403) on every company-scoped route once it passes |

**#496 — enrolling IS the demand.** A user holding a verified factor must
present it: `api_authorize_request` reports `mfa.enrolled` and the company
middleware answers `mfa_challenge_required` (403) on every company-scoped route
for an `aal1` token. No workspace policy is involved, and there is no grace
window — a person who turned two-factor on for themselves gets it enforced for
themselves. The workspace policy above keeps its separate meaning: it makes
enrolment *mandatory* for a crew, with a window to do it in.

The check sits after membership (so a non-member cannot mine whether an account
has MFA) and after the company-exempt early return, so every route that gets
somebody OUT of an MFA state stays reachable at `aal1`. The one exception is
`DELETE /v1/account`, which is company-exempt but is not an exit and is
irreversible — it asks for the factor itself. A person who lost their
authenticator burns a recovery code first, which removes the factor and is the
loud, audited path. [Account recovery](docs/ACCOUNT-RECOVERY.md)
| `GET /v1/invites` · `POST /v1/invites` | O/A | Accepts `{ email, role, note? }`, reserves a seat under the workspace lock, and sends a localized invite by email. Seats cover active members and pending, unexpired invites. Acceptance checks capacity again. |
| `POST /v1/invites/:id/resend` | O/A | Refresh a pending or expired invite. One resend per invite per 24 hours, within the workspace invite limit. |
| `DELETE /v1/invites/:id` | O/A | Revoke |
| `POST /v1/invites/accept` | any | `{ invite_id }` (the id is embedded in the invite email link). Verifies the JWT's verified email equals `invites.email` and the invite is pending/unexpired → creates the `company_members` row **and a `notification_prefs` row (defaults true/true)**; re-checks the seat limit with the same formula (409 `conflict` if full) |
| `GET /v1/notification-prefs` · `PUT /v1/notification-prefs` | M | `{ email_enabled, push_enabled }` |
| `POST /v1/push-subscriptions` | M | `{ endpoint, keys: {p256dh, auth} }` |
| `DELETE /v1/push-subscriptions/:id` | M | — |

There is **no** `POST /auth/*` on the Worker — all auth flows (signup, login, logout, refresh, password reset, invite acceptance) go through Supabase Auth directly from the browser (D8).

### Webhook routes — verify → ledger → ack → waitUntil (D8, D10)

**Single Telnyx route** `POST /webhooks/telnyx` (one URL per messaging profile is Telnyx's delivery model; payloads dispatch on `data.event_type`). Telnyx requires a 2xx **within 2 seconds** and retries up to 3× per URL plus 3× on a failover URL (6 attempts max) — duplicates are expected.

```
1. VERIFY   Telnyx: Ed25519 over `${telnyx-timestamp}|${rawBody}` from the
            telnyx-signature-ed25519 + telnyx-timestamp headers, via WebCrypto
            crypto.subtle.verify('Ed25519', …), public key from the portal
            (Worker secret). Reject > 5-min skew. 400 on failure.
            Stripe: stripe.webhooks.constructEventAsync(rawBody, sig, secret,
            tolerance, Stripe.createSubtleCryptoProvider()) — the sync variant
            fails on Workers.
2. LEDGER   INSERT INTO webhook_events (provider, event_id, event_type, payload)
            ON CONFLICT (provider, event_id) DO NOTHING.
            Conflict → already seen → ack 200 and stop.
3. ACK      Return 200 immediately (well inside Telnyx's 2 s window).
4. PROCESS  ctx.waitUntil(handler): dispatch, do the work, set processed_at
            (or attempts++/last_error on failure).
5. SWEEP    The 5-minute cron (§11) reprocesses rows where processed_at IS NULL —
            durability without Queues.
```

**Telnyx `event_type` dispatch:**
- `message.received` → threading transaction (§6), opt-out keyword handling (§5), MMS media download (idempotent: fetch each `media[].url` **immediately** — URLs expire after ~30 days but we never wait — into `mms-media/{company_id}/{message_id}/{n}`, insert `message_attachments`), notification pipeline (§8).
- `message.sent` → `messages.status='sent'` by `telnyx_message_id`.
- `message.finalized` → status `delivered`/`failed` (+`error_code`/`error_detail`), **authoritative `parts` + `encoding` stored**, `provider_cost` from payload cost when present, then the metering step (§9): insert `usage_events` + fire the Stripe meter event. When the carrier ID is still unknown, replay recent outbound finalized receipts for up to 15 minutes. Known website verification texts are excluded from conversation status handling and metering.
- The inbox marks a thread after a failed outbound text. The marker clears when the carrier accepts a later send or a retry.
- `10dlc.brand.update` / `10dlc.campaign.update` / `10dlc.phone_number.update` → registration state machine (§4.4 webhook event mapping). Unknown `event_type`s → ack, no-op.

**Stripe events handled** (configured on the webhook endpoint): `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, and (#422) `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`. Handlers treat events as **triggers** and re-fetch the subscription from the Stripe API before applying state (out-of-order guard) — see §9.

---

## 8. Realtime & notifications (D9)

### Broadcast-from-Database

**Supabase Realtime Broadcast**, never `postgres_changes` (single-threaded, per-client RLS reads — rejected). Postgres triggers publish into **private per-workspace topics** with **ID-only payloads**, and clients refetch via the API. Because `realtime.broadcast_changes()`'s default payload includes row data, the triggers call the underlying **`realtime.send()`** primitive with a minimal JSON body — same mechanism, ID-only payload as D9 requires. **There are two topic shapes and the note below is which:** an event that belongs to a NUMBER goes to `company:{company_id}:number:{phone_number_id}`, and only a genuinely workspace-wide event goes to `company:{company_id}`:

> **Delivery and reading are now authorized at the SAME granularity (#484).** This
> note used to describe two, because they were: joining was checked per company
> while reading was checked per number, so a member denied a number still received
> every id-only event for conversations on it — existence, direction and timing, in
> real time. No content leaked, but volume and rhythm did. That was D85's recorded
> exposure, and it is **closed**, not still accepted.
>
> - **An event that belongs to a number** publishes to
>   `company:{company_id}:number:{phone_number_id}` and nowhere else. Joining that
>   topic is authorized in SQL by the `realtime.messages` policy, which admits a
>   member only when `member_number_level` is not `none` — the same effective-access
>   rule the API uses, called from one place rather than reimplemented (D88).
> - **An event that belongs to the whole workspace** publishes to
>   `company:{company_id}`: `registration.updated` (a 10DLC registration authorizes
>   every number), `read.notifications` (one watermark per person),
>   `access.changed` and `number_set.changed` (the two "ask again" signals, which
>   must reach a member precisely when their number set is about to change).
>
> **One deliberate exception, and it is not a fallback for the transition:**
> `call.updated` for a call whose number was deleted has no number to be scoped to
> (`calls.phone_number_id` is `on delete set null`) and no surviving restriction to
> honour, because `number_access.phone_number_id` cascades. A leak requires a
> restriction. It goes to the company topic; dropping it would lose a state update
> to protect nothing. `number_scoped_topics.test.sql` NT-4 pins both halves of that.

The sketch below is the MECHANISM — `realtime.send` with a hand-built minimal body — and it predates #484: every conversation-scoped trigger now calls the one helper `public.broadcast_number_scoped(payload, event, company, number)` instead of spelling `'company:' || …` eight times, which is what made the boundary change one edit. The migrations are the authority.

```sql
create or replace function public.broadcast_message_change() returns trigger
language plpgsql security definer as $$
begin
  if tg_op = 'INSERT' then
    perform realtime.send(
      jsonb_build_object('conversation_id', new.conversation_id,
                         'message_id', new.id, 'direction', new.direction),
      'message.created', 'company:' || new.company_id::text, true);
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    perform realtime.send(
      jsonb_build_object('message_id', new.id, 'status', new.status),
      'message.status', 'company:' || new.company_id::text, true);
  end if;
  return null;
end $$;
create trigger messages_broadcast after insert or update on public.messages
  for each row execute function public.broadcast_message_change();

create or replace function public.broadcast_conversation_change() returns trigger
language plpgsql security definer as $$
begin
  perform realtime.send(jsonb_build_object('conversation_id', new.id),
    'conversation.updated', 'company:' || new.company_id::text, true);
  return null;
end $$;
create trigger conversations_broadcast after update on public.conversations
  for each row execute function public.broadcast_conversation_change();

-- Onboarding live states (§4.1 step 7): number provisioning → active,
-- registration pending → approved render without refresh.
create or replace function public.broadcast_provisioning_change() returns trigger
language plpgsql security definer as $$
begin
  if tg_table_name = 'phone_numbers' then
    perform realtime.send(
      jsonb_build_object('number_id', new.id, 'status', new.status),
      'number.updated', 'company:' || new.company_id::text, true);
  else
    perform realtime.send(
      jsonb_build_object('kind', new.kind, 'status', new.status),
      'registration.updated', 'company:' || new.company_id::text, true);
  end if;
  return null;
end $$;
create trigger phone_numbers_broadcast after update on public.phone_numbers
  for each row execute function public.broadcast_provisioning_change();
create trigger registrations_broadcast after insert or update on public.messaging_registrations
  for each row execute function public.broadcast_provisioning_change();
```

**Events.** Every one that ships, with the topic it goes to — the two shapes are the boundary described above, so the column is load-bearing rather than decorative. This list stood at five for a long time after it had stopped being five; `apps/web/src/lib/realtime/events.ts` (`REALTIME_EVENTS`) is the client-side twin and `provider-lifecycle.test.tsx` holds it equal to the bindings the provider actually registers.

| Event | Payload | Topic |
|---|---|---|
| `message.created` | `{conversation_id, message_id, direction}` | number |
| `message.status` | `{message_id, status}` + the D14 done fields and the #3 pin fields when present (done and pin toggles ride this same event) | number |
| `conversation.updated` | `{conversation_id, relist?}` (D333 — `relist` is true when it may belong in other lists now: it left Spam or the Trash, was opened again, or somebody set a reminder, a mute or a follow on it, which names nobody) | number |
| `task.changed` | `{conversation_id}` (TASKS.md T1.3 — create / assign / reschedule / soft-delete, a note, a tag or a link; **not** done, which rides `message.status`) | number |
| `contact.changed` | `{contact_id}` (D333 — what a screen shows of a customer changed: a field, a tag, another number or address, the Trash, a merge. Sent at commit. `null` when one write changed several) | company |
| `quote.updated` | `{conversation_id, quote_id}` (a quote was made, changed, sent, opened or answered) | number |
| `call.updated` | `{call_id, conversation_id, call_session_id, state, answered_by_user_id}` (#133 — /calls + the For You Recent-calls section refresh live) | number, **or company when the call's number was deleted** — the one deliberate exception above |
| `read.conversation` | `{conversation_id, user_id, is_read}` (clients clear notifications only when their own thread becomes read) | number |
| `port.updated` | `{port_request_id, status, messaging_port_status}` (PORTING.md §8.2) | number |
| `payment.updated` | `{conversation_id, payment_request_id, type}` (#607 — a deposit cleared, was refunded or was disputed; `type` is the `conversation_event_type` label verbatim, and `payment_request_id` is null unless the row's jsonb held a scalar the uuid parser accepts) | number |
| `number.updated` | `{number_id, status}` | company |
| `registration.updated` | `{kind, status}` (a 10DLC registration authorizes every number) | company |
| `read.notifications` | `{user_id}` (one watermark per person) | company |
| `access.changed` | `{company_id}` (#480/#484 — somebody's number access moved, or the number set did, so the topic set must be re-derived; company-wide on purpose, since a number nobody has joined yet has no topic to be told on) | company |

**Topic authorization** — RLS on `realtime.messages` (the only end-user policy in the system). The original policy is below and it is the SHAPE, not the current text: it admits the company topic alone, and the shipped predicate now also admits `company:{id}:number:{n}` through `is_company_topic_member` (per-number, D88), refuses a revoked session, and refuses a session that has not stepped up. Each of those is its own migration and the migrations are the authority.

```sql
create policy company_topic_read on realtime.messages
for select to authenticated using (
  realtime.messages.extension = 'broadcast'
  and exists (
    select 1 from public.company_members cm
    where cm.user_id = auth.uid()
      and cm.deactivated_at is null
      and realtime.topic() = 'company:' || cm.company_id::text
  )
);
```

Clients subscribe on inbox mount (`private: true`), apply events by refetching the referenced resources, and **refetch page 1 of the inbox on reconnect**. Capacity is a non-issue at MVP scale (Supabase Pro: 500 concurrent connections, 5M messages/mo included).

### Send lifecycle (D9)

```
POST /v1/messages/send
 → gates pass → INSERT messages (status='queued')      ← this insert IS the
   optimistic UI: the broadcast trigger pushes it to every open inbox
 → outbound media, when present (validated per §7: ≤3 items, ≤1 MB each, the
   #189 deliverable MMS set — images/audio/video/PDF/vCard/calendar/text):
   upload each item to mms-media/{company_id}/{message_id}/{n},
   INSERT message_attachments rows (source_url NULL for outbound), mint a
   24-hour signed URL per item (TTL covers Telnyx's fetch + retries) and pass
   those URLs as media_urls
 → Telnyx POST /v2/messages { from, to, text, media_urls? }
 → store telnyx_message_id on the row
 → Telnyx API error: row → status='failed' + error_detail; UI shows a retry
   affordance (POST /v1/messages/:id/retry — permitted only while
   telnyx_message_id IS NULL, §7)
 → webhooks: message.sent → 'sent'; message.finalized → 'delivered'/'failed'
   (+error_code) — status badges push live via message.status broadcasts
```

An hourly job checks up to 40 outbound texts with a carrier ID and no final receipt after an hour. It reads at most ten days of history, the limit on Telnyx's message lookup. The job records completed receipts in the webhook ledger so they use the same delivery, opt-out, and billing handlers as live callbacks. It runs in production only. [Telnyx message lookup](https://developers.telnyx.com/api-reference/messages/retrieve-a-message)

`POST /v1/scheduled-messages` accepts an optional `Idempotency-Key` up to 255 characters. A retry with the same workspace, member, key, conversation, text and send time returns the existing scheduled message with `200`, even if it was edited or canceled. Reusing the key for different content, time or conversation returns `409`. A new schedule still requires confirmation when the requested time falls in quiet hours.

The scheduled strip lets members with text access expand the message, edit its wording or pick a new time. Rescheduling a held text releases its old claim and counts only later customer replies toward the reply hold. The member who canceled a text can undo that cancellation for five minutes while the original schedule is still valid and queue capacity is available.

### Notifications (D9)

- **Channels (both MVP):** email, and **Web Push** (VAPID key pair as Worker secrets; service worker in `apps/web`; payload: contact display name + 80-char snippet + deep link).
- **Trigger (debounced — never one email per message):** a conversation is **new or reopened by inbound**, or a **first inbound after ≥15 minutes of thread inactivity** (`conversations.last_notified_at` gate: notify only if `last_notified_at IS NULL OR last_notified_at < now() - interval '15 minutes'`, then stamp it).
- A human reply after the last alert can re-arm push within that window. The assignee receives it, or the crew members who replied when the thread is unassigned. Followers can also receive it, and mutes still apply. The reply alert does not advance the email ladder.
- Carrier messages store a pending alert with the channel decision when they are threaded. A replay or the minute job can recover it during the following 30 minutes, provided nobody has read or replied to the text. Each saved alert is attempted once.
- **Audience:** the assignee; if unassigned, all active members; plus anyone who follows the conversation (#694). Filtered per `notification_prefs` (per-user email/push toggles). A member who muted the conversation (1 hour, 8 hours, 1 week, or until unmuted) is dropped from it for new messages, missed calls and voicemails; mute wins over follow, and an emergency reply still reaches everyone. Mute never applies to a ringing call, an @mention or an assignment.
- Spam-thread appends (threading step 3) never notify.
- A failed carrier receipt alerts the member who sent the text. A failed scheduled text alerts the member who scheduled it. Both respect thread mutes and number access. Automated texts do not alert a sender.
- **Operational emails** bypass `notification_prefs`. Billing and usage notices go to active members with `billing.manage`. Porting, provisioning and registration notices go to active members with `numbers.manage` (D202).
- **Responsive mobile-first UI is an explicit MVP requirement** (this ICP lives on phones); native apps are out of scope (D11).

---

## 9. Billing mechanics (D6)

Billing managers receive a warning at 90% of the texting or calling spending cap and a second warning when that cap is reached. The first refused send or call also triggers the reached notice through the same period ledger. All workspace roles can see whether service has reached the cap. The cap amount and projected charges are limited to billing managers.

### Stripe catalog (created by a checked-in setup script, ids stored as env config)

- **Products:** `Loonext Starter`, `Loonext Pro` (SaaS product tax code on both), `US texting registration`.
- **Meters:** two Billing Meters — `event_name = 'sms_segments'` and (D36) `event_name = 'voice_seconds'` — both aggregation `sum`, `customer_mapping` by `stripe_customer_id`.
- **Prices:**
  - Starter licensed: $29/mo flat.
  - Starter metered: `recurring[usage_type]=metered`, `recurring[meter]=<METER_ID>`, `billing_scheme=tiered`, `tiers_mode=graduated`: tier 1 `up_to=500, unit_amount=0`; tier 2 `up_to=inf, unit_amount=3` ($0.03).
  - Pro licensed: $79/mo flat.
  - Pro metered: graduated: tier 1 `up_to=2500, unit_amount=0`; tier 2 `up_to=inf, unit_amount_decimal=2.5` ($0.025 — fractional cents require `unit_amount_decimal`).
  - Registration: $29 one-time price.
  - Voice overage (D36, on the `voice_seconds` meter, hung off the Calling module product): `loonext_starter_voice_overage` graduated tier 1 `up_to=150000` (2,500 min × 60) at $0, tier 2 `up_to=inf, unit_amount_decimal='0.016666666667'` (1¢/60 per second); `loonext_pro_voice_overage` tier 1 `up_to=360000` then the same per-second rate. D42/#134: attached to EVERY subscription (checkout, plan-change swap, mirror-pass convergence) — calling is included on every plan; the retired $8 licensed item strips with prorated credit via the daily retired-price sweep.
- Metered usage bills **in arrears** on the monthly invoice; Stripe enforces the included quota via tier 1 at $0. (Meter events process asynchronously — the in-app usage screen reads `usage_events`, never Stripe.)

### Checkout composition (D6)

Request body: `{ plan: 'starter'|'pro' }` (zod-validated) selects the price pair. Checkout returns 409 for an existing live subscription or an incomplete rejected US registration on resubscribe (§4.1 step 3). Subscription-mode Checkout Session: `client_reference_id = company_id`; line items = licensed price (qty 1) + metered price (**no quantity** — required for metered items) + the one-time $29 price when applicable (US company or CA with `us_texting_enabled`, **and `registration_fee_paid_at IS NULL`** — never charged twice; initial invoice only); `automatic_tax[enabled]=true`; success/cancel URLs back to onboarding. The company is created on the number step or during number transfer intake. **`checkout.session.completed` with `payment_status=='paid'` is the only provisioning trigger** — never the redirect page.

### Webhook handling & subscription_status state machine

Every handler **re-fetches the subscription from the Stripe API** and mirrors its status into `companies.subscription_status` (out-of-order guard). Event-driven actions:

| Event | Guard | State → | Actions |
|---|---|---|---|
| `checkout.session.completed` | `payment_status=='paid'`; ledger dedupe; `phone_numbers.provisioning_key` backstop | `incomplete → active` | Store customer/subscription/plan/period; start provisioning saga; submit registration; stamp `registration_fee_paid_at` when the fee line is present. Resubscribe-within-grace: un-suspend numbers instead of provisioning (saga skips when a non-released number exists). Post-grace resubscribe (campaign row has `deactivated_at` set): re-submit the campaign per §4.4 reactivation |
| `customer.subscription.created` / `updated` | refetch | mirror Stripe status | Sync plan + `current_period_*`; on period rollover nothing else (Stripe resets the meter tiering); handle `cancel_at_period_end` display |
| `customer.subscription.deleted` | — | `→ canceled` | `canceled_at` takes Stripe’s `ended_at` when available; numbers → `suspended` (inbound still received & stored); grace clock starts; send the day-1 warning **through the `grace_notices` ledger** (insert `(company_id, canceled_at, 1)`, skip on conflict — the §11 cron shares the ledger, so overlap can never double-send) |
| `invoice.paid` | — | `→ active` | Clear dunning banners. Branch: if `invoice.metadata.purpose == 'us_registration'` (the §4.2 enable-us invoice), stamp `registration_fee_paid_at` and start the §4.4 submission (R1) |
| `invoice.payment_failed` | — | `→ past_due` | Outbound blocked (402 `subscription_inactive`); inbound + dashboard stay live; email + banner |
| `invoice.payment_action_required` | Invoice still open | — | Send billing managers a localized confirmation email once per invoice attempt. Use the current hosted invoice URL or billing settings. Retry provider failures through the webhook ledger. |
| `charge.dispute.created` | `companies.disputed_at` | `billing_disputes` | Record, flag the tenant, email ops with the total cost. **Never suspends** — a dispute is an accusation, not a verdict (#422) |
| `charge.dispute.updated` | — | `billing_disputes` | Advance status; never lose attribution an earlier event made |
| `charge.dispute.closed` | — | `billing_disputes` | Stamp `closed_at`. The tenant flag stays: won or lost, they disputed |

`incomplete` sessions that never pay expire per Stripe (`incomplete_expired`, 23-hour window) — the company simply remains unprovisioned and can retry checkout.

**Dunning:** Stripe **Smart Retries at defaults (8 retries over 2 weeks)**; post-exhaustion action = **cancel subscription** → flows into the cancellation path above.

**Cancellation → grace → release:** `canceled` → numbers `suspended` → **30-day grace** (warning emails at **day 1, 15, 27**, deduped via the `grace_notices` ledger, §6) → daily cron (§11) **releases the Telnyx number(s) and deactivates the 10DLC campaign**. Resubscribing within grace restores the same number instantly (Telnyx's ~15-day repurchase window is a safety net, not the mechanism); resubscribing after grace re-registers per §4.4 reactivation.

### Metering pipeline (D6)

```
Telnyx message.finalized (outbound; authoritative `parts` + `encoding`)
 → messages.segments = parts (MMS: metered quantity = 3 per D5)
 → INSERT usage_events { message_id, type sms_outbound|mms_outbound,
     quantity, meter_identifier = telnyx_message_id }   ← unique(message_id)
 → POST /v1/billing/meter_events { event_name: 'sms_segments',
     identifier: telnyx_message_id,        ← accidental-retry safeguard (24h+)
     payload: { stripe_customer_id, value: quantity } }
 → stamp usage_events.stripe_reported_at
 → usage-alert check: 80%/100% of included quota → usage_alerts upsert
   (PK-idempotent) → email + banner
```

- `usage_events` (with `stripe_reported_at`) is the **app-side source of truth** for the usage dashboard and cap checks. The hourly cron retries unstamped texting and voice events with a Stripe customer, using the recorded event time. Failed rows back off for up to 24 hours. Each meter gets up to 60 seconds per run and each Stripe request gets up to 10 seconds. The local stamp is the idempotency check. Stripe's identifier deduplication is an additional safeguard.
- Sent-but-undelivered parts are still metered (Telnyx charges for them); `failed`-before-send (Telnyx API error) rows produce no usage event.
- Cap check at send time: `sum(usage_events.quantity)` for the current period + a GSM-7/UCS-2 estimate (160/153, 70/67 chars) of queued-but-unfinalized messages; the 250-segments/hour rate limit bounds any race at the margin.
- **Voice pipeline (D36) mirrors the above:** on every forward-leg `call.hangup`, `call_records` records the leg (unique `call_leg_id`; a rang-out leg records ZERO billable seconds) and its RAW `billable_seconds` are reported to the `voice_seconds` meter (identifier = `call_leg_id`; the metered price rates 1¢ per 60 s), with `call_records.stripe_reported_at` as the local exactly-once stamp (hourly `reportUnreportedVoiceUsage` re-reports NULL rows and sweep-stamps non-billable strays; non-billable rows are stamped at insert). Allowance/alerts/cap read the SAME `api_period_forward_seconds` sum — which since D38 covers BOTH far-party legs (`forward` inbound + `out_customer` outbound: one calling-minutes pool) — so the bill can never diverge from the displayed figures; forwarding pauses (USER_BUSY reject → missed-call text) and outbound dialing refuses (`usage_cap_reached`) at allowance × `overage_cap_multiplier` (D42: the grandfathered 300-minute legacy line retired with the module — plan allowances for everyone). Every subscription mirror pass converges the voice metered item onto EVERY live subscription (attach/swap/dedupe) and voice-binds the workspace's numbers.

### Plan changes (D6)

In-app only via `POST /v1/billing/change-plan` — the hosted portal **cannot** switch plans on multi-item usage-based subscriptions. **Upgrades:** swap both subscription items to the Pro prices with `proration_behavior='always_invoice'` (immediate); a voice metered item swaps to the Pro voice overage price in the same update (D36 — left behind it would over-bill minutes the Pro allowance includes). **Downgrades:** applied at period end via a subscription schedule, and **blocked** (409) until extra numbers are released (owner-initiated `DELETE /v1/numbers/:id` — never automatic) and active members ≤ 3. Portal scope: payment methods, invoices, cancellation only.

---

## 10. Security (D8)

- **Auth boundary:** browser ↔ Supabase Auth directly (`@supabase/ssr`) for signup/login/reset/invite-accept; there is no Worker auth route. Every API request carries the Supabase access token; the Worker verifies it **locally** via JWKS (**ES256 asymmetric keys — enabled at project setup**; verify `iss`, `aud`, `exp`; JWKS cached, edge-cached 10 min upstream). The caller's company comes from `X-Company-Id` validated against `company_members` (active, for the verified `sub`) — **company id is never trusted from the body**; users may belong to multiple companies.
- **Tenant isolation:** every query in the Worker's data-access layer takes an explicit `company_id` parameter (no default-scoped queries); Realtime topics are membership-gated (§8). **This is the only layer** — RLS does not backstop a handler bug (§6, #347). It is enforced mechanically rather than by review: `apps/api/src/db-scope.test.ts` fails CI on any query against a tenant table that carries neither a company scope, nor one of three named rules, nor an entry in an enumerated allow-list; `supabase/tests/tenant_scope.test.sql` keeps that scanner honest against the live schema, so a new tenant table cannot be silently exempt.
- **Webhook signatures:** Telnyx Ed25519 over `{timestamp}|{payload}` (`telnyx-signature-ed25519` + `telnyx-timestamp`, WebCrypto verify, 5-min tolerance); Stripe `constructEventAsync` + `createSubtleCryptoProvider()` (sync `constructEvent` fails on Workers). Webhook routes are exempt from JWT auth; signature verification is their authentication. Verify → ledger → ack → waitUntil → cron sweep (§7).
- **SMS-pumping defense (layered, D8):**
  1. Telnyx messaging-profile geo-permissions: **US + Canada only**.
  2. Worker-side destination validation against the **US/CA area-code table** in `packages/shared` — NANP includes ~20 Caribbean countries billed at international rates, so `+1` alone is never accepted.
  3. Per-company rate limit: **1 msg/s** via the Workers rate-limiting binding; **250 segments/hour** via a DB check evaluated inside the send RPC — `sum` of segment estimates (shared estimator, §9) over `messages` where `company_id = X AND direction = 'outbound' AND created_at > now() - interval '1 hour'`; at ≥250 the send is rejected 429 `rate_limited`.
  4. Overage cap (default 3× quota, §2).
- **Front door:** `POST /v1/billing/checkout` is limited to **10 req/min/IP** by the `CHECKOUT_RATE_LIMITER` binding, evaluated first in the handler — before the body is parsed and before any read, since the cost being bounded is the whole request. This used to read "Cloudflare WAF rate-limiting rule"; on 2026-08-09 that rule was measured absent (40 back-to-back POSTs from one IP, no 429 at any point), so the limit now lives in the repo where it can be read from a clone, reviewed in a diff, and tested. **A control that exists only in a dashboard cannot be verified from here at all** — a documented protection and a missing one look identical — so prefer the binding for anything this spec claims. Supabase Auth traffic goes browser → `<project>.supabase.co` directly (§3) — it is **not** behind Loonext's Cloudflare zone, so it is protected by Supabase Auth's built-in rate limits plus **Cloudflare Turnstile enabled through Supabase Auth's captcha-protection setting** (Auth → Attack Protection → CAPTCHA, provider "Turnstile") — that setting *is* the signup Turnstile mechanism. Read back from the project's live auth config on 2026-08-09: enabled, provider `turnstile`. That is a hosted setting with no repo artifact, so it is true as of that date and nothing here would notice if somebody turned it off — re-read it, don't assume it.
- **Browser Integrity Check is on for the zone**, and it refuses one client signature before the Worker runs: a `User-Agent` beginning `Python-urllib` gets Cloudflare's error 1010 (`HTTP 403`, `text/plain`, 17 bytes) instead of our answer. Case-sensitive and prefix-anchored — `python-urllib`, `Python-requests`, `okhttp`, `CFNetwork`, `curl` and an absent user agent are all served, so **no client of ours is affected** and there is nothing here to pin (#596, re-measured 2026-08-10). It is kept because it costs us nothing and the signature it blocks is overwhelmingly scanners. What it does cost is measurement: Python's `urllib` is what a probe script reaches for by default, and the block page is a *confident wrong answer* carrying its own `Cache-Control` and `X-Frame-Options`. It produced one during the #586 audit. **Any script probing this API must refuse to grade a response it cannot identify as ours** — `scripts/ops/verify-api-headers.mjs` is the pattern.
- **Provisioning:** initial number provisioning is **webhook-driven only**. `POST /v1/numbers/provision` is owner/admin-only, requires active subscription, atomic count-vs-plan check, per-request `Idempotency-Key` (backstopped by `phone_numbers.provisioning_key` uniqueness); sole-prop companies are capped at 1 number (409 `conflict`, §4.2/§7).
- **Role matrix (D8):**

| Capability | owner | admin | member |
|---|---|---|---|
| Billing (checkout, portal, change-plan) | ✔ | ✔ | — |
| Overage cap raise/remove | ✔ | — | — |
| Numbers (provision/release), registration | ✔ | ✔ (release, enable-us: owner only) | — |
| Members & invites, company settings | ✔ | ✔ | — |
| Conversations, messages, notes, tags, contacts, templates, search (tag delete, CSV import: owner/admin) | ✔ | ✔ | ✔ |

  The owner role is not assignable via invite; the owner membership row cannot be deactivated or demoted **by anybody else**. Since #332 it can *move*, and only by the two-sided handover in §7: the owner offers and a member accepts, or a backup the owner nominated in advance claims it after a 7-day window the owner can veto at any point. The swap is atomic (`apply_ownership`), the outgoing owner lands as an admin, and `company_members_one_owner_uq` makes two owner rows impossible. No path lets an admin seize the role, and no workspace can end up without one. Policy and the unreachable-owner procedure: `docs/OWNERSHIP.md` (D67).
- **Invites:** The `invites` table binds workspace, email and role. The API emails the accept link. New users verify a Supabase Auth token on the app and choose a password before accepting. Existing users sign in and accept. Invites expire after seven days and can be revoked. The Supabase Auth verification token has a separate expiry set by the Auth email OTP configuration. Creation and resend are rate-limited by workspace and inviter. They share a rolling workspace limit of three times the plan's seat count per 24 hours. A revoked address can be invited again after ten minutes.
- **Secrets:** all server credentials are Worker encrypted secrets (`wrangler secret put`), injected from GitHub Actions environment secrets; never in `wrangler.toml` or the repo. Frontend receives only `NEXT_PUBLIC_SUPABASE_URL` + the `sb_publishable_` key (the allowed `NEXT_PUBLIC_*` set is enumerated in CI and reviewed). Stripe uses a **restricted key**. Supabase uses `sb_secret_` (independently revocable). Startup zod env validation fails loudly.
- **Secret scanning:** GitHub secret scanning and **push protection** are both **on** (verified through the API, #601), so a commit carrying a recognised credential is refused *before it reaches the remote*. That is what "we scan for secrets" means here now: previously it meant only the `Security` workflow's gitleaks pass, which reads the whole history after the fact — a real hit there costs a history rewrite and a rotation rather than a rejected push. Both are kept: push protection uses GitHub's provider list, which is wider than `.gitleaks.toml` and updated without us, and gitleaks covers the shapes specific to this stack. **Dependabot security updates** are on. **The dependency graph is off** (an organisation setting; see `docs/RELEASING.md`), which is why `Dependency review` cannot evaluate a pull request.
- **PII / telemetry policy:** message bodies, names, addresses, and phone numbers never reach PostHog. **True as of 2026-08-09, and not before** (#585): outbound-fetch breadcrumbs carried the full URL — query string and all — from 2026-07-01 until the cut shipped, so typed search terms, geocoded addresses and email addresses did reach Sentry for those five weeks. Sentry's retention for that window ended on 2026-11-07, and Sentry is no longer part of the stack (D146). Console breadcrumbs are dropped outright rather than pattern-matched, because a commitment this sentence makes cannot rest on a redaction list that is definitionally incomplete. Exceptions leave through `observability/capture.ts`, which rebuilds each error from scrubbed text and scrubs the finished event again (names, URL queries, secret path segments, phones, emails), and carry no request or response bodies. PostHog: UUIDs, counts, and feature events only; autocapture masked; no session replay on inbox/conversation pages. Logs reference IDs, never bodies or destination numbers. `messaging_registrations.data` stores the **full EIN/BN** for standard brand submission. The sole-proprietor and number-porting forms do not collect SSN or SIN digits. The D203 migration clears previously stored fragments.

---

## 11. Scheduled jobs (Cron Triggers, `apps/api`)

All crons are idempotent and safe to re-run; each processes work-item rows selected by state, never by "last run" bookkeeping.

| Cron | Schedule | Work | Idempotency |
|---|---|---|---|
| Webhook sweeper | `*/5 * * * *` | Replay due, unclaimed `webhook_events` after two minutes. Messages, 10DLC, ports and Stripe retry after 2m, 5m, 15m, 1h, 3h, 6h, 12h and 24h. Calls keep five attempts. PostHog records the fifth failure and abandonment. | Attempt and claim stamps prevent overlapping work. Handlers use unique indexes and stamp `processed_at` on success. |
| Provisioning retry & reconcile | `*/15 * * * *` | Retry `phone_numbers` in `provisioning`/`provision_failed` (backoff, ≤5 attempts); list Telnyx numbers by `customer_reference` to adopt crash-after-buy orphans | `provisioning_key` unique; saga steps skip completed work |
| Usage re-reporter | `0 * * * *` (hourly, after stale calls) | Re-POST due texting and voice meter events with their original timestamps | Local stamp, retry backoff, and Stripe `identifier` dedupe |
| Team two-factor notices | `0 * * * *` (hourly) | Send deadlines to active members and remind members who still need to enrol within 48 hours of enforcement | SQL claims each notice once per policy period |
| Stale-calls sweeper | `0 * * * *` (hourly) | #133: `api_sweep_stale_calls` flips call sessions in-flight (outcome NULL) >4h to 'missed' — /calls stays honest, the per-conversation dial guard re-opens | State-selected (outcome NULL + age); re-runs are no-ops |
| Registration poller | `0 13 * * *` (daily) | Poll Telnyx brand/campaign status (`GET /v2/10dlc/brand/{brandId}`, `GET /v2/10dlc/campaign/{campaignId}`) for `submitted`/`pending` rows; apply missed transitions + emails (webhooks are primary, this is the D2 fallback) | State-diff apply; emails keyed to transitions |
| Sole-prop OTP nudge | `30 * * * *` (hourly) | Sole-prop brand rows with the OTP outstanding ≥ 12h (`identityStatus` pending, `submitted_at < now() - 12h`) and `otp_nudged_at IS NULL` → send the nudge email, stamp `otp_nudged_at` (§4.2) | `otp_nudged_at` stamp — one nudge per brand submission |
| Grace & release | `0 14 * * *` (daily) | For `canceled` companies: send at most the latest eligible day-1/15/27 warning keyed to elapsed time since service ended — INSERT INTO `grace_notices (company_id, canceled_at, threshold_day)` first, skip on conflict, then send; at ≥30 days: release numbers via Telnyx, set `released`, **deactivate the 10DLC campaign** (`DELETE /v2/10dlc/campaign/{campaignId}`), set `deactivated_at` on the campaign row | `grace_notices` PK (shared with the §9 `subscription.deleted` handler); status transitions are one-way; release skips already-`released` rows |
| Subscription reconcile | `0 15 * * *` (daily) | For non-`active` companies, re-fetch Stripe subscription and re-mirror status (backstop for missed webhooks); expire stale `invites` past `expires_at` (report only — acceptance already checks) | Mirror is convergent |

---

## 12. Build order (D11 scope, dependency-ordered)

Each step lands with its tests (D13) and deploys green from CI.

1. **Monorepo + CI scaffold.** pnpm workspace, `apps/web` (Next 15 + Tailwind + shadcn/ui via OpenNext), `apps/api` (Hono), `packages/shared`, GitHub Actions (typecheck/lint/vitest/build on PR; wrangler deploy on main), zod env validation in both Workers. ✅ Both Workers deploy; a missing env var fails startup loudly.
2. **Supabase schema migration 001.** Everything in §6: enums, tables, indexes, RLS-enable-all, triggers, realtime policy; local Supabase in CI. ✅ Migration applies cleanly; constraint tests pass (threading unique index, idempotency uniques).
3. **Auth + API skeleton.** ES256 signing keys enabled; `@supabase/ssr` signup/login/reset in web; Worker JWT middleware (JWKS, iss/aud/exp) + `X-Company-Id` membership check; `GET /v1/me`. ✅ Valid token + membership → 200; wrong company → 403; forged token → 401.
4. **Company creation + onboarding wizard shell.** `POST /v1/companies` (AUP gate, tag pre-seed, prefs row), registration wizard UI writing `messaging_registrations` drafts (EIN / sole-prop branch), area-code picker. ✅ CA company can skip wizard via `us_texting_enabled=false`.
5. **Stripe catalog + checkout + webhook route.** Setup script (products/prices/meter), `POST /v1/billing/checkout`, `/webhooks/stripe` with verify→ledger→ack→waitUntil, subscription state machine (§9 table). ✅ Test-mode paid checkout flips company to `active` exactly once under duplicate webhook delivery.
6. **Provisioning saga.** §4.3 with retries + reconciliation cron; numbers UI states. ✅ Kill the Worker between order and persist → reconcile adopts the number; duplicate `checkout.session.completed` never orders twice.
7. **Registration state machine.** Brand/campaign submission per the §4.4 10DLC API contract, sole-prop OTP step (`POST /v1/registration/otp` + `/otp/resend`, +12h nudge cron), Telnyx `10dlc.*` status webhooks + daily poller, rejection fix-and-resubmit, post-grace reactivation, emails, dashboard banners (§4.4 copy). ✅ Simulated approve/reject/OTP transitions drive banners and gate flags.
8. **Inbound pipeline.** `/webhooks/telnyx` (Ed25519 verify, ledger, dispatch); threading transaction (all 5 rules); contact upsert; opt-out keyword capture; MMS media download to Storage + `message_attachments`. ✅ Concurrent duplicate `message.received` deliveries produce exactly one message; STOP creates an opt-out; spam-closed threads swallow silently.
9. **Send pipeline.** `POST /v1/messages/send` with the full gate order (§7), Idempotency-Key, insert-before-call, outbound MMS (validate → Storage upload → `message_attachments` rows → 24h signed `media_urls`, §8), Telnyx send, status webhooks (`sent`/`finalized`), retry route (API-failure-only, §7), error_code surfacing (40300). ✅ Each gate returns its distinct error code; double-click sends once; an outbound photo round-trips to a test handset.
10. **Inbox UI.** Conversation list (filters, cursor pagination, unread via `conversation_reads`), thread view (embedded first page, MMS attachments rendered via `GET /v1/attachments/:id/url`), statuses new/open/waiting/closed + spam, assignment, notes, tags (create-on-attach), close/reopen, events timeline, **saved-replies picker in the composer** (inserts the template body; §5 attestation rules still apply). Mobile-first responsive. ✅ Full triage loop works on a 375-px viewport; a saved reply can be picked, edited, and sent from the composer.
11. **Realtime.** Broadcast triggers live (all five §8 events, incl. `number.updated`/`registration.updated` onboarding states), client subscription to `company:{id}`, ID-only refetch handling, reconnect refetch, live status badges. ✅ Two browsers see each other's messages/status changes without refresh; provisioning → active renders without refresh; non-member cannot join the topic.
12. **Contacts + search.** Contacts CRUD (soft delete), CSV import (with `opted_out` column), `GET /v1/search` (FTS + trgm), inbox `q` filter. ✅ Partial phone and misspelled-name lookups hit.
13. **Compliance UX.** Consent attestation on outbound-first compose (`POST /v1/conversations`), quiet-hours confirm dialog + event, first-message footer + preview *(footer since removed — D4 reversal, 2026-07)*, manual opt-out/revoke actions + banners, opted-out composer lockout. ✅ Outbound-first without attestation is impossible; footer appeared exactly once per contact while it existed.
14. **Metering + usage.** `message.finalized` → usage_events → meter events; re-reporter cron; `GET /v1/usage` + usage screen; 80%/100% alerts; overage cap enforcement + owner one-click raise. ✅ Duplicate finalized webhooks bill once; cap blocks at 3× with `usage_cap_reached`; Stripe test invoice shows correct overage.
15. **Notifications.** Email + Web Push (VAPID, service worker), debounce rules, audience resolution, per-user prefs. ✅ 3 rapid inbound messages → one notification; assignee-only routing works; toggles honored.
16. **Team management.** Invites (Supabase invite + `invites` table + accept flow), members list, role change, deactivate; seat limits at invite and acceptance. ✅ 4th Starter seat rejected at both points; deactivated member loses API + Realtime access.
17. **Billing lifecycle.** Portal session route, `change-plan` (upgrade prorate / downgrade block+schedule), dunning states (past_due blocks outbound, banners, emails), cancellation → suspend → grace emails → release cron (+ campaign deactivation), resubscribe-within-grace restore. ✅ State-machine suite covers every §9 table row; grace-expiry releases in Telnyx test.
18. **Hardening + observability.** Turnstile, WAF rules, rate limits (1 msg/s, 250 seg/hr), PostHog PII scrubbing verified by test, PostHog events (checkout_completed, first_outbound_sent, registration_*), `DELETE /v1/numbers/:id`. ✅ Redaction test proves no phone number reaches PostHog; pump simulation trips 429.
19. **Launch pass.** Full E2E: US sole-prop signup → pay → number → registration pending → CA send works → approve → US send; CA-only signup instant path; cancel → grace → release. Cost/limit review of live dashboards. ✅ Both golden paths recorded green in CI against test-mode vendors.

---

## 13. Out of scope / fast-follows (D11)

| Item | Rationale (one line) |
|---|---|
| Scheduled sends | Table-stakes at rivals but not activation-critical; clean add on the existing send pipeline. |
| Missed-call text-back | **Headline differentiator for v1.x** — requires Telnyx voice on the number; first fast-follow. |
| Broadcast / bulk messaging | Excluded deliberately — also a compliance decision (keeps the declared opt-in flow truthful). |
| Toll-free numbers | Local presence is the MVP value; TFV is equally slow (~5 business days), needs EIN/BRN for new submissions, and adds a second compliance pipeline — documented post-MVP option. |
| CAD pricing (`currency_options`) | USD-only at launch keeps one price book; fast-follow. |
| Native mobile apps | Mobile-first responsive web + Web Push covers the ICP in MVP. |
| Cloudflare Queues | `waitUntil` + `webhook_events` ledger + sweeper cron is sufficient at MVP scale. |

---

## 14. Cost model (verified numbers)

### Platform fixed costs (monthly)

| Item | Cost |
|---|---|
| Cloudflare Workers Paid (both Workers; 10M req + 30M CPU-ms incl.; static assets free) | $5.00 |
| Supabase Pro (never auto-paused; 8 GB disk, 100 GB storage, 250 GB egress, 500 Realtime conns, 5M Realtime msgs) | $25.00 |
| Amazon SES / PostHog (at MVP volume) | $0.00 |
| **Fixed total** | **~$30/mo** |

Plus Stripe percentages on revenue (below) and per-tenant Telnyx COGS.

### Per-tenant COGS — Starter, US company, typical month (500 outbound + 750 inbound segments)

| Line | Basis | Cost |
|---|---|---|
| Number rental + SMS capability | $1.00 + $0.10 | $1.10 |
| 10DLC campaign fee (Low Volume Mixed; $2 sole-prop) | absorbed per D5 | $1.50 |
| Outbound SMS | 500 × ($0.004 + ~$0.003–0.0045 passthrough) | $3.50–$4.25 |
| Inbound SMS (free to customer) | 750 × ($0.004 + $0.003 T-Mobile receive share ≈ $0.004–0.007 avg) | $3.00–$5.25 |
| Stripe payments 2.9% + $0.30 on $29 | | $1.14 |
| Stripe Billing 0.7% | | $0.20 |
| Stripe Tax 0.5% | | $0.15 |
| **Total COGS** | | **≈ $10.6–$13.6** |
| **Gross margin on $29** | | **≈ 53–63%** |

MMS shifts the mix ($0.015/part out + $0.005–0.01 carrier; $0.005/part in) — outbound MMS metering at 3 segments preserves margin. Canadian tenants: no campaign fee unless US texting enabled; CA carrier passthrough ~CAD $0.006–0.011/msg.

**Storage (D34, supersedes D30's enforcement):** storage is FREE and unmetered. A crew's own uploads
stop at 100 GB on Starter and 400 GB on Pro (402 `usage_cap_reached`); inbound MMS media never counts
toward that and is never dropped for space. Cost exposure (~$0.021/GB-month
marginal on Supabase Pro) is managed by the usage-alerts cron's `storage_abuse` arm: absolute tiers
(25/50/100/200/400 GB total stored) email the customer and alert ops (D139) once per tier per
period, and a human follows up under the fair-use policy. Per-message inbound item caps (≤10 items ×
≤5 MB) remain as ingestion sanity, and the signed-URL egress backstop is a fixed 200 GB/period.

### Per-tenant COGS — Pro, heavy month (2,500 outbound + 3,000 inbound)

| Line | Cost |
|---|---|
| 2 numbers × $1.10 | $2.20 |
| Campaign fee | $1.50 |
| Outbound 2,500 × ~$0.008 | ~$20.00 |
| Inbound 3,000 × ~$0.0055 | ~$16.50 |
| Stripe (2.9%+$0.30 + 0.7% + 0.5% on $79) | ~$3.54 |
| **Total ≈ $43.7 → margin ≈ 45% on $79** | |

Overage pricing protects the tail: true cost ~$0.0075–0.0085/segment vs $0.025–0.03 billed.

### US registration one-time economics

$4.50 brand + $15 campaign vetting + $4.50 (3 months campaign fee billed upfront) ≈ **$24 day-one cost vs the $29 fee**; one $15 resubmission puts a single tenant ~$10 underwater — accepted and priced across the cohort (D5). Campaign deactivation at grace expiry (§11) stops the recurring fee for churned tenants.

---

*End of SPEC v2.*
