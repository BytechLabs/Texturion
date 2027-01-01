# 10 · Receiving email on loonext.com (minimum cost: $0/month)

**Status: CURRENT DIRECTION (#323).** A per-vendor deep-dive on receiving email at the domain. The numbered set 01–08 is the operator walkthrough — start there.

Loonext's site and legal pages reference three human inboxes: `support@loonext.com`,
`privacy@loonext.com`, and `security@loonext.com`. Transactional SENDING (auth emails,
usage alerts) goes through Amazon ([12](./12-amazon-email.md)). This page is
about RECEIVING those addresses and replying from them, on the founder's budget.

## A. Receive: Cloudflare Email Routing (free, unlimited aliases)

You already run DNS on Cloudflare, so receiving costs nothing:

1. Cloudflare dashboard → your `loonext.com` zone → **Email → Email Routing** → Enable.
   Cloudflare adds the required MX and SPF records to the zone automatically (it will
   warn if anything conflicts; accept its records).
2. **Destination addresses**: add your real inbox (e.g. your Gmail) and click the
   verification link Cloudflare emails you.
3. **Custom addresses**: create five routes, all forwarding to that destination:
   - `support@loonext.com` — the human support inbox, and the address stamped
     as `Reply-To` on every transactional send. **Route it: the code now defaults to
     this address, so it is where replies land whether or not the secret below is
     set.** Setting `EMAIL_REPLY_TO` only changes WHICH inbox:
     ```
     printf '%s' 'Loonext Support <support@loonext.com>' | \
       wrangler secret put EMAIL_REPLY_TO --config apps/api/wrangler.jsonc
     ```
     `EMAIL_REPLY_TO` is optional in the schema; since #252, leaving it unset does
     NOT mean replies go nowhere — `send.ts` falls back to `support@loonext.com`,
     so the "reply to this email" copy reaches a human on every deploy, including
     one where this step was skipped. Setting it here is how you point replies at a
     DIFFERENT inbox; the route below is still what makes that address deliver.
     ([06-env-reference](./06-env-reference.md) §A carries it as an optional row too.)

     > The old behaviour was the defect: with the secret unset, a reply went to the
     > FROM address instead of support, while five customer-facing emails told the
     > reader to reply. Two of those are the only stated route to undoing an
     > irreversible workspace deletion. Nothing failed and nothing warned; whether
     > the copy was true depended on whether somebody had wired a secret.
   - `privacy@loonext.com`
   - `security@loonext.com`
   - `noreply@loonext.com` — the sender (`EMAIL_FROM` in `apps/api/wrangler.jsonc`), so
     that stray replies reach a person instead of bouncing.
   - `dmarc@loonext.com` — receives the DMARC aggregate (`rua`) reports below. Keep it
     separate from `support@` so the daily XML reports never clutter the human inbox
     (a Gmail filter can archive them straight to a `DMARC` label).
4. Catch-all: set to **Drop** (a catch-all that forwards invites spam; anything real
   arrives at the five routed names).

Mail to those addresses now lands in your personal inbox. Filters/labels in Gmail
("to: support@loonext.com → label Support") keep them sorted.

## B. Reply AS support@loonext.com from Gmail

Replying from your personal address looks amateur; wire Gmail's "Send mail as":

The app's own key sends from `noreply@` only. Gmail has one of its own, of the user
`loonext-gmail-sender` in [`amazon-email.yaml`](./amazon-email.yaml). It can send from
every address at `loonext.com` except `noreply@`, so `info@` or `billing@` later needs
no second one, only a route in section A.

1. Sign in to the AWS email project ([12](./12-amazon-email.md)) with `aws login`, then run
   `node scripts/amazon/gmail-key.mjs`. In that project **Systems Manager → Parameter
   Store** then has `/loonext/gmail-username` and `/loonext/gmail-password`. **Show
   decrypted value** shows them.
2. Gmail → Settings → **Accounts and Import → Send mail as → Add another email address**.
3. Name: `Loonext Support`, address `support@loonext.com`, untick "treat as alias".
4. SMTP server `email-smtp.us-east-2.amazonaws.com`, port `587`, TLS, with the username
   and password of step 1.
5. Verify with the code Gmail sends (it arrives via the Email Routing forward).

## C. DNS records checklist (deliverability + anti-spoofing, industry standard)

After A and B, the zone should have:

- **MX** → Cloudflare Email Routing (added automatically in step A).
- **SPF** on the root → Cloudflare's include (added automatically). Amazon's
  envelope sender is `bounce.loonext.com`, so the two do not conflict.
- **DKIM** → the three CNAME records from Amazon ([12](./12-amazon-email.md), step 4).
- **DMARC** (live since 2026-12-27, TXT on `_dmarc.loonext.com`):
  `v=DMARC1; p=quarantine; rua=mailto:dmarc@loonext.com; fo=1`
  The `rua` points at the routed `dmarc@loonext.com` address (section A) so aggregate
  reports stay out of the support inbox. The rules for a new sender are in
  [08-operations.md](08-operations.md), section 4b.

## D. What this deliberately avoids paying for

- Google Workspace ($7+/user/mo): unnecessary until you want a real shared mailbox
  with teammates. The moment that happens, migrate by pointing the three routes at
  the Workspace inbox; nothing on the site changes.
- Helpdesk tools (Zendesk/Front): overkill pre-revenue. Gmail labels + templates
  cover launch volume.

Total: **$0/month**, and every address on the site actually works.

## Email authentication, verified 2026-12-27 (#386 ask 5)

Queried live over DNS-over-HTTPS. This is what the internet actually returns
for `loonext.com`, not what the setup guide says it should:

| Record | State | Value |
|---|---|---|
| SPF (root `loonext.com`) | present, for incoming mail only | `v=spf1 include:_spf.mx.cloudflare.net ~all` |
| SPF (`bounce.loonext.com`) | present, correct for Amazon | `v=spf1 include:amazonses.com ~all` |
| DKIM (three CNAME records under `_domainkey.loonext.com`) | present | published by Amazon |
| DMARC (`_dmarc.loonext.com`, covers its subdomains) | present since 2026-12-27 | `v=DMARC1; p=quarantine; rua=mailto:dmarc@loonext.com; fo=1` |

### Our own mail passes

Checked on 2026-12-27 in the headers of an email from Amazon that Gmail received:

- **DKIM** passes, signed for `loonext.com`.
- **SPF** passes for `bounce.loonext.com`, the envelope sender. DMARC accepts a
  subdomain of `loonext.com`, so the root SPF doesn't need to list Amazon.

Re-verify with:

```bash
curl -s 'https://dns.google/resolve?name=_dmarc.loonext.com&type=TXT'
```
