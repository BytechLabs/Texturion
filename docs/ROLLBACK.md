# Rollback (#283)

**Status: CURRENT DIRECTION (#323).** Describes how the product works today. Where it disagrees with `docs/DECISIONS.md`, that file wins.

Something is broken in production. This is the order to work in, and the one
question that decides everything.

**Read this first:** the fastest fix is almost never a deploy. A deploy takes
CI plus a Worker rollout, and if the deploy path is what broke — or CI is red —
there is no fast path at all. That is the failure this whole mechanism exists
to route around.

---

## 1. Contain it (two minutes, no deploy)

The command runs beside the database at Amazon, so it takes about two minutes, and the
Worker's flag cache another 10 seconds. It needs `aws` signed in to the database's account.
Without that, run **Actions → Ops** on GitHub with `apply` ticked. Every switch is
reversible by the same command with `--on`.

```bash
bash scripts/amazon/build.sh main set-flag --list
```

| Switch | Turning it OFF means | What still works |
|---|---|---|
| `kill:ai` | No AI enrichment anywhere — one gate, `runAiFeature` | Threads, tasks, voicemail; they just stop being enriched |
| `kill:calls` | No new calls placed or accepted (the WebRTC token is refused) | **Calls already in progress are never dropped.** Texting is untouched |
| `kill:realtime` | Clients stop subscribing and fall back to polling | The inbox — slower, never wrong |
| `kill:outbound-send` | **All outbound SMS stops**, at the one dispatch choke point | Everything inbound. Nothing queued is lost |
| `kill:front-desk` | The front desk stops asking new customers its questions | Their texts reach the crew, and the away reply goes out as before |
| `kill:visit-answers` | A customer's answer to offered times no longer books a visit by itself | The answer reaches the crew, who book it with one press |

```bash
bash scripts/amazon/build.sh main set-flag --key kill:calls --off --note "telnyx 5xx storm" --apply
```

`kill:outbound-send` is the most serious switch we have — it silences the
product's core promise. It exists for a carrier incident or a runaway loop
billing us per message, where the alternative is watching the bill climb until
a deploy lands.

**One workspace only** (a runaway tenant, or a bug only they trigger):

```bash
bash scripts/amazon/build.sh main set-flag --key kill:ai --company <uuid> --off --note "why" --apply
bash scripts/amazon/build.sh main set-flag --key kill:ai --company <uuid> --clear --apply   # undo
```

**Connected apps** (D275) have switches of their own, read on an app's every
request. One app off for every workspace, or every app at once while people go
on working in Loonext. Nothing is disconnected, so an app carries on once it is
back on:

```bash
bash scripts/amazon/build.sh main app-switch --app <id> --off --note "why" --apply
bash scripts/amazon/build.sh main app-switch --everything --off --note "why" --apply
bash scripts/amazon/build.sh main app-switch --app <id> --on --note "why" --apply   # back on
```

Off is the server's to press too; back on is the database owner's alone, which
is why it runs beside the database. If a press says lock timeout, a press or a
back on of the same switch was left unfinished: if it was not ours, end the
server's database sessions, then press again.

A per-workspace override beats the global switch in **both** directions, which
is also how a fix ships to the founder's workspace first.

**If the flag store itself is unreachable**, every flag falls back to the
default in `apps/api/src/flags/registry.ts` — kill switches default ON, so the
product keeps working. You cannot contain an incident with flags in that state;
go to §2.

---

## 2. Roll back the code

```bash
gh run list --branch main --limit 5           # find the last green deploy
git revert <bad-sha> && git push origin main  # forward-only; never force-push main
```

A revert is a new commit through the same CI. If CI is red for an unrelated
reason, fix that first or the rollback cannot ship — which is precisely why §1
comes before §2.

---

## 3. The migration question

**This is the one that catches people.** The database is migrated **before**
`wrangler deploy`. So by the time a bad Worker is live, its migration already
is too — and reverting the Worker does not revert the schema.

Ask one question:

> **Did the migration remove or narrow anything?**

### It only ADDED (a column, a table, a function, a permissive default)

**Roll the code back and leave the schema alone.** An added column that nobody
reads is inert. This is why every migration here is written expand-first: the
schema stays compatible with the previous Worker, so the Worker can go back on
its own.

### It REMOVED or NARROWED something (dropped a column, tightened a CHECK, made a column NOT NULL, changed a function's signature)

**You cannot roll back. You must roll forward.**

The old Worker will not run against the new schema, and undoing the migration
loses whatever has been written since it landed. Write a new migration that
restores what the previous Worker needs, and deploy that.

The mitigation is to never be here: **expand and contract as two deploys.**
Add the new shape, ship the code that writes both, let it settle, then remove
the old shape in a later migration. The contract half is the only genuinely
irreversible thing we do, and it should never ride the same deploy as the
feature that needs it.

### Which situation am I in?

```bash
git diff <last-good-sha>..HEAD -- supabase/migrations/
```

Look for `drop`, `not null`, `check`, and any `create or replace function`
whose **argument list changed** — that last one is a trap: it creates an
*overload* rather than replacing, and a defaulted new parameter makes every
shorter call ambiguous. (#339 hit exactly this; `app_version.test.sql` now pins
the function count.)

---

## 4. Ship the fix to a subset first

Once there is a fix, it does not have to go to everyone at once.

```bash
bash scripts/amazon/build.sh main set-flag --key rollout:x --internal --apply       # internal cohort
bash scripts/amazon/build.sh main set-flag --key rollout:x --percent 10 --apply     # then 10%
bash scripts/amazon/build.sh main set-flag --key rollout:x --percent 100 --apply    # then everyone
```

Buckets are **stable**: a workspace's position for a given flag never moves, so
a feature cannot appear and disappear under somebody mid-task, and two
different 10% rollouts do not land on the same tenth of the customer base.

---

## 5. Afterwards

- Note what happened on the flag row (`--note`). It is the first thing the next
  person reads.
- **Turn the switch back on.** A kill switch left off is an outage nobody is
  paging about.
- If a rollout flag is now permanent, delete it and its branches. `removeBy` in
  `registry.ts` fails CI once the date passes, on purpose: permanent flags are
  how a codebase becomes untestable.

## Deleted files (D312)

An API Worker from before D312 deletes files at once, without the copy kept for 90 days. After
a rollback to one, go forward again soon. The keeper Worker can stay as it is.

## The database at Amazon (D274)

A release brings Amazon's database up to date in its own step, before the Worker goes out,
so §3 counts there too.

**Which database is in use** is one Worker secret. `SUPABASE_URL` equal to `API_ORIGIN`
means Amazon, R2, our own sign-in and the live rooms. Supabase's address means the old way.

**Going back to Supabase is only for the first minutes after the switch.** Its copy stops
at the switch: whatever was written since is only at Amazon and would be missing.

```bash
cd apps/api
npx wrangler secret put SUPABASE_URL   # Supabase's address again
```

It takes effect at once, without a deploy. Everybody signs in again, because each side only
knows its own sign-ins. Later than that, mend it at Amazon.

**Data was lost or damaged at Amazon.** The database can go back to any minute of the last
35 days. That makes a second database beside the first, so nothing is overwritten:

```bash
aws rds restore-db-instance-to-point-in-time --region us-east-2 \
  --source-db-instance-identifier loonext \
  --target-db-instance-identifier loonext-restored \
  --restore-time <2026-01-31T12:00:00Z> \
  --db-parameter-group-name <the first one's> --vpc-security-group-ids <the first one's> \
  --publicly-accessible --enable-iam-database-authentication --deletion-protection \
  --enable-cloudwatch-logs-exports '["postgresql"]'
```

**From before those 35 days** there is a copy of every Sunday, kept for 90 days. List them, and use the ARN of the one you want:

```bash
aws backup list-recovery-points-by-backup-vault --region us-east-2 --backup-vault-name loonext \
  --query 'RecoveryPoints[].[CreationDate,RecoveryPointArn]' --output table
aws rds restore-db-instance-from-db-snapshot --region us-east-2 \
  --db-snapshot-identifier <that ARN> \
  --db-instance-identifier loonext-restored --db-instance-class db.t4g.micro \
  --db-parameter-group-name <the first one's> --vpc-security-group-ids <the first one's> \
  --publicly-accessible --enable-iam-database-authentication --deletion-protection \
  --enable-cloudwatch-logs-exports '["postgresql"]'
```

Leave nothing out: the new one doesn't take the first one's settings, it takes Amazon's
defaults. Then copy back the rows that are missing, or put it in the first one's place
(`docs/DISASTER-RECOVERY.md` §3). Delete whichever is left over, because both count towards
the spend limit.

---

## Related

- `docs/OPERATIONS.md` — the support scripts, and D71's update floor
- `docs/DECISIONS.md` D72 — why flags are declared in code and valued in the database
