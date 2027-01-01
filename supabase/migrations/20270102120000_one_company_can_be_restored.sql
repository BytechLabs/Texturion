-- D334: one company's records can be brought back from a copy of the database.
--
-- A copy from an earlier minute is opened beside this database. The rows of one
-- company are read from it into the closed schema `restore`, compared with the
-- rows here, and written back in one transaction. No other company is read or
-- changed, and the restore can be undone for seven days.
--
-- Fixed here, each held by a test in one_company_restore.test.sql:
--   * a STOP is never undone. The do-not-text list only grows
--   * nothing is sent by itself: what was waiting to go out comes back switched off
--   * nothing is billed twice: what was waiting to be reported to Stripe is not
--     reported again
--   * somebody erased at a customer's request stays erased
--   * what a taken-over sign-in prepared is switched off, and so is whoever it let in
--
-- Every table of the product is in restore.tables, and every rule that two rows
-- can't have the same value is in restore.uniques. A new one without an answer
-- fails that test, so nothing is left out by accident.

create schema restore;
revoke all on schema restore from public;

-- ---------------------------------------------------------------------------
-- 1. What comes back
-- ---------------------------------------------------------------------------
create table restore.tables (
  name text primary key,
  how text not null check (how in (
    'back',   -- what is gone comes back, and what was changed gets its old value
    'log',    -- rows nobody edits. One that lost its words gets them back
    'add',    -- what is gone comes back, and what is here stays as it is
    'stop',   -- the do-not-text list
    'stays'   -- nothing is brought back
  )),
  why text not null
);
comment on table restore.tables is
  'D334: for each table of the product, whether a restore brings its rows back. A new table needs a line.';

insert into restore.tables (name, how, why) values
  ('companies', 'back', 'The workspace itself: its name, its settings, and that it is open'),
  ('company_members', 'back', 'The team and their roles'),
  ('workspace_leaders', 'back', 'Who hears about big changes'),
  ('company_ai_settings', 'back', 'Settings'),
  ('company_modules', 'back', 'Settings'),
  ('contact_field_defs', 'back', 'Settings'),
  ('lead_sources', 'back', 'Settings'),
  ('tags', 'back', 'Labels'),
  ('templates', 'back', 'Saved replies'),
  ('saved_views', 'back', 'Saved filters'),
  ('appointment_reminder_rules', 'back', 'Settings, switched off'),
  ('voicemail_greetings', 'back', 'Recordings'),
  ('stripe_connect_accounts', 'back', 'Where customers'' payments go'),
  ('notification_prefs', 'back', 'Each member''s settings'),
  ('member_time_off', 'back', 'The crew''s calendar'),
  ('on_call_shifts', 'back', 'The crew''s calendar'),
  ('phone_numbers', 'back', 'The numbers and their settings. One that was given up stays given up'),
  ('number_access', 'back', 'Who may use which number'),
  ('blocked_senders', 'back', 'Blocked numbers'),
  ('contacts', 'back', 'Customers'),
  ('contact_phones', 'back', 'Customers'),
  ('contact_addresses', 'back', 'Customers'),
  ('contact_tags', 'back', 'Customers'),
  ('conversations', 'back', 'Conversations'),
  ('conversation_tags', 'back', 'Conversations'),
  ('conversation_member_prefs', 'back', 'Conversations'),
  ('messages', 'back', 'Texts and notes'),
  ('message_attachments', 'back', 'Photos and files in texts'),
  ('message_mentions', 'back', 'Who a note names'),
  ('attachments', 'back', 'Files on notes and tasks'),
  ('calls', 'back', 'Calls and voicemails'),
  ('call_member_legs', 'back', 'Who answered'),
  ('tasks', 'back', 'Tasks'),
  ('task_series', 'back', 'Repeating tasks'),
  ('task_assignees', 'back', 'Tasks'),
  ('task_comments', 'back', 'Tasks'),
  ('task_links', 'back', 'Tasks'),
  ('task_schedule_blocks', 'back', 'Tasks'),
  ('task_subscribers', 'back', 'Tasks'),
  ('task_tags', 'back', 'Tasks'),
  ('record_references', 'back', 'Links between records'),
  ('quotes', 'back', 'Quotes'),
  ('payment_requests', 'back', 'Payment requests'),
  ('job_ratings', 'back', 'What customers answered'),
  ('scheduled_messages', 'back', 'Texts for later, switched off'),

  ('record_activity', 'log', 'History'),
  ('task_events', 'log', 'History'),
  ('conversation_events', 'log', 'History'),
  ('audit_log', 'log', 'The activity log'),
  ('contact_consent_events', 'log', 'Proof of consent'),

  ('task_counters', 'add', 'The last task number. Set to the highest one afterwards'),
  ('conversation_reads', 'add', 'What each member has read'),
  ('conversation_unread_basis', 'add', 'What each member has read'),
  ('notification_reads', 'add', 'What each member has read'),
  ('notification_read_items', 'add', 'What each member has read'),
  ('conversation_summaries', 'add', 'Made from the texts'),
  ('template_uses', 'add', 'How often a saved reply is used'),
  ('number_health', 'add', 'Kept by the server'),
  ('number_port_outs', 'add', 'Kept by the phone company'),
  ('port_requests', 'add', 'Kept by the phone company'),
  ('text_enablement_orders', 'add', 'Kept by the phone company'),
  ('messaging_registrations', 'add', 'Kept by the phone company'),
  ('call_records', 'add', 'Minutes used. Not billed again'),
  ('usage_events', 'add', 'Texts used. Not billed again'),
  ('provider_costs', 'add', 'What the phone company charged us'),
  ('prepayments', 'add', 'What the customer paid ahead'),
  ('referrals', 'add', 'What the customer is owed for a referral'),
  ('billing_disputes', 'add', 'Kept by Stripe'),
  ('cancellation_reasons', 'add', 'What they said when leaving'),
  ('company_ai_usage', 'add', 'What was used'),
  ('app_counts', 'add', 'What was used'),
  ('high_priority_push_budget', 'add', 'What was used'),
  ('high_priority_push_days', 'add', 'What was used'),
  ('inbound_notification_days', 'add', 'What was used'),
  ('egress_events', 'add', 'What was used'),
  ('feature_flag_overrides', 'add', 'Set by us'),
  -- Each remembers that an email went out. Without them it would go out again.
  ('email_ledger', 'add', 'Keeps an email from going out twice'),
  ('usage_alerts', 'add', 'Keeps an email from going out twice'),
  ('grace_notices', 'add', 'Keeps an email from going out twice'),
  ('retention_notices', 'add', 'Keeps an email from going out twice'),

  ('opt_outs', 'stop', 'Who must not be texted'),

  -- Ways in. People sign in and connect again.
  ('api_keys', 'stays', 'A way in'),
  ('company_apps', 'stays', 'A way in'),
  ('app_connections', 'stays', 'A way in'),
  ('app_connection_numbers', 'stays', 'A way in'),
  ('app_allow_requests', 'stays', 'A way in'),
  ('app_tokens', 'stays', 'A way in'),
  ('app_limit_rows', 'stays', 'Belongs to a connected app'),
  ('calendar_connections', 'stays', 'A way in'),
  ('calendar_feed_tokens', 'stays', 'A way in'),
  ('calendar_grant_revocations', 'stays', 'Belongs to a connected calendar'),
  ('calendar_attention_notices', 'stays', 'Belongs to a connected calendar'),
  ('calendar_outbox', 'stays', 'Belongs to a connected calendar'),
  ('calendar_reminder_replans', 'stays', 'Belongs to a connected calendar'),
  ('calendar_visit_events', 'stays', 'Belongs to a connected calendar'),
  ('calendar_visit_syncs', 'stays', 'Belongs to a connected calendar'),
  ('task_calendar_links', 'stays', 'Belongs to a connected calendar'),
  ('webhook_subscriptions', 'stays', 'Belongs to a connected calendar'),
  ('oauth_states', 'stays', 'A way in'),
  ('invites', 'stays', 'A way in'),
  ('public_links', 'stays', 'A way in'),
  ('public_link_access', 'stays', 'Belongs to a link'),
  ('member_telephony_credentials', 'stays', 'A way in'),
  ('webhook_endpoints', 'stays', 'Where records are sent'),
  ('webhook_deliveries', 'stays', 'Waiting to be sent'),
  ('webhook_disable_emails', 'stays', 'Waiting to be sent'),
  ('ownership_transfers', 'stays', 'An offer that was open'),
  ('ownership_confirmations', 'stays', 'A code'),
  ('widget_verifications', 'stays', 'A code'),
  ('not_me_links', 'stays', 'A way in'),

  -- Of the moment.
  ('alert_escalations', 'stays', 'Waiting to be sent'),
  ('bulk_contact_notices', 'stays', 'Waiting to be sent'),
  ('pending_notifications', 'stays', 'Waiting to be sent'),
  ('conversation_snoozes', 'stays', 'Waiting to be sent'),
  ('task_notify_windows', 'stays', 'Of the moment'),
  ('state_transition_outbox', 'stays', 'Waiting to be sent'),
  ('realtime_topic_seq', 'stays', 'Of the moment'),
  ('outbound_call_authorizations', 'stays', 'Of the moment'),
  ('outbound_dial_leases', 'stays', 'Of the moment'),
  ('delete_counts', 'stays', 'Of the moment'),
  ('data_exports', 'stays', 'The owner can make a new one'),

  -- Not a company's.
  ('alert_email_days', 'stays', 'Not a company''s'),
  ('app_release_policy', 'stays', 'Not a company''s'),
  ('app_switches', 'stays', 'Not a company''s'),
  ('contact_messages', 'stays', 'Not a company''s'),
  ('account_deletions', 'stays', 'A person''s'),
  ('device_push_tokens', 'stays', 'A person''s'),
  ('email_events', 'stays', 'Not a company''s'),
  ('email_sends', 'stays', 'Not a company''s'),
  ('email_suppressions', 'stays', 'Not a company''s'),
  ('feature_flags', 'stays', 'Not a company''s'),
  ('former_sign_in_emails', 'stays', 'A person''s'),
  ('live_updates_taken', 'stays', 'Not a company''s'),
  ('marketing_claim_days', 'stays', 'Not a company''s'),
  ('marketing_contacts', 'stays', 'Not a company''s'),
  ('mfa_recovery_attempts', 'stays', 'A person''s'),
  ('mfa_recovery_codes', 'stays', 'A person''s'),
  ('profiles', 'stays', 'A person''s'),
  ('push_subscriptions', 'stays', 'A person''s'),
  ('second_factor_notices', 'stays', 'A person''s'),
  ('sign_in_proofs', 'stays', 'A person''s'),
  ('stored_files_month', 'stays', 'Not a company''s'),
  ('stored_files_total', 'stays', 'Not a company''s'),
  ('user_sessions', 'stays', 'A person''s'),
  ('waiting_emails', 'stays', 'Waiting to be sent'),
  ('webhook_events', 'stays', 'Not a company''s');

-- Columns with a rule of their own. Every other column of a table that comes
-- back is compared, and shown in the preview when nobody can tell who changed it.
create table restore.columns (
  table_name text not null references restore.tables (name) on delete cascade,
  name text not null,
  rule text not null check (rule in (
    'here',   -- kept by the server, Stripe or the phone company: the value here stays
    'before'  -- when nobody can tell who changed it, the value from before comes back
  )),
  primary key (table_name, name)
);

insert into restore.columns (table_name, name, rule)
select t, c, 'here' from (values
  ('companies', array[
    'stripe_customer_id', 'stripe_subscription_id', 'subscription_status', 'plan',
    'current_period_start', 'current_period_end', 'telnyx_messaging_profile_id',
    'registration_fee_paid_at', 'registration_fee_charge_started_at', 'canceled_at',
    'cancel_at_period_end', 'number_provision_count', 'paid_extra_numbers',
    'paid_capacity_epoch', 'cnam_submitted_at', 'purge_receipt_email',
    'purge_receipt_email_id', 'disputed_at', 'is_internal', 'legal_hold_at',
    'legal_hold_reason', 'legal_hold_by', 'first_inbound_reply_at',
    'second_member_sent_at', 'subscription_started_at', 'subscription_start_approximate',
    'referral_code', 'billing_currency', 'pending_plan', 'pending_plan_effective_at',
    'pending_plan_schedule_id', 'pending_plan_seat_limit', 'pending_plan_number_limit',
    'backup_owner_prompted_at', 'aup_accepted_at', 'aup_enforcement',
    'aup_enforcement_at', 'aup_enforcement_note', 'widget_key',
    'calendar_cleanup_unconfirmed_at', 'calendar_cleanup_unconfirmed_count',
    'checkout_reminder_sent_at', 'invite_attempts_at', 'purge_failures', 'purge_retry_at',
    'paused_at', 'paused_price_cents', 'plan_returns_on_reopen', 'response_baseline',
    'money_back_asked_at', 'winback_dismissed_at', 'referral_prompt_dismissed_at',
    'dispatch_revision', 'emergency_reply_went_off', 'changes_stopped_until']),
  ('company_members', array['oriented_at', 'mfa_policy_notice_for', 'mfa_policy_reminder_for',
    'signed_out_before', 'rejoined_at']),
  ('notification_prefs', array['summary_sent_on']),
  ('phone_numbers', array[
    'status', 'released_at', 'suspended_at', 'ported_out_at', 'telnyx_phone_number_id',
    'telnyx_order_id', 'telnyx_order_idempotency_key', 'provision_attempts',
    'last_provision_error', 'provision_failure_reason', 'provisioning_lease_until',
    'provisioning_key', 'porting_status', 'voice_connection_id', 'voice_enabled']),
  ('contacts', array['first_identification_sent_at', 'last_activity_at', 'updated_by_named_at',
    'updated_by_user_id', 'updated_by_app_connection_id']),
  ('conversations', array[
    'last_message_at', 'last_notified_at', 'last_auto_reply_at', 'emergency_at',
    'last_emergency_ack_at', 'opt_out_hint_at', 'awaiting_reply_since', 'chase_level',
    'offramp_sent_at', 'spam_suspected_at', 'spam_signals', 'last_outbound_failed_at',
    'deleted_prior_status']),
  ('messages', array[
    'telnyx_message_id', 'status', 'segments', 'encoding', 'error_code', 'provider_cost',
    'error_reason', 'auto_retry_count', 'receipt_checked_at', 'receipt_finalized_at',
    'crew_notify_state', 'crew_notify_verdict', 'french_opt_out_confirmation_id']),
  ('calls', array[
    'state', 'outcome', 'ended_at', 'ended_reason', 'answered_at', 'forward_seconds',
    'customer_call_control_id', 'voicemail_pending_since', 'voicemail_pending_started_at',
    'voicemail_pending_ended_at', 'voicemail_pending_attempted_at',
    'voicemail_transcript_attempted_at', 'voicemail_heard_at']),
  ('call_member_legs', array['state']),
  ('tasks', array['due_notified_at', 'overdue_notified_at', 'geocoded_at', 'geocode_status',
    'lat', 'lng', 'source_line_id', 'dispatch_estimate', 'moved_confirmation']),
  ('task_series', array['tail_no', 'tail_on', 'prev_on', 'anchor_on']),
  ('task_schedule_blocks', array['start_notified_at', 'end_notified_at', 'address_key']),
  ('scheduled_messages', array[
    'status', 'held_reason', 'held_reason_key', 'held_at', 'claimed_at', 'canceled_at',
    'canceled_by', 'trashed_with_conversation_at', 'sent_message_id', 'next_attempt_at', 'inbound_watermark']),
  ('quotes', array['status', 'viewed_at', 'decided_at', 'sending_at', 'sent_at', 'message_id',
    'decided_by_user_id', 'decision_version', 'reminded_at', 'next_reminder_at', 'reminding_at',
    'reminder_message_id']),
  ('payment_requests', array[
    'status', 'paid_at', 'paid_by', 'amount_received_cents', 'refunded_at',
    'amount_refunded_cents', 'disputed_at', 'stripe_checkout_session_id',
    'stripe_payment_intent_id', 'stripe_charge_id', 'public_link_id', 'message_id',
    'reminded_at', 'reminder_message_id']),
  ('job_ratings', array['escalated_at']),
  ('stripe_connect_accounts', array['charges_enabled', 'payouts_enabled', 'details_submitted',
    'disabled_reason', 'requirements_due', 'requirements_deadline'])
) as v(t, cs), unnest(cs) c;

-- Who owns the workspace, how they sign in, and where customers' money goes.
insert into restore.columns (table_name, name, rule) values
  ('companies', 'owner_user_id', 'before'),
  ('companies', 'backup_owner_user_id', 'before'),
  ('companies', 'mfa_required_at', 'before'),
  ('companies', 'mfa_grace_until', 'before'),
  ('workspace_leaders', 'since', 'before'),
  ('workspace_leaders', 'stopped_at', 'before'),
  ('stripe_connect_accounts', 'stripe_account_id', 'before');

-- What to do when a row that comes back has the same value as one that is here
-- and the two may not both have it.
create table restore.uniques (
  name text primary key,
  answer text not null check (answer in (
    'same',       -- it is the same thing: the one here is used, and everything points to it
    'number',     -- it gets the next free number
    'rename',     -- it gets a number behind its name
    'close',      -- an open conversation comes back closed
    'set',        -- it comes back with another value in this column, or none
    'leave_out',  -- it doesn't come back
    'never'       -- can't happen: the value is the row itself
  )),
  column_name text,
  value jsonb not null default 'null'
);

insert into restore.uniques (name, answer, column_name) values
  ('appointment_reminder_rules_offset_uq', 'leave_out', null),
  ('blocked_senders_company_id_phone_e164_key', 'leave_out', null),
  ('call_records_call_leg_id_key', 'leave_out', null),
  ('calls_call_session_id_key', 'same', null),
  ('cancellation_reasons_open_idx', 'leave_out', null),
  ('companies_referral_code_uq', 'set', 'referral_code'),
  ('companies_stripe_customer_id_key', 'set', 'stripe_customer_id'),
  ('companies_stripe_subscription_id_key', 'set', 'stripe_subscription_id'),
  ('companies_telnyx_messaging_profile_id_key', 'set', 'telnyx_messaging_profile_id'),
  ('companies_widget_key_uq', 'leave_out', null),
  ('company_members_company_id_user_id_key', 'same', null),
  ('company_members_one_owner_uq', 'leave_out', null),
  ('contact_addresses_one_primary_uq', 'set', 'is_primary'),
  ('contact_field_defs_company_id_key_key', 'same', null),
  ('contact_phones_number_uq', 'leave_out', null),
  ('contacts_company_id_phone_e164_key', 'same', null),
  ('conversation_events_media_refusal_item_idx', 'leave_out', null),
  ('conversations_open_uq', 'close', null),
  ('job_ratings_task_uq', 'leave_out', null),
  ('lead_sources_name_unique', 'same', null),
  ('message_attachments_message_id_source_url_key', 'leave_out', null),
  ('messages_french_opt_out_confirmation_id_idx', 'set', 'french_opt_out_confirmation_id'),
  ('messages_idem_uq', 'set', 'idempotency_key'),
  ('messages_telnyx_id_uq', 'set', 'telnyx_message_id'),
  ('messaging_registrations_company_id_kind_key', 'leave_out', null),
  ('number_access_phone_number_id_principal_kind_principal_key', 'leave_out', null),
  ('phone_numbers_e164_uq', 'never', null),
  ('phone_numbers_provkey_uq', 'same', null),
  ('port_requests_active_uq', 'leave_out', null),
  ('port_requests_telnyx_uq', 'set', 'telnyx_porting_order_id'),
  ('prepayments_session_uq', 'leave_out', null),
  ('record_activity_dedupe_uq', 'leave_out', null),
  ('record_references_uq', 'leave_out', null),
  ('referrals_referee_uq', 'leave_out', null),
  ('saved_views_name_uq', 'rename', 'name'),
  ('scheduled_messages_create_key_idx', 'set', 'create_key_hash'),
  ('scheduled_messages_one_booking_correction', 'never', null),
  ('scheduled_messages_task_offset_uq', 'never', null),
  ('stripe_connect_accounts_stripe_account_id_key', 'leave_out', null),
  ('tags_name_uq', 'same', null),
  ('tags_pipeline_stage_uq', 'set', 'pipeline_stage'),
  ('task_links_one_parent_uq', 'leave_out', null),
  ('task_links_uq', 'leave_out', null),
  ('tasks_company_id_id_uq', 'never', null),
  ('tasks_company_number_uq', 'number', 'number'),
  ('tasks_create_key_idx', 'set', 'create_key_hash'),
  ('tasks_dispatch_company_id_key', 'never', null),
  ('tasks_message_uq', 'set', 'independent_source'),
  ('tasks_series_occurrence_no_uq', 'set', 'occurrence_no'),
  ('tasks_series_occurrence_on_uq', 'set', 'occurrence_on'),
  ('tasks_source_call_uq', 'set', 'independent_source'),
  ('templates_name_uq', 'rename', 'name'),
  ('text_enablement_orders_number_uq', 'leave_out', null),
  ('text_enablement_orders_provkey_uq', 'leave_out', null),
  ('usage_events_message_uq', 'leave_out', null),
  ('voicemail_greetings_name_unique', 'rename', 'name');
update restore.uniques set value = 'false' where name = 'contact_addresses_one_primary_uq';
update restore.uniques set value = 'true' where column_name = 'independent_source';

-- ---------------------------------------------------------------------------
-- 2. One restore
-- ---------------------------------------------------------------------------
create table restore.runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  -- The minute the copy shows.
  back_to timestamptz not null,
  -- From the break-in until the account was locked, these sign-ins were not their owners'.
  broke_in_at timestamptz not null,
  locked_at timestamptz not null,
  taken_over uuid[] not null check (cardinality(taken_over) > 0),
  -- Chosen in the preview: also use the old value where nobody can tell who changed it.
  unsure_too boolean not null default false,
  -- Whom the taken-over sign-in erased, and the owner says it was them who did it: they stay erased.
  erasures_asked boolean not null default false,
  stay_erased uuid[] not null default '{}',
  state text not null default 'reading'
    check (state in ('reading', 'compared', 'applied', 'undone', 'dropped')),
  -- How many of what, never what a record says. This is all the preview shows.
  counts jsonb,
  -- The migrations the copy had when it was read, and this database when the rows were compared.
  copy_version text,
  version text,
  -- The job is at it since then, and what stopped it the last time.
  working_since timestamptz,
  working text,
  problem text,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  applied_at timestamptz,
  undo_asked_at timestamptz,
  undone_at timestamptz,
  check (back_to <= broke_in_at and broke_in_at <= locked_at)
);
create unique index restore_runs_one_at_a_time
  on restore.runs (company_id) where (state in ('reading', 'compared'));

create table restore.rows (
  run_id uuid not null references restore.runs (id) on delete cascade,
  table_name text not null references restore.tables (name) on delete cascade,
  key text collate "C" not null,
  was jsonb,          -- in the copy
  now jsonb,          -- here, before the restore. Empty when it is the same as in the copy
  put jsonb,          -- what the restore writes
  put_key text collate "C",  -- its key then: a label that was made again has another id
  what text,
  columns text[] not null default '{}',   -- get their old value
  unsure text[] not null default '{}',    -- changed, and nobody can tell by whom
  primary key (run_id, table_name, key)
);

-- Who did what to which record since the copy, from the history and the activity log.
create table restore.marks (
  run_id uuid not null references restore.runs (id) on delete cascade,
  table_name text not null,
  key text collate "C" not null,
  columns text[],     -- empty when the log doesn't say
  gone boolean not null,
  ours boolean not null,  -- by a taken-over sign-in, between the break-in and the lock
  at timestamptz not null
);
create index restore_marks_by_row on restore.marks (run_id, table_name, key);

-- A row that turned out to be one that is here already.
create table restore.twins (
  run_id uuid not null references restore.runs (id) on delete cascade,
  table_name text not null,
  was_key text collate "C" not null,
  now_key text collate "C" not null,
  primary key (run_id, table_name, was_key)
);

alter table restore.tables enable row level security;
alter table restore.columns enable row level security;
alter table restore.uniques enable row level security;
alter table restore.runs enable row level security;
alter table restore.rows enable row level security;
alter table restore.marks enable row level security;
alter table restore.twins enable row level security;

-- ---------------------------------------------------------------------------
-- 3. Reading
-- ---------------------------------------------------------------------------
-- The newest migration and how many there are. Two databases that say the same have the same tables.
create function restore.version() returns text
language plpgsql stable set search_path = '' as $$
declare
  answer text;
begin
  if to_regclass('migrations.applied') is null then return 'none'; end if;
  execute 'select count(*) || '' '' || coalesce(max(file), '''') from migrations.applied' into answer;
  return answer;
end $$;

-- The columns a row is written with. Postgres works out the others itself.
create function restore.columns_of(p_table text) returns text[]
language sql stable set search_path = '' as $$
  select array_agg(a.attname::text order by a.attnum)
    from pg_catalog.pg_attribute a
   where a.attrelid = format('public.%I', p_table)::regclass
     and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
$$;

-- What tells one row of a table `t` from the others, as one text.
create function restore.key_of(p_table text) returns text
language sql stable set search_path = '' as $$
  select 'concat_ws(''|'', ' || string_agg(format('t.%I', a.attname), ', ' order by k.place) || ')'
    from pg_catalog.pg_index i
    cross join lateral unnest(i.indkey::int2[]) with ordinality k(attnum, place)
    join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
   where i.indrelid = format('public.%I', p_table)::regclass and i.indisprimary;
$$;

-- One row of a table `t` as it is kept here: without what Postgres works out itself.
create function restore.record_of(p_table text) returns text
language sql stable set search_path = '' as $$
  select 'to_jsonb(t)' || coalesce((
    select format(' - %L::text[]', array_agg(a.attname::text))
      from pg_catalog.pg_attribute a
     where a.attrelid = format('public.%I', p_table)::regclass
       and a.attnum > 0 and not a.attisdropped and a.attgenerated <> ''
    having count(*) > 0), '');
$$;

-- What the job does next for a run, and notes that it is at it. One at a time: a second one
-- would read and write the same rows, and each opens a copy of the whole database.
create function restore.what_next(p_run uuid, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_run restore.runs;
  v_next text;
begin
  perform pg_advisory_xact_lock(hashtext('restore.what_next'));
  select * into v_run from restore.runs r where r.id = p_run for update;
  if not found then raise exception 'restore: % is not there', p_run; end if;
  -- The job has four hours at most, so an older one has died. The one at work may ask again,
  -- because its first answer can get lost on the way.
  if exists (select 1 from restore.runs r where r.working_since > now() - interval '4 hours'
                and (r.id <> p_run or r.working is distinct from p_by)) then
    raise exception 'restore: one is being worked on';
  end if;
  v_next := case
    when v_run.state = 'reading' then 'open'
    -- A release since then: the copy needs the same migrations, and the numbers a new look.
    when v_run.state = 'compared' and v_run.copy_version is distinct from restore.version() then 'open'
    when v_run.state = 'compared' and v_run.approved_at is not null then 'write'
    when v_run.state = 'compared' then 'compare'
    when v_run.state = 'applied' and v_run.undo_asked_at is not null then 'take_back' end;
  if v_next is null then raise exception 'restore: nothing to do for %', p_run; end if;
  update restore.runs r
     set working_since = now(), working = p_by, problem = null,
         state = case when v_next = 'open' then 'reading' else r.state end,
         approved_at = case when v_next = 'open' then null else r.approved_at end
   where r.id = p_run;
  return jsonb_build_object('do', v_next, 'back_to', to_char(v_run.back_to at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
end $$;

-- A copy is being opened. It shows `p_at`, which is earlier than asked when only a weekly one is left.
create function restore.opened(p_run uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update restore.runs r set back_to = p_at, copy_version = null
   where r.id = p_run and r.state = 'reading' and p_at <= r.back_to;
  if not found then raise exception 'restore: % can''t be read from a copy of %', p_run, p_at; end if;
  -- Nothing from another copy stays between its rows.
  delete from restore.rows x where x.run_id = p_run;
  delete from restore.marks m where m.run_id = p_run;
  delete from restore.twins w where w.run_id = p_run;
end $$;

-- The migrations a copy lacks, in order.
create function restore.migrations_missing(p_have text[]) returns table (file text, body text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if to_regclass('migrations.applied') is null then return; end if;
  return query execute 'select m.file, m.text from migrations.applied m where m.file <> all ($1) order by m.file' using p_have;
end $$;

-- The copy has the migrations this database has, so its rows can be read.
create function restore.caught_up(p_run uuid, p_version text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_version is distinct from restore.version() then
    raise exception 'restore: the copy of % has other migrations', p_run using errcode = 'serialization_failure';
  end if;
  update restore.runs r set copy_version = p_version where r.id = p_run and r.state = 'reading';
  if not found then raise exception 'restore: % is not being read', p_run; end if;
end $$;

-- The job has stopped, done or not. The problem is a sentence of the job's, never a record's words.
create function restore.ended(p_run uuid, p_problem text default null) returns void
language sql security definer set search_path = '' as $$
  update restore.runs r set working_since = null, working = null, problem = left(p_problem, 500) where r.id = p_run;
$$;

-- Whose a row of a table `t` is: this company's.
create function restore.whose(p_table text, p_company uuid) returns text
language sql immutable set search_path = '' as $$
  select format(case
    when p_table = 'companies' then 't.id = %L'
    when p_table in ('conversation_reads', 'conversation_tags')
      then 't.conversation_id in (select c.id from public.conversations c where c.company_id = %L)'
    else 't.company_id = %L' end, p_company);
$$;

-- The rows of one company, in order, from after `p_after`. It runs on the copy to read
-- it, and here to compare. Always in UTC, so the same moment is the same text.
create function restore.rows_of(p_company uuid, p_table text, p_after text default null, p_limit integer default null)
returns table (key text, record jsonb)
language plpgsql stable set search_path = '' set timezone = 'UTC' as $$
begin
  if not exists (select 1 from restore.tables t where t.name = p_table and t.how <> 'stays') then
    raise exception 'restore: % is not read', p_table;
  end if;
  return query execute format(
    'select k.key, %s from public.%I t cross join lateral (select (%s) collate "C" as key) k
      where %s and ($1 is null or k.key > $1 collate "C") order by k.key limit $2',
    restore.record_of(p_table), p_table, restore.key_of(p_table), restore.whose(p_table, p_company))
    using p_after, p_limit;
end $$;

-- Starts one. The portal's own functions decide whether it may (docs/RESTORE.md).
create function restore.start(
  p_company uuid, p_back_to timestamptz, p_broke_in_at timestamptz, p_locked_at timestamptz, p_taken_over uuid[]
) returns uuid
language sql set search_path = '' as $$
  insert into restore.runs (company_id, back_to, broke_in_at, locked_at, taken_over)
  select c.id, p_back_to, p_broke_in_at, p_locked_at, p_taken_over
    from public.companies c where c.id = p_company
  returning id;
$$;

-- Somebody approves the numbers they were shown. Other ones have to be looked at again.
create function restore.approve(p_run uuid, p_counts jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from restore.runs r where r.id = p_run and not r.erasures_asked and r.counts->'contacts'->'erased_then' is not null) then
    raise exception 'restore: nobody asked the owner of % whom they erased themselves', p_run;
  end if;
  update restore.runs r set approved_at = now()
   where r.id = p_run and r.state = 'compared' and r.counts = p_counts;
  if not found then raise exception 'restore: the preview of % is another one by now', p_run; end if;
end $$;

-- The owner was asked which customers they erased themselves since the break-in, and gave these
-- numbers or email addresses. Those stay erased, and the others come back. Answers the ones it
-- can't find, and then it changed nothing. Otherwise the rows have to be compared again.
create function restore.erased_by_owner(p_run uuid, p_who text[]) returns text[]
language plpgsql set search_path = '' as $$
declare
  v_found uuid[];
  v_missing text[];
begin
  perform 1 from restore.runs r where r.id = p_run and r.state = 'compared' and r.working_since is null for update;
  if not found then raise exception 'restore: % has no preview', p_run; end if;
  with them as (
    select w.who, x.id from unnest(p_who) w (who)
      left join lateral (
        select case r.table_name when 'contacts' then r.key else r.was->>'contact_id' end::uuid as id from restore.rows r
         where r.run_id = p_run and r.table_name in ('contacts', 'contact_phones')
           and (r.was->>'phone_e164' = w.who or lower(r.was->>'email') = lower(w.who))) x on true)
  select array_agg(distinct t.id) filter (where t.id is not null), array_agg(distinct t.who) filter (where t.id is null)
    into v_found, v_missing from them t;
  if v_missing is null then
    update restore.runs r set erasures_asked = true, stay_erased = coalesce(v_found, '{}'), approved_at = null where r.id = p_run;
  end if;
  return coalesce(v_missing, '{}');
end $$;

-- Gives one up that was started with the wrong minute, so that another one can start.
create function restore.drop(p_run uuid) returns void
language plpgsql set search_path = '' as $$
begin
  update restore.runs r set state = 'dropped'
   where r.id = p_run and r.state in ('reading', 'compared')
     and (r.working_since is null or r.working_since < now() - interval '4 hours');
  if not found then raise exception 'restore: % can''t be given up now', p_run; end if;
  delete from restore.rows x where x.run_id = p_run;
  delete from restore.marks m where m.run_id = p_run;
  delete from restore.twins w where w.run_id = p_run;
end $$;

-- The files a row names, each by its place in the storage.
create function restore.files_of(p_table text, p_row jsonb) returns setof text
language sql immutable set search_path = '' as $$
  select f from (
    select p_row->>c from unnest(array['storage_path', 'preview_path', 'voicemail_path']) c
    union all
    select m->>'storage_path' from jsonb_array_elements(case p_table when 'scheduled_messages' then p_row->'media' else '[]' end) m) x (f)
   where f is not null;
$$;

-- What to read from the copy.
create function restore.to_read(p_run uuid) returns table (company_id uuid, table_name text)
language sql stable security definer set search_path = '' as $$
  select r.company_id, t.name from restore.runs r cross join restore.tables t
   where r.id = p_run and r.state = 'reading' and t.how <> 'stays' order by t.name;
$$;

-- Keeps some rows read from the copy: [{"key": …, "record": …}]. Twice does no harm.
create function restore.take(p_run uuid, p_table text, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_company uuid;
  v_count integer;
  v_wrong boolean;
begin
  select r.company_id into v_company from restore.runs r
   where r.id = p_run and r.state = 'reading' and r.copy_version is not null for share;
  if not found then raise exception 'restore: % is not being read', p_run; end if;
  if not exists (select 1 from restore.runs r where r.id = p_run and r.copy_version = restore.version()) then
    raise exception 'restore: the copy of % has other migrations', p_run using errcode = 'RS001';
  end if;
  -- Rows of another company are refused, whatever the copy says.
  if exists (
    select 1 from jsonb_array_elements(p_rows) e
     where case when p_table = 'companies' then e->'record'->>'id'
                when p_table in ('conversation_reads', 'conversation_tags') then v_company::text
                else e->'record'->>'company_id' end is distinct from v_company::text
  ) then raise exception 'restore: a row of % belongs to another company', p_table; end if;
  -- So is one that names another company's file: our server opens whatever a row names.
  if exists (select 1 from jsonb_array_elements(p_rows) e cross join lateral restore.files_of(p_table, e->'record') f
              where f !~ ('^([a-z0-9_-]+/)?' || v_company || '/') or f ~ '(^|/)\.\.?(/|$)') then
    raise exception 'restore: a row of % names a file of another company', p_table;
  end if;
  if not exists (select 1 from restore.tables t where t.name = p_table and t.how <> 'stays') then
    raise exception 'restore: % is not read', p_table;
  end if;
  execute format(
    'select exists (select 1 from jsonb_array_elements($1) e, jsonb_populate_record(null::public.%I, e->''record'') t
                     where e->>''key'' is distinct from %s)', p_table, restore.key_of(p_table))
    into v_wrong using p_rows;
  if v_wrong then raise exception 'restore: a row of % is called something else', p_table; end if;
  insert into restore.rows (run_id, table_name, key, was)
  select p_run, p_table, e->>'key', e->'record' from jsonb_array_elements(p_rows) e
  on conflict (run_id, table_name, key) do update set was = excluded.was;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Comparing
-- ---------------------------------------------------------------------------
-- The columns a change in a customer's or a task's history speaks of.
create function restore.columns_named(p_type text, p_field text) returns text[]
language sql immutable set search_path = '' as $$
  select case
    when p_type = 'contact' and p_field = 'phone' then array['phone_e164']
    when p_type = 'contact' and p_field = 'address'
      then array['address', 'lat', 'lng', 'geocoded_at', 'geocode_status']
    when p_type = 'contact' then array[p_field]
    when p_type = 'conversation' and p_field = 'status' then array['status', 'closed_at']
    when p_type = 'conversation' and p_field = 'spam' then array['is_spam', 'spam_reviewed_at']
    when p_type = 'task' and p_field = 'address'
      then array['addr_street', 'addr_unit', 'addr_city', 'addr_state', 'addr_postal_code',
                 'addr_country', 'addr_provenance']
    when p_type = 'task' and p_field = 'due' then array['due_at', 'due_on', 'visit_at']
    when p_type = 'task' and p_field = 'reminders' then array['reminders_off']
    when p_type = 'task' and p_field = 'confirmation' then array['confirmed_at', 'confirmed_by']
    when p_type = 'task' then array[p_field]
  end;
$$;

-- Who did what since the copy, as far as the history and the activity log know.
create function restore.read_marks(p_run restore.runs) returns void
language sql set search_path = '' as $$
  insert into restore.marks (run_id, table_name, key, columns, gone, ours, at)
  select p_run.id, m.table_name, m.key, m.columns, m.gone,
         -- Whoever takes what a taken-over owner handed out is no witness for it.
         (m.handed_over or m.actor = any (p_run.taken_over)) and m.at between p_run.broke_in_at and p_run.locked_at,
         m.at
    from (
      select case a.record_type when 'contact' then 'contacts' when 'task' then 'tasks'
                                when 'conversation' then 'conversations' else 'calls' end as table_name,
             a.record_id::text as key,
             case when a.kind = 'edited' then restore.columns_named(a.record_type, a.payload->>'field')
                  when a.kind in ('assigned', 'unassigned') then array['assigned_user_id']
                  when a.kind in ('completed', 'reopened') then array['done_at', 'done_by_user_id']
                  when a.kind in ('merged', 'unmerged') then array['merged_into', 'merged_at', 'merged_by']
             end as columns,
             a.kind = 'deleted' as gone, false as handed_over, a.actor_id as actor, a.occurred_at as at
        from public.record_activity a
       where a.company_id = p_run.company_id
         and a.kind in ('edited', 'assigned', 'unassigned', 'completed', 'reopened', 'merged', 'unmerged', 'deleted')
      union all
      -- A label or a person taken off is a row of its own, found by what it was on.
      select case when a.kind = 'unassigned' then 'task_assignees'
                  when a.record_type = 'contact' then 'contact_tags'
                  when a.record_type = 'task' then 'task_tags' else 'conversation_tags' end,
             a.record_id::text, null, true, false, a.actor_id, a.occurred_at
        from public.record_activity a
       where a.company_id = p_run.company_id
         and (a.kind = 'untagged' or (a.kind = 'unassigned' and a.record_type = 'task'))
      union all
      -- The notes a deleted task let go of.
      select 'messages', n.id, array['task_id'], false, false, e.actor_user_id, e.created_at
        from public.conversation_events e
        cross join lateral jsonb_array_elements_text(e.payload->'note_ids') n (id)
       where e.company_id = p_run.company_id and e.type = 'task_deleted'
      union all
      -- Who may use a number, found by the number.
      select 'number_access', l.target_id, null, true, false, l.actor_user_id, l.occurred_at
        from public.audit_log l
       where l.company_id = p_run.company_id and l.action = 'number_access.changed'
      union all
      select t.name, coalesce(l.target_id, case when l.target_type in ('company', 'ai_settings') then l.company_id::text end),
             case when l.action = 'ownership.transferred' then array['owner_user_id', 'backup_owner_user_id']
                  when l.action = 'ownership.backup_named' then array['backup_owner_user_id']
                  when l.action in ('member.deactivated', 'member.left') then array['deactivated_at']
                  when l.target_type = 'company' and l.after ? 'mfa_required' then array['mfa_required_at', 'mfa_grace_until']
                  else (select array_agg(c) from unnest(restore.columns_of(t.name)) c
                         where (l.before || l.after) ? c) end,
             case l.target_type when 'company' then l.action = 'workspace.closed' when 'member' then false
                  else l.action ~ '(deleted|purged|erased|unblocked|cancell?ed)$' end,
             l.action = 'ownership.transferred', l.actor_user_id, l.occurred_at
        from public.audit_log l
        join (values
          ('company', 'companies'), ('ai_settings', 'company_ai_settings'), ('member', 'company_members'),
          ('contact', 'contacts'), ('conversation', 'conversations'), ('message', 'messages'),
          ('call', 'calls'), ('voicemail', 'calls'), ('task', 'tasks'), ('task_comment', 'task_comments'),
          ('attachment', 'attachments'), ('file', 'attachments'), ('template', 'templates'),
          ('lead_source', 'lead_sources'), ('voicemail_greeting', 'voicemail_greetings'),
          ('phone_number', 'phone_numbers'), ('payment_request', 'payment_requests'),
          ('blocked_sender', 'blocked_senders')
        ) t (target, name) on t.target = l.target_type
       where l.company_id = p_run.company_id and l.action not in ('record.restored', 'number_access.changed')
    ) m
   where m.actor is not null and m.at > p_run.back_to and m.key is not null;
$$;

-- The columns that say a row was deleted, merged away or erased.
create function restore.was_removed(p_was jsonb, p_now jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select exists (
    select 1 from unnest(array['deleted_at', 'purged_at', 'trashed_at', 'voicemail_deleted_at',
                               'merged_into', 'erasure_started_at', 'purge_after']) c
     where p_was->>c is null and p_now->>c is not null);
$$;

-- Was it a taken-over sign-in that removed it, while it was taken over? The row itself says who
-- and when, or else the log. When neither names anybody, the time alone decides.
create function restore.removed_by_us(p_run restore.runs, p_table text, p_key text, p_was jsonb, p_now jsonb) returns boolean
language sql stable set search_path = '' as $$
  select case
      -- It was in the Trash already, and somebody emptied that. Usually it empties itself.
      when h.t is null then exists (
        select 1 from restore.marks m
         where m.run_id = p_run.id and m.table_name = p_table and m.key = p_key and m.gone and m.ours)
      when h.who is not null then h.who = any (p_run.taken_over) and h.t between p_run.broke_in_at and p_run.locked_at
      else coalesce(
        (select m.ours from restore.marks m
          where m.run_id = p_run.id and m.table_name = p_table and m.key = p_key and m.gone
            and m.at >= h.t - interval '1 minute' order by m.at limit 1),
        h.t between p_run.broke_in_at and p_run.locked_at) end
    from (select (v.who)::uuid as who, (v.t)::timestamptz as t
            from (values (1, 'deleted_at', p_now->>'deleted_by_user_id', p_now->>'deleted_at'),
                         (2, 'merged_into', p_now->>'merged_by', p_now->>'merged_at'),
                         (3, 'voicemail_deleted_at', p_now->>'voicemail_deleted_by_user_id', p_now->>'voicemail_deleted_at'),
                         (4, 'trashed_at', p_now->>'deleted_by_user_id', p_now->>'trashed_at'),
                         (5, 'erasure_started_at', p_now->>'erasure_requested_by', p_now->>'erasure_started_at'),
                         (6, 'purged_at', null, case when p_was->>'deleted_at' is null then p_now->>'purged_at' end)) v (place, c, who, t)
           where p_was->>v.c is null and p_now->>v.c is not null
           order by v.place limit 1) h;
$$;

-- What comes back must not send a text, ring a phone or be billed by itself.
create function restore.quiet(p_table text, p_row jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return p_row || case p_table
    when 'messages' then
      case when p_row->>'status' = 'queued' then '{"status": "failed"}'::jsonb else '{}'::jsonb end
      || case when p_row->>'crew_notify_state' = 'pending' then '{"crew_notify_state": "attempted"}'::jsonb else '{}'::jsonb end
    when 'scheduled_messages' then
      case when p_row->>'status' in ('pending', 'held')
           then jsonb_build_object('status', 'canceled', 'canceled_at', now(), 'claimed_at', null) else '{}'::jsonb end
    when 'appointment_reminder_rules' then '{"enabled": false}'::jsonb
    when 'conversations' then '{"awaiting_reply_since": null}'::jsonb
    when 'calls' then
      '{"voicemail_pending_since": null}'::jsonb
      || case when p_row->>'state' in ('dialing', 'ringing', 'answered', 'voicemail_greeting', 'voicemail_recording')
              then jsonb_build_object('state', 'ended_missed', 'ended_at', coalesce(p_row->>'ended_at', p_row->>'started_at'))
              else '{}'::jsonb end
    when 'tasks' then
      '{"reminders_off": true}'::jsonb
      || case when (p_row->>'due_at')::timestamptz <= now()
              then jsonb_build_object('due_notified_at', now(), 'overdue_notified_at', now()) else '{}'::jsonb end
    when 'task_series' then '{"remind_customer": false}'::jsonb
    when 'task_schedule_blocks' then
      jsonb_build_object('start_notified_at', coalesce(nullif(p_row->'start_notified_at', 'null'), to_jsonb(now())),
                         'end_notified_at', coalesce(nullif(p_row->'end_notified_at', 'null'), to_jsonb(now())))
    when 'quotes' then
      jsonb_build_object('sending_at', null, 'next_reminder_at', null, 'reminding_at', null,
                         'reminded_at', coalesce(nullif(p_row->'reminded_at', 'null'), to_jsonb(now())))
    when 'payment_requests' then
      jsonb_build_object('reminded_at', coalesce(nullif(p_row->'reminded_at', 'null'), to_jsonb(now())))
    when 'usage_events' then
      jsonb_build_object('stripe_reported_at', coalesce(nullif(p_row->'stripe_reported_at', 'null'), to_jsonb(now())))
    when 'call_records' then
      jsonb_build_object('stripe_reported_at', coalesce(nullif(p_row->'stripe_reported_at', 'null'), to_jsonb(now())))
    -- Whether Stripe or a friend's reward is still open is for a person to look up (docs/RESTORE.md).
    when 'prepayments' then
      case when p_row->>'converted_at' is not null and p_row->>'credited_at' is null
           then jsonb_build_object('credited_at', now()) else '{}'::jsonb end
    when 'referrals' then
      jsonb_build_object('referrer_rewarded_at', coalesce(nullif(p_row->'referrer_rewarded_at', 'null'), to_jsonb(now())),
                         'referee_rewarded_at', coalesce(nullif(p_row->'referee_rewarded_at', 'null'), to_jsonb(now())))
    when 'messaging_registrations' then
      jsonb_build_object('deactivated_at', coalesce(nullif(p_row->'deactivated_at', 'null'), to_jsonb(now())),
                         'otp_nudged_at', coalesce(nullif(p_row->'otp_nudged_at', 'null'), to_jsonb(now())))
    when 'phone_numbers' then
      case when p_row->>'status' in ('released', 'ported_out') then '{}'::jsonb
           else jsonb_build_object('status', 'released', 'released_at', now()) end
    when 'port_requests' then
      case when p_row->>'status' in ('ported', 'cancelled') then '{}'::jsonb
           else jsonb_build_object('status', 'cancelled', 'cancelled_at', now()) end
    when 'text_enablement_orders' then
      case when p_row->>'status' in ('completed', 'failed', 'cancelled') then '{}'::jsonb
           else jsonb_build_object('status', 'cancelled', 'cancelled_at', now()) end
    else '{}'::jsonb end;
end $$;

-- The same for a change to something that stayed: a time moved back to one that has passed
-- must not notify anybody now.
create function restore.quiet_change(p_table text, p_now jsonb, p_put jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select p_put || case p_table
    when 'tasks' then
      case when p_put->'due_at' is distinct from p_now->'due_at' and (p_put->>'due_at')::timestamptz <= now()
           then jsonb_build_object('due_notified_at', now(), 'overdue_notified_at', now()) else '{}'::jsonb end
    when 'task_schedule_blocks' then
      case when p_put->'starts_at' is distinct from p_now->'starts_at' or p_put->'ends_at' is distinct from p_now->'ends_at'
           then jsonb_build_object('start_notified_at', now(), 'end_notified_at', now()) else '{}'::jsonb end
    when 'scheduled_messages' then
      case when p_put->>'status' in ('pending', 'held')
           then jsonb_build_object('status', 'canceled', 'canceled_at', now(), 'claimed_at', null) else '{}'::jsonb end
    when 'appointment_reminder_rules' then '{"enabled": false}'::jsonb
    when 'task_series' then
      case when p_now->'remind_customer' = 'false' then '{"remind_customer": false}'::jsonb else '{}'::jsonb end
    else '{}'::jsonb end;
$$;

-- The taken-over sign-ins, and whoever was let in since.
create function restore.ours(p_run restore.runs) returns uuid[]
language sql stable set search_path = '' as $$
  select p_run.taken_over || array(
    select m.user_id from public.company_members m
     where m.company_id = p_run.company_id and greatest(m.created_at, m.rejoined_at) >= p_run.broke_in_at);
$$;

-- Was it emptied, and not only deleted? A task and a voicemail don't say so themselves.
create function restore.was_emptied(p_table text, p_was jsonb, p_now jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p_now->>'purged_at' is not null or p_now->>'erasure_started_at' is not null
      or (p_table in ('tasks', 'task_series') and p_now->>'title' = 'Removed' and p_was->>'title' <> 'Removed')
      or (p_table = 'calls' and p_now->>'voicemail_path' is null and p_was->>'voicemail_path' is not null);
$$;

-- Every link from a table that is read to another one, one column each. `belongs` says that the
-- row goes when what it points to goes.
create view restore.links as
  select c.relname::text as table_name, a.attname::text as column_name, p.relname::text as parent,
         bool_or((k.confdeltype = 'c'
                  -- These are kept when a customer is deleted, and only lose the name.
                  and not (p.relname = 'contacts' and c.relname in ('quotes', 'payment_requests', 'job_ratings')))
                 or (c.relname, a.attname) in (('messages', 'conversation_id'), ('message_mentions', 'conversation_id'),
                                               ('calls', 'conversation_id'), ('tasks', 'conversation_id'),
                                               ('task_series', 'conversation_id'))) as belongs
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_class c on c.oid = k.conrelid
    join pg_catalog.pg_class p on p.oid = k.confrelid
    cross join lateral unnest(k.conkey, k.confkey) u(here, there)
    join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.here
    join pg_catalog.pg_attribute b on b.attrelid = k.confrelid and b.attnum = u.there
    join restore.tables t on t.name = c.relname and t.how <> 'stays'
   where k.contype = 'f' and k.connamespace = 'public'::regnamespace and p.relnamespace = 'public'::regnamespace
     and b.attname = 'id' and a.attname <> 'company_id' and p.relname <> 'companies'
   group by c.relname, a.attname, p.relname
  union all
  -- Links Postgres doesn't know of.
  values ('attachments', 'owner_id', 'messages', true), ('attachments', 'owner_id', 'tasks', true),
         ('attachments', 'owner_id', 'task_comments', true),
         ('record_activity', 'record_id', 'contacts', true), ('record_activity', 'record_id', 'tasks', true),
         ('record_activity', 'record_id', 'conversations', true), ('record_activity', 'record_id', 'calls', true),
         ('audit_log', 'target_id', 'contacts', true), ('audit_log', 'target_id', 'tasks', true),
         ('audit_log', 'target_id', 'conversations', true), ('audit_log', 'target_id', 'messages', true),
         ('audit_log', 'target_id', 'calls', true), ('audit_log', 'target_id', 'quotes', true),
         ('audit_log', 'target_id', 'payment_requests', true);

-- What stays deleted, or erased, takes what belongs to it along. An erased customer also takes
-- everything that names them. In this order one time is enough: first what others point to.
create function restore.spread(p_run uuid, p_what text) returns void
language plpgsql set search_path = '' as $$
declare
  l record;
  v_tables text[] := array(select distinct r.table_name from restore.rows r where r.run_id = p_run and r.what = p_what);
begin
  for l in
    select k.* from restore.links k
     where (k.belongs or (p_what = 'erased' and k.parent in ('contacts', 'conversations')))
     order by array_position(array['contacts', 'conversations', 'calls', 'messages', 'tasks', 'task_comments'], k.parent),
              k.parent, k.table_name <> k.parent, k.table_name, k.column_name
  loop
    continue when l.parent <> all (v_tables);
    update restore.rows r set what = p_what
      from restore.rows p
     where r.run_id = p_run and r.table_name = l.table_name
       and case p_what when 'erased' then r.what is distinct from 'erased'
                       else r.what is null or r.what in ('gone', 'removed') end
       and p.run_id = p_run and p.table_name = l.parent and p.what = p_what
       and p.key = r.was->>l.column_name;
    if found then v_tables := v_tables || l.table_name; end if;
  end loop;
end $$;

-- Notes rows that are here and not in the copy, those of which `p_which` is true. It reads
-- the row as `n`, and the run as `$1`.
create function restore.note_new(p_run restore.runs, p_table text, p_what text, p_which text) returns void
language plpgsql set search_path = '' as $$
begin
  execute format(
    'insert into restore.rows (run_id, table_name, key, now, what)
     select $1.id, %1$L, l.key, l.record, %2$L
       from restore.rows_of($1.company_id, %1$L) l cross join lateral (select l.record as n) x
      where (%3$s) and not exists (select 1 from restore.rows r
                                    where r.run_id = $1.id and r.table_name = %1$L and r.key = l.key)',
    p_table, p_what, p_which) using p_run;
end $$;

-- Decides for every row what happens to it. `what` is then one of:
--   same          nothing differs
--   gone          it isn't here any more, and comes back
--   removed       it was deleted, merged away or emptied, and comes back. What somebody else
--                 changed in it stays, unless it was emptied
--   kept          somebody else removed it: it stays so
--   erased        about a customer who asked to be erased: it stays so
--   changed       some columns get their old value
--   unsure        only changes nobody can be named for: nothing happens unless unsure_too
--   stays         what is here stays
--   added         a member who joined after the break-in, who is switched off
--   dropped       made by a taken-over sign-in, and taken away: where money goes, a blocked
--                 customer, who may use a number, what a merge copied
--   switched_off  a text that was waiting, or a reminder, that a taken-over sign-in prepared
create function restore.decide(p_run restore.runs) returns void
language plpgsql set search_path = '' set timezone = 'UTC' as $$
declare
  t record;
  l record;
  v_numbers text[];
begin
  delete from restore.rows r where r.run_id = p_run.id and r.was is null;
  update restore.rows r
     set now = null, put = null, put_key = null, what = null, columns = '{}', unsure = '{}'
   where r.run_id = p_run.id and r.what is not null;
  delete from restore.marks m where m.run_id = p_run.id;
  delete from restore.twins w where w.run_id = p_run.id;
  -- These two don't say whose they are. Their conversation does.
  delete from restore.rows r
   where r.run_id = p_run.id and r.table_name in ('conversation_reads', 'conversation_tags')
     and not exists (select 1 from restore.rows c where c.run_id = p_run.id and c.table_name = 'conversations'
                        and c.key = r.was->>'conversation_id');

  -- Whoever a taken-over sign-in let in is one of them.
  p_run.taken_over := restore.ours(p_run);
  perform restore.read_marks(p_run);
  -- Without a fresh count of these rows Postgres plans for one row, and takes hours.
  analyze restore.rows;
  analyze restore.marks;

  for t in select name, how from restore.tables where how not in ('stays', 'stop') order by name loop
    update restore.rows r
       set what = case when l2.key is null then 'gone' when l2.record = r.was then 'same' when t.how = 'add' then 'stays' end,
           now = case when l2.record = r.was then null else l2.record end
      from restore.rows q
      left join restore.rows_of(p_run.company_id, t.name) l2 on l2.key = q.key
     where q.run_id = p_run.id and q.table_name = t.name
       and r.run_id = q.run_id and r.table_name = q.table_name and r.key = q.key;
  end loop;
  analyze restore.rows;

  -- A customer who was erased, unless a taken-over sign-in did it, and whoever was merged with them.
  update restore.rows r set what = 'erased'
   where r.run_id = p_run.id and r.table_name = 'contacts'
     and (r.was->>'erasure_started_at' is not null
          or (r.now->>'erasure_started_at' is not null
              and not (r.key::uuid <> all (p_run.stay_erased)
                       and coalesce((r.now->>'erasure_requested_by')::uuid = any (p_run.taken_over), false)
                       and (r.now->>'erasure_started_at')::timestamptz between p_run.broke_in_at and p_run.locked_at)));
  if found then
    update restore.rows r set what = 'erased'
      from restore.rows p
     where r.run_id = p_run.id and r.table_name = 'contacts' and r.what <> 'erased'
       and p.run_id = p_run.id and p.table_name = 'contacts' and p.what = 'erased'
       and p.key in (r.was->>'merged_into', r.now->>'merged_into');
    perform restore.spread(p_run.id, 'erased');
    -- And what only names their number, unless it is somebody else's by now.
    select array_agg(distinct n.phone) into v_numbers from (
        select coalesce(r.was->>'phone_e164', r.was->>'merged_phone_e164') as phone from restore.rows r
         where r.run_id = p_run.id and r.table_name in ('contacts', 'contact_phones') and r.what = 'erased') n
     where n.phone is not null
       and not exists (select 1 from restore.rows r where r.run_id = p_run.id and r.table_name in ('contacts', 'contact_phones')
                          and r.what <> 'erased' and r.was->>'phone_e164' = n.phone)
       and not exists (select 1 from public.contacts c left join public.contact_phones cp on cp.contact_id = c.id
                        where c.company_id = p_run.company_id and c.erasure_started_at is null
                          and n.phone in (c.phone_e164, cp.phone_e164));
    update restore.rows r set what = 'erased'
      from restore.tables x
     where r.run_id = p_run.id and x.name = r.table_name and x.how <> 'stop' and r.what is distinct from 'erased'
       and case when x.how = 'log' then exists (select 1 from unnest(v_numbers) n where strpos(r.was::text, n) > 0)
                else exists (select 1 from jsonb_each_text(r.was) e where e.value = any (v_numbers)) end;
  end if;

  -- What differs, apart from what is kept by the server.
  update restore.rows r
     set unsure = array(
       select k from jsonb_object_keys(r.was) k
        where r.was->k is distinct from r.now->k and k <> 'updated_at'
          and not exists (select 1 from restore.columns c
                           where c.table_name = r.table_name and c.name = k and c.rule = 'here')
        order by k)
   where r.run_id = p_run.id and r.now is not null and r.what is null;
  update restore.rows r set what = 'stays'
   where r.run_id = p_run.id and r.what is null and r.unsure = '{}';

  -- Deleted, merged away or emptied.
  update restore.rows r
     set what = case when restore.removed_by_us(p_run, r.table_name, r.key, r.was, r.now) then 'removed' else 'kept' end
    from restore.tables x
   where r.run_id = p_run.id and r.what is null and x.name = r.table_name and x.how = 'back'
     and restore.was_removed(r.was, r.now);
  -- A repeat that was emptied with its conversation says when it stopped, and no more.
  update restore.rows r
     set what = case when (r.now->>'stopped_at')::timestamptz between p_run.broke_in_at and p_run.locked_at
                     then 'removed' else 'kept' end
   where r.run_id = p_run.id and r.what is null and r.table_name = 'task_series'
     and restore.was_emptied(r.table_name, r.was, r.now);
  -- Gone, and the log says somebody else did it.
  update restore.rows r set what = 'kept'
   where r.run_id = p_run.id and r.what = 'gone'
     and (select bool_and(not m.ours) from restore.marks m
           where m.run_id = p_run.id and m.table_name = r.table_name and m.gone
             and m.key = case r.table_name when 'contact_tags' then r.was->>'contact_id'
                                           when 'conversation_tags' then r.was->>'conversation_id'
                                           when 'task_tags' then r.was->>'task_id'
                                           when 'task_assignees' then r.was->>'task_id'
                                           when 'number_access' then r.was->>'phone_number_id'
                                           else r.key end);

  -- Whatever belongs to something that stays deleted stays as it is too.
  perform restore.spread(p_run.id, 'kept');

  -- What was emptied comes back whole. What was only deleted or merged away loses that, and its
  -- other changes go by who made them.
  update restore.rows r
     set columns = array(select k from unnest(r.unsure) k where k in (
           'deleted_at', 'deleted_by_user_id', 'trashed_at', 'voicemail_deleted_at', 'voicemail_deleted_by_user_id',
           'trashed_with_conversation_at', 'trashed_with_source_at', 'purge_after', 'merged_into', 'merged_at',
           'merged_by', 'merged_phone_e164', 'merge_profile_delta')
           or (k = 'phone_e164' and r.now->>'merged_into' is not null)
           or (k = 'closed_at' and r.table_name = 'conversations' and r.now->>'deleted_at' is not null))
   where r.run_id = p_run.id and r.what = 'removed'
     and not restore.was_emptied(r.table_name, r.was, r.now);
  update restore.rows r
     set unsure = case when r.columns = '{}' then '{}'
                       else array(select k from unnest(r.unsure) k where k <> all (r.columns)) end
   where r.run_id = p_run.id and r.what = 'removed';

  -- A log row that lost its words gets them back.
  update restore.rows r set columns = r.unsure, unsure = '{}'
    from restore.tables x
   where r.run_id = p_run.id and r.what is null and x.name = r.table_name and x.how = 'log';
  -- A link to something that comes back is set again.
  for l in select * from restore.links where table_name not in ('attachments', 'record_activity', 'audit_log') loop
    update restore.rows r
       set columns = r.columns || l.column_name, unsure = array_remove(r.unsure, l.column_name)
      from restore.rows p
     where r.run_id = p_run.id and r.table_name = l.table_name and (r.what is null or r.what = 'removed')
       and l.column_name = any (r.unsure)
       and p.run_id = p_run.id and p.table_name = l.parent and p.what in ('gone', 'removed')
       and p.key = r.was->>l.column_name;
  end loop;
  -- A merge closes one of two open conversations.
  update restore.rows r
     set columns = r.columns || array['closed_at', 'status'], unsure = array_remove(array_remove(r.unsure, 'closed_at'), 'status')
    from restore.rows p
   where r.run_id = p_run.id and r.table_name = 'conversations' and r.what is null and 'contact_id' = any (r.columns)
     and r.was->>'closed_at' is null
     and p.run_id = p_run.id and p.table_name = 'contacts' and p.what = 'removed'
     and p.key = r.was->>'contact_id' and p.now->'merged_at' = r.now->'closed_at';
  -- Each other change goes by who made it. A log that names the column counts before one that doesn't.
  update restore.rows r
     set columns = r.columns || array(select v.c from restore.verdicts(r) v where v.verdict = 'before')
                   -- A number or an address a merge moved says where from.
                   || case when 'contact_id' = any (r.columns) and r.table_name in ('contact_phones', 'contact_addresses')
                           then array(select k from unnest(r.unsure) k where k like 'merged\_from\_%') else '{}' end,
         unsure = array(select v.c from restore.verdicts(r) v where v.verdict = 'unsure')
   where r.run_id = p_run.id and (r.what is null or r.what = 'removed') and r.unsure <> '{}';

  -- The owner from before is the owner again, in both places that say so.
  if exists (select 1 from restore.rows r where r.run_id = p_run.id and r.table_name = 'companies'
                and ('owner_user_id' = any (r.columns) or (r.what = 'removed' and r.columns = '{}'))) then
    update restore.rows r set columns = array_append(array_remove(r.columns, 'role'), 'role'),
                              unsure = array_remove(r.unsure, 'role'), what = null
     where r.run_id = p_run.id and r.table_name = 'company_members' and (r.what is null or r.what = 'stays')
       and r.was->'role' is distinct from r.now->'role' and '"owner"' in (r.was->'role', r.now->'role');
  end if;
  -- Somebody who had left and was let in again after the break-in is out again.
  update restore.rows r set columns = array_append(array_remove(r.columns, 'deactivated_at'), 'deactivated_at'),
                            unsure = array_remove(r.unsure, 'deactivated_at')
   where r.run_id = p_run.id and r.table_name = 'company_members' and r.what is null
     and r.was->>'deactivated_at' is not null and r.now->>'deactivated_at' is null
     and (r.now->>'rejoined_at')::timestamptz >= p_run.broke_in_at;

  if p_run.unsure_too then
    update restore.rows r set columns = r.columns || r.unsure, unsure = '{}'
     where r.run_id = p_run.id and (r.what is null or r.what = 'removed');
  end if;
  update restore.rows r
     set what = case when r.columns <> '{}' then 'changed' when r.unsure <> '{}' then 'unsure' else 'stays' end
   where r.run_id = p_run.id and r.what is null;

  -- Whoever joined after the break-in is switched off until the owner lets them in.
  perform restore.note_new(p_run, 'company_members', 'added',
    $w$(n->>'created_at')::timestamptz >= $1.broke_in_at and n->>'deactivated_at' is null$w$);
  update restore.rows r
     set put = r.now || jsonb_build_object('deactivated_at', now())
               || case when r.now->>'role' = 'owner' then '{"role": "member"}'::jsonb else '{}'::jsonb end
   where r.run_id = p_run.id and r.what = 'added';
  perform restore.note_new(p_run, 'stripe_connect_accounts', 'dropped',
    $w$(n->>'created_at')::timestamptz between $1.broke_in_at and $1.locked_at$w$);
  perform restore.note_new(p_run, 'blocked_senders', 'dropped',
    $w$(n->>'created_at')::timestamptz between $1.broke_in_at and $1.locked_at
       and coalesce((n->>'blocked_by')::uuid = any ($1.taken_over), true)$w$);
  perform restore.note_new(p_run, 'number_access', 'dropped',
    $w$(n->>'created_at')::timestamptz between $1.broke_in_at and $1.locked_at
       and (select coalesce(bool_or(m.ours), true) from restore.marks m
             where m.run_id = $1.id and m.table_name = 'number_access' and m.key = n->>'phone_number_id')$w$);
  -- What a merge copied to the other customer.
  perform restore.note_new(p_run, 'contact_phones', 'dropped',
    $w$exists (select 1 from restore.rows c where c.run_id = $1.id and c.table_name = 'contacts' and c.what = 'removed'
                  and c.now->>'merged_into' is not null and c.key = n->>'merged_from_contact_id')$w$);
  perform restore.note_new(p_run, 'contact_addresses', 'dropped',
    $w$exists (select 1 from restore.rows c
                 left join restore.rows a on a.run_id = c.run_id and a.table_name = 'contact_addresses' and a.was->>'contact_id' = c.key
                where c.run_id = $1.id and c.table_name = 'contacts' and c.what = 'removed'
                  and c.now->>'merged_into' is not null and n->>'merged_from_address_id' in (c.key, a.key))$w$);
  perform restore.note_new(p_run, 'contact_tags', 'dropped',
    $w$exists (select 1 from restore.rows c where c.run_id = $1.id and c.table_name = 'contacts' and c.what = 'removed'
                  and c.now->>'merged_into' = n->>'contact_id' and c.now->'merge_profile_delta'->'tags' ? (n->>'tag_id'))$w$);

  -- What will be written.
  update restore.rows r
     set put = case
       when r.what = 'gone' then restore.quiet(r.table_name, r.was)
       when r.what = 'removed' and r.columns = '{}' then restore.quiet(r.table_name, r.was || coalesce((
         select jsonb_object_agg(c.name, r.now->c.name) from restore.columns c
          where c.table_name = r.table_name and c.rule = 'here' and r.now ? c.name), '{}'))
       when r.what = 'removed' then restore.quiet(r.table_name,
         r.now || (select jsonb_object_agg(c, r.was->c) from unnest(r.columns) c)
               -- As it was when it was deleted, which may be later than the copy.
               || case when r.table_name = 'conversations' and r.now->>'deleted_prior_status' is not null
                       then jsonb_build_object('status', r.now->'deleted_prior_status', 'deleted_prior_status', null,
                              'closed_at', case when r.now->>'deleted_prior_status' = 'closed' then r.now->'closed_at' end)
                       else '{}' end)
       else restore.quiet_change(r.table_name, r.now, r.now || (select jsonb_object_agg(c, r.was->c) from unnest(r.columns) c)) end
   where r.run_id = p_run.id and r.what in ('gone', 'removed', 'changed');
  -- What was in the Trash then has as many days left there as it had.
  update restore.rows r
     set put = r.put || (select jsonb_object_agg(k, (r.put->>k)::timestamptz + (now() - p_run.back_to))
                           from unnest(array['deleted_at', 'trashed_at', 'voicemail_deleted_at',
                                             'trashed_with_conversation_at', 'trashed_with_source_at']) k
                          where r.put->>k is not null)
   where r.run_id = p_run.id and r.table_name <> 'companies' and r.was is not null
     and (r.what = 'gone' or (r.what = 'removed' and r.columns = '{}')) and r.put->>'purged_at' is null
     and (r.put->>'deleted_at' is not null or r.put->>'voicemail_deleted_at' is not null
          or r.put->>'trashed_with_conversation_at' is not null);

  -- What a taken-over sign-in prepared to go out. Only a text somebody else wrote and nobody
  -- touched since still goes.
  insert into restore.rows as r (run_id, table_name, key, now, put, what)
  select p_run.id, 'scheduled_messages', l2.key, l2.record,
         l2.record || jsonb_build_object('status', 'canceled', 'canceled_at', now(), 'claimed_at', null), 'switched_off'
    from restore.rows_of(p_run.company_id, 'scheduled_messages') l2
   where l2.record->>'status' in ('pending', 'held')
     and (l2.record->>'updated_at')::timestamptz >= p_run.broke_in_at
     and not (l2.record->>'origin' = 'human' and l2.record->'updated_at' = l2.record->'created_at'
              and (l2.record->>'created_by')::uuid <> all (p_run.taken_over))
  on conflict (run_id, table_name, key) do update
     set now = excluded.now, what = 'switched_off', put = coalesce(r.put, r.now, excluded.now)
           || jsonb_build_object('status', 'canceled', 'canceled_at', now(), 'claimed_at', null)
   where r.what <> 'erased';
  insert into restore.rows as r (run_id, table_name, key, now, put, what)
  select p_run.id, 'appointment_reminder_rules', l2.key, l2.record, l2.record || '{"enabled": false}', 'switched_off'
    from restore.rows_of(p_run.company_id, 'appointment_reminder_rules') l2
   where l2.record->'enabled' = 'true' and (l2.record->>'updated_at')::timestamptz >= p_run.broke_in_at
     and not (l2.record->'updated_at' = l2.record->'created_at' and (l2.record->>'created_by')::uuid <> all (p_run.taken_over))
  on conflict (run_id, table_name, key) do update
     set now = excluded.now, what = 'switched_off', put = coalesce(r.put, r.now, excluded.now) || '{"enabled": false}';
  perform restore.note_new(p_run, 'task_series', 'switched_off',
    $w$(n->>'created_at')::timestamptz >= $1.broke_in_at and n->'remind_customer' = 'true'
       and (n->>'created_by_user_id')::uuid = any ($1.taken_over)$w$);
  update restore.rows r set put = r.now || '{"remind_customer": false}'
   where r.run_id = p_run.id and r.table_name = 'task_series' and r.what = 'switched_off';
  perform restore.note_new(p_run, 'quotes', 'switched_off',
    $w$(n->>'created_at')::timestamptz >= $1.broke_in_at and n->>'next_reminder_at' is not null
       and (n->>'created_by')::uuid = any ($1.taken_over)$w$);
  update restore.rows r set put = r.now || '{"next_reminder_at": null, "reminding_at": null}'
   where r.run_id = p_run.id and r.table_name = 'quotes' and r.what = 'switched_off';
end $$;

-- For each change nobody was named for yet: whose it was, as far as the logs know.
create function restore.verdicts(p_row restore.rows) returns table (c text, verdict text)
language sql stable set search_path = '' as $$
  select x.c, case
      when x.rule = 'before' then case when x.named_other and not x.named_ours then 'here' else 'before' end
      -- Both did. The last one's value is here, and the log doesn't hold the one before it.
      when x.named_ours and x.named_other then case when x.last_ours then 'unsure' else 'here' end
      when x.named_ours then 'before'
      when x.named_other then 'here'
      when x.any_ours and not x.any_other then 'before'
      else 'unsure' end
    from (
      select u.c, (select k.rule from restore.columns k where k.table_name = p_row.table_name and k.name = u.c) as rule,
             coalesce(bool_or(m.ours) filter (where u.c = any (m.columns)), false) as named_ours,
             coalesce(bool_or(not m.ours) filter (where u.c = any (m.columns)), false) as named_other,
             (array_agg(m.ours order by m.at desc) filter (where u.c = any (m.columns)))[1] as last_ours,
             coalesce(bool_or(m.ours) filter (where m.columns is null), false) as any_ours,
             coalesce(bool_or(not m.ours) filter (where m.columns is null), false) as any_other
        from unnest(p_row.unsure) u(c)
        left join restore.marks m on m.run_id = p_row.run_id and m.table_name = p_row.table_name
                                 and m.key = p_row.key and not m.gone
       group by u.c) x;
$$;

-- Who would be on the team after it, for the preview: whoever owns the workspace gets everything.
create function restore.team_after(p_run uuid) returns table (user_id uuid, role text, active boolean, owns boolean)
language sql stable set search_path = '' as $$
  with after as (
    select r.table_name, coalesce(r.put, r.now, r.was) as record from restore.rows r
     where r.run_id = p_run and r.table_name in ('company_members', 'companies')
       and (r.what = 'same' or r.now is not null or r.put is not null)
    union all
    select 'company_members', to_jsonb(m) from public.company_members m join restore.runs x on x.company_id = m.company_id
     where x.id = p_run and not exists (select 1 from restore.rows r where r.run_id = p_run
                                           and r.table_name = 'company_members' and r.key = m.id::text))
  select (m.record->>'user_id')::uuid, m.record->>'role', m.record->>'deactivated_at' is null,
         exists (select 1 from after c where c.table_name = 'companies' and c.record->'owner_user_id' = m.record->'user_id')
    from after m where m.table_name = 'company_members' order by 4 desc, 2, 1;
$$;

-- ---------------------------------------------------------------------------
-- 5. The same value twice
-- ---------------------------------------------------------------------------
-- Rows that come back and have a value only one row may have, which another row has.
create function restore.clashes(p_run restore.runs, p_index regclass) returns table (key text, twin text, is_new boolean)
language plpgsql set search_path = '' set timezone = 'UTC' as $$
declare
  v_table text;
  v_values text;
  v_where text;
  v_ours boolean;
begin
  select c.relname, i.indnullsnotdistinct,
         (select 'array[' || string_agg('(' || pg_get_indexdef(i.indexrelid, n, true) || ')::text', ', ' order by n) || ']'
            from generate_series(1, i.indnkeyatts) n),
         coalesce(pg_get_expr(i.indpred, i.indrelid, true), 'true')
    into v_table, v_ours, v_values, v_where
    from pg_catalog.pg_index i join pg_catalog.pg_class c on c.oid = i.indrelid
   where i.indexrelid = p_index;
  return query execute format($sql$
    with c as materialized (
      select r.key, r.now is null as is_new, x.vs
        from restore.rows r
        cross join lateral (select %2$s as vs from jsonb_populate_record(null::public.%1$I, r.put) t where %3$s) x
       where r.run_id = $1 and r.table_name = %1$L and r.put is not null
         and ($2 or array_position(x.vs, null) is null)
    ), here as materialized (
      select %4$s as key, %2$s as vs from public.%1$I t
       where (%3$s) and %2$s in (select c.vs from c)
    ), pairs as (
      select c.key, h.key as twin, c.is_new from c join here h on h.vs = c.vs
       where h.key <> c.key
         and not exists (select 1 from restore.rows r where r.run_id = $1 and r.table_name = %1$L
                            and r.key = h.key collate "C" and (r.put is not null or r.what = 'dropped'))
      union all
      select d.key, d.first, d.is_new
        from (select c.key, c.is_new, first_value(c.key) over (partition by c.vs order by c.is_new, c.key) as first
                from c) d
       where d.key <> d.first
    )
    select distinct on (p.key) p.key::text, p.twin::text, p.is_new from pairs p order by p.key, p.twin
  $sql$, v_table, v_values, v_where, restore.key_of(v_table)) using p_run.id, v_ours;
end $$;

-- A row that comes back turned out to be one that is here: whatever points to it points there.
create function restore.make_twin(p_run uuid, p_table text, p_key text, p_twin text) returns void
language plpgsql set search_path = '' as $$
declare
  l record;
begin
  insert into restore.twins (run_id, table_name, was_key, now_key) values (p_run, p_table, p_key, p_twin);
  update restore.rows r set put = null, what = 'twin'
   where r.run_id = p_run and r.table_name = p_table and r.key = p_key;
  for l in select * from restore.links k where k.parent = p_table loop
    update restore.rows r set put = r.put || jsonb_build_object(l.column_name, p_twin)
     where r.run_id = p_run and r.table_name = l.table_name and r.put->>l.column_name = p_key;
  end loop;
  -- Lists of labels inside other rows.
  if p_table in ('tags', 'contact_field_defs') then
    update restore.rows r set put = replace(r.put::text, p_key, p_twin)::jsonb
     where r.run_id = p_run and r.table_name in ('task_series', 'saved_views')
       and r.put::text like '%' || p_key || '%';
  end if;
end $$;

-- Gives each of them its answer, until there is none left.
create function restore.resolve(p_run restore.runs) returns void
language plpgsql set search_path = '' set timezone = 'UTC' as $$
declare
  i record;
  c record;
  v_more boolean;
  v_rounds integer := 0;
  v_number bigint;
  v_name text;
  v_try integer;
begin
  loop
    v_more := false;
    for i in
      select x.indexrelid::regclass as index, t.name as table_name, x.indisprimary,
             case when x.indisprimary then 'leave_out' else u.answer end as answer, u.column_name, u.value
        from restore.tables t
        join pg_catalog.pg_index x on x.indrelid = format('public.%I', t.name)::regclass and x.indisunique
        join pg_catalog.pg_class n on n.oid = x.indexrelid
        left join restore.uniques u on u.name = n.relname
       where t.how not in ('stays', 'stop') and u.answer is distinct from 'never'
         and exists (select 1 from restore.rows r where r.run_id = p_run.id and r.table_name = t.name and r.put is not null)
       -- What others point to comes first.
       order by (u.answer is distinct from 'same'), t.name, n.relname
    loop
      for c in select * from restore.clashes(p_run, i.index) loop
        v_more := true;
        if not c.is_new and i.answer <> 'set' then
          -- It is here already, with another value. It keeps that one.
          update restore.rows r set put = null, what = 'unsure', unsure = r.unsure || r.columns, columns = '{}'
           where r.run_id = p_run.id and r.table_name = i.table_name and r.key = c.key;
        elsif i.answer = 'same' then
          perform restore.make_twin(p_run.id, i.table_name, c.key, c.twin);
        elsif i.answer = 'set' then
          update restore.rows r set put = r.put || jsonb_build_object(i.column_name, i.value)
           where r.run_id = p_run.id and r.table_name = i.table_name and r.key = c.key;
        elsif i.answer = 'close' then
          update restore.rows r
             set put = r.put || jsonb_build_object('status', 'closed', 'closed_at', r.put->'last_message_at')
           where r.run_id = p_run.id and r.table_name = i.table_name and r.key = c.key;
        elsif i.answer = 'number' then
          select greatest(
              (select max(t.number) from public.tasks t where t.company_id = p_run.company_id),
              (select max((r.put->>'number')::bigint) from restore.rows r
                where r.run_id = p_run.id and r.table_name = 'tasks' and r.put is not null)) + 1 into v_number;
          update restore.rows r set put = r.put || jsonb_build_object(i.column_name, v_number)
           where r.run_id = p_run.id and r.table_name = i.table_name and r.key = c.key;
        elsif i.answer = 'rename' then
          select r.was->>i.column_name into v_name from restore.rows r
           where r.run_id = p_run.id and r.table_name = i.table_name and r.key = c.key;
          v_try := v_rounds + 2;
          update restore.rows r
             set put = r.put || jsonb_build_object(i.column_name, left(v_name, 56) || ' ' || v_try)
           where r.run_id = p_run.id and r.table_name = i.table_name and r.key = c.key;
        else
          update restore.rows r set put = null, what = 'left_out'
           where r.run_id = p_run.id and r.table_name = i.table_name and r.key = c.key;
        end if;
      end loop;
    end loop;
    -- A number belongs to one customer, whether it is their first or another one of theirs.
    for c in
      select distinct on (r.key) r.key, h.contact_id::text as twin, r.now is null as is_new
        from restore.rows r
        join public.contact_phones h on h.company_id = p_run.company_id and h.phone_e164 = r.put->>'phone_e164'
       where r.run_id = p_run.id and r.table_name = 'contacts' and r.put is not null and h.contact_id::text <> r.key
         and r.put->'phone_e164' is distinct from r.now->'phone_e164'
         and not exists (select 1 from restore.rows q where q.run_id = p_run.id and q.table_name = 'contact_phones'
                            and q.key = h.id::text and (q.what = 'dropped'
                                 or (q.put is not null and q.put->'phone_e164' is distinct from r.put->'phone_e164')
                                 or q.put->>'contact_id' = r.key))
       order by r.key
    loop
      v_more := true;
      if c.is_new then
        perform restore.make_twin(p_run.id, 'contacts', c.key, c.twin);
      else
        update restore.rows r
           set put = case when r.what = 'removed' then null else r.put || jsonb_build_object('phone_e164', r.now->'phone_e164') end,
               what = case when r.what = 'removed' then 'kept' else r.what end
         where r.run_id = p_run.id and r.table_name = 'contacts' and r.key = c.key;
      end if;
    end loop;
    update restore.rows r set put = null, what = 'left_out'
     where r.run_id = p_run.id and r.table_name = 'contact_phones' and r.put is not null and r.now is null
       and exists (select 1 from public.contacts h
                    where h.company_id = p_run.company_id and h.phone_e164 = r.put->>'phone_e164'
                      and h.id::text <> r.put->>'contact_id'
                      and not exists (select 1 from restore.rows q where q.run_id = p_run.id and q.table_name = 'contacts'
                                         and q.key = h.id::text and q.put is not null
                                         and q.put->'phone_e164' is distinct from r.put->'phone_e164'));
    exit when not v_more;
    v_rounds := v_rounds + 1;
    if v_rounds > 50 then raise exception 'restore: the same values keep meeting'; end if;
  end loop;

  -- A customer who was added again keeps what is here, and gets what only the old one had.
  -- Where they differ, the old value goes into the notes, as when two customers are merged.
  insert into restore.rows (run_id, table_name, key, now, put, what)
  select distinct on (w.now_key) p_run.id, 'contacts', w.now_key, h.record,
         h.record || (select jsonb_object_agg(f, r.was->f)
                        from unnest(array['name', 'email', 'business_name', 'address', 'locale', 'timezone']) f
                       where h.record->>f is null)
           || jsonb_build_object('notes', nullif(concat_ws(E'\n', h.record->>'notes',
                nullif(r.was->>'notes', h.record->>'notes'),
                (select string_agg(r.was->>f, ', ')
                   from unnest(array['name', 'email', 'business_name', 'address']) f
                  where h.record->>f is not null and r.was->>f <> h.record->>f)), '')),
         'filled'
    from restore.twins w
    join restore.rows r on r.run_id = p_run.id and r.table_name = 'contacts' and r.key = w.was_key
    join restore.rows_of(p_run.company_id, 'contacts') h on h.key = w.now_key
   where w.run_id = p_run.id and w.table_name = 'contacts'
   order by w.now_key, w.was_key
  on conflict (run_id, table_name, key) do nothing;

  for i in select distinct r.table_name from restore.rows r where r.run_id = p_run.id and r.put is not null loop
    execute format(
      'update restore.rows r set put_key = k.key
         from restore.rows q, jsonb_populate_record(null::public.%1$I, q.put) t, lateral (select %2$s as key) k
        where q.run_id = $1 and q.table_name = %1$L and q.put is not null
          and r.run_id = q.run_id and r.table_name = q.table_name and r.key = q.key',
      i.table_name, restore.key_of(i.table_name)) using p_run.id;
  end loop;
end $$;

-- How many of what. The portal shows this, and nothing else from these tables.
create function restore.count_up(p_run uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.table_name, x.whats), '{}') from (
    select w.table_name, jsonb_object_agg(w.what, w.n) as whats from (
      select r.table_name, r.what, count(*) as n from restore.rows r
       where r.run_id = p_run and r.what not in ('same', 'stays') group by r.table_name, r.what
      union all
      -- Erased by the taken-over sign-in, and coming back. The owner may have done it themselves.
      select 'contacts', 'erased_then', count(*) from restore.rows r
       where r.run_id = p_run and r.table_name = 'contacts' and r.what = 'removed' and r.now->>'erasure_started_at' is not null
      having count(*) > 0) w
     group by w.table_name
    union all
    -- Said START since, and is on the do-not-text list again. The owner has to know.
    select 'opt_outs', jsonb_build_object('blocked_again', count(*)) from restore.rows r
      join restore.runs x on x.id = r.run_id
      join public.opt_outs o on o.company_id = x.company_id and o.phone_e164 = r.was->>'phone_e164' and o.revoked_at is not null
     where r.run_id = p_run and r.table_name = 'opt_outs' and r.was->>'revoked_at' is null
    having count(*) > 0) x;
$$;

-- The preview. It changes nothing but these tables.
--
-- Postgres can't know how many rows each step marks, and would go through all of them again and
-- again. Without nested loops it goes through them once, here and in `apply` and `undo`.
create function restore.compare(p_run uuid) returns jsonb
language plpgsql security definer set search_path = '' set jit = off set work_mem = '32MB' set enable_nestloop = off as $$
declare
  v_run restore.runs;
begin
  select * into v_run from restore.runs r where r.id = p_run and r.state in ('reading', 'compared') for update;
  if not found then raise exception 'restore: % has nothing to compare', p_run; end if;
  if v_run.copy_version is distinct from restore.version() then
    raise exception 'restore: the copy of % has other migrations', p_run using errcode = 'RS001';
  end if;
  if not exists (select 1 from restore.rows r where r.run_id = p_run and r.table_name = 'companies' and r.was is not null) then
    raise exception 'restore: the copy of % has no such company', p_run;
  end if;
  perform restore.decide(v_run);
  perform restore.resolve(v_run);
  update restore.runs r
     set state = 'compared', version = restore.version(), counts = restore.count_up(p_run),
         approved_at = null
   where r.id = p_run
  returning r.counts into v_run.counts;
  return v_run.counts;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Writing
-- ---------------------------------------------------------------------------
-- The columns of a table that take part in a rule that two rows can't have the same value.
create function restore.unique_columns(p_table text) returns text[]
language sql stable set search_path = '' as $$
  select array_agg(distinct a.attname::text)
    from pg_catalog.pg_index i
    join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum > 0
   where i.indrelid = format('public.%I', p_table)::regclass and i.indisunique
     and (a.attnum = any (i.indkey::int2[])
          or exists (select 1 from pg_catalog.pg_depend d
                      where d.classid = 'pg_catalog.pg_class'::regclass and d.objid = i.indexrelid
                        and d.refobjid = i.indrelid and d.refobjsubid = a.attnum));
$$;

-- The rows of one table a restore writes, or with `p_back` the ones it takes back: what has to
-- be here now, and what comes in its place. `moves` is a row that gets another value of those
-- only one row may have: it is taken out first, so that two rows can swap.
create function restore.to_write(p_run uuid, p_table text, p_key text, p_back boolean)
returns table (row_key text, here text, have jsonb, want jsonb, moves boolean)
language sql stable set search_path = '' as $$
  with u as materialized (select restore.unique_columns(p_table) as names)
  select w.row_key, w.here, w.have, w.want,
         case when w.have is null or w.want is null then false
              else exists (select 1 from unnest(u.names) c where w.have->c is distinct from w.want->c) end
    from u cross join (select r.key as row_key, case when p_back then coalesce(r.put_key, r.key) else r.key end as here,
                 case when p_back then r.put else r.now end as have,
                 case when p_back then r.now else r.put end as want
            from restore.rows r
           where r.run_id = p_run and r.table_name = p_table and (p_key is null or r.key = p_key)
             and (r.put is not null or r.what = 'dropped') and r.what <> 'kept_after') w;
$$;

-- Writes one table, or only the row `p_key`. A row that isn't what it was when it was compared
-- stops the whole restore, which then starts over. A row that stays is changed in place, so
-- that whoever waits for it finds it, and new texts can come in meanwhile.
create function restore.put_rows(p_run uuid, p_table text, p_back boolean, p_key text default null) returns void
language plpgsql set search_path = '' set timezone = 'UTC' as $$
declare
  v_columns text;
  v_set text;
  v_whose text;
  v_expected integer;
  v_done integer;
  v_some integer;
begin
  select restore.whose(p_table, r.company_id) into v_whose from restore.runs r where r.id = p_run;
  select string_agg(format('%I', c), ', '), string_agg(format('%1$I = p.%1$I', c), ', ')
    into v_columns, v_set from unnest(restore.columns_of(p_table)) c;
  select count(*) into v_expected from restore.to_write(p_run, p_table, p_key, p_back) w where w.have is not null;
  if v_expected > 0 then
  execute format(
    'delete from public.%1$I t using restore.to_write($1, %1$L, $2, $3) w
      where w.have is not null and (w.want is null or w.moves) and %4$s and w.here = (%2$s) collate "C" and %3$s = w.have',
    p_table, restore.key_of(p_table), restore.record_of(p_table), v_whose) using p_run, p_key, p_back;
  get diagnostics v_done = row_count;
  execute format(
    'update public.%1$I t set %4$s
       from restore.to_write($1, %1$L, $2, $3) w cross join lateral jsonb_populate_record(null::public.%1$I, w.want) p
      where w.have is not null and w.want is not null and not w.moves
        and %5$s and w.here = (%2$s) collate "C" and %3$s = w.have',
    p_table, restore.key_of(p_table), restore.record_of(p_table), v_set, v_whose) using p_run, p_key, p_back;
  get diagnostics v_some = row_count;
  if v_done + v_some <> v_expected then
    raise exception 'restore: % changed while it was being restored', p_table using errcode = 'serialization_failure';
  end if;
  end if;
  execute format(
    'insert into public.%1$I (%2$s) overriding system value
     select %2$s from (select p.* from restore.to_write($1, %1$L, $2, $3) w, jsonb_populate_record(null::public.%1$I, w.want) p
      where w.want is not null and (w.have is null or w.moves)) p',
    p_table, v_columns) using p_run, p_key, p_back;
end $$;

-- Writes every table. Without `p_again`, the same value twice stops it: something came in
-- since the rows were compared. With it, and when taking back, a row that doesn't fit is left
-- as it is, and the rest of its table is still written.
create function restore.put_all(p_run uuid, p_back boolean, p_again boolean) returns void
language plpgsql set search_path = '' as $$
declare
  t record;
  k record;
begin
  for t in select r.table_name from restore.rows r
            where r.run_id = p_run and (r.put is not null or r.what = 'dropped') group by r.table_name
            -- In this order a conversation's labels go before it does. Only it says whose they are.
            order by r.table_name collate "C" loop
    begin
      perform restore.put_rows(p_run, t.table_name, p_back);
    exception when integrity_constraint_violation or data_exception then
      if sqlstate = '23505' and not p_again then raise; end if;
      for k in select r.key from restore.rows r
                where r.run_id = p_run and r.table_name = t.table_name and (r.put is not null or r.what = 'dropped')
                  and r.what <> 'kept_after'
                order by r.key loop
        begin
          perform restore.put_rows(p_run, t.table_name, p_back, k.key);
        exception when integrity_constraint_violation or data_exception then
          update restore.rows r set put = null, what = case when p_back then 'kept_after' else 'left_out' end
           where r.run_id = p_run and r.table_name = t.table_name and r.key = k.key;
        end;
      end loop;
    end;
  end loop;
end $$;

-- With the automatic reactions off, Postgres doesn't check that what a row points to is there,
-- nor that it is this company's. This does, for every row that was written. A link that may be
-- empty is emptied, and a row that can't be without its link goes.
create function restore.mend_links(p_run uuid, p_back boolean) returns void
language plpgsql set search_path = '' set timezone = 'UTC' as $$
declare
  k record;
  v_company uuid;
  v_written text;
  v_tables text[];
  v_left_out integer;
  v_some integer;
begin
  select r.company_id into v_company from restore.runs r where r.id = p_run;
  v_tables := array(select distinct r.table_name from restore.rows r
                     where r.run_id = p_run and (r.put is not null or r.what in ('dropped', 'kept_after')));
  v_written := case when p_back
    then 'case when r.what = ''kept_after'' then r.put_key when r.now is not null and (r.put is not null or r.what = ''dropped'') then r.key end'
    else 'case when r.put is not null then r.put_key end' end;
  loop
    v_left_out := 0;
    for k in
      select x.*, exists (select 1 from pg_catalog.pg_attribute a where a.attrelid = x.parent and a.attname = 'company_id'
                                                                    and not a.attisdropped) as has_company,
             -- A row that doesn't say whose it is may have got to another company's conversation.
             case when x.table_name in ('conversation_reads', 'conversation_tags') then 'true'
                  else restore.whose(x.table_name, v_company) end as whose
        from (
          select t.relname::text as table_name, p.oid::regclass as parent,
                 string_agg(format('p.%I = t.%I', b.attname, a.attname), ' and ') as joined,
                 string_agg(format('t.%I is not null', a.attname), ' and ') as filled,
                 string_agg(format('%I = null', a.attname), ', ')
                   filter (where not a.attnotnull and a.attname <> 'company_id') as emptied
            from pg_catalog.pg_constraint c
            join pg_catalog.pg_class t on t.oid = c.conrelid
            join pg_catalog.pg_class p on p.oid = c.confrelid
            cross join lateral unnest(c.conkey, c.confkey) u(here, there)
            join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = u.here
            join pg_catalog.pg_attribute b on b.attrelid = c.confrelid and b.attnum = u.there
           where c.contype = 'f' and c.connamespace = 'public'::regnamespace
           group by c.oid, t.relname, p.oid
          union all
          select 'attachments', format('public.%I', o.parent)::regclass, 'p.id = t.owner_id',
                 format('t.owner_type = %L', o.owner_type), null
            from (values ('note', 'messages'), ('task', 'tasks'), ('task_comment', 'task_comments')) o (owner_type, parent)
        ) x
       where x.table_name = any (v_tables)
    loop
      if k.has_company then k.joined := k.joined || ' and p.company_id = $2'; end if;
      -- The rows written here whose link leads nowhere.
      if k.emptied is not null then
        begin
          execute format(
            'update public.%1$I t set %2$s from restore.rows r
              where r.run_id = $1 and r.table_name = %1$L and %7$s = (%3$s) collate "C" and %8$s
                and %4$s and not exists (select 1 from %5$s p where %6$s) and $2 is not null',
            k.table_name, k.emptied, restore.key_of(k.table_name), k.filled, k.parent, k.joined, v_written, k.whose)
            using p_run, v_company;
          continue;
        exception when check_violation then null;
        end;
      end if;
      execute format(
        'with lost as (
           delete from public.%1$I t using restore.rows r
            where r.run_id = $1 and r.table_name = %1$L and %6$s = (%2$s) collate "C" and %7$s
              and %3$s and not exists (select 1 from %4$s p where %5$s) and $2 is not null
           returning r.key)
         update restore.rows r set put = null, what = ''left_out'' from lost
          where r.run_id = $1 and r.table_name = %1$L and r.key = lost.key',
        k.table_name, restore.key_of(k.table_name), k.filled, k.parent, k.joined, v_written, k.whose)
        using p_run, v_company;
      get diagnostics v_some = row_count;
      v_left_out := v_left_out + v_some;
    end loop;
    exit when v_left_out = 0;
  end loop;
end $$;

-- Lou's search learns of what changed, for a workspace that has it.
create function restore.tell_lou(p_run uuid) returns void
language sql set search_path = '' as $$
  with changed as (
    select x.company_id, m.kind, coalesce(r.put_key, r.key)::uuid as id,
           case m.table_name when 'messages' then exists (select 1 from public.messages s where s.id = coalesce(r.put_key, r.key)::uuid)
                             when 'tasks' then exists (select 1 from public.tasks s where s.id = coalesce(r.put_key, r.key)::uuid)
                             when 'contacts' then exists (select 1 from public.contacts s where s.id = coalesce(r.put_key, r.key)::uuid)
                             when 'calls' then exists (select 1 from public.calls s where s.id = coalesce(r.put_key, r.key)::uuid)
                             else exists (select 1 from public.task_comments s where s.id = coalesce(r.put_key, r.key)::uuid) end as there
      from restore.runs x
      join restore.rows r on r.run_id = x.id and r.put is not null
      join (values ('messages', 'message'), ('tasks', 'task'), ('contacts', 'contact'), ('calls', 'call'),
                   ('task_comments', 'task_comment')) m (table_name, kind) on m.table_name = r.table_name
     where x.id = p_run and exists (select 1 from lou_search.workspaces w where w.company_id = x.company_id)
  ), gone as (
    delete from lou_search.entries e using changed c
     where not c.there and e.company_id = c.company_id and e.kind = c.kind and e.source_id = c.id
  ), no_more as (
    delete from lou_search.todo d using changed c
     where not c.there and d.company_id = c.company_id and d.kind = c.kind and d.source_id = c.id
  )
  insert into lou_search.todo (company_id, kind, source_id)
  select c.company_id, c.kind, c.id from changed c where c.there
  on conflict (company_id, kind, source_id) do update set queued_at = clock_timestamp(), claimed_at = null, claim = null;
$$;

-- Writes everything, or nothing. It compares once more first. When the numbers aren't the ones
-- somebody approved, it writes nothing and says so: they have to look again.
create function restore.apply(p_run uuid) returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' set jit = off set work_mem = '32MB'
set enable_nestloop = off set lock_timeout = '5s' as $$
declare
  v_run restore.runs;
  v_counts jsonb;
  v_ended jsonb;
  v_some integer;
  t record;
begin
  select * into v_run from restore.runs r where r.id = p_run for update;
  if not found or v_run.state <> 'compared' then raise exception 'restore: % has no preview', p_run; end if;
  if v_run.approved_at is null then raise exception 'restore: nobody approved %', p_run; end if;
  if v_run.version is distinct from restore.version() then
    raise exception 'restore: the database changed since the preview of %', p_run using errcode = 'RS001';
  end if;

  for v_try in 1 .. 2 loop
    perform restore.decide(v_run);
    perform restore.resolve(v_run);
    v_counts := restore.count_up(p_run);
    if v_counts <> v_run.counts then
      update restore.runs r set counts = v_counts, approved_at = null where r.id = p_run;
      return jsonb_build_object('look_again', true, 'counts', v_counts);
    end if;
    -- No key of the company changes, so texts and calls go on coming in.
    perform 1 from public.companies c where c.id = v_run.company_id for no key update;
    if not found then raise exception 'restore: no such company'; end if;
    -- An old text that comes back must not notify anybody, start a timer or tell another program.
    perform set_config('session_replication_role', 'replica', true);
    begin
      perform restore.put_all(p_run, false, v_try = 2);
      exit;
    exception when serialization_failure or unique_violation then
      -- A text came in just now. Nothing was written yet, so compare again.
      perform set_config('session_replication_role', 'origin', true);
      if v_try = 2 then raise; end if;
    end;
  end loop;
  analyze restore.rows;
  perform restore.mend_links(p_run, false);

  -- A STOP from before counts again, and one given since still does.
  insert into public.opt_outs
  select p.* from restore.rows r, jsonb_populate_record(null::public.opt_outs, r.was) p
   where r.run_id = p_run and r.table_name = 'opt_outs'
  on conflict (company_id, phone_e164) do update set revoked_at = null, updated_at = now()
   where public.opt_outs.revoked_at is not null and excluded.revoked_at is null;

  insert into public.task_counters (company_id, last_number)
  select v_run.company_id, max(x.number) from public.tasks x where x.company_id = v_run.company_id
  having max(x.number) is not null
  on conflict (company_id) do update set last_number = greatest(public.task_counters.last_number, excluded.last_number);
  perform public.note_leader(m.company_id, m.user_id) from public.company_members m where m.company_id = v_run.company_id;
  perform restore.tell_lou(p_run);

  -- Exactly as it was written, so undoing can tell whether anybody changed it since.
  for t in select distinct r.table_name from restore.rows r where r.run_id = p_run and r.put is not null loop
    execute format(
      'update restore.rows r set put = %2$s from public.%1$I t
        where r.run_id = $1 and r.table_name = %1$L and r.put is not null and r.put_key = (%3$s) collate "C"
          and %4$s and r.put <> %2$s',
      t.table_name, restore.record_of(t.table_name), restore.key_of(t.table_name),
      restore.whose(t.table_name, v_run.company_id)) using p_run;
  end loop;
  perform set_config('session_replication_role', 'origin', true);

  -- Keys, webhooks, connected apps and calendars made since the break-in end, and so do the
  -- links a taken-over sign-in sent out. Undoing doesn't bring them back.
  v_ended := public.end_ways_in_since(v_run.company_id, v_run.broke_in_at);
  update public.public_links l set revoked_at = now(), revoke_reason = 'workspace_restored'
   where l.company_id = v_run.company_id and l.revoked_at is null and l.created_at >= v_run.broke_in_at
     and coalesce(l.created_by = any (restore.ours(v_run)), true);
  get diagnostics v_some = row_count;

  -- Nobody may have been erased meanwhile. From here on an erasure waits for this to end, and so
  -- does a text, which is why this comes last.
  perform 1 from public.contacts c where c.company_id = v_run.company_id for share;
  if exists (select 1 from public.contacts c
               join restore.rows r on r.run_id = p_run and r.table_name = 'contacts' and r.key = c.id::text
              where c.company_id = v_run.company_id and c.erasure_started_at is not null and r.what <> 'erased'
                and c.erasure_started_at is distinct from (r.now->>'erasure_started_at')::timestamptz) then
    raise exception 'restore: a customer of % was erased meanwhile', p_run using errcode = 'serialization_failure';
  end if;

  update restore.runs r
     set state = 'applied', applied_at = now(),
         counts = restore.count_up(p_run) || jsonb_build_object('ways_in', v_ended || jsonb_build_object('links', v_some))
   where r.id = p_run
  returning r.counts into v_counts;
  return v_counts;
end $$;

-- What taking back writes, when `p_live` is there now. A text, a reminder or a repeat that the
-- restore switched off stays off: nothing is sent by itself, in this direction either. What
-- was closed or in the Trash has as many days left as it had.
create function restore.quiet_back(p_table text, p_live jsonb, p_row jsonb, p_later interval) returns jsonb
language sql stable set search_path = '' as $$
  select x.record
         || case when p_table in ('messages', 'conversations', 'calls', 'scheduled_messages', 'appointment_reminder_rules',
                                  'quotes', 'payment_requests') then restore.quiet(p_table, x.record) else '{}' end
         || case when p_table = 'tasks' and p_live->'reminders_off' = 'true' then '{"reminders_off": true}' else '{}'::jsonb end
         || coalesce((select jsonb_object_agg(k, (p_row->>k)::timestamptz + p_later)
                        from unnest(array['deleted_at', 'purge_after', 'trashed_at', 'voicemail_deleted_at',
                                          'trashed_with_conversation_at', 'trashed_with_source_at']) k
                       where p_row->>k is not null and p_row->k is distinct from p_live->k), '{}')
    from (select restore.quiet_change(p_table, coalesce(p_live, '{}'), p_row)) x (record);
$$;

-- Gets the kept rows of a restore ready to be taken back. What somebody changed since stays, and
-- a migration since isn't such a change: a new column keeps its value, and one that is gone is left out.
create function restore.ready_to_undo(p_run restore.runs, p_erased uuid[]) returns void
language plpgsql set search_path = '' as $$
declare
  t record;
  v_gone text[];
  v_new text[];
  v_defaults text;
  v_numbers text[];
  v_conversations text[];
begin
  for t in select r.table_name, (array_agg(coalesce(r.put, r.now)))[1] as one from restore.rows r
            where r.run_id = p_run.id and (r.put is not null or r.what = 'dropped') group by r.table_name loop
    v_gone := array(select k from jsonb_object_keys(t.one) k where k <> all (restore.columns_of(t.table_name)));
    v_new := array(select k from unnest(restore.columns_of(t.table_name)) k where not t.one ? k);
    execute format(
      'update restore.rows r
          set put = l.record, now = (r.now - $3) || (select coalesce(jsonb_object_agg(k, l.record->k), ''{}'') from unnest($4) k)
         from (select (%2$s) collate "C" as key, %3$s as record from public.%1$I t where %4$s) l
        where r.run_id = $1 and r.table_name = $2 and r.put is not null and r.put_key = l.key
          and l.record - $4 = r.put - $3 and l.record <> r.put',
      t.table_name, restore.key_of(t.table_name), restore.record_of(t.table_name),
      restore.whose(t.table_name, p_run.company_id)) using p_run.id, t.table_name, v_gone, v_new;
    execute format(
      'update restore.rows r set what = ''kept_after'', put = null
        where r.run_id = $1 and r.table_name = %1$L and r.put is not null
          and not exists (select 1 from public.%1$I t where %4$s and r.put_key = (%2$s) collate "C" and %3$s = r.put)',
      t.table_name, restore.key_of(t.table_name), restore.record_of(t.table_name),
      restore.whose(t.table_name, p_run.company_id)) using p_run.id;
    if v_gone || v_new <> '{}' then
      select string_agg(format('%L, %s', a.attname, coalesce(pg_catalog.pg_get_expr(d.adbin, d.adrelid), 'null')), ', ')
        into v_defaults
        from pg_catalog.pg_attribute a
        left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
       where a.attrelid = format('public.%I', t.table_name)::regclass and a.attname = any (v_new);
      execute format(
        'update restore.rows r set now = jsonb_build_object(%s) || (r.now - $3)
          where r.run_id = $1 and r.table_name = $2 and r.what = ''dropped''', v_defaults)
        using p_run.id, t.table_name, v_gone;
    end if;
  end loop;

  -- Somebody who was erased stays erased, with everything that would name them again.
  select array_agg(distinct n.phone) into v_numbers from (
      select unnest(array[x.record->>'phone_e164', x.record->>'merged_phone_e164'])
        from restore.rows r cross join lateral unnest(array[r.was, r.now, r.put]) x (record)
       where r.run_id = p_run.id
         and case r.table_name when 'contacts' then r.key when 'contact_phones' then x.record->>'contact_id' end = any (p_erased::text[])
      union all
      select unnest(array[c.phone_e164, c.merged_phone_e164]) from public.contacts c where c.id = any (p_erased)) n (phone)
   where n.phone is not null
     and not exists (select 1 from public.contacts c left join public.contact_phones cp on cp.contact_id = c.id
                      where c.company_id = p_run.company_id and c.erasure_started_at is null
                        and n.phone in (c.phone_e164, cp.phone_e164));
  v_conversations := array(select c.id::text from public.conversations c
                            where c.company_id = p_run.company_id and c.contact_id = any (p_erased));
  update restore.rows r set what = 'kept_after', put = null
    from restore.tables x
   where r.run_id = p_run.id and x.name = r.table_name and r.now is not null and (r.put is not null or r.what = 'dropped')
     and ((r.table_name = 'contacts' and r.key = any (p_erased::text[]))
          or r.now->>'conversation_id' = any (v_conversations)
          or exists (select 1 from restore.links l where l.table_name = r.table_name and l.parent = 'contacts'
                                                     and r.now->>l.column_name = any (p_erased::text[]))
          or case when x.how = 'log' then exists (select 1 from unnest(v_numbers) n where strpos(r.now::text, n) > 0)
                  else exists (select 1 from jsonb_each_text(r.now) e where e.value = any (v_numbers)) end);

  update restore.rows r set now = restore.quiet_back(r.table_name, r.put, r.now, now() - p_run.applied_at)
   where r.run_id = p_run.id and r.now is not null and (r.put is not null or r.what = 'dropped');
end $$;

-- Takes a restore back, for seven days. What somebody changed or built on since then stays,
-- and the do-not-text list stays as long as it became.
create function restore.undo(p_run uuid) returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' set jit = off set work_mem = '32MB'
set enable_nestloop = off set lock_timeout = '5s' as $$
declare
  v_run restore.runs;
  l record;
  v_tables text[];
  v_some integer;
  v_all integer;
  v_erased uuid[];
begin
  select * into v_run from restore.runs r where r.id = p_run for update;
  if not found or v_run.state <> 'applied' then raise exception 'restore: % was not applied', p_run; end if;
  if v_run.undo_asked_at is null then raise exception 'restore: nobody asked to undo %', p_run; end if;
  if v_run.applied_at < now() - interval '7 days' or v_run.back_to < now() - interval '90 days' then raise exception 'restore: % is too old to undo', p_run; end if;
  perform 1 from public.companies c where c.id = v_run.company_id for no key update;

  v_erased := array(select c.id from public.contacts c where c.company_id = v_run.company_id and c.erasure_started_at is not null);
  perform restore.ready_to_undo(v_run, v_erased);
  -- A row that came back stays when something that stays points to it.
  loop
    v_all := 0;
    v_tables := array(select distinct r.table_name from restore.rows r
                       where r.run_id = p_run and r.put is not null and r.now is null);
    for l in
      select x.* from (
        select f.relname::text as table_name, p.relname::text as parent,
               string_agg(format('p.%I = t.%I', b.attname, a.attname), ' and ') as joined
          from pg_catalog.pg_constraint c
          join pg_catalog.pg_class f on f.oid = c.conrelid
          join pg_catalog.pg_class p on p.oid = c.confrelid
          cross join lateral unnest(c.conkey, c.confkey) u(here, there)
          join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = u.here
          join pg_catalog.pg_attribute b on b.attrelid = c.confrelid and b.attnum = u.there
         where c.contype = 'f' and c.connamespace = 'public'::regnamespace
         group by c.oid, f.relname, p.relname
        union all
        select 'attachments', k.parent, 'p.id = t.owner_id' from restore.links k
         where k.table_name = 'attachments' and k.column_name = 'owner_id') x
       where x.parent = any (v_tables)
    loop
      execute format(
        'update restore.rows r set what = ''kept_after'', put = null
           from public.%1$I p
          where r.run_id = $1 and r.table_name = %1$L and r.put is not null and r.now is null
            and r.put_key = (%2$s) collate "C"
            and exists (select 1 from public.%3$I t where %4$s
                           and not exists (select 1 from restore.rows q where q.run_id = $1 and q.table_name = %3$L
                                              and q.put is not null and q.now is null and q.put_key = (%5$s) collate "C"))',
        l.parent, replace(restore.key_of(l.parent), 't.', 'p.'), l.table_name, l.joined, restore.key_of(l.table_name))
        using p_run;
      get diagnostics v_some = row_count;
      v_all := v_all + v_some;
    end loop;
    exit when v_all = 0;
  end loop;

  perform set_config('session_replication_role', 'replica', true);
  perform restore.put_all(p_run, true, true);
  perform restore.mend_links(p_run, true);
  perform public.note_leader(m.company_id, m.user_id) from public.company_members m where m.company_id = v_run.company_id;
  perform restore.tell_lou(p_run);
  perform set_config('session_replication_role', 'origin', true);

  -- As in `apply`: nobody may have been erased meanwhile.
  perform 1 from public.contacts c where c.company_id = v_run.company_id for share;
  if exists (select 1 from public.contacts c where c.company_id = v_run.company_id and c.erasure_started_at is not null
                and c.id <> all (v_erased)
                -- Somebody the restore brought back is erased again by this.
                and not exists (select 1 from restore.rows r where r.run_id = p_run and r.table_name = 'contacts' and r.key = c.id::text
                                   and r.put is not null and r.now->>'erasure_started_at' is not null)) then
    raise exception 'restore: a customer of % was erased meanwhile', p_run using errcode = 'serialization_failure';
  end if;

  update restore.runs r set state = 'undone', undone_at = now() where r.id = p_run;
  return restore.count_up(p_run);
end $$;

-- Forgets what was read: seven days after a restore, and a preview nobody used after thirty.
-- Nothing older than ninety days is kept either way, which is what we promise of backups.
create function restore.tidy() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  with old as (
    update restore.runs r set state = case when r.state in ('reading', 'compared') then 'dropped' else r.state end
     where (r.state = 'applied' and r.applied_at < now() - interval '7 days')
        or r.state = 'undone'
        or (r.state in ('reading', 'compared', 'dropped') and r.created_at < now() - interval '30 days')
        or r.back_to < now() - interval '90 days'
    returning r.id)
  delete from restore.rows x using old where x.run_id = old.id;
  get diagnostics v_count = row_count;
  delete from restore.marks m using restore.runs r
   where r.id = m.run_id and not exists (select 1 from restore.rows x where x.run_id = r.id);
  delete from restore.twins w using restore.runs r
   where r.id = w.run_id and not exists (select 1 from restore.rows x where x.run_id = r.id);
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Who may run it
-- ---------------------------------------------------------------------------
-- The restore job signs in as this role. It can run the steps of a restore that somebody
-- started, and read or write no table. It can't start or approve one, or decide to undo it.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'restore_job') then
    create role restore_job nologin noinherit nobypassrls;
  end if;
  -- At Amazon it signs in with a token that lasts fifteen minutes, and has no password.
  if exists (select 1 from pg_roles where rolname = 'rds_iam') then
    alter role restore_job login;
    grant rds_iam to restore_job;
  end if;
end $$;
alter role restore_job connection limit 3;

revoke all on all tables in schema restore from public, anon, authenticated, service_role;
revoke all on all functions in schema restore from public, anon, authenticated, service_role;
grant usage on schema restore to restore_job;
grant execute on function
  restore.what_next(uuid, text), restore.opened(uuid, timestamptz), restore.migrations_missing(text[]),
  restore.caught_up(uuid, text), restore.ended(uuid, text),
  restore.to_read(uuid), restore.take(uuid, text, jsonb), restore.compare(uuid),
  restore.apply(uuid), restore.undo(uuid), restore.tidy()
  to restore_job;
