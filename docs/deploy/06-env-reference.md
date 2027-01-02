# 06 — Environment Reference (single source of truth)

**Status: CURRENT DIRECTION (#323).** The ONE variable inventory (#377). `scripts/check-env-doc.mjs` fails CI when this and `apps/api/src/env.ts` / `apps/web/src/env.ts` disagree, so it cannot drift silently.

Every variable Loonext reads, split by surface. **Secret?** = whether it's a
Cloudflare Worker encrypted secret / GitHub Actions secret vs a build-time public
value. Formats are illustrative — real values come from the vendor dashboards.

- **API Worker secrets** are validated at startup by the zod schema in
  `apps/api/src/env.ts:22-104`; a missing/invalid one fails loudly and `/health`
  re-validates (`apps/api/src/index.ts:88-92`). There are **25 required for
  launch**, `POSTHOG_API_KEY` among them. Four of the 25 — the
  `STRIPE_MODULE_*_PRICE_ID` add-on price ids — are *optional in the schema*
  (the Worker boots without them, `apps/api/src/env.ts:64-67`) but
  **launch-required**: with any of them unset, that opt-in module is reported
  `available: false` and refused at checkout and in the add-on toggle
  ("isn't available yet" — `apps/api/src/routes/billing.ts:190-200,553-559`,
  `apps/api/src/billing/modules.ts:103-114`), so it cannot be sold.
- **Web build vars** are the `NEXT_PUBLIC_*` inlined at `next build` — three
  required plus two optional (`apps/web/src/env.ts:3-17`).
- **GitHub Actions secrets** feed CI/Deploy (`.github/workflows/*`).
- Two Worker **bindings** are configured in `wrangler.jsonc`, not as secrets:
  `SEND_RATE_LIMITER` and `VERIFY_RATE_LIMITER` (see A.1 below).

---

## A. API Worker secrets (`loonext-api`) — 25 required for launch

| Name | Secret? | Source (dashboard) | Example format |
|------|:------:|--------------------|----------------|
| `SUPABASE_URL` | yes | Supabase → Settings → API → Project URL | `https://abcdefghijklmnop.supabase.co` |
| `SUPABASE_SECRET_KEY` | yes | Supabase → Settings → API → **Secret keys**. File links are signed with it too, so it stays long and random when the database is elsewhere | `sb_secret_xxxxxxxxxxxxxxxx` |
| `SUPABASE_JWKS_URL` | yes | Constructed: `<SUPABASE_URL>/auth/v1/.well-known/jwks.json` | `https://abcdefghijklmnop.supabase.co/auth/v1/.well-known/jwks.json` |
| `TELNYX_API_KEY` | yes | Telnyx → Account → API Keys (V2) | `KEYxxxxxxxxxxxxxxxxxxxxxxxx` |
| `TELNYX_PUBLIC_KEY` | yes | Telnyx → Account → Public Key | base64 of 32 raw bytes, e.g. `e3b0c44298fc1c149afbf4c8996fb924...` (44 chars base64) |
| `TELNYX_VOICE_CONNECTION_ID` | yes | Telnyx → Voice → the **Call-Control application** you create once ([04](./04-telnyx.md) §1) | numeric id, e.g. `2593906985...` |
| `TELNYX_AI_API_KEY` | no | Telnyx → Account → API Keys (V2): a second key, used only for Lou's model (D267). Unset, Lou's model at Telnyx is not asked. | `KEYxxxxxxxxxxxxxxxxxxxxxxxx` |
| `STRIPE_SECRET_KEY` | yes | Stripe → Developers → API keys (**restricted** `rk_` for runtime) | `rk_live_xxxxxxxxxxxx` (or `sk_live_...`) |
| `STRIPE_WEBHOOK_SECRET` | yes | Stripe → Developers → Webhooks → endpoint → Signing secret | `whsec_xxxxxxxxxxxxxxxx` |
| `STRIPE_OWNER_PORTAL_CONFIG_ID` | no (otherwise resolves the Stripe account default) | Owner Stripe customer portal configuration in [03 Stripe](./03-stripe.md#4-configure-the-customer-portal) | `bpc_...` |
| `STRIPE_PAYMENT_INVOICES_PORTAL_CONFIG_ID` | required for non-owner billing portal sessions | Separate Stripe customer portal configuration in [03 Stripe](./03-stripe.md#4-configure-the-customer-portal) | `bpc_...` |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | no (**required for text-to-pay, #224**) | Stripe → Developers → Webhooks → **add a second endpoint** at the same `/webhooks/stripe` URL, listening to *events on connected accounts* → Signing secret | `whsec_xxxxxxxxxxxxxxxx` |
| `SES_REGION` | yes | Where the Amazon email account is ([12](./12-amazon-email.md)). In the stack's Outputs | `us-east-2` |
| `SES_ACCESS_KEY_ID` | yes | AWS → IAM → Users → `loonext-email-sender` → Security credentials. It can send email and nothing else | *(20 characters)* |
| `SES_SECRET_ACCESS_KEY` | yes | Shown once, beside the key id | *(40 characters)* |
| `EMAIL_FROM` | no, in `wrangler.jsonc` | The one address Amazon's key may send from | `Loonext <noreply@loonext.com>` |
| `APP_ORIGIN` | yes | Operator decision (app origin) | `https://app.loonext.com` |
| `API_ORIGIN` | yes | Operator decision (this Worker's origin) | `https://api.loonext.com` |
| `SITE_ORIGIN` | **required with the D27 host split** (optional otherwise) | Operator decision (marketing origin) | `https://loonext.com` |
| `VAPID_PUBLIC_KEY` | yes | `npx web-push generate-vapid-keys` (once, forever) | base64url ~87 chars |
| `VAPID_PRIVATE_KEY` | yes | same command as above | base64url ~43 chars |
| `STRIPE_STARTER_PRICE_ID` | yes | Printed by `pnpm --filter @loonext/api stripe:setup` | `price_xxxxxxxxxxxx` |
| `STRIPE_PRO_PRICE_ID` | yes | `stripe:setup` output | `price_xxxxxxxxxxxx` |
| `STRIPE_STARTER_OVERAGE_PRICE_ID` | yes | `stripe:setup` output | `price_xxxxxxxxxxxx` |
| `STRIPE_PRO_OVERAGE_PRICE_ID` | yes | `stripe:setup` output | `price_xxxxxxxxxxxx` |
| `STRIPE_US_FEE_PRICE_ID` | yes | `stripe:setup` output | `price_xxxxxxxxxxxx` |
| `STRIPE_STARTER_YEAR_PRICE_ID` | no | `stripe:setup` output. #400/D107 prepaid year, one-time $290. **Unset = no offer** | `price_xxxxxxxxxxxx` |
| `STRIPE_PRO_YEAR_PRICE_ID` | no | `stripe:setup` output. #400/D107 prepaid year, one-time $790. **Unset = no offer** | `price_xxxxxxxxxxxx` |
| `STRIPE_PREPAID_YEAR_COUPON_ID` | no | `stripe:setup` output. The 100%-off, 12-month coupon that delivers the year | `loonext_prepaid_year` |
| `STRIPE_REFERRAL_MONTH_COUPON_ID` | no | `stripe:setup` output. #399, the free month each side of a referral earns. A restricted `STRIPE_SECRET_KEY` also needs Charges read. **Unset = referrals record but never pay out** | `loonext_referral_month` |
| `STRIPE_PAUSE_PRICE_ID` | no | `stripe:setup` output. #277 seasonal pause — the recurring licensed price that replaces the plan price while a workspace is paused (number, history and 10DLC registration all held; sending off). **Unset = no pause offer anywhere**, and never a free one. Set the AMOUNT in Stripe; nothing in the repo hardcodes it. **Never rotate or unset this while any workspace is paused** — the pause is identified by this exact price id on the subscription item, so changing it strands everyone currently paused: `POST /v1/billing/resume` refuses (it cannot tell which item to swap back), and there is no in-app way out for them. Reprice by editing the price in Stripe if you can; if you must issue a new price id, resume every paused workspace first. The failure is on OUR side of the ledger — a stranded workspace stays blocked from sending, never given service for free — but it is a support conversation per customer | `price_xxxxxxxxxxxx` |
| `STRIPE_SMS_METER_EVENT_NAME` | yes | `stripe:setup` output (always `sms_segments`) | `sms_segments` |
| `STRIPE_VOICE_METER_EVENT_NAME` | yes — **launch-required** (schema-optional) | `stripe:setup` output (always `voice_seconds`) — D36 voice overage. Unset: forwarded seconds are stamped non-reportable at insert and go unbilled (never over-billed, no retroactive backlog). | `voice_seconds` |
| `STRIPE_STARTER_VOICE_OVERAGE_PRICE_ID` | yes — **launch-required** (schema-optional) | `stripe:setup` output — D36 voice metered price (2,500 min at $0, then 1¢/min) | `price_xxxxxxxxxxxx` |
| `STRIPE_PRO_VOICE_OVERAGE_PRICE_ID` | yes — **launch-required** (schema-optional) | `stripe:setup` output — D36 voice metered price (6,000 min at $0, then 1¢/min) | `price_xxxxxxxxxxxx` |
| `STRIPE_MODULE_MMS_PRICE_ID` | yes — **launch-required** (schema-optional) | `stripe:setup` output — Picture messages add-on, $5/mo | `price_xxxxxxxxxxxx` |
| `STRIPE_MODULE_VOICE_PRICE_ID` | yes — **launch-required** (schema-optional) | `stripe:setup` output — Calling add-on, $8/mo | `price_xxxxxxxxxxxx` |
| `STRIPE_MODULE_EXTRA_STORAGE_PRICE_ID` | yes — **launch-required** (schema-optional) | `stripe:setup` output — Extra storage add-on, $5/mo | `price_xxxxxxxxxxxx` |
| `STRIPE_MODULE_REGIONS_CA_PRICE_ID` | yes — **launch-required** (schema-optional) | `stripe:setup` output — Canada numbers add-on, $5/mo. Set it now so the live flip is complete, but the module itself stays **coming soon**: the API refuses to sell `regions_ca` regardless of the price id until multi-region provisioning ships (`apps/api/src/billing/company-modules.ts:26-33`). | `price_xxxxxxxxxxxx` |
| `POSTHOG_API_KEY` | yes — **launch-required** (schema-optional; production refuses to boot without it) | PostHog → Project Settings → Project API key | `phc_xxxxxxxxxxxx` |
| `STRIPE_EXTRA_NUMBER_STARTER_PRICE_ID` | yes — **launch-required** (schema-optional) | `stripe:setup` output — extra number on Starter. Unset does NOT give a free number: `billing/extra-numbers.ts` fails CLOSED and refuses to sell one. | `price_xxxxxxxxxxxx` |
| `STRIPE_EXTRA_NUMBER_PRO_PRICE_ID` | yes — **launch-required** (schema-optional) | `stripe:setup` output — extra number on Pro. Same fail-closed behaviour as the Starter id. | `price_xxxxxxxxxxxx` |
| `TELNYX_WEBRTC_CONNECTION_ID` | yes — **required for calling** | Telnyx → Voice → Credential connection used to mint softphone tokens. Unset boots fine and the token endpoint 503s honestly, which means **the browser phone does not work** — every call feature is dark. | `2XXXXXXXXXXXXXXXXX` |
| `TURNSTILE_SECRET_KEY` | yes — **OPTIONAL** | Cloudflare Turnstile secret for `/contact`, `/marketing/comparison` and `/widget/start`. The contact and comparison pages send a token only when the web build has the matching `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, and that Turnstile widget must list the website's hostname. The website embed gets a token through `/widget-challenge` on the app host. Deploy that page with the matching public site key before setting this binding. | `0x4AAAAAAA...` |
| `TURNSTILE_WIDGET_SITE_KEY` | yes — **OPTIONAL** | Site key of a second Turnstile widget, used only by the website "Text us" button. Create it in Cloudflare with the app host as its only hostname. `/widget-challenge` reads it from the API, so no web build is needed. Set it together with the secret below. With either one missing, the button shares the sign-in captcha. | `0x4AAAAAAA...` |
| `TURNSTILE_WIDGET_SECRET_KEY` | yes — **OPTIONAL** | The secret of that same widget. | `0x4AAAAAAA...` |
| `FCM_SERVICE_ACCOUNT_JSON` | yes — **required for Android push** | Firebase → Project settings → Service accounts → generate key, pasted as one JSON line. Unset makes an Android push a logged no-op; Web Push is unaffected. | `{"type":"service_account",…}` |
| `GOOGLE_CALENDAR_CLIENT_ID` | yes — **required for Google two-way calendar (#245)** | Google Cloud Console → OAuth 2.0 client. Unset keeps the Google connector disabled. Register `${API_ORIGIN}/calendar/oauth/google/callback`. Click path in [11-calendar-connectors.md](./11-calendar-connectors.md). | `123456789.apps.googleusercontent.com` |
| `GOOGLE_CALENDAR_CLIENT_SECRET` | yes — **required for Google two-way calendar (#245)** | The same Google OAuth client. Set and rotate as an encrypted Worker secret. | `GOCSPX-…` |
| `SIGN_IN_KEYS` | yes — **OPTIONAL**, required with the `AUTH_DB` binding | A JSON list of private P-256 keys as JWKs, each with a `kid`. The first signs access tokens. To replace it, put the new key first and take the old one out after an hour. | `[{"kty":"EC","crv":"P-256","kid":"2027-01",…}]` |
| `SIGN_IN_SECRET` | yes — **OPTIONAL**, required with the `AUTH_DB` binding | 32 random bytes in hex: `openssl rand -hex 32`. Passwords, refresh tokens and authenticator secrets need it as well as the database. **Never replace it:** nobody's password or authenticator would work after that. Keep a copy in the password manager. | 64 hex characters |
| `GOOGLE_SIGN_IN_CLIENT_ID` | no — **OPTIONAL** | The OAuth client for "Continue with Google", in the Google project "Loonext sign-in". Its redirect address is `<SUPABASE_URL>/auth/v1/callback`. Only used with the `AUTH_DB` binding. | `….apps.googleusercontent.com` |
| `GOOGLE_SIGN_IN_CLIENT_SECRET` | yes — **OPTIONAL** | The same client's secret. | `GOCSPX-…` |
| `MICROSOFT_CALENDAR_CLIENT_ID` | yes — **required for Microsoft two-way calendar (#245)** | Microsoft Entra → App registrations → Application (client) ID. Register `${API_ORIGIN}/calendar/oauth/microsoft/callback`. Click path in [11-calendar-connectors.md](./11-calendar-connectors.md). | UUID |
| `MICROSOFT_CALENDAR_CLIENT_SECRET` | yes — **required for Microsoft two-way calendar (#245)** | Microsoft Entra → Certificates & secrets. Store the secret VALUE, not its id. | opaque secret |
| `MICROSOFT_CALENDAR_TENANT` | yes — **optional; defaults to `common` in connector config** | Entra tenant id, or `common` to admit organizational and personal Microsoft accounts. | `common` or UUID |
| `CALENDAR_TOKEN_ENCRYPTION_KEYS` | yes — **required for either two-way connector (#245)** | Operator-generated AES-256 keyring. JSON maps versions to base64url-encoded 32-byte keys. Add before rotating; retain old versions until every row has been re-encrypted. It also encrypts the account number and PIN of an open number transfer, and the signing secrets of customers' webhooks. Unset, those are stored as they are; once it is set, a daily job seals the transfers and the delivery job seals the webhooks within minutes. Never remove it after that, or sealed transfers and webhooks stop until it is back. | `{"v1":"<43 chars>"}` |
| `CALENDAR_TOKEN_ENCRYPTION_ACTIVE_KEY` | yes — **required for either two-way connector (#245)** | Operator decision naming the keyring version used for new OAuth credentials. | `v1` |
| `APP_TOKEN_CHECK_KEYS` | yes — **OPTIONAL; without it connected apps (D275) stay switched off** | Operator-generated, each key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. JSON maps numbers, from 1, to base64url-encoded 32-byte keys; a value that is not random (a passphrase, a filler) is refused at start. Every token a connected app carries holds a check made with one of them, so a token we never issued is refused before the database is asked. To replace a key, add the next number and point ACTIVE at it; keep the old number until the tokens made with it have ended, because removing it ends them at once. Once it is set, the public API answers a workspace's bot on its four reading routes (D314). The token route (`/oauth/token`) and the document at `/.well-known/oauth-authorization-server` are there from then on only once `packages/shared/data/registered-apps.json` holds an app; with an empty list both stay a 404. The address an AI app talks to (`/mcp`) and its document at `/.well-known/oauth-protected-resource/mcp` are there only once that list holds an app that works at the MCP server. Set it in production only after a Cloudflare rate limiting rule counts refused requests to `/public/v1/*` and `/mcp` by address, after a load test on the Amazon database with apps at their limits, and after the reviewer D275 names has checked the step. | `{"1":"<43 characters>"}` |
| `APP_TOKEN_CHECK_ACTIVE_KEY` | yes — **OPTIONAL; set together with the line above** | Operator decision naming the number new tokens are made with. | `1` |
| `APP_CLIENT_SECRET_HASHES` | yes — **OPTIONAL; without it no app on our list can prove itself with a secret** | Operator-kept. JSON maps the id of an app in `packages/shared/data/registered-apps.json` to the SHA-256, in hex, of each secret we gave that app: one, or two while a secret is being replaced. The secret itself is shown once to whoever enters it at the app's maker and is kept nowhere on our side. A value of another shape stops the token route instead of being read as "no secret". | `{"<app id>":["<64 hex characters>"]}` |
| `LOU_PASS_SIGNING_KEY` | yes — **OPTIONAL; Lou cannot read the database without it** | Operator-generated: 32 random bytes as base64url. The server signs a 90-second pass with it for each Lou request, naming one workspace and the phone numbers hidden from the person asking. The database checks the pass against the same bytes, which the operator puts in `lou_private.pass_keys` when the database is set up (`insert into lou_private.pass_keys (key) values (decode('<hex>', 'hex'))`), never through a migration. To change the key: add the new row, change this secret, then delete the old row. Lou also needs the `LOU_DB` Hyperdrive binding in `wrangler.jsonc`: its own configuration, signing in as `lou_reader`, with query caching off. | `<43 chars>` |
| `EMAIL_FROM_CRITICAL` | yes — **OPTIONAL** | Operator decision; the sender for mail a customer cannot afford to miss (the number-release ladder). Unset falls back to `EMAIL_FROM` and nothing changes. Setting it needs a SECOND authenticated subdomain in DNS, and its address in the policy of Amazon's key, which is what buys the separation: routine notification volume is the stream whose bounces accumulate, and it must not be able to take the critical stream down with it (#252). | `Loonext <billing@send2.loonext.com>` |
| `EMAIL_REPLY_TO` | yes — **OPTIONAL** | Operator decision; the Reply-To stamped on every outbound email. A per-send value overrides it. | `support@loonext.com` |
| `SES_EVENTS_KEY` | yes — **OPTIONAL in the schema, set it in production** | A password of 32 characters or more, the same one given to `amazon-email.yaml`. Without it `/webhooks/amazon-email` refuses every bounce and complaint, and nobody's dead address is noticed. | `openssl rand -hex 32` |
| `BILLING_WRITES_DISABLED` | no — **incident switch** | Set only to pause Stripe WRITES during an incident. Reads are never gated; absent is the normal posture and the one to deploy with. | `1` |
| `STRIPE_API_BASE` | no — **local/e2e only** | Points the Stripe client at a stub (`http://127.0.0.1:8791`). Must be **absent in production**, and a production Worker refuses to start with it set. | *(unset)* |
| `GEOCODER_PROVIDER` | no — **optional** | Defaults to `none`, the only supported value. Contact and task address lookups are paused. The map continues to use saved coordinates. | `none` |
| `TELNYX_API_BASE` | no — **local/e2e and rig only** | Points the Telnyx client at a stub (e2e) or at the guard behind the rig's edge (`docs/RIG.md`). A base path is kept. **Absent in production**, and a production Worker (`DEPLOY_ENV=production`) refuses to start with it set, so a stub can never carry customers' calls and texts. | *(unset)* |
| `TELNYX_BILLING_GROUP_ID` | no — **OPTIONAL, unset in production** | D142 number partition (`apps/api/src/telnyx/ownership.ts`). Production and the rig share one Telnyx account, so the reconcile sweep, orphan adoption and the purchased-number release act only on numbers this environment owns. (Hosted-messaging releases, port orders and the voice-enablement PATCH have no partition check of their own; the rig's guard refuses porting and hosted SMS, `docs/RIG.md`.) **Unset** (production): it owns only numbers with **no** billing group, and orders carry none. **Set** (the rig only): it owns only numbers in this billing group, and every number order carries it. Never set it in production — the Worker would stop recognising every customer number. See [04](./04-telnyx.md) §5. | *(unset)* |
| `DEPLOY_ENV` | no — **stamped by `ship.yml`, never set by hand** | D142: which deployment this Worker is, `local`, `rig` or `production`; any other value fails validation. `ship.yml` stamps `production` beside `GIT_SHA` (`wrangler deploy --var DEPLOY_ENV:production`). **Unset means `local`**, which is what `wrangler dev`, CI and the e2e harness run as. It names the `environment` PostHog files every exception and event under (`production`, `rig`, `local`), and production then refuses to start with any vendor seam set (`TELNYX_API_BASE`, `TELNYX_WEBHOOK_URL`, `TELNYX_MEDIA_PUBLIC_BASE`, `STRIPE_API_BASE`, `SES_API_BASE`, `FCM_API_BASE`, `FCM_OAUTH_TOKEN_URL`) or with its database on the rig or on loopback. Unset (`local`) refuses to start with anything only the rig sets (`RIG_OWNED_E164`, `RIG_ROBOT_WEBHOOK_ORIGIN`, or a `*.rig.internal` `SUPABASE_URL`, `SUPABASE_JWKS_URL` or `APP_ORIGIN`), so a rig configuration missing this line cannot boot with the rig's gates off. Only `apps/api/src/environments/` reads it (`scripts/check-deploy-env-branches.mjs`), and `rig` only ever adds restrictions. | `production` |
| `RIG_OWNED_E164` | no — **rig only** | D142: the standing numbers in the guard's live listing less STRANGER-1, comma- or space-separated E.164, written by `rig deploy` and **never committed**. STRANGER-1 stays off so G01 can prove the stranger gate, and a number held for one scenario, such as S28's, is never on it. In rig mode the app texts, dials and accepts calls and texts from these numbers and member SIP credentials only; unset refuses every number. Production ignores it; a Worker without `DEPLOY_ENV` refuses to start with it set. | *(unset)* |
| `RIG_ROBOT_WEBHOOK_ORIGIN` | no — **rig only** | D142: the robot's webhook sink. In rig mode a workspace's outbound webhooks are delivered to this origin and nowhere else; unset delivers none. Production ignores it; a Worker without `DEPLOY_ENV` refuses to start with it set. | *(unset)* |
| `RIG_QA_TOLL_FREE_CALL` | no — **rig only** | One approved automated toll-free number in E.164 for S01. The same number must be configured in the rig database and the guard. The guard allows voice only during the S01 lease and schedules hangup after 15 seconds. Leave unset outside the test. | *(unset)* |
| `TELNYX_WEBHOOK_URL` | no — **rig only** | D142 seam: replaces `${API_ORIGIN}/webhooks/telnyx` in every webhook field the Worker hands Telnyx (messaging profiles, 10DLC payloads). The rig sets the edge's messaging path. **Unset in production**, where the URL is built from `API_ORIGIN` as before, and refused there at start-up. | *(unset)* |
| `TELNYX_MEDIA_PUBLIC_BASE` | no — **rig only** | D142 seam: replaces the Supabase storage prefix of a signed URL Telnyx must fetch (MMS media, recorded greetings), because the rig's storage is not on the internet. The rig sets the edge's media path. **Unset in production**, where Telnyx fetches the signed URL directly, and refused there at start-up. | *(unset)* |
| `SES_API_BASE` | no — **rig only** | D142 seam: replaces Amazon's address; a base path is kept. The rig sets the guard's email path behind its edge, and refuses to start without it. **Unset in production**, and refused there at start-up. | *(unset)* |
| `FCM_API_BASE` | no — **rig only** | D142 seam: replaces Google's FCM send host, so the rig's pushes go through the guard. The rig sets the guard's FCM path behind its edge and refuses to start without it or with a `googleapis.com` host. Its sends carry the guard caller token that `TELNYX_API_KEY` holds there, so the rig never mints a Google token. **Unset in production**, and refused there at start-up. | *(unset)* |
| `FCM_OAUTH_TOKEN_URL` | no — **rig only** | D142 seam: replaces Google's OAuth token endpoint, which `notifications/fcm.ts` otherwise uses. The rig refuses to start without it or with a `googleapis.com` host, although in rig mode no send asks a token endpoint. **Unset in production**, and refused there at start-up. | *(unset)* |

**Validation notes** (`apps/api/src/env.ts`): `SUPABASE_URL`, `SUPABASE_JWKS_URL`,
`APP_ORIGIN`, `API_ORIGIN` must parse as URLs (`z.url()`, lines
23,25,38,39,41); the rest are non-empty strings (`z.string().min(1)`).
Schema-optional secrets: the four `STRIPE_MODULE_*_PRICE_ID` ids
(`apps/api/src/env.ts:64-67` — boot succeeds, but the corresponding add-on is
unsellable until each is set; see the header note) and `POSTHOG_API_KEY`
(optional in the schema so local runs send nothing, but production refuses to
boot without it: `apps/api/src/environments/policy.ts`). Set them all with `wrangler secret put`
— see [05](./05-workers-deploy.md) §2. `wrangler.jsonc` `vars` is intentionally
empty (`apps/api/wrangler.jsonc:64`).

The seven calendar variables above are also schema-optional as one feature
group. With them absent, the API and the read-only ICS feed continue to work,
but two-way authorization is refused as not configured. A connector may run
only when its provider id/secret and both encryption settings are present;
partial configuration fails closed at the connector boundary.

### A.1 Not secrets — the two rate-limiter bindings

Two Workers **rate-limiting unsafe bindings** are declared in
`apps/api/wrangler.jsonc:23-54`, deployed with the Worker — there is nothing to
`wrangler secret put`. Both are typed `optional` in the schema
(`apps/api/src/env.ts:83,93`), so local dev/tests run without either binding and
the respective gate is skipped. Each `namespace_id` must be **unique within your
Cloudflare account** — change it if it collides with another Worker's limiter.

| Binding | `namespace_id` | Config | Keyed on | Guards |
|---------|:--:|--------|----------|--------|
| `TASK_CREATE_RATE_LIMITER` | `"1501"` | `limit: 60` / `period: 60`s | company + member | New tasks (`POST /v1/tasks`). Without the binding the limit is skipped. |
| `CALENDAR_WEBHOOK_RATE_LIMITER` | `"1502"` | `limit: 600` / `period: 60`s | caller IP | The Google and Microsoft calendar notice receivers. A refused notice is made up by the five-minute calendar job. Without the binding the limit is skipped. |
| `SEND_RATE_LIMITER` | `"1001"` | `limit: 10` / `period: 10`s | `company_id` | The per-company outbound-send choke point (≡ the SPEC's 1 msg/s average with sub-10s bursts). `wrangler.jsonc:33-37`, `env.ts:83`. |
| `ATTACHMENT_UPLOAD_MEMBER_RATE_LIMITER` | `"1301"` | `limit: 40` / `period: 60`s | workspace and member | Adding files to notes, comments and tasks. |
| `ATTACHMENT_UPLOAD_RATE_LIMITER` | `"1302"` | `limit: 120` / `period: 60`s | workspace | The same, for the whole workspace. |
| `CONTACT_EXPORT_MEMBER_RATE_LIMITER` | `"1303"` | `limit: 3` / `period: 60`s | workspace and member | `GET /v1/contacts/export`. |
| `CONTACT_EXPORT_RATE_LIMITER` | `"1304"` | `limit: 6` / `period: 60`s | workspace | The same, for the whole workspace. |
| `VERIFY_RATE_LIMITER` | `"1002"` | `limit: 3` / `period: 60`s | target number | The keep-your-number ownership-verification endpoints (`routes/text-enablement.ts`): requesting a code makes Telnyx SMS/CALL the target number the company has not yet proven it owns, and the verify endpoint accepts code guesses — so both are bounded per target number (3/min caps call/SMS-bombing and code brute-force). `wrangler.jsonc:48-51`, `env.ts:93`. |
| `TEXT_ENABLEMENT_RATE_LIMITER` | `"1401"` | `limit: 5` / `period: 60`s | workspace + action | Text enablement orders, papers and codes, across every number a workspace asks for. |
| `CALL_RATE_LIMITER` | `"1402"` | `limit: 15` / `period: 60`s | workspace | Calls started from the apps (`POST /v1/calls/browser`). |
| `GREETING_RATE_LIMITER` | `"1403"` | `limit: 5` / `period: 60`s | workspace | Voicemail greetings recorded in the app. |

---

## B. Web build-time public vars (`loonext-web`): 3 required + 9 optional

Inlined at `next build`; the build **fails** if any of the three required ones is
missing (`apps/web/src/env.ts:3-17,22-38`). They are public (shipped in the
browser bundle).

| Name | Secret? | Source | Example format |
|------|:------:|--------|----------------|
| `NEXT_PUBLIC_SUPABASE_URL` | no (public) | Same as `SUPABASE_URL` | `https://abcdefghijklmnop.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | no (public) | Supabase → Settings → API → **Publishable key** | `sb_publishable_xxxxxxxxxxxx` |
| `NEXT_PUBLIC_API_URL` | no (public) | Operator decision; must equal `API_ORIGIN` | `https://api.loonext.com` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` — **OPTIONAL** | no (public) | Cloudflare → Turnstile → your widget → **Site key** | `0x4AAAAAAA...` |
| `NEXT_PUBLIC_APP_ORIGIN` — **OPTIONAL** | no (public) | Operator decision; must equal the api Worker's `APP_ORIGIN` secret | `https://app.loonext.com` |
| `NEXT_PUBLIC_GTM_ID` — **OPTIONAL** | no (public) | Google Tag Manager → container → **Container ID** (#124) | `GTM-MTL658DD` |
| `NEXT_PUBLIC_POSTHOG_KEY` — **OPTIONAL** | no (public) | PostHog → Project Settings → Project API key. Unset means product analytics and error tracking, browser and server, are silently off (D146), and a CSP staging window names no report endpoint (D147). The same key is the Worker's `POSTHOG_API_KEY`. | `phc_xxxxxxxxxxxx` |
| `NEXT_PUBLIC_DEPLOY_ENV` — **OPTIONAL** | no (public) | `ship.yml` stamps `production`. Every exception carries it as `environment`, and PostHog's alerts read `production` only (D146). Unset is a laptop or CI and reports as `local`. | `production` |
| `NEXT_PUBLIC_BLOG_ORIGIN` — **OPTIONAL** | no (public) | Operator decision (#130). When set, the middleware serves the blog at this host's root; `loonext.com/blog` keeps working either way. Unset = no blog host. | `https://blog.loonext.com` |
| `NEXT_PUBLIC_TRY_ORIGIN` — **OPTIONAL** | no (public) | Operator decision (D340). When set, this host shows the app with a sample business that lives in the visitor's browser, and the homepage links to it. Exactly an origin, without a slash at the end, over https, on a host of its own. Needs `NEXT_PUBLIC_APP_ORIGIN`. Needs a custom domain on `loonext-web`. Unset = no sample. | `https://try.loonext.com` |

> `NEXT_PUBLIC_GTM_ID` (`apps/web/src/env.ts`, #124): when set, the MARKETING
> layout loads Google Tag Manager (marketing pages only — never the app) under
> **Consent Mode v2 with a consent banner built in**: the loader seeds a
> denied-by-default consent state from the visitor's stored choice (the
> `loonext.consent` cookie) before gtm.js loads, the banner asks once, and
> /legal/cookies carries a change-your-mind control. Cookie-setting tags
> (GA4, ads pixels) added in the GTM UI therefore fire only for visitors who
> said yes — provided the tags use GTM's built-in consent checks (they read
> exactly these signals; leave "additional consent checks" at its default).
> There is deliberately NO GTM `<noscript>` iframe: it cannot respect consent.
> Unset (dev/CI/previews) = GTM off and no banner. the `backend` job in `ship.yml` carries this
> var as a repo secret (set 2026-07-10), so production builds ship with it.
>
> Since #640, gtm.js downloads once the page has settled or at the visitor's
> first tap, click or key press, except on a landing URL with a campaign or ad
> click-id parameter (`utm_*`, `gclid`, `gbraid`, `wbraid`, `fbclid`, …), where
> it loads at once. A visitor who follows a link before gtm.js runs on any
> other landing is already on the next page when the tags fire, and a tag reads
> that page's URL. A GA4 or Ads tag that must report the landing page has to
> take `page_location` from the `landing_page_location` dataLayer key (and
> `page_referrer` from `landing_page_referrer`), which the `gtm.js` event
> carries. The container had no tags on 2026-11-01.
>
> `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (`apps/web/src/env.ts:10`): when set,
> signup/login/reset-password render Cloudflare Turnstile and pass the
> `captchaToken` to Supabase Auth; when unset the pages behave as before. It is
> the web-side half of the "enable Supabase Auth captcha" go-live step — the
> Turnstile **secret** key goes in the Supabase dashboard (section D), the
> **site** key in this var. Deploy passes it into the web build from the
> optional GitHub secret of the same name (`.github/workflows/ship.yml` → the `backend` job's `env:` block);
> CI builds without it (the CI artifact is never deployed). **Set the GitHub
> secret and redeploy web BEFORE enabling captcha in the Supabase dashboard** —
> captcha enforced against a build with no site key breaks every email/password
> signup, login, and password reset.

> `NEXT_PUBLIC_APP_ORIGIN` (`apps/web/src/env.ts:11-16`): the D27 marketing/app
> host split (`docs/DECISIONS.md` D27, `apps/web/src/lib/hosts.ts`). When set
> (production: `https://app.loonext.com`), the middleware serves **only**
> marketing pages on `loonext.com` (with `www` → apex canonicalization) and
> **only** the product on the app origin — app-surface paths on the marketing
> host 308 to the app origin and vice versa. Unset (dev/CI/previews) = no
> gating; every route stays on one origin. Deploy passes it from the optional
> GitHub secret of the same name (`.github/workflows/ship.yml` → the `backend` job's `env:` block). All
> three hostnames (`loonext.com`, `www.loonext.com`, `app.loonext.com`) attach
> as custom domains on the **one** web Worker ([01](./01-accounts-and-domain.md)
> §2). Supabase/Stripe return URLs stay on `APP_ORIGIN` unchanged.

> `NEXT_PUBLIC_API_URL` is wired into both workflows: CI builds with a fixed
> placeholder (`.github/workflows/checks.yml` → the `build` job's `env:` block — the CI artifact is never
> deployed), Deploy reads the `NEXT_PUBLIC_API_URL` GitHub secret
> (`.github/workflows/ship.yml` → the `backend` job's `env:` block).

---

## C. GitHub Actions secrets (CI / Deploy) — 9 required + 2 optional

Consumed by the **Deploy** workflow only; never reach the Workers as runtime
bindings. CI reads **no repo secrets** — its web build uses fixed placeholders
for all three `NEXT_PUBLIC_*` vars (`.github/workflows/checks.yml` → the `build` job's `env:` block; the CI
artifact is never deployed).

| Name | Secret? | Source | Used at |
|------|:------:|--------|---------|
| `CLOUDFLARE_API_TOKEN` | yes | Cloudflare → My Profile → API Tokens (Workers Scripts + Queues + Workers R2 Storage read + Hyperdrive read + DNS edit + **Cache Purge**) | the `backend` job's `env:` block in `ship.yml` |
| `CLOUDFLARE_ACCOUNT_ID` | yes | Cloudflare dashboard (account ID) | the `backend` job's `env:` block in `ship.yml` |
| `CLOUDFLARE_ZONE_ID` | yes | Cloudflare → loonext.com zone → Overview → Zone ID | the `backend` job's “Purge Cloudflare cache” step in `ship.yml` |
| `NEXT_PUBLIC_SUPABASE_URL` | yes (as GitHub secret) | Supabase Project URL | the `backend` job's `env:` block in `ship.yml` (CI uses a fixed placeholder instead — the `build` job's `env:` block in `checks.yml`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | yes (as GitHub secret) | Supabase publishable key | the `backend` job's `env:` block in `ship.yml` (CI uses a fixed placeholder instead — the `build` job's `env:` block in `checks.yml`) |
| `NEXT_PUBLIC_API_URL` | yes (as GitHub secret) | Operator decision = API origin | the `backend` job's `env:` block in `ship.yml` (CI uses a fixed placeholder instead — the `build` job's `env:` block in `checks.yml`) |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` — **OPTIONAL** | yes (as CI secret) | Cloudflare Turnstile site key (section B) | the `backend` job's `env:` block in `ship.yml` — **must be set before enabling Supabase captcha** |
| `NEXT_PUBLIC_APP_ORIGIN` — **OPTIONAL** | yes (as CI secret) | App origin for the D27 host split (section B) | the `backend` job's `env:` block in `ship.yml` — blank = no host split |

---

## C.1 One emergency switch, unset in every environment

`SCRIPT_POLICY` is read from the web Worker's environment by
`apps/web/worker.mjs`. It is neither a build-time public var nor a secret.

| Var | Value | What it does |
|-----|-------|--------------|
| `SCRIPT_POLICY` | `report-only` | The browser stops refusing scripts on the product's pages and only reports them. Anything else, including absent, leaves the policy enforced there. |

**Leave it unset.** Use it only when a release leaves a page blank or a button
dead and the browser console names `script-src`: Cloudflare, `loonext-web`,
Settings, Variables. It works at once, and the next deploy clears it.

The marketing site only ever reports. Reports go to PostHog as
`$csp_violation`, sampled at 10%.
`apps/web/src/lib/observability/script-policy.ts` says why the two differ.

---

## C.2 D142: the rig's GitHub environments and the ops scripts

None of these reach `loonext-api` or `loonext-web`. They are listed so this file
stays the one inventory.

**GitHub environments.** `guard`, `rig-cloud` and `rig` hold
the secrets and variables that `guard.yml`, `rig-cloud.yml` and `rig-secrets.yml` read. `docs/RIG.md` FA9 lists every name in one table, with the
founder action that supplies each vendor value. Two of them reach
production's own services: `POSTHOG_PROJECT_KEY` (the public project key, in `guard` and
`rig-cloud`) and `AGENT_DIAG_DATABASE_URL` in `guard` (a read-only production
database login that sees only the non-personal `ops_diag` views). `production-ops` holds nothing: it is
what lets `ops.yml` in at Amazon.

| Name | Secret? | Where | Read by |
|------|:------:|-------|---------|
| `AGENT_DIAG_DATABASE_URL` | yes | the workstation's `~/.loonext/agent-diag.env`, written by `scripts/ops/set-agent-diag-password.mjs` (`docs/RIG.md` FA13). An agent copies the same login into environment `guard`, and replaces or deletes that copy whenever the script rotates or withdraws it | `guard.yml`'s daily measurements run (`docs/RIG.md` §3.5) |

**Script switches** (shell environment only, never a deploy setting):

| Name | Read by | Effect |
|------|---------|--------|
| `LOONEXT_FA1` | `scripts/ops/audit-agent-reach.mjs` | `1` means FA1 was chosen, as does `"fa1": true` in `~/.loonext/hardening.json`. With FA1 chosen, any production-write or unclassified credential in reach fails the audit. Without it, the audit reports and passes. Either way a run that read nothing fails, and `--report` always exits 0. |
| `SUPABASE_POOLER_HOST` | `scripts/ops/set-agent-diag-password.mjs` | The session pooler host for the production login. Unset uses the one `prod-dump-scale.mjs` uses. |

---

## D. Not env vars — dashboard-only settings

These are configured in a vendor dashboard and have **no** app env var:

| Setting | Where | Reference |
|---------|-------|-----------|
| Supabase **ES256 signing key** | Supabase → Auth → JWT/Signing Keys | `apps/api/src/auth/jwt.ts:41-44` |
| Supabase signup **CAPTCHA = Turnstile** (the Turnstile **secret** key; the **site** key is the web build var in section B) | Supabase → Auth → Attack Protection → CAPTCHA | `SPEC.md:1052`, `apps/web/src/env.ts:10` |
| Stripe **Tax** activation | Stripe → Settings → Tax | `apps/api/src/routes/billing.ts:170` |
| Stripe **dunning → cancel** | Stripe → Billing → failed payments | `SPEC.md:1017` |
| Stripe **customer portal** config | Stripe → Billing → Customer portal | `apps/api/src/routes/billing.ts:197-199` |
| Telnyx **webhook URL** | *programmatic*, from `API_ORIGIN` — never a portal field | `apps/api/src/telnyx/wizard.ts:140-142` |

---

## E. PostHog — error tracking, health events and product analytics

The API Worker and the call Durable Object send exceptions, ops notices,
outcome events and the north-star funnel events to PostHog Cloud US
(`apps/api/src/observability/capture.ts`, `apps/api/src/analytics/posthog.ts`).
The one secret is `POSTHOG_API_KEY` (section A): local runs without it send
nothing, and production refuses to boot without it. Funnel events use
`distinct_id = company_id`, never a person. The web app has its own client
(`NEXT_PUBLIC_POSTHOG_KEY`, section B). What is sent, and the dashboards and
alerts built on it, are in [docs/MONITORING.md](../MONITORING.md).

Next: [07 — go-live checklist](./07-go-live-checklist.md).
