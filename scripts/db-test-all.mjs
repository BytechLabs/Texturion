#!/usr/bin/env node
/**
 * Run every SQL assertion suite, in order.
 *
 * WHY THIS EXISTS. `db:test:all` was 62 suites concatenated with `&&` into one
 * npm script — 8,228 characters, against a Windows command-line limit of about
 * 8,191. Adding the 62nd pushed it over, and the whole chain stopped running
 * locally with "The command line is too long."
 *
 * It kept working in CI, which runs on Linux with a far larger limit, so the
 * failure mode was the worst kind: the gate still passed on the machine nobody
 * watches and became unrunnable on the machine where somebody is actually
 * changing the schema. A list in a file has no such ceiling.
 *
 * ORDER IS PRESERVED AND MATTERS. `schema` first because a broken schema makes
 * every later failure noise, and the rest follow the order they were added, which
 * is roughly the order the features shipped.
 *
 * FAILS ON THE FIRST BROKEN SUITE, like the `&&` chain did. A schema problem
 * usually breaks many suites at once, and 40 screens of consequential failures
 * bury the one that matters.
 *
 * Usage:
 *   node scripts/db-test-all.mjs
 *   node scripts/db-test-all.mjs --from bulk_conversations   # skip ahead
 *   node scripts/db-test-all.mjs --only ai_outcomes,marketing_contacts
 *   node scripts/db-test-all.mjs --container loonext_plain_pg   # plain Postgres
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = "supabase/tests";

/**
 * The ordered suite list. `schema` leads; everything else is in the order it was
 * added. A new suite goes at the END — inserting into the middle implies an
 * ordering dependency that does not exist, since every suite sets up its own
 * fixtures and rolls back.
 */
const SUITES = [
  "schema",
  "sign_in_checks",
  "api_functions",
  "messaging",
  "provisioning",
  "notifications",
  "service_role_grants",
  "done_and_timezone",
  "porting",
  "text_enablement_claims",
  "appv2",
  "for_you_notifications",
  "send_features",
  "calendar_shares_and_follows_people",
  "voice_wave",
  "global_search",
  "years_of_work_stay_quick",
  "storage_accounting",
  "deleted_files",
  "message_pinning",
  "conversation_pinning",
  "pricing_phase0",
  "pricing_metering",
  "pricing_modules",
  "contact_and_author_access",
  "registration_caps",
  "route_limits",
  "calls_feature",
  "spam_freeze_and_grace_ledger",
  "offboard_member",
  "audit_log",
  "workspace_closure",
  "purge_workspace",
  "delete_account",
  "spam_review",
  "emergency_keyword",
  "lead_response_clock",
  "email_deliverability",
  "billing_disputes",
  "high_priority_push",
  "number_access_surfaces",
  "tenant_scope",
  "consent_ledger",
  "active_sessions",
  "ownership_transfer",
  "mfa",
  "workspace_mfa_notices",
  "team_invite_capacity",
  "pending_plan_downgrade",
  "app_version",
  "feature_flags",
  "number_reputation",
  "public_links",
  "identity_retention",
  "personal_data_inventory",
  "legal_hold",
  "retention_setting",
  "daily_outbound",
  "template_accountability",
  "retry_interrupted",
  "search_voicemail",
  "member_firsts",
  "bulk_conversations",
  "geocode_fair_share",
  "ai_outcomes",
  "marketing_contacts",
  "number_reissue",
  "response_time",
  "member_number_level",
  "number_scoped_topics",
  "owner_emergency_config",
  "voicemail_intake",
  "retention_cohorts",
  "contact_timeline",
  "attachment_quarantine",
  "conversation_snooze",
  "saved_views",
  "pipeline_stages",
  "pricing_snapshot",
  "tag_governance",
  "template_uses",
  "contact_merge",
  "usage_events_channel",
  "signup_attribution",
  "billing_currency",
  "prepayment_conversion",
  "retention_enforce",
  "storage_fleet",
  "aup_signals",
  "list_conversations_awaiting",
  "list_conversations_assignee_and_line",
  "scheduled_messages",
  "appointment_reminders",
  "job_ratings",
  "on_call",
  "notification_delivery",
  "contact_fields",
  "contact_custom_fields",
  "contact_phones",
  "contact_custom_values",
  "scoped_exports",
  "export_claim_leases",
  "call_effect_counts",
  "workspace_export_media",
  "workspace_export_zips",
  "customer_erasure_exports",
  "business_webhook_events",
  "creation_webhook_events",
  "merge_import_contact_details",
  "usage_window",
  "aup_enforcement",
  "abuse_intake",
  "per_number_identity",
  "per_number_mctb",
  "voicemail_greetings",
  "after_hours_call_routing",
  "ring_strategy",
  "lead_sources",
  "member_orientation",
  "attachment_previews",
  "locale",
  "cancellation_reason_upsert",
  "winback_dismissal",
  "paid_pause",
  "number_allowance",
  "dead_provisioning",
  "thread_summary",
  "dashboard_panels",
  "ownership_codes",
  "proof_before_deleting",
  "work_phase",
  "referral_months",
  "referral_payout",
  "referral_ask",
  "task_map_projection",
  // Realtime topic authorization, which never consulted session revocation: a
  // remotely signed-out device kept joining live topics for the rest of its
  // token's life while /v1 401'd and the owner was told the device was off.
  "presence_topic",
  // Erasure coverage, derived from the catalog rather than listed: 21 tables
  // survived a workspace purge because `v_tables` is hand-written and the
  // companies row is anonymised, so the cascades never fire.
  "purge_coverage",
  // #224: text-to-pay. Asserts the account predicate that stops one
  // connected account marking another workspace's bill paid.
  "payment_requests",
  // #232/D124: the widget verification lifecycle — the budgets that stop a
  // public endpoint spending money on texts to strangers.
  "widget_verification",
  // #245/D137: encrypted calendar connection, three-way snapshots, durable
  // pull/write leases, echo suppression and ICS handoff.
  "calendar_sync",
  // D142: the rig's database texts and dials only its own numbers, and
  // production's is unchanged.
  "rig_destination_gate",
  // D142: agent_diag reads the non-personal views and nothing else.
  "agent_diag",
  // The server's own sign-in is service_role and nothing more.
  "api_server",
  "our_own_sign_in",
  "stored_files_total",
  "live_updates_leave_with_the_server",
  // The hourly totals PostHog gets, and no sign-in for it.
  "ops_snapshot",
  // #694: per-member mute and follow on one conversation.
  "conversation_member_prefs",
  // #356 / D64: a task promotes a message or an answered call.
  "call_anchored_tasks",
  // #695: tags on a contact.
  "contact_tags",
  // #689 / D64 amended: a task with no source, and who can see it.
  "standalone_tasks",
  // #689 E: a task's own history and its comments.
  "task_history_and_comments",
  // #691: deleting messages, conversations, calls and voicemails; the 30-day
  // Trash; the purge that leaves usage and opt-out evidence alone.
  "deletion_and_trash",
  "contact_trash",
  // Gapless per-topic broadcast sequence, so a client can see a lost delivery.
  "realtime_sequence",
  // #689 D: who follows a task, the 60-second push collapse, and the overdue re-arm.
  "task_notifications",
  // #698: the stored per-conversation unread state equals the computed answer.
  "for_you_tasks",
  "for_you_unread",
  // Who For you lists: customers who need an answer, and nobody else.
  "for_you_needs_answer",
  "for_you_covers_who_is_off",
  // Create pressed twice makes one task.
  "task_made_once",
  // #693: task priority, labels and repeating jobs.
  "task_priority_labels_repeats",
  // #689 C: more than one person on a task.
  "task_assignees",
  "task_dispatch",
  // #690: task numbers, references and relations.
  "task_references",
  // #714: one activity model for every record.
  "record_activity",
  // #725: every automated text names its automation.
  "automated_texts",
  // #722: an ended call closes its ring legs and has an end time.
  "call_lifecycle_cleanup",
  // #722: a text only moves forward along the message machine.
  "message_lifecycle",
  // #722: an invite and a workspace move only along their machines.
  "derived_lifecycles",
  // #722 phase 4: every state transition is captured in the database.
  "state_transition_capture",
  // D9 amended: bookkeeping writes and re-reads that change nothing broadcast nothing.
  "broadcast_skips_bookkeeping",
  "transfer_target_push_channels",
  "thread_tapbacks",
  "calendar_feed_access",
  "reply_suggestion_window",
  "auth_locale",
  "report_visibility",
  "outbound_webhook_outages",
  "planner_assigns_people",
  "task_search",
  "booked_visits",
  "visits_with_nobody",
  "visit_texts",
  "visit_notices",
  "calendar_visits",
  "function_search_path",
  "sign_up_names",
  "webhook_secrets",
  "storage_bucket_limits",
  "quote_versions",
  "time_off",
  "note_edit",
  // A repeating task books itself.
  "repeating_visits",
  "task_checklist",
  "persons_numbers",
  // D275: what another app may do in a workspace.
  "connected_apps",
  "connected_app_grants",
  "connected_own_apps",
  "connected_app_counts",
  "connected_app_switches",
  "connected_app_did_it",
  "connected_app_changes",
  "a_change_names_who_made_it",
  "lou_reader",
  "lou_search",
  "lou_spend",
  "lou_asking",
  "lou_proposals",
  "email_sends",
  "alert_email_days",
  "waiting_emails",
  "links_stay_in_their_workspace",
  "quote_reminders",
  "deleted_tasks_come_back",
  "a_batch_keeps_to_its_size",
  "nobody_is_texted_without_a_yes",
  "this_was_not_me",
  "one_company_restore",
  "support_portal",
  "support_portal_wrong_hands",
  "quote_options",
  "the_only_person_has_every_task",
  "a_text_to_several_says_so",
  "a_yes_is_about_what_they_were_told",
  "visit_offers",
  "front_desk",
  "finished_work_asks_for_its_money",
  "conversation_previews",
];

const args = process.argv.slice(2);
function flag(name) {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.split("=")[1];
  const index = args.indexOf(`--${name}`);
  return index === -1 ? undefined : args[index + 1];
}

/**
 * Every suite on disk must be in the list, or a suite somebody wrote never runs.
 * That is the same class of failure as the chain being too long: a check that
 * exists and is not reached.
 */
function assertNoneMissed() {
  const onDisk = readdirSync(DIR)
    .filter((f) => f.endsWith(".test.sql"))
    .map((f) => f.replace(/\.test\.sql$/, ""));
  const missing = onDisk.filter((s) => !SUITES.includes(s));
  const ghosts = SUITES.filter((s) => !onDisk.includes(s));
  if (missing.length > 0 || ghosts.length > 0) {
    if (missing.length > 0) {
      console.error(
        `\nThese suites exist in ${DIR} and are NOT in the list, so they never ` +
          `run:\n  ${missing.join("\n  ")}\n\nAdd them to the END of SUITES.`,
      );
    }
    if (ghosts.length > 0) {
      console.error(`\nThese are in the list and not on disk:\n  ${ghosts.join("\n  ")}\n`);
    }
    process.exit(2);
  }
}

assertNoneMissed();

const CONTAINER = flag("container") ?? "supabase_db_Loonext";
const only = flag("only")
  ?.split(",")
  .map((s) => s.trim());
const from = flag("from");
let selected = only ?? SUITES;
if (from) {
  const index = selected.indexOf(from);
  if (index === -1) {
    console.error(`--from ${from} is not a known suite.`);
    process.exit(2);
  }
  selected = selected.slice(index);
}

// Amazon lets a database's owner switch triggers off for a moment, and a restore needs it (D334).
// Supabase's local database keeps that to supabase_admin.
const ask = (user, text) =>
  execFileSync("docker", ["exec", CONTAINER, "psql", "-U", user, "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-Atc", text], { encoding: "utf8" }).trim();
if (ask("postgres", "select has_parameter_privilege('postgres', 'session_replication_role', 'set')") === "f") {
  ask("supabase_admin", "grant set on parameter session_replication_role to postgres");
}

console.log(`Running ${selected.length} SQL suite(s) against ${CONTAINER}\n`);

let ran = 0;
for (const suite of selected) {
  const path = join(DIR, `${suite}.test.sql`);
  if (!existsSync(path)) {
    console.error(`missing: ${path}`);
    process.exit(2);
  }
  try {
    // Same invocation the old chain used: psql reading the file on stdin, with
    // ON_ERROR_STOP so the first failing assertion aborts that suite.
    execFileSync(
      "docker",
      [
        "exec",
        "-i",
        CONTAINER,
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-f",
        "-",
      ],
      { input: readFileSync(path), stdio: ["pipe", "pipe", "inherit"], encoding: "utf8" },
    );
    ran += 1;
    process.stdout.write(`  ok  ${suite}\n`);
  } catch (error) {
    // psql already printed the failing assertion to stderr. Name the suite so it
    // is obvious which file to open, then stop — a schema break cascades, and
    // burying the first failure under forty more is how it gets missed.
    console.error(`\n  FAILED  ${suite}  (${path})`);
    console.error(
      String(error.stdout ?? "")
        .split("\n")
        .slice(-12)
        .join("\n"),
    );
    process.exit(1);
  }
}

console.log(`\nAll ${ran} SQL suite(s) passed.`);
