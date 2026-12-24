# 06 — Cron Triggers

**Status: CURRENT DIRECTION (#323).** A per-vendor deep-dive. `apps/api/wrangler.jsonc` and `apps/api/src/index.ts` are the authority on which crons exist; this explains them.

The API Worker's Cron Triggers are declared in `apps/api/wrangler.jsonc:11-21`
(9 expressions) and mapped to jobs in `apps/api/src/index.ts:156-200`. Deploying
the api Worker (`wrangler deploy`) registers them — **no separate operator
action, no dashboard schedule entry.** They run only after the Worker's env
validates; a misconfigured Worker fails loudly on its first trigger
(`apps/api/src/index.ts:212-213`).

The two lists must stay in lockstep — an unmapped cron throws
(`apps/api/src/index.ts:215-219`), and `src/mount.test.ts` asserts the map matches
`wrangler.jsonc`.

| Cron (UTC) | Frequency | Job(s) | Source |
|---|---|---|---|
| `*/5 * * * *` | every 5 min | webhook sweeper — replay unprocessed `webhook_events` (both providers) + `failStuckOutboundSends` | `index.ts:161` |
| `*/15 * * * *` | every 15 min | `reconcileNumbers` (resume provisioning, adopt crash-after-buy orphans) + `retryCampaignAssignments` (re-run failed §4.4 R3) + `sweepDeletedAttachments` (reclaim soft-deleted attachment objects) + `reconcileTextEnablement` (poll in-flight keep-your-number hosted-SMS orders) + `reconcileVoiceEnablement` (bind voice on numbers whose company has missed-call text-back on) | `index.ts:167-178` |
| `0 * * * *` | hourly | `reportUnreportedUsage` then `runUsageAlertsJob` (usage re-report + 80%/100% alerts) | `index.ts:181` |
| `30 * * * *` | hourly | `nudgeSoleProprietorOtp` (one nudge at +12h per brand submission) | `index.ts:183` |
| `20 * * * *` | hourly | `geocodeContactsJob` (contact address lookup paused) | `geocode/jobs.ts` |
| `40 * * * *` | hourly | `geocodeTasksJob` (task address lookup paused) | `geocode/jobs.ts` |
| `0 13 * * *` | daily 13:00 | `pollRegistrations` (10DLC brand/campaign poll — D2 fallback to webhooks; also migrates already-approved campaigns' declared content, once per campaign) | `index.ts:189`, `telnyx/registration.ts` `pollRegistrations` |
| `10 13 * * *` | daily 13:10 | `pollPortRequests` (port reconcile & resume — PORTING.md §5.2 fallback to webhooks) | `index.ts:193` |
| `0 14 * * *` | daily 14:00 | `runGraceJob` (day 1/15/27 warnings; day-30 release + campaign deactivation) | `index.ts:196` |
| `0 15 * * *` | daily 15:00 | `runSubscriptionReconcileJob` (re-mirror non-active companies from Stripe; stale-invite report), `runReferralMonthsJob` (referral months that are due) | `index.ts` |

Jobs sharing a trigger run sequentially but fail independently; each failure is
reported to PostHog as an exception naming its job, and the run still rejects
(`runScheduledJobs` in `apps/api/src/index.ts`). Cloudflare records every
scheduled invocation in Workers Logs, and its "loonext-api cron triggers
stopped" monitor emails when none ran in 15 minutes (D147, docs/MONITORING.md).
Times are UTC (Cloudflare cron is UTC). These schedules are the exact SPEC §11
set (`apps/api/wrangler.jsonc:8-10`, `SPEC.md:1081`).
