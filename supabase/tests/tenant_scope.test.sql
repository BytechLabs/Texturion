-- ===========================================================================
-- #347 — the schema half of the tenant-scope mechanism.
--
-- `apps/api/src/db-scope.test.ts` scans every query site and requires a
-- company scope, a named rule, or an entry in an allow-list. It works off two
-- hardcoded lists: which tables are tenant-scoped, and which of those allow a
-- NULL `company_id`.
--
-- A hardcoded list has exactly one failure mode, and it is silent: the
-- database grows a tenant table the list does not know, so every query against
-- it is exempt from the whole check and nobody is told. This file is what
-- makes that impossible — the lists are asserted against the live schema, so
-- a new tenant table fails CI until the scanner knows about it.
--
-- The second assertion matters more than it looks. The scanner exempts
-- INSERT/UPSERT on the grounds that Postgres itself rejects a row with no
-- `company_id`. That is only true while the column stays NOT NULL. If one is
-- ever made nullable, the exemption silently becomes a hole, and this is the
-- only place that would notice.
-- ===========================================================================

\set ON_ERROR_STOP on

begin;

-- ===========================================================================
-- TS-1. The scanner's tenant-table list matches the schema, both ways.
-- ===========================================================================
do $$
declare
  known text[] := array[
    'attachments', 'audit_log', 'billing_disputes', 'blocked_senders', 'bulk_contact_notices',
    'call_member_legs',
    'call_records', 'calls', 'cancellation_reasons',
    'company_ai_settings', 'company_ai_usage',
    'company_members', 'company_modules', 'contact_consent_events',
    'contacts', 'contact_tags', 'conversation_events', 'conversation_member_prefs',
    'conversation_snoozes',
    -- #247: the cached thread catch-up, which paraphrases a customer's own
    -- messages.
    'conversation_summaries', 'conversation_unread_basis',
    'conversations', 'data_exports', 'delete_counts', 'egress_events', 'email_ledger',
    'grace_notices', 'high_priority_push_budget', 'high_priority_push_days',
    'inbound_notification_days', 'invites', 'job_ratings',
    'member_telephony_credentials',
    'message_attachments', 'message_mentions', 'messages',
    'messaging_registrations', 'notification_prefs', 'notification_read_items',
    'not_me_links', 'notification_reads', 'number_access', 'number_port_outs', 'opt_outs',
    'outbound_call_authorizations', 'outbound_dial_leases', 'realtime_topic_seq',
    'alert_escalations',
    'contact_addresses', 'contact_field_defs', 'contact_phones',
    'pending_notifications',
    'appointment_reminder_rules', 'on_call_shifts',
    -- D368: the list of who is rung, as Lou reads it. A view, and only Lou's role may read it.
    'on_call_rota',
    'feature_flag_overrides', 'number_health',
    'retention_notices', 'prepayments', 'referrals', 'saved_views',
    'scheduled_messages',
    'ownership_confirmations', 'ownership_transfers', 'phone_numbers',
    'public_links',
    'port_requests', 'provider_costs', 'tags', 'task_map_rows', 'tasks',
    'template_uses',
    'templates', 'text_enablement_orders', 'usage_alerts', 'usage_events',
    'voicemail_greetings',
    -- #232: the website widget's verification codes.
    'widget_verifications', 'workspace_leaders',
    'calendar_feed_tokens',
    'calendar_connections', 'oauth_states', 'webhook_subscriptions',
    'task_calendar_links', 'calendar_outbox', 'calendar_reminder_replans', 'calendar_attention_notices',
    -- D221: which booking became which calendar event.
    'calendar_visit_events', 'calendar_visit_syncs',
    -- #689 E: a task's history and its comments.
    'task_events', 'task_comments',
    'record_activity',
    -- #693: a task's labels, and a repeating job's rule and template.
    'task_tags', 'task_series',
    -- #689 D: who follows a task, and the push collapse windows.
    'task_subscribers', 'task_notify_windows',
    -- #689 C: which members are on a task. References only.
    'task_assignees', 'task_schedule_blocks', 'member_time_off', 'visit_offers',
    -- D301: one round of the front desk's questions.
    'front_desk_runs',
    -- #690: references, relations and the task counter.
    'record_references', 'task_links', 'task_counters',
    'lead_sources',
    -- #224: text-to-pay.
    'payment_requests', 'stripe_connect_accounts',
    -- #243: where a workspace wants to be told, and every attempt to tell it.
    'webhook_endpoints', 'webhook_deliveries', 'webhook_disable_emails',
    'state_transition_outbox',
    -- #243: the workspace's own API credentials.
    'api_keys',
    -- #287: the quote itself.
    'quotes',
    -- D275: a workspace's own apps, its connections to apps, and limits set for it.
    'company_apps', 'app_connections', 'app_connection_numbers', 'app_limit_rows',
    -- D275: the request behind a press on Allow, and the tokens a connection carries.
    'app_allow_requests', 'app_tokens',
    -- D275: how much of a daily or hourly limit a workspace, an app or a person used.
    'app_counts',
    -- D275: who is still to be told about a press on Allow.
    'app_connection_notices'
  ];
  actual text[];
  missing text;
  extra text;
begin
  select coalesce(array_agg(distinct c.table_name order by c.table_name), '{}')
    into actual
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema and t.table_name = c.table_name
   where c.table_schema = 'public'
     and c.column_name = 'company_id'
     -- Views count: they are query targets too, and a read through one leaks
     -- exactly as much as a read through the table under it.
     and t.table_type in ('BASE TABLE', 'VIEW');

  select string_agg(name, ', ') into missing
    from unnest(actual) name where name <> all(known);
  if missing is not null then
    raise exception
      'TS-1 FAILED: tenant table(s) the query scanner does not know about: %. '
      'Every query against them is currently EXEMPT from the #347 scope check, '
      'silently. Add them to TENANT_TABLES in apps/api/src/db-scope.test.ts '
      'and to the list here.', missing;
  end if;

  select string_agg(name, ', ') into extra
    from unnest(known) name where name <> all(actual);
  if extra is not null then
    raise exception
      'TS-1 FAILED: the scanner lists table(s) that no longer carry company_id: %. '
      'Either the column was dropped (and those queries need a different '
      'scope), or the list is stale.', extra;
  end if;
end $$;

-- ===========================================================================
-- TS-2. company_id is NOT NULL everywhere the scanner assumes it is.
--
--       This is the load-bearing assertion behind the INSERT exemption: the
--       scanner does not check inserts for a scope because the database
--       refuses one without it. Make a column nullable and that reasoning
--       evaporates without a single test failing anywhere else.
-- ===========================================================================
do $$
declare
  -- BASE TABLES only. `task_map_rows` is a VIEW: it carries no constraints at
  -- all, so it cannot participate in the NOT NULL argument. The scanner lists
  -- it in NULLABLE_SCOPE anyway, which is the conservative direction — writes
  -- through it get checked rather than exempted.
  known_nullable text[] := array[
    -- app_allow_requests: the workspace is picked at the press on Allow, not before.
    -- app_limit_rows: a limit set for everyone or for a plan belongs to no workspace.
    'app_allow_requests', 'app_limit_rows', 'billing_disputes', 'number_port_outs'
  ];
  actual_nullable text[];
  newly_nullable text;
  now_not_null text;
begin
  select coalesce(array_agg(distinct c.table_name order by c.table_name), '{}')
    into actual_nullable
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema and t.table_name = c.table_name
   where c.table_schema = 'public'
     and c.column_name = 'company_id'
     and c.is_nullable = 'YES'
     and t.table_type = 'BASE TABLE';

  select string_agg(name, ', ') into newly_nullable
    from unnest(actual_nullable) name where name <> all(known_nullable);
  if newly_nullable is not null then
    raise exception
      'TS-2 FAILED: company_id became NULLABLE on %. The #347 scanner exempts '
      'INSERT/UPSERT on the grounds that Postgres rejects an unscoped row — '
      'which is no longer true for these. Either restore NOT NULL, or add them '
      'to NULLABLE_SCOPE in apps/api/src/db-scope.test.ts so their inserts are '
      'checked.', newly_nullable;
  end if;

  select string_agg(name, ', ') into now_not_null
    from unnest(known_nullable) name where name <> all(actual_nullable);
  if now_not_null is not null then
    raise exception
      'TS-2 FAILED: % now has company_id NOT NULL, so it should be removed '
      'from NULLABLE_SCOPE — leaving it there needlessly narrows the check.',
      now_not_null;
  end if;
end $$;

-- ===========================================================================
-- TS-3. The RLS posture SPEC describes is real, whatever it is worth.
--
--       #347's point is that RLS is NOT defence-in-depth against a handler
--       bug, because the Worker's key is BYPASSRLS. That argument is only
--       coherent while the OTHER half — deny-by-default with no end-user
--       grants — actually holds. If a policy ever granted `authenticated`
--       access to a tenant table, the posture would be neither layer.
-- ===========================================================================
do $$
declare
  granted text;
  policied text;
begin
  select string_agg(distinct table_name || ':' || grantee, ', ') into granted
    from information_schema.role_table_grants
   where table_schema = 'public'
     and grantee in ('anon', 'authenticated')
     and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE');
  if granted is not null then
    raise exception
      'TS-3 FAILED: end-user role(s) hold table privileges: %. The deny-by-'
      'default posture is the one thing RLS genuinely buys here.', granted;
  end if;

  -- A policy naming an end-user role would only matter if a grant existed,
  -- but its presence means somebody believed end-user access was intended.
  select string_agg(distinct tablename || ':' || policyname, ', ') into policied
    from pg_policies
   where schemaname = 'public'
     and (roles::text[] && array['anon', 'authenticated'])
     -- The one deliberate exception: realtime broadcast topic authorization.
     and tablename not in ('messages');
  if policied is not null then
    raise notice
      'TS-3 NOTE: policies naming end-user roles exist (harmless without a '
      'grant, but worth a look): %', policied;
  end if;
end $$;

\echo 'tenant_scope.test.sql: TS-1..TS-3 PASSED'

rollback;
