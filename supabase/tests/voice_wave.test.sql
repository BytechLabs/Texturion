-- FEATURE-GAPS BUILD-NOW voice wave — schema + function assertion suite for the
-- missed-call text-back (Step 1) and keep-your-number text-enablement.
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/voice_wave.test.sql
-- The whole suite runs in one transaction and ROLLS BACK — it never pollutes
-- the local database. Self-contained fixtures with a distinct 'v' id space.
--   owner   = facade00-0000-4000-8000-000000000001
--   company = facade00-0000-4000-8000-000000000002
--   number  = facade00-0000-4000-8000-000000000003

\set ON_ERROR_STOP on

begin;

-- ===========================================================================
-- VW-1. phone_numbers gains voice_connection_id (text NULL) + voice_enabled
--       (bool NOT NULL default false).
-- ===========================================================================
do $$
declare vc_null boolean; ve_type text; ve_null boolean; ve_default text;
begin
  select is_nullable='YES' into vc_null from information_schema.columns
  where table_schema='public' and table_name='phone_numbers' and column_name='voice_connection_id';
  if vc_null is null then raise exception 'VW-1 FAILED: phone_numbers.voice_connection_id missing'; end if;
  if vc_null is distinct from true then raise exception 'VW-1 FAILED: voice_connection_id must be NULLable'; end if;

  select data_type, is_nullable='YES', column_default into ve_type, ve_null, ve_default
  from information_schema.columns
  where table_schema='public' and table_name='phone_numbers' and column_name='voice_enabled';
  if ve_type is null then raise exception 'VW-1 FAILED: phone_numbers.voice_enabled missing'; end if;
  if ve_type is distinct from 'boolean' then raise exception 'VW-1 FAILED: voice_enabled is % (want boolean)', ve_type; end if;
  if ve_null is distinct from false then raise exception 'VW-1 FAILED: voice_enabled must be NOT NULL'; end if;
  if ve_default not like '%false%' then raise exception 'VW-1 FAILED: voice_enabled default is % (want false)', ve_default; end if;

  raise notice 'VW-1 PASSED: phone_numbers voice columns present';
end $$;

-- ===========================================================================
-- VW-2. companies gains mctb_enabled (bool NOT NULL default false) +
--       mctb_message (text NULL). (D43 DELETED forward_to_cell — the browser
--       is the phone; there is no cell to forward to.)
-- ===========================================================================
do $$
declare me_type text; me_null boolean; me_default text; mm_null boolean; fc_present int;
begin
  select data_type, is_nullable='YES', column_default into me_type, me_null, me_default
  from information_schema.columns
  where table_schema='public' and table_name='companies' and column_name='mctb_enabled';
  if me_type is null then raise exception 'VW-2 FAILED: companies.mctb_enabled missing'; end if;
  if me_type is distinct from 'boolean' then raise exception 'VW-2 FAILED: mctb_enabled is % (want boolean)', me_type; end if;
  if me_null is distinct from false then raise exception 'VW-2 FAILED: mctb_enabled must be NOT NULL'; end if;
  if me_default not like '%false%' then raise exception 'VW-2 FAILED: mctb_enabled default is % (want false)', me_default; end if;

  select is_nullable='YES' into mm_null from information_schema.columns
  where table_schema='public' and table_name='companies' and column_name='mctb_message';
  if mm_null is null then raise exception 'VW-2 FAILED: companies.mctb_message missing'; end if;
  if mm_null is distinct from true then raise exception 'VW-2 FAILED: mctb_message must be NULLable'; end if;

  -- D43: forward_to_cell was DROPPED — it must NOT exist.
  select count(*) into fc_present from information_schema.columns
  where table_schema='public' and table_name='companies' and column_name='forward_to_cell';
  if fc_present is distinct from 0 then raise exception 'VW-2 FAILED: companies.forward_to_cell should be DROPPED (D43)'; end if;

  raise notice 'VW-2 PASSED: companies mctb columns present, forward_to_cell dropped';
end $$;

-- ===========================================================================
-- VW-3. D43 Calls v2 columns on companies: voicemail_greeting, call_screening
--       (off|flag|divert), cnam_display_name (<=15 alnum+space CHECK),
--       caller_id_lookup (bool NOT NULL default true).
-- ===========================================================================
do $$
declare cs_default text; cil_type text; cil_null boolean; ok boolean := false;
begin
  if not exists (select 1 from information_schema.columns
    where table_schema='public' and table_name='companies' and column_name='voicemail_greeting') then
    raise exception 'VW-3 FAILED: companies.voicemail_greeting missing';
  end if;

  select column_default into cs_default from information_schema.columns
  where table_schema='public' and table_name='companies' and column_name='call_screening';
  if cs_default is null then raise exception 'VW-3 FAILED: companies.call_screening missing'; end if;

  select data_type, is_nullable='YES' into cil_type, cil_null from information_schema.columns
  where table_schema='public' and table_name='companies' and column_name='caller_id_lookup';
  if cil_type is null then raise exception 'VW-3 FAILED: companies.caller_id_lookup missing'; end if;
  if cil_type is distinct from 'boolean' then raise exception 'VW-3 FAILED: caller_id_lookup is % (want boolean)', cil_type; end if;
  if cil_null is distinct from false then raise exception 'VW-3 FAILED: caller_id_lookup must be NOT NULL'; end if;

  -- The CNAM display-name CHECK rejects a >15-char / non-alnum value.
  begin
    insert into auth.users (id, email) values ('deadbeef-0000-4000-8000-000000000009', 'x@vw.test');
    insert into public.companies
      (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, cnam_display_name)
    values ('deadbeef-0000-4000-8000-00000000000a', 'Bad', 'deadbeef-0000-4000-8000-000000000009',
            'CA', '416', now(), 'WAY TOO LONG A NAME!!'); -- >15 + punctuation
    raise exception 'VW-3 FAILED: bad cnam_display_name was accepted';
  exception when check_violation then ok := true;
  end;
  if ok is distinct from true then raise exception 'VW-3 FAILED: expected a check_violation on cnam_display_name'; end if;
  raise notice 'VW-3 PASSED: D43 calls columns present + cnam_display_name CHECK enforced';
end $$;

-- ===========================================================================
-- VW-4. enum additions: number_source 'hosted' + conversation_event_type
--       'missed_call'.
-- ===========================================================================
do $$
declare ns text[]; ce text[];
begin
  select array_agg(e.enumlabel::text) into ns
  from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='number_source';
  if not ('hosted' = any(ns)) then raise exception 'VW-4 FAILED: number_source missing hosted'; end if;

  select array_agg(e.enumlabel::text) into ce
  from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='conversation_event_type';
  if not ('missed_call' = any(ce)) then raise exception 'VW-4 FAILED: conversation_event_type missing missed_call'; end if;
  raise notice 'VW-4 PASSED: hosted + missed_call enum values present';
end $$;

-- ===========================================================================
-- VW-5. text_enablement_orders table + status enum + service-role grant.
-- ===========================================================================
do $$
declare n int; has_rls boolean;
begin
  select count(*) into n from information_schema.tables
   where table_schema='public' and table_name='text_enablement_orders';
  if n is distinct from 1 then raise exception 'VW-5 FAILED: text_enablement_orders table missing'; end if;

  select relrowsecurity into has_rls from pg_class
   where oid = 'public.text_enablement_orders'::regclass;
  if has_rls is distinct from true then raise exception 'VW-5 FAILED: RLS not enabled on text_enablement_orders'; end if;

  perform 1 from pg_type where typname='text_enablement_status';
  if not found then raise exception 'VW-5 FAILED: text_enablement_status enum missing'; end if;

  raise notice 'VW-5 PASSED: text_enablement_orders present + RLS on';
end $$;

-- ===========================================================================
-- VW-6. claim_missed_call_text + claim_text_enablement_slot are
--       service-role-only (EXECUTE revoked from public/anon/authenticated).
-- ===========================================================================
do $$
declare fn text; leaked text;
begin
  foreach fn in array array['claim_missed_call_text','claim_text_enablement_slot'] loop
    select string_agg(distinct r.rolname, ',') into leaked
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    cross join lateral aclexplode(p.proacl) a
    join pg_roles r on r.oid=a.grantee
    where n.nspname='public' and p.proname=fn and a.privilege_type='EXECUTE'
      and r.rolname in ('public','anon','authenticated');
    if leaked is not null then raise exception 'VW-6 FAILED: % leaked EXECUTE to %', fn, leaked; end if;
  end loop;
  raise notice 'VW-6 PASSED: voice-wave claim_* are service-role-only';
end $$;

-- ===========================================================================
-- Fixtures for the behavioural function tests.
-- ===========================================================================
insert into auth.users (id, email, raw_user_meta_data)
values ('facade00-0000-4000-8000-000000000001', 'owner@vw.test',
        '{"display_name":"VW Owner"}'::jsonb);

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values ('facade00-0000-4000-8000-000000000002', 'VW Plumbing',
        'facade00-0000-4000-8000-000000000001', 'CA', '416', now(),
        'active', 'starter');

insert into public.company_members (company_id, user_id, role)
values ('facade00-0000-4000-8000-000000000002',
        'facade00-0000-4000-8000-000000000001', 'owner');

insert into public.phone_numbers (id, company_id, status, provisioning_key, country, number_e164)
values ('facade00-0000-4000-8000-000000000003', 'facade00-0000-4000-8000-000000000002',
        'active', 'cs_vw_1', 'CA', '+14165550100');

-- ===========================================================================
-- VW-7. claim_missed_call_text — happy path for a BRAND-NEW caller (no prior
--       contact/conversation): threads the caller, inserts a queued outbound,
--       stamps last_auto_reply_at, logs a missed_call event with the call_id.
-- ===========================================================================
do $$
declare
  res jsonb; conv_id uuid; msg_id uuid; la timestamptz; ev int; contact_n int;
begin
  res := public.claim_missed_call_text(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14165559000', 'call-sess-1',
    'Sorry we missed your call — reply to book.', 1, 10800);
  if res ? 'skipped' then raise exception 'VW-7 FAILED: unexpected skip %', res->>'skipped'; end if;

  conv_id := (res->>'conversation_id')::uuid;
  msg_id  := (res->'message'->>'id')::uuid;
  if conv_id is null or msg_id is null then raise exception 'VW-7 FAILED: no conv/message'; end if;
  if (res->>'created_conversation')::boolean is not true then
    raise exception 'VW-7 FAILED: expected created_conversation=true for a new caller';
  end if;

  -- The caller was upserted as a contact.
  select count(*) into contact_n from public.contacts
   where company_id='facade00-0000-4000-8000-000000000002' and phone_e164='+14165559000';
  if contact_n is distinct from 1 then raise exception 'VW-7 FAILED: caller contact not created'; end if;
  if not exists (
    select 1 from public.contact_consent_events
     where company_id = 'facade00-0000-4000-8000-000000000002'
       and phone_e164 = '+14165559000' and source = 'inbound_call' and state = 'implied'
  ) then
    raise exception 'VW-7 FAILED: missed caller consent should be implied inbound_call';
  end if;

  -- Queued outbound row, attributed to the owner (outbound actor CHECK).
  perform 1 from public.messages
   where id=msg_id and direction='outbound' and status='queued'
     and sent_by_user_id='facade00-0000-4000-8000-000000000001'
     and body like 'Sorry we missed%';
  if not found then raise exception 'VW-7 FAILED: queued outbound not written correctly'; end if;

  -- #725: written by the owner's name, but by a machine, and it says which.
  perform 1 from public.messages
   where id=msg_id and automated and automation='missed_call_text';
  if not found then raise exception 'VW-7 FAILED: the text-back is not marked as the missed-call automation'; end if;

  select last_auto_reply_at into la from public.conversations where id=conv_id;
  if la is null then raise exception 'VW-7 FAILED: last_auto_reply_at not stamped'; end if;

  select count(*) into ev from public.conversation_events
   where conversation_id=conv_id and type='missed_call' and actor_user_id is null
     and payload->>'call_id'='call-sess-1';
  if ev is distinct from 1 then raise exception 'VW-7 FAILED: expected 1 missed_call event, got %', ev; end if;

  raise notice 'VW-7 PASSED: claim_missed_call_text threads a new caller + texts back';
end $$;

-- ===========================================================================
-- VW-8. claim_missed_call_text — IDEMPOTENCY + REPLAY-HEAL: a retried webhook
--       for the SAME call_id never double-texts. While the claimed text is
--       still undispatched (queued, no telnyx id) the retry hands the SAME row
--       back (replayed=true) so the sweeper can re-dispatch a claim-then-crash;
--       once Telnyx accepted it, the retry is a bare 'duplicate'. Replays have
--       ZERO threading side effects (checked before any write).
-- ===========================================================================
do $$
declare
  res jsonb; msg_n int; ev_n int; conv_id uuid; first_msg uuid; closed timestamptz;
begin
  -- (a) Retry while the VW-7 claim's text is still 'queued' (no telnyx id):
  -- the replay-heal returns the SAME message row, replayed=true — never a new
  -- message, never a new event.
  res := public.claim_missed_call_text(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14165559000', 'call-sess-1', 'dup', 1, 10800);
  if res ? 'skipped' then
    raise exception 'VW-8 FAILED: undispatched retry should replay, got %', res;
  end if;
  if (res->>'replayed')::boolean is not true then
    raise exception 'VW-8 FAILED: expected replayed=true, got %', res;
  end if;
  first_msg := (res->'message'->>'id')::uuid;
  conv_id   := (res->>'conversation_id')::uuid;

  select count(*) into msg_n from public.messages m
   join public.conversations c on c.id=m.conversation_id
   join public.contacts ct on ct.id=c.contact_id
   where ct.phone_e164='+14165559000' and m.direction='outbound';
  if msg_n is distinct from 1 then raise exception 'VW-8 FAILED: expected exactly 1 text, got %', msg_n; end if;
  perform 1 from public.messages where id=first_msg and status='queued';
  if not found then raise exception 'VW-8 FAILED: replay must hand back the original queued row'; end if;

  -- (b) Once Telnyx accepted the text, the retry is a bare 'duplicate' — and
  -- it must NOT touch threading state (a conversation the crew closed since
  -- stays closed; checked-before-any-write is the contract).
  update public.messages set telnyx_message_id='tx-vw-1', status='sent' where id=first_msg;
  update public.conversations set status='closed', closed_at=now() where id=conv_id;

  res := public.claim_missed_call_text(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14165559000', 'call-sess-1', 'dup', 1, 10800);
  if res->>'skipped' is distinct from 'duplicate' then
    raise exception 'VW-8 FAILED: dispatched retry expected duplicate, got %', res;
  end if;

  select closed_at into closed from public.conversations where id=conv_id;
  if closed is null then
    raise exception 'VW-8 FAILED: a duplicate replay resurrected a closed conversation';
  end if;
  -- Restore the open conversation so VW-9's throttle check still applies.
  update public.conversations set status='open', closed_at=null where id=conv_id;

  select count(*) into ev_n from public.conversation_events
   where type='missed_call' and payload->>'call_id'='call-sess-1';
  if ev_n is distinct from 1 then raise exception 'VW-8 FAILED: expected exactly 1 missed_call event, got %', ev_n; end if;

  raise notice 'VW-8 PASSED: a retried call never double-texts (replay-heal + duplicate)';
end $$;

-- ===========================================================================
-- VW-9. claim_missed_call_text — throttle: a DIFFERENT call within the window
--       to the same caller/conversation is throttled (one auto-text per window).
-- ===========================================================================
do $$
declare res jsonb;
begin
  res := public.claim_missed_call_text(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14165559000', 'call-sess-2', 'again', 1, 10800);
  if res->>'skipped' is distinct from 'throttled' then
    raise exception 'VW-9 FAILED: expected throttled, got %', res;
  end if;
  raise notice 'VW-9 PASSED: a second missed call within the window is throttled';
end $$;

-- ===========================================================================
-- VW-10. claim_missed_call_text — opt-out: never texts an opted-out caller.
-- ===========================================================================
do $$
declare res jsonb;
begin
  insert into public.opt_outs (company_id, phone_e164, source)
  values ('facade00-0000-4000-8000-000000000002', '+14165559111', 'manual');
  res := public.claim_missed_call_text(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14165559111', 'call-sess-3', 'blocked', 1, 10800);
  if res->>'skipped' is distinct from 'recipient_opted_out' then
    raise exception 'VW-10 FAILED: expected recipient_opted_out, got %', res;
  end if;
  raise notice 'VW-10 PASSED: opted-out caller is never texted';
end $$;

do $$
declare
  v_company_id constant uuid := 'facade00-0000-4000-8000-000000000002';
  v_line_id constant uuid := 'facade00-0000-4000-8000-000000000003';
  v_caller constant text := '+14165559000';
  v_message_id uuid;
  v_result jsonb;
begin
  v_result := public.claim_missed_call_text(
    v_company_id, v_line_id, v_caller, 'call-hint-replay', 'Call us back.', 1, 0);
  v_message_id := (v_result->'message'->>'id')::uuid;
  if v_message_id is null then
    raise exception 'Expected a queued text before recording the hint, got %', v_result;
  end if;

  update public.conversations set opt_out_hint_at = now()
   where company_id = v_company_id and contact_phone_e164 = v_caller;
  v_result := public.claim_missed_call_text(
    v_company_id, v_line_id, v_caller, 'call-hint-replay', 'Call us back.', 1, 0);
  if v_result->>'skipped' is distinct from 'opt_out_unresolved' then
    raise exception 'Open hint should block replay, got %', v_result;
  end if;
  v_result := public.claim_missed_call_text(
    v_company_id, v_line_id, v_caller, 'call-hint-new', 'Call us back.', 1, 0);
  if v_result->>'skipped' is distinct from 'opt_out_unresolved' then
    raise exception 'Open hint should block a new text, got %', v_result;
  end if;
  update public.messages set status = 'failed' where id = v_message_id;
  v_result := public.claim_message_retry(v_company_id, v_message_id, 1);
  if v_result->>'error' is distinct from 'opt_out_unresolved' then
    raise exception 'Open hint should block a queued automatic retry, got %', v_result;
  end if;
end $$;

-- ===========================================================================
-- VW-11. claim_text_enablement_slot — creates a source='hosted' phone_numbers
--        row + a text_enablement_orders row; idempotent on the provisioning_key.
-- ===========================================================================
do $$
declare res jsonb; num_id uuid; ord_id uuid; res2 jsonb; n int;
begin
  -- Pro allowance (2): the fixture has 1 active number, so a hosted number is
  -- the 2nd slot and is created.
  res := public.claim_text_enablement_slot(
    'facade00-0000-4000-8000-000000000002', 'te-key-1',
    '+14165558000', 'CA', 2);
  if res->>'outcome' is distinct from 'created' then
    raise exception 'VW-11 FAILED: expected created, got %', res->>'outcome';
  end if;
  num_id := (res->'number'->>'id')::uuid;
  ord_id := (res->'order'->>'id')::uuid;

  perform 1 from public.phone_numbers
   where id=num_id and source='hosted' and status='provisioning'
     and number_e164 is null and requested_number_e164='+14165558000';
  if not found then raise exception 'VW-11 FAILED: hosted phone_numbers row wrong'; end if;

  perform 1 from public.text_enablement_orders
   where id=ord_id and status='pending' and phone_e164='+14165558000';
  if not found then raise exception 'VW-11 FAILED: text_enablement_orders row wrong'; end if;

  -- Idempotent replay on the same key → exists, no new rows.
  res2 := public.claim_text_enablement_slot(
    'facade00-0000-4000-8000-000000000002', 'te-key-1',
    '+14165558000', 'CA', 2);
  if res2->>'outcome' is distinct from 'exists' then
    raise exception 'VW-11 FAILED: replay expected exists, got %', res2->>'outcome';
  end if;
  select count(*) into n from public.text_enablement_orders where provisioning_key='te-key-1';
  if n is distinct from 1 then raise exception 'VW-11 FAILED: replay created a duplicate order'; end if;

  raise notice 'VW-11 PASSED: claim_text_enablement_slot creates hosted rows + idempotent';
end $$;

-- ===========================================================================
-- VW-12. claim_text_enablement_slot — plan_limit: a company already at its
--        number allowance cannot text-enable another.
-- ===========================================================================
do $$
declare res jsonb;
begin
  -- The starter fixture already holds 1 active number + 1 hosted (VW-11) = 2
  -- non-released; p_max_numbers=1 → plan_limit.
  res := public.claim_text_enablement_slot(
    'facade00-0000-4000-8000-000000000002', 'te-key-2',
    '+14165557000', 'CA', 1);
  if res->>'outcome' is distinct from 'plan_limit' then
    raise exception 'VW-12 FAILED: expected plan_limit, got %', res->>'outcome';
  end if;
  raise notice 'VW-12 PASSED: text-enablement respects the plan number cap';
end $$;

-- ===========================================================================
-- VW-13. claim_text_enablement_slot — number_taken: a number already live on
--        Loonext (any tenant — here the company's own active number) is a
--        first-class 'number_taken' outcome, never a raw unique_violation.
-- ===========================================================================
do $$
declare res jsonb; n int;
begin
  res := public.claim_text_enablement_slot(
    'facade00-0000-4000-8000-000000000002', 'te-key-3',
    '+14165550100', 'CA', 5); -- the fixture's own ACTIVE number
  if res->>'outcome' is distinct from 'number_taken' then
    raise exception 'VW-13 FAILED: expected number_taken, got %', res;
  end if;
  -- Nothing was inserted for the rejected claim.
  select count(*) into n from public.text_enablement_orders where provisioning_key='te-key-3';
  if n is distinct from 0 then raise exception 'VW-13 FAILED: rejected claim left an order row'; end if;
  raise notice 'VW-13 PASSED: a live number cannot be double-claimed (number_taken)';
end $$;

-- (VW-14 removed: it tested claim_review_request, which was dropped in
-- 20260704060000_drop_claim_review_request.sql — the review-ask feature was
-- removed from the product, but this test block was left behind and referenced
-- a now-nonexistent function.)

-- ===========================================================================
-- VW-15. claim_text_enablement_slot — TENANT ISOLATION on the Idempotency-Key
--        replay path (§10): a provisioning key already claimed by company A
--        must RAISE for company B, never return (or adopt) A's rows.
-- ===========================================================================
do $$
declare res jsonb; ok boolean := false;
begin
  insert into auth.users (id, email) values
    ('facade00-0000-4000-8000-000000000021', 'other@vw.test');
  insert into public.companies
    (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
     subscription_status, plan)
  values ('facade00-0000-4000-8000-000000000022', 'VW Rival',
          'facade00-0000-4000-8000-000000000021', 'CA', '416', now(),
          'active', 'pro');

  begin
    -- 'te-key-1' belongs to the VW-11 company; the rival replays it.
    res := public.claim_text_enablement_slot(
      'facade00-0000-4000-8000-000000000022', 'te-key-1',
      '+14165558000', 'CA', 5);
    raise exception 'VW-15 FAILED: cross-company key replay returned % instead of raising', res;
  exception when others then
    if sqlerrm not like '%belongs to another company%' then raise; end if;
    ok := true;
  end;
  if ok is distinct from true then raise exception 'VW-15 FAILED: expected the cross-company guard to raise'; end if;
  raise notice 'VW-15 PASSED: a cross-company provisioning-key replay raises, never leaks';
end $$;

-- ===========================================================================
-- VW-16. claim_missed_call_text — company scoping backstop: a phone_number_id
--        that does NOT belong to the company is refused (skipped=not_found),
--        so a mismatched (company, number) pair from a webhook handler bug can
--        never thread or text under the wrong tenant.
-- ===========================================================================
do $$
declare res jsonb;
begin
  insert into public.phone_numbers (id, company_id, status, provisioning_key, country, number_e164)
  values ('facade00-0000-4000-8000-000000000023', 'facade00-0000-4000-8000-000000000022',
          'active', 'cs_vw_rival', 'CA', '+14165550199');

  res := public.claim_missed_call_text(
    'facade00-0000-4000-8000-000000000002',        -- VW company…
    'facade00-0000-4000-8000-000000000023',        -- …the RIVAL's number
    '+14165559333', 'call-sess-xt', 'wrong pair', 1, 10800);
  if res->>'skipped' is distinct from 'not_found' then
    raise exception 'VW-16 FAILED: mismatched (company, number) expected not_found, got %', res;
  end if;
  raise notice 'VW-16 PASSED: a mismatched company/number pair is refused';
end $$;

-- ===========================================================================
-- VW-17. Lifetime-cap columns (SECURITY follow-up, 20260704010000):
--        text_enablement_orders gains verification_requests + resubmit_count
--        (int NOT NULL default 0), and bump_text_enablement_counter is
--        service-role-only like the other claim_* RPCs.
-- ===========================================================================
do $$
declare col text; c_type text; c_null boolean; c_default text; leaked text;
begin
  foreach col in array array['verification_requests','resubmit_count'] loop
    select data_type, is_nullable='YES', column_default into c_type, c_null, c_default
    from information_schema.columns
    where table_schema='public' and table_name='text_enablement_orders' and column_name=col;
    if c_type is null then raise exception 'VW-17 FAILED: text_enablement_orders.% missing', col; end if;
    if c_type is distinct from 'integer' then raise exception 'VW-17 FAILED: % is % (want integer)', col, c_type; end if;
    if c_null is distinct from false then raise exception 'VW-17 FAILED: % must be NOT NULL', col; end if;
    if c_default is distinct from '0' then raise exception 'VW-17 FAILED: % default is % (want 0)', col, c_default; end if;
  end loop;

  select string_agg(distinct r.rolname, ',') into leaked
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  cross join lateral aclexplode(p.proacl) a
  join pg_roles r on r.oid=a.grantee
  where n.nspname='public' and p.proname='bump_text_enablement_counter'
    and a.privilege_type='EXECUTE'
    and r.rolname in ('public','anon','authenticated');
  if leaked is not null then
    raise exception 'VW-17 FAILED: bump_text_enablement_counter leaked EXECUTE to %', leaked;
  end if;
  perform 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='bump_text_enablement_counter';
  if not found then raise exception 'VW-17 FAILED: bump_text_enablement_counter missing'; end if;

  raise notice 'VW-17 PASSED: lifetime-cap columns + service-role-only bump RPC present';
end $$;

-- ===========================================================================
-- VW-18. bump_text_enablement_counter — the atomic guarded increment: counts
--        up to the cap, returns allowed=false at the cap WITHOUT incrementing,
--        never touches a mismatched (order, company) pair, and each counter is
--        independent. Uses the VW-11 order (provisioning_key 'te-key-1').
-- ===========================================================================
do $$
declare ord_id uuid; res jsonb; vr int; rc int; ok boolean := false;
begin
  select id into ord_id from public.text_enablement_orders where provisioning_key='te-key-1';
  if ord_id is null then raise exception 'VW-18 FAILED: fixture order missing'; end if;

  -- Two units of a cap-2 budget count 1, 2 …
  res := public.bump_text_enablement_counter(ord_id, 'facade00-0000-4000-8000-000000000002', 'verification_requests', 2);
  if (res->>'allowed')::boolean is not true or (res->>'count')::int is distinct from 1 then
    raise exception 'VW-18 FAILED: first bump expected allowed/count=1, got %', res;
  end if;
  res := public.bump_text_enablement_counter(ord_id, 'facade00-0000-4000-8000-000000000002', 'verification_requests', 2);
  if (res->>'allowed')::boolean is not true or (res->>'count')::int is distinct from 2 then
    raise exception 'VW-18 FAILED: second bump expected allowed/count=2, got %', res;
  end if;
  -- … and the third is refused, leaving the counter AT the cap.
  res := public.bump_text_enablement_counter(ord_id, 'facade00-0000-4000-8000-000000000002', 'verification_requests', 2);
  if (res->>'allowed')::boolean is not false then
    raise exception 'VW-18 FAILED: capped bump expected allowed=false, got %', res;
  end if;
  select verification_requests, resubmit_count into vr, rc
    from public.text_enablement_orders where id=ord_id;
  if vr is distinct from 2 then raise exception 'VW-18 FAILED: capped bump incremented past the cap (%)', vr; end if;
  if rc is distinct from 0 then raise exception 'VW-18 FAILED: verification bumps leaked into resubmit_count (%)', rc; end if;

  -- resubmit_count is its own budget.
  res := public.bump_text_enablement_counter(ord_id, 'facade00-0000-4000-8000-000000000002', 'resubmit_count', 5);
  if (res->>'allowed')::boolean is not true or (res->>'count')::int is distinct from 1 then
    raise exception 'VW-18 FAILED: resubmit bump expected allowed/count=1, got %', res;
  end if;

  -- A mismatched company (the VW-15 rival) never increments — backstop for a
  -- caller that skipped the company-scoped load.
  res := public.bump_text_enablement_counter(ord_id, 'facade00-0000-4000-8000-000000000022', 'verification_requests', 100);
  if (res->>'allowed')::boolean is not false then
    raise exception 'VW-18 FAILED: cross-company bump expected allowed=false, got %', res;
  end if;
  select verification_requests into vr from public.text_enablement_orders where id=ord_id;
  if vr is distinct from 2 then raise exception 'VW-18 FAILED: cross-company bump incremented (%)', vr; end if;

  -- An unknown counter name raises (never a silent no-op).
  begin
    res := public.bump_text_enablement_counter(ord_id, 'facade00-0000-4000-8000-000000000002', 'attempts', 10);
    raise exception 'VW-18 FAILED: unknown counter was accepted';
  exception when others then
    if sqlerrm not like '%unknown counter%' then raise; end if;
    ok := true;
  end;
  if ok is distinct from true then raise exception 'VW-18 FAILED: expected unknown-counter to raise'; end if;

  raise notice 'VW-18 PASSED: bump_text_enablement_counter increments atomically and stops at the cap';
end $$;

-- ===========================================================================
-- VW-19. #39 inbound-notification budget substrate (ingest-hardening batch —
--        tested here with the voice-wave fixtures): inbound_notification_days
--        exists with the (company_id, day) PK, a non-negative counter, the
--        one-shot warned_at/capped_at stamps, and RLS enabled (service-role
--        only, like webhook_events/call_records).
-- ===========================================================================
do $$
declare n int; has_rls boolean; pk text;
begin
  select count(*) into n from information_schema.tables
   where table_schema='public' and table_name='inbound_notification_days';
  if n is distinct from 1 then raise exception 'VW-19 FAILED: inbound_notification_days table missing'; end if;

  select relrowsecurity into has_rls from pg_class
   where oid = 'public.inbound_notification_days'::regclass;
  if has_rls is distinct from true then raise exception 'VW-19 FAILED: RLS not enabled on inbound_notification_days'; end if;

  select string_agg(a.attname, ',' order by k.ordinality) into pk
  from pg_constraint c
  join lateral unnest(c.conkey) with ordinality as k(attnum, ordinality) on true
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
  where c.conrelid = 'public.inbound_notification_days'::regclass and c.contype = 'p';
  if pk is distinct from 'company_id,day' then
    raise exception 'VW-19 FAILED: PK is % (want company_id,day)', pk;
  end if;

  -- #343: warned_at/capped_at are now per channel, plus the ceilings that
  -- were in force when the row was written.
  foreach pk in array array['notify_count','email_warned_at','email_capped_at',
                            'push_warned_at','push_capped_at',
                            'email_limit','push_limit'] loop
    perform 1 from information_schema.columns
     where table_schema='public' and table_name='inbound_notification_days' and column_name=pk;
    if not found then raise exception 'VW-19 FAILED: column % missing', pk; end if;
  end loop;

  raise notice 'VW-19 PASSED: inbound_notification_days present + RLS on + PK(company_id, day)';
end $$;

-- ===========================================================================
-- VW-20. #39 cap-and-drop inside thread_inbound_message: every won §8 claim
--        spends one unit of the daily allowance (200/day, warn at 160); the
--        80% and 100% crossings are reported EXACTLY ONCE via the additive
--        notification_alert key; past the ceiling claims DROP (notify=false)
--        while the message row itself is always stored. Distinct callers so
--        every claim is a "new conversation" §8 trigger.
--
--        #343: the ceiling is a PARAMETER now, so this passes it explicitly
--        (200/160) rather than depending on a constant welded into the
--        function. The ladder under test is unchanged; what changed is that
--        the number arrives from the caller.
-- ===========================================================================
do $$
declare res jsonb; cnt int; warned timestamptz; capped timestamptz; today date;
begin
  today := (now() at time zone 'utc')::date;

  -- (a) First claim of the day: notify=true, no alert, counter row at 1.
  res := public.thread_inbound_message(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14166660001', 'hi', 'tx-vw20-1', 'UTC', 200, 200);
  if (res->>'notify')::boolean is not true then
    raise exception 'VW-20 FAILED: first claim expected notify=true, got %', res;
  end if;
  if res->>'notification_alert' is not null then
    raise exception 'VW-20 FAILED: first claim expected no alert, got %', res;
  end if;
  select notify_count into cnt from public.inbound_notification_days
   where company_id='facade00-0000-4000-8000-000000000002' and day=today;
  if cnt is distinct from 1 then raise exception 'VW-20 FAILED: counter expected 1, got %', cnt; end if;

  -- (b) Cross 80% (160 of 200): the warn is reported once and stamped.
  update public.inbound_notification_days set notify_count = 159
   where company_id='facade00-0000-4000-8000-000000000002' and day=today;
  res := public.thread_inbound_message(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14166660002', 'hi', 'tx-vw20-2', 'UTC', 200, 200);
  if (res->>'notify')::boolean is not true or (res->>'notification_alert')::int is distinct from 80 then
    raise exception 'VW-20 FAILED: 160th claim expected notify + alert 80, got %', res;
  end if;
  select email_warned_at into warned from public.inbound_notification_days
   where company_id='facade00-0000-4000-8000-000000000002' and day=today;
  if warned is null then raise exception 'VW-20 FAILED: warned_at not stamped'; end if;

  -- (c) The next claim past 80% must NOT re-alert (one-shot stamp).
  res := public.thread_inbound_message(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14166660003', 'hi', 'tx-vw20-3', 'UTC', 200, 200);
  if res->>'notification_alert' is not null then
    raise exception 'VW-20 FAILED: 161st claim re-alerted: %', res;
  end if;

  -- (d) The ceiling-th claim (200) still DELIVERS and carries the 100 alert.
  update public.inbound_notification_days set notify_count = 199
   where company_id='facade00-0000-4000-8000-000000000002' and day=today;
  res := public.thread_inbound_message(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14166660004', 'hi', 'tx-vw20-4', 'UTC', 200, 200);
  if (res->>'notify')::boolean is not true or (res->>'notification_alert')::int is distinct from 100 then
    raise exception 'VW-20 FAILED: 200th claim expected notify + alert 100, got %', res;
  end if;
  select email_capped_at into capped from public.inbound_notification_days
   where company_id='facade00-0000-4000-8000-000000000002' and day=today;
  if capped is null then raise exception 'VW-20 FAILED: capped_at not stamped'; end if;

  -- (e) Past the ceiling: the claim DROPS (notify=false, no re-alert) but the
  --     inbound message row is still durable (inbound is never dropped, D6).
  res := public.thread_inbound_message(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14166660005', 'hi', 'tx-vw20-5', 'UTC', 200, 200);
  if (res->>'notify')::boolean is not false then
    raise exception 'VW-20 FAILED: 201st claim expected notify=false, got %', res;
  end if;
  if res->>'notification_alert' is not null then
    raise exception 'VW-20 FAILED: 201st claim re-alerted: %', res;
  end if;
  perform 1 from public.messages where telnyx_message_id='tx-vw20-5' and direction='inbound';
  if not found then raise exception 'VW-20 FAILED: capped claim dropped the MESSAGE, not just the alert'; end if;

  -- (f) Dropped claims keep counting (the ledger stays honest under a flood).
  res := public.thread_inbound_message(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14166660006', 'hi', 'tx-vw20-6', 'UTC', 200, 200);
  if (res->>'notify')::boolean is not false then
    raise exception 'VW-20 FAILED: 202nd claim expected notify=false, got %', res;
  end if;
  select notify_count into cnt from public.inbound_notification_days
   where company_id='facade00-0000-4000-8000-000000000002' and day=today;
  if cnt is distinct from 202 then raise exception 'VW-20 FAILED: counter expected 202, got %', cnt; end if;

  raise notice 'VW-20 PASSED: daily notification budget counts, warns once, caps once, and drops past the ceiling';
end $$;

-- ===========================================================================
-- VW-20b. [#343] The day ends when the BUSINESS's day ends, not UTC's.
--
--         For a Vancouver shop the old UTC key rolled the counter over at 5pm
--         local: a busy morning could exhaust the budget, the afternoon went
--         silent, and the reset landed as the crew packed up. The ledger row
--         must be keyed on the company's local date.
-- ===========================================================================
do $$
declare res jsonb; local_day date; utc_day date; n int;
begin
  utc_day := (now() at time zone 'utc')::date;
  local_day := (now() at time zone 'Pacific/Kiritimati')::date;

  -- Kiritimati is UTC+14, so for a good part of every UTC day its local date
  -- is already tomorrow. Picking a zone where the two dates differ is the
  -- whole point — a test in UTC could not tell the two keyings apart.
  if local_day = utc_day then
    raise notice 'VW-20b SKIPPED: UTC and UTC+14 share a date right now';
  else
    delete from public.inbound_notification_days
     where company_id = 'facade00-0000-4000-8000-000000000002';

    res := public.thread_inbound_message(
      'facade00-0000-4000-8000-000000000002',
      'facade00-0000-4000-8000-000000000003',
      '+14166660101', 'hi', 'tx-vw20b-1', 'Pacific/Kiritimati', 200, 200);

    select count(*) into n from public.inbound_notification_days
     where company_id = 'facade00-0000-4000-8000-000000000002' and day = local_day;
    if n is distinct from 1 then
      raise exception 'VW-20b FAILED: no ledger row on the company local day %', local_day;
    end if;
    select count(*) into n from public.inbound_notification_days
     where company_id = 'facade00-0000-4000-8000-000000000002' and day = utc_day;
    if n is distinct from 0 then
      raise exception 'VW-20b FAILED: a row was written on the UTC day %', utc_day;
    end if;

    raise notice 'VW-20b PASSED: the ledger keys on the company local day';
  end if;
end $$;

-- ===========================================================================
-- VW-20c. [#343] A rubbish timezone must not wedge inbound threading.
--
--         The column is constrained and API-validated, so this only fires if
--         tzdata drops a zone underneath a stored value. Inbound is never
--         dropped (D6): the message must still land, on the UTC day.
-- ===========================================================================
do $$
declare res jsonb; n int;
begin
  delete from public.inbound_notification_days
   where company_id = 'facade00-0000-4000-8000-000000000002';

  res := public.thread_inbound_message(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14166660102', 'hi', 'tx-vw20c-1', 'Nowhere/Fictional', 200, 200);

  if (res->>'notify')::boolean is not true then
    raise exception 'VW-20c FAILED: an unknown zone suppressed the notification: %', res;
  end if;
  select count(*) into n from public.inbound_notification_days
   where company_id = 'facade00-0000-4000-8000-000000000002'
     and day = (now() at time zone 'utc')::date;
  if n is distinct from 1 then
    raise exception 'VW-20c FAILED: no UTC-day fallback row';
  end if;
  perform 1 from public.messages where telnyx_message_id = 'tx-vw20c-1';
  if not found then
    raise exception 'VW-20c FAILED: an unknown zone dropped the MESSAGE';
  end if;

  raise notice 'VW-20c PASSED: an unknown zone falls back to UTC and never wedges ingest';
end $$;

-- ===========================================================================
-- VW-20d. [#343] Email and push are capped SEPARATELY.
--
--         The 200 was sized to bound a Resend bill. Push is free at both ends,
--         so a workspace that has exhausted its email allowance must keep
--         getting push — that is the whole reason the channels split.
-- ===========================================================================
do $$
declare res jsonb; alerts jsonb;
begin
  delete from public.inbound_notification_days
   where company_id = 'facade00-0000-4000-8000-000000000002';

  -- One past the email ceiling, far below the push one.
  insert into public.inbound_notification_days
    (company_id, day, notify_count, email_limit, push_limit)
  values ('facade00-0000-4000-8000-000000000002',
          (now() at time zone 'UTC')::date, 10, 10, 1000);

  res := public.thread_inbound_message(
    'facade00-0000-4000-8000-000000000002',
    'facade00-0000-4000-8000-000000000003',
    '+14166660103', 'hi', 'tx-vw20d-1', 'UTC', 10, 1000);

  if (res->>'notify_email')::boolean is not false then
    raise exception 'VW-20d FAILED: email kept sending past its ceiling: %', res;
  end if;
  if (res->>'notify_push')::boolean is not true then
    raise exception 'VW-20d FAILED: push was silenced by the EMAIL ceiling: %', res;
  end if;
  -- The legacy scalar carries the EMAIL verdict, so a Worker mid-deploy can
  -- under-deliver free push and can never over-spend metered email.
  if (res->>'notify')::boolean is not false then
    raise exception 'VW-20d FAILED: legacy notify should mirror email, got %', res;
  end if;

  raise notice 'VW-20d PASSED: exhausting email leaves push alone';
end $$;

-- ===========================================================================
-- VW-20e. [#343] A member can see that notifications are paused, and when
--         they resume — the company's next LOCAL midnight, which is the number
--         the alert copy has been implying and getting wrong everywhere.
-- ===========================================================================
do $$
declare pause jsonb; resets timestamptz;
begin
  delete from public.inbound_notification_days
   where company_id = 'facade00-0000-4000-8000-000000000002';
  update public.companies set timezone = 'America/Vancouver'
   where id = 'facade00-0000-4000-8000-000000000002';

  -- Nothing sent yet: nothing paused.
  pause := public.api_notification_pause('facade00-0000-4000-8000-000000000002');
  if (pause->>'email_paused')::boolean or (pause->>'push_paused')::boolean then
    raise exception 'VW-20e FAILED: paused with an empty ledger: %', pause;
  end if;

  insert into public.inbound_notification_days
    (company_id, day, notify_count, email_limit, push_limit)
  values ('facade00-0000-4000-8000-000000000002',
          (now() at time zone 'America/Vancouver')::date, 100, 100, 2000);

  pause := public.api_notification_pause('facade00-0000-4000-8000-000000000002');
  if (pause->>'email_paused')::boolean is not true then
    raise exception 'VW-20e FAILED: email not reported paused at the ceiling: %', pause;
  end if;
  if (pause->>'push_paused')::boolean is not false then
    raise exception 'VW-20e FAILED: push reported paused far below its ceiling: %', pause;
  end if;

  resets := (pause->>'resets_at')::timestamptz;
  if resets is null or resets <= now() then
    raise exception 'VW-20e FAILED: resets_at is not in the future: %', pause;
  end if;
  -- Midnight where the BUSINESS is, not where the server is.
  if extract(hour from (resets at time zone 'America/Vancouver')) is distinct from 0 then
    raise exception 'VW-20e FAILED: resets_at is not local midnight: %',
      resets at time zone 'America/Vancouver';
  end if;

  raise notice 'VW-20e PASSED: a suppressed member can see it, and when it lifts';
end $$;

do $$
declare
  co uuid := 'facade00-0000-4000-8000-000000000002';
  line uuid := 'facade00-0000-4000-8000-000000000003';
  phone text := '+14165559180';
  first_hint jsonb;
  repeat_hint jsonb;
  thread uuid;
begin
  first_hint := public.thread_inbound_message(
    co, line, phone, 'Please stop texting me', 'voice-opt-out-hint-1',
    'UTC', 1000, 10000, false, 0, true
  );
  thread := (first_hint->>'conversation_id')::uuid;
  if first_hint->'crew_notify_verdict'->>'notify_reason' is distinct from 'opt_out_hint'
     or first_hint->'crew_notify_verdict'->>'allow_push' is distinct from 'true'
     or first_hint->>'crew_notify_state' is distinct from 'pending' then
    raise exception 'VW-21: opening a hint should durably queue its own push: %', first_hint;
  end if;

  repeat_hint := public.thread_inbound_message(
    co, line, phone, 'Stop texting me', 'voice-opt-out-hint-2',
    'UTC', 1000, 10000, false, 0, true
  );
  if repeat_hint->'crew_notify_verdict'->>'notify_reason' = 'opt_out_hint'
     or (select count(*) from public.audit_log
          where company_id = co and target_id = thread::text
            and action = 'opt_out.language_detected') is distinct from 1
     or not exists (
       select 1 from public.conversations
        where company_id = co and id = thread and opt_out_hint_at is not null
     ) then
    raise exception 'VW-21: an existing hint should keep a single push and audit entry';
  end if;

  if public.api_mark_inbound_notify_attempted(co, (first_hint->>'message_id')::uuid, false)
       is not true then
    raise exception 'VW-21: the notification should be claimable once';
  end if;
  repeat_hint := public.thread_inbound_message(
    co, line, phone, 'Please stop texting me', 'voice-opt-out-hint-1',
    'UTC', 1000, 10000, false, 0, true
  );
  if repeat_hint->>'crew_notify_state' is distinct from 'attempted'
     or exists (
       select 1 from public.opt_outs
        where company_id = co and phone_e164 = phone and revoked_at is null
     ) then
    raise exception 'VW-21: replay should neither re-queue the push nor opt the contact out';
  end if;
end $$;

rollback;
