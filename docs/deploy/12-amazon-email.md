# 12. Amazon for email

**Status: CURRENT DIRECTION (D266).** The click path for sending email through Amazon.

D266, D304. Every email goes through Amazon SES, sign-in codes too. The server doesn't
start without steps 1 to 6.

An email that Amazon is too busy to take is tried again twice, within two seconds. Any
other refusal is reported to PostHog, and whatever has to arrive, such as a bill, is
tried again later by the job that sends it.

## What it can cost

SES is $0.10 for 1,000 emails. The spend limit of step 1 is in dollars and covers every
service in the project, not only email. At the limit Amazon pauses the project. Tax comes
on top.

- Alerts about texts stop at 5,000 a day for everybody together, about $15 a month, so that
  a flood of them can't pause sign-in codes and bills. The push still goes out.
- **Never press "Activate advanced features"** in that account. It removes the limit.
- A limit belongs to one project. A second project needs its own.
- A paused project keeps its data for 90 days. Raising the limit starts it again.

## Steps

1. This is a project of its own, apart from the one with the database, so that neither can
   pause the other. Create a **new** AWS account at <https://aws.amazon.com> with the normal sign-up, not
   the advanced one. An account you already have can't get a spend limit. Move it to the
   Paid Plan, turn on two-step sign-in for its root user, then open **AWS Settings → Billing → Cost by project → Set limit** and
   enter 20.
2. Make a password for the bounce reports with `openssl rand -hex 32`.
3. In the AWS console open **CloudFormation → Create stack → Upload a template file** and
   choose [`amazon-email.yaml`](./amazon-email.yaml). Name the stack `loonext-email`,
   paste the password under `EventsKey`, and allow it to create IAM resources. Under
   `SenderAddress` goes the address of `EMAIL_FROM` in `apps/api/wrangler.jsonc`: Amazon refuses any other sender.
4. The stack's **Outputs** tab shows five DNS records. Add them in Cloudflare, the
   three CNAME records with the proxy off.
5. In **SES → Account dashboard** request production access. Choose transactional, and
   say that businesses get email about their account, and about texts from their customers. Until Amazon says
   yes, it only sends to addresses you verified there.
6. In **IAM → Users → loonext-email-sender → Security credentials** create an access key.
   Then set the four Worker secrets:

   ```bash
   cd apps/api
   pnpm exec wrangler secret put SES_EVENTS_KEY         # the password of step 2
   pnpm exec wrangler secret put SES_REGION             # in the stack's Outputs
   pnpm exec wrangler secret put SES_ACCESS_KEY_ID
   pnpm exec wrangler secret put SES_SECRET_ACCESS_KEY
   ```

## Checking it

- Text the business number from another phone. The alert email's headers name
  `amazonses.com`.
- Amazon's test address `bounce@simulator.amazonses.com` bounces every email. After one
  is sent to it with the configuration set `loonext`, it is in `email_suppressions`.

## If the key leaks

Make a new one in **IAM → Users → loonext-email-sender → Security credentials**, set
both Worker secrets, then deactivate and delete the old one there.

For the key Gmail uses, run `node scripts/amazon/gmail-key.mjs`, put the new username and
password into Gmail, then deactivate and delete the old one under `loonext-gmail-sender`.
