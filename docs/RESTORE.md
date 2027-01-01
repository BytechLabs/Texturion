# Bringing one company back

**Status: CURRENT DIRECTION (D334).** Describes how a restore works today. Where it disagrees with
`docs/DECISIONS.md`, that file wins.

What to do when somebody's workspace was taken over, closed or emptied, and they want it back.
The rules are in D334 (`docs/DECISIONS.md`). Somebody in support starts one in the portal
(`docs/SUPPORT-PORTAL.md`).

## The steps

| Step | Function | Who runs it |
| --- | --- | --- |
| Start it | `restore.start(company, back_to, broke_in_at, locked_at, taken_over)` | the support portal |
| Ask what to do | `restore.what_next(run, by)`: `open`, `compare`, `write` or `take_back` | the job |
| Open a copy | `restore.opened(run, at)`, with the minute it really shows | the job |
| Give it the same migrations | `restore.migrations_missing(have)` here, run on the copy, then `restore.caught_up(run, version)` | the job |
| Read the company's rows from the copy | `restore.to_read(run)`, then `restore.rows_of(company, table, after, limit)` on the copy and `restore.take(run, table, rows)` here | the job |
| Compare | `restore.compare(run)` | the job |
| Look at the numbers and the team | `counts` of the run, `restore.team_after(run)` | a person |
| Ask the owner whom they erased themselves, when `contacts.erased_then` is counted | `restore.erased_by_owner(run, numbers or emails)`, which answers the ones it can't find, then compare again | a person, in the portal |
| Approve those numbers | `restore.approve(run, counts)` | a person, in the portal |
| Write | `restore.apply(run)` | the job |
| Take it back, within seven days | set `undo_asked_at`, then `restore.undo(run)` | a person, then the job |
| Give it up, when the minute was wrong | `restore.drop(run)` | a person, in the portal |
| Say that the job stopped | `restore.ended(run, problem)` | the job |
| Forget what was read | `restore.tidy()` | the clean-up, four times a day |

- `back_to` is the minute the copy shows, `broke_in_at` the first thing the owner says wasn't
  them, and `locked_at` when the account was locked. `taken_over` holds the sign-ins somebody
  else had. Whoever joined after `broke_in_at` counts as one of them.
- Only `restore_job` runs the steps of the job. It reads and writes no table, and can't start,
  approve or ask to undo.
- `apply` answers `{"look_again": true, "counts": …}` when the numbers changed since somebody
  approved them. Nothing was written. Show the new numbers and ask again.
- `apply` and `undo` stop with `serialization_failure` or `lock_not_available` when something
  was changed in that moment. Nothing was written. Run the step again.
- After a release with a migration, `what_next` answers `open` again: a new copy, the same
  migrations, new numbers, and somebody approves those. While a copy is open, the job goes back
  and gives it the new ones by itself.
- One restore is worked on at a time. A job that died lets go after four hours. After stopping
  the state machine by hand, run `select restore.ended('<run>', 'Stopped by hand')`.
- `undo` leaves what was switched off as it is, and brings back nobody who was erased. What a
  migration changed since then doesn't count as a change, unless it rewrote the rows.

## What the portal has to do

The functions here trust whoever starts and approves a restore. So the portal, and nothing else,
may call `start`, `approve`, `erased_by_owner` and `drop`, and set `undo_asked_at` and `unsure_too`.
- The lock, two proofs, the wait and an objection are checked inside `what_next` and `apply`
  once the portal keeps them, and not only by the portal.
- It locks the account again before something is taken back, because that also gives back who
  owned it and where payments go.
- It shows `team_after` beside the numbers.
- `problem` and `counts.ways_in.failed` are somebody else's words: show them as text. The second
  one means that a key or a connected app may still work.
- A file is brought back only when its place starts with the company's id, as `restore.take` asks.

## At Amazon

`docs/deploy/amazon-restore.yaml` is the template, `scripts/amazon/restore-steps.mjs` what the
state machines do, and `apps/api/src/restore-job` the function they call.

| Name | What it is |
| --- | --- |
| `loonext-restore` | the state machine. Its input is `{"request_id": "<run>"}`, and it may take three and a half hours |
| `loonext-restore` | the function. It reaches the database and its copies, and nothing else |
| `loonext-restore-<run>` | a copy, while there is one |
| `loonext-restore-clean-up` | four times a day: deletes copies older than five hours and runs `tidy` |
| `loonext-restore-key-off` | switches the portal's key off when more than ten restores start in an hour |
| `loonext-ops` | the portal's user. Its key can start `loonext-restore` |

**Set it up, or bring it up to date** after a change of any of the three: sign in to AWS, then
`bash scripts/amazon/restore.sh`. It makes no key. The portal's key is made by hand, once, and
goes straight into the portal's secrets.

**When it stops**, an email comes from Amazon. `problem` of the run says why, and the state
machine's last execution says where. Nothing was written unless the run's state is `applied`.
Start the state machine again with the same run.
- `There is no backup from before that minute`: it is longer ago than the weekly copies go.
- `… doesn't run on the copy`: a migration depends on something that only the live database has.
  Mend it in `inOnePiece` or by hand, never by changing the live database.
- `restore: one is being worked on`: wait for that one.

**Before the first one**, count the rows whose file isn't where `restore.files_of` and
`restore.take` expect it, because one such row stops its company's restore.

**Practise** every three months on a made-up company, from a start to taking it back, with
`scripts/ops/practise-restore.mjs`. It makes the company, breaks it, goes through the portal's own
functions, and refuses every company that isn't one of its own. `look` shows the numbers and what
each table holds, so compare it before `break`, after writing and after taking it back:

1. `make`, and put the small file it names in the bucket. Wait ten minutes, then `look`.
2. `break`, which also locks it. Send the file's place to the queue `loonext-removed-files`.
3. Start the state machine with the run that `break` names, then `look`.
4. `old-values`, start it again and `look`: the changed customer counts as `changed` now.
5. `approve`, start it again and `look`. Everything is there, except that it is locked, its owner
   is signed out and no conversation waits for a reply. The file is back within an hour.
6. `take-back`, start it again and `look`: as after `break`. Then `tidy`.

## What the numbers say

`gone` and `removed` come back. `changed` gets old values. `unsure` was changed and nobody can
tell by whom: set `unsure_too` on the run and compare again to use the old values. `kept` was
removed by somebody else, `erased` is a customer who asked for it. `added` is a member who is
switched off, `dropped` and `switched_off` is what was prepared. `twin`, `filled` and `left_out`
met something that is here already.

## What a person checks afterwards

- **`opt_outs.blocked_again`**: customers who wrote START since the copy. They are on the
  do-not-text list again. Tell the owner, who can ask them to write START once more.
- **The plan.** Stripe decides it, so a closed workspace has none. The owner picks one.
- **The phone numbers.** One that was given up is listed as given up. It can't be had back here.
- **Carrier registration.** After everything was deleted it has to be made again.
- **A credit or a referral month that was still open** is marked as done, so that it isn't paid
  twice. Look it up in Stripe, and pay it there if it is missing.
- **Reminders and texts for later** come back switched off. The owner turns them on.
