# Disaster recovery (#249)

**Status: CURRENT DIRECTION (#323).** Describes how the product works today. Where it disagrees with `docs/DECISIONS.md`, that file wins.

`docs/deploy/08-operations.md` §6 covered backups in six lines: "confirm PITR is
enabled", and to recover, "use the dashboard to restore to a timestamp". That is
a plan, not a capability — an untested backup is a belief, and the first
exercise of a belief is always during the worst hour of the company's life.

This document exists so nobody reads that sentence at 3am and discovers what it
left out.

---

## 1. The targets (D74)

| | Target | What it means |
|---|---|---|
| **RPO** — how much data we can lose | **About 5 minutes** | Amazon keeps every change of the last 35 days, and the newest minute it can go back to is about 5 minutes ago (D274) |
| **RTO** — how long until we are serving again | **4 hours** | Not because recovery takes four hours, but because *discovering, deciding, and reconciling* does |

**These numbers are about the database only.** §4 is bounded by what Stripe and Telnyx
will tell us, and neither has an SLA to us. A recovery is "done" when texting works; it is
"correct" days later.

**Damage found later than 35 days** can still be undone, only less exactly (D305). Amazon
also makes a copy every Sunday and keeps it for 90 days. `docs/ROLLBACK.md` has the command
for those too.

---

## 2. What we actually know, and how we know it

**A restore has been done, not assumed.** The production database was brought back to an
earlier minute as a second one beside it, and every table was compared with the first.

| | 2026-12-27, production |
|---|---|
| Asked for | the database as it was 8 minutes earlier |
| Restored to that minute, and answering | **after 11 minutes** |
| Ready for changes, once Amazon had backed it up too | after 20 minutes |
| Compared | every row of all 145 tables: **the same** |

It also found something: the release step could sign in to the first database only, so after
a real recovery no migration could have run. It can sign in to a restored one now.


- **Is it still possible today?** `backups` in `.github/workflows/ops.yml` asks every
  day, and fails when fewer than 35 days are kept, the newest minute is over an hour old, or
  the weekly copy is missing.
  By hand: `bash scripts/amazon/check-backups.sh`.
- **Does a plain dump restore?** `node scripts/ops/backup-drill.mjs` proves it on a local
  database: no constraint or extension bites only on reload.
- **Before a move or a risky change** a whole copy goes to the `loonext-backups` bucket.

Do the restore again after a big change to the database, and put the new numbers here. The
time is Amazon building a machine, not our data, so it stays about the same as we grow.

---

## 3. Order of operations

1. **Stop the bleeding before restoring anything.** `docs/ROLLBACK.md` §1 —
   kill switches take about two minutes and need no deploy. If the cause is
   a bad release rather than data loss, you are in the wrong document.
2. **Choose the minute**: the last one you trust. Write it down, because every step in §4 is
   measured from it.
3. **Restore beside the first database.** The command is in `docs/ROLLBACK.md`, "The database
   at Amazon". Nothing is overwritten, so a wrong guess costs a wait and not the data.
4. **If only some rows are lost, copy those back** and stop here. Most accidents end at this
   step, and none of §4 is needed.
5. **Otherwise answer the migration question** (§5) *before* anything uses the restored one.
6. **Reconcile the stores that did not roll back** (§4).
7. **Swap the names.** Rename `loonext` to `loonext-old`, wait until Amazon calls it available,
   then rename `loonext-restored` to `loonext`. The address is made from the name, so
   Hyperdrive, the release and the daily check find the restored one with nothing to change.
   Each rename restarts that database and takes about ten minutes, and the product is down
   from the first one on.
   Then run `bash scripts/amazon/restore.sh`, which lets the restore job into this one. Amazon
   knows a database by an id of its own, and the restored one has another.
8. **Open the app and see that it answers from the restored one**, then re-enable outbound.
9. Only now delete `loonext-old`. Both count towards the spend limit.

---

## 4. Postgres is not all our state

Restoring the database alone leaves us inconsistent with **five** other systems.
For each, the posture is reconciliation, not restoration.

### Files — four folders in R2, and the list of them in Postgres

The files themselves are in one R2 bucket. `storage.objects` says which there are, and that
is a table in the database being restored. So a restore takes the list back in time and
leaves the files as they are.

| Folder | Rows that point at it |
|---|---|
| `attachments` | `attachments` |
| `mms-media` | `message_attachments` |
| `voicemails` | `calls.voicemail_path` |
| `exports` | `data_exports` |

**`job:match-stored-files` puts them back in step**, every day at 15:30 UTC
(`apps/api/src/storage/match.ts`). It lists the bucket itself, so it doesn't rely on the
table that is wrong:

- **On the list, but the file is gone**: deleted after the minute we went back to. The entry
  goes, and `job:sweep-deleted-attachments` then treats the attachment or voicemail as it
  treats any other without a file. An export has no such sweep: its download fails until it
  expires, and the workspace can ask for a new one.
- **A file, but not on the list**: uploaded after that minute. It stays for 30 days, in case
  its row can be put back, and is deleted then. **A data export is a copy of a whole
  workspace**, so look at the `exports` folder yourself and don't wait the 30 days.

When most of them differ it changes nothing and reports that, because then the server has the
wrong bucket or the wrong database.

**A deleted file can be brought back for 90 days** (D312). Its copy is in the R2 bucket
`loonext-deleted-files`, named after the file's key and version (`<key>@<version>`), with the
time it was deleted in its `removed` metadata. Copy it to `<key>` in `loonext-files`, then add its
row to `storage.objects` again. Data exports have no copy.

### Durable Objects — live call state

**Undefined behaviour, and the most dangerous item here.** A `CallSessionDO`
carries authoritative machine state *outside* Postgres. A DB restore under live
DOs means the DO believes in a call the database has never heard of.

**The `calls` row is not an independent durable record.** It is written *by* the
DO, as a best-effort mirror with a bounded retry budget — 12 attempts, 3 seconds
apart, so about 36 seconds total (`apps/api/src/calls/session-do.ts`). Every one
of those writes goes to the very Postgres being restored. A restore guarantees
they fail for longer than the budget, and then the mirror gives up. So during the
restore window the durable record is *not* being kept, and calls that were live
across it may have no row at all.

**Containment, stated as what the switch actually does.** Turning off
`kill:calls` (`docs/ROLLBACK.md`, or the Ops workflow) refuses new
softphone tokens **and** refuses new outbound calls at
`POST /v1/calls/browser` — that second gate was missing until #249 found it, so
a softphone holding an already-issued token (good for up to 24 hours) used to keep
placing calls straight through a thrown switch.

Two residuals it does **not** cover, and an operator should expect both:

- **Inbound calls keep arriving.** Telnyx does not know about our flag. Inbound
  calls still reach the webhook and still create `CallSessionDO` state; what the
  switch prevents is the crew *answering* them, because answering needs a token.
  In practice they ring out to voicemail — which is a better outcome than a
  half-restored call, but it is still new DO state during the window.
- **`job:sweep-stale-calls` does not close DO state.** It never touches a DO. It
  prunes stale outbound authorizations, hangs up Telnyx legs open past
  `MAX_LIVE_CALL_MS`, and finalizes `calls` rows. So there is no bounded "wait for
  the sweeper" step; waiting is for in-flight calls to end on their own.

DO state itself is not worth restoring — it is short-lived by design. What is
worth knowing is that the `calls` rows for that window are unreliable, and no job
will notice.

### Stripe — subscriptions, and three other kinds of money

**Does not roll back, and the drift is money.** A restore past a billing event
puts our tables out of sync with the actual charges — in our favour or the
customer's, and *we would not know which*.

**Subscriptions.** `job:subscription-reconcile` re-mirrors Stripe's state, and it
is the right tool with a **narrower reach than it looks**: its scans cover
companies whose stored `subscription_status` is neither `active` nor `canceled`,
plus `active` companies whose `current_period_end` has already passed. A company
that was `active` before the restore point and still looks `active` afterwards is
not examined at all, even if its plan or period changed in between. So it is a
first pass, not a proof.

It also has **no on-demand entry point** — its only trigger is the `0 15 * * *`
cron. "Run it immediately rather than waiting for its daily slot" was an
instruction with nothing behind it. Either wait for the slot, or reconcile the
affected companies from Stripe's dashboard by hand, which is what the next three
items require anyway.

**Invoices are not reconciled by anything.** `syncSubscription` writes five
subscription columns and touches no charge. The section heading used to say
"subscriptions and invoices"; only the first half was true.

**The $29 US-registration fee can be charged a second time by the restore
itself.** The "charged at most once, ever" guard is entirely columns on
`companies` — the paid stamp and the in-flight claim — and a restore rolls both
back. A workspace that paid after the restore point comes back looking unpaid,
and the next registration attempt charges again. **Before repointing the Worker,
pull Stripe's charges for the restore window and re-stamp the paid marker by hand
for every company that already paid.**

**Metered usage gets re-reported.** Segment and voice-minute reporting queues on
`stripe_reported_at` being null. A restore brings back rows whose reporting stamp
was written after the restore point, so the hourly usage jobs will report them to
Stripe a second time and customers are billed twice for the same traffic. Same
remedy: re-stamp from Stripe's record before the Worker runs, or accept and issue
credits.

Then check the webhook ledger for Stripe events between the restore point and now
and replay them — `job:sweep-webhooks` does this, but only for events we received
and stored. **Events that arrived during the outage may never have been stored at
all**; Stripe's dashboard is the source of truth for that window, not our ledger.

### Telnyx — numbers

**Does not roll back.** A number ordered after the restore point still belongs to
us and is missing from our tables. A number *released* after the restore point is
gone from the carrier's pool and may already belong to another business — while
our restored table says it is ours.

**Reconciliation:** `job:reconcile-numbers` adopts orphans (a number we own with
no row) on its normal cadence — the Telnyx→database direction, and it works. The
reverse, **a row claiming a number we no longer hold, has no tool at all**, and it
is the dangerous direction: the workspace looks healthy and every send fails.

Marking those rows `provision_failed` is the instruction, with one caveat that
matters for exactly the customers who care most: the remediation path only
re-provisions numbers we bought. For a **ported or hosted** number — the
customer's own number, brought to us — there is nothing to re-provision, and
`provision_failed` routes them to a flow that cannot help. Handle those by
re-establishing the number with the carrier, not through the app.

### Telnyx — 10DLC registrations and in-flight ports

The fifth store, and the one the original section omitted entirely. Both are
paid, carrier-side, and measured in weeks rather than seconds.

**10DLC brand and campaign registrations.** Every campaign submission buys a fresh
vetting fee. The only guards against re-submitting are counters on
`messaging_registrations`, and a restore rolls them back — so a restored workspace
can re-submit and pay again. Check the registration state at Telnyx before letting
any workspace re-register.

**In-flight porting orders.** A confirmed port is a multi-week carrier commitment
with an FOC date, and its entire saga state lives in `port_requests`. Both
recovery paths fail *closed* on a missing row: the webhook handler no-ops when it
cannot find the order. So a port confirmed after the restore point becomes a port
that is still happening at the carrier and that we have no record of, and the
number arrives with nothing expecting it. **List open porting orders at Telnyx and
compare against `port_requests` before re-enabling anything.**

---

## 5. Migration-after-restore

**Restoring to a timestamp before a migration leaves a schema the deployed
Worker does not expect.** The migrations run *before* `wrangler deploy`, so
the schema is always at or ahead of the code — restoring backwards inverts that
for the first time.

Ask the same question `docs/ROLLBACK.md` §3 asks:

- **The restore point is before an ADDITIVE migration.** The current Worker
  expects a column that no longer exists. **Re-run the migrations** — they are
  written expand-first and are idempotent (`if not exists`, `create or replace`),
  so re-applying is safe.
- **The restore point is before a REMOVING or NARROWING migration.** The current
  Worker expects the *narrower* shape and the restored data may violate it.
  Re-running the migration can fail on data written between the restore point and
  the drop. Fix the data first, then re-apply.

```bash
git log --oneline <restore-point-date>..HEAD -- supabase/migrations/
```

**Do not point the Worker at a restored database before doing this.** A Worker
against an unexpected schema fails in ways that write more bad data.

---

## 6. Independent backups

The database and its backups are in one Amazon account, and the files are in one Cloudflare
account. Losing an account, to a break-in, an unpaid bill or the vendor's own decision, takes
what is in it. Losing one of them no longer takes the other.

**Current position:** we accept that. The database can't be deleted by accident (deletion
protection is on, and the daily check says so if it isn't), and the account that holds it
pauses at its spend limit with the data kept. A second copy with another vendor is a decision
about cost and who holds the key, and it hasn't been made.

---

## Related

- `docs/ROLLBACK.md` — kill switches, and the same migration question for a bad deploy
- `docs/OPERATIONS.md` — the support scripts; note that a released number is gone
- `docs/DECISIONS.md` D74 — the RPO/RTO decision and its reasoning
