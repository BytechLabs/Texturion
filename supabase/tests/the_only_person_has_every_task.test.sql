-- Somebody who works alone has every task (D336, 20270102141000). One transaction, rolled back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('d3360000-0000-4000-8000-00000000000a', 'only-owner@test.local'),
  ('d3360000-0000-4000-8000-00000000000b', 'only-helper@test.local');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
values ('d3360000-0000-4000-8000-000000000001', 'Only Co', 'd3360000-0000-4000-8000-00000000000a', 'US', '415', now());
insert into public.company_members (id, company_id, user_id, role) values
  ('d3360000-0000-4000-8000-000000000010', 'd3360000-0000-4000-8000-000000000001', 'd3360000-0000-4000-8000-00000000000a', 'owner');

create function pg_temp.made(p_title text, p_people uuid[] default '{}') returns uuid language sql as $$
  select (public.create_task('d3360000-0000-4000-8000-000000000001', null, p_title, '', null, null,
    'd3360000-0000-4000-8000-00000000000a', p_assignee_ids => p_people) -> 'task' ->> 'id')::uuid
$$;
create function pg_temp.people(p_task uuid) returns text language sql as $$
  select coalesce(string_agg(right(a.user_id::text, 1), ',' order by a.user_id), 'nobody') from public.task_assignees a where a.task_id = p_task
$$;

do $$
declare
  v_alone uuid := pg_temp.made('Alone');
  v_free uuid;
  v_hers uuid;
  v_done uuid;
  v_next uuid;
  v_series public.task_series;
  v_visit uuid := gen_random_uuid();
begin
  if pg_temp.people(v_alone) <> 'a' then raise exception 'OP-1 FAILED: a task of one person is %', pg_temp.people(v_alone); end if;
  if (select assigned_user_id from public.tasks where id = v_alone) is distinct from 'd3360000-0000-4000-8000-00000000000a' then
    raise exception 'OP-1 FAILED: the task does not name its person'; end if;
  raise notice 'OP-1 PASSED: a new task is the only person''s';

  insert into public.company_members (id, company_id, user_id, role)
  values ('d3360000-0000-4000-8000-000000000011', 'd3360000-0000-4000-8000-000000000001', 'd3360000-0000-4000-8000-00000000000b', 'member');
  v_free := pg_temp.made('Nobody''s');
  v_hers := pg_temp.made('The helper''s', array['d3360000-0000-4000-8000-00000000000b'::uuid]);
  v_done := pg_temp.made('Finished');
  update public.tasks set done_at = now() where id = v_done;
  insert into public.task_schedule_blocks (id, company_id, task_id, assignee_id, starts_at, ends_at)
  values (v_visit, 'd3360000-0000-4000-8000-000000000001', v_alone, null, now() + interval '1 day', now() + interval '25 hours');
  if pg_temp.people(v_free) <> 'nobody' then raise exception 'OP-2 FAILED: with two people a new task is %', pg_temp.people(v_free); end if;
  raise notice 'OP-2 PASSED: with a teammate a task waits to be given';

  perform public.offboard_member('d3360000-0000-4000-8000-000000000001', 'd3360000-0000-4000-8000-000000000011');
  set constraints all immediate;
  if pg_temp.people(v_free) <> 'a' or pg_temp.people(v_hers) <> 'a' then
    raise exception 'OP-3 FAILED: left with % and %', pg_temp.people(v_free), pg_temp.people(v_hers); end if;
  if pg_temp.people(v_done) <> 'nobody' then raise exception 'OP-3 FAILED: finished work changed hands'; end if;
  if (select assignee_id from public.task_schedule_blocks where id = v_visit) is distinct from 'd3360000-0000-4000-8000-00000000000a' then
    raise exception 'OP-3 FAILED: the visit has nobody'; end if;
  if exists (select 1 from public.conversation_events where company_id = 'd3360000-0000-4000-8000-000000000001' and type = 'task_assigned') then
    raise exception 'OP-3 FAILED: it was written down as an assignment'; end if;
  raise notice 'OP-3 PASSED: the last one there gets what is open';

  -- A repeat whose people all left: the next one is the only person's too.
  insert into public.task_series (company_id, kind, unit, time_zone, anchor_on, title, created_by_user_id, assignee_ids)
  values ('d3360000-0000-4000-8000-000000000001', 'schedule', 'month', 'America/New_York', current_date, 'Filters',
    'd3360000-0000-4000-8000-00000000000a', array['d3360000-0000-4000-8000-00000000000b'::uuid])
  returning * into v_series;
  v_next := public.task_series_spawn(v_series, 2, current_date + 7, now() + interval '7 days');
  if pg_temp.people(v_next) <> 'a' then raise exception 'OP-4 FAILED: the next one is %', pg_temp.people(v_next); end if;
  raise notice 'OP-4 PASSED: and so is the next one of a repeat';
end $$;

-- A yes written down by mistake (D270): its task goes with it, unless it is done already.
do $$
declare
  v_company uuid := 'd3360000-0000-4000-8000-000000000001';
  v_owner uuid := 'd3360000-0000-4000-8000-00000000000a';
  v_contact uuid;
  v_line uuid;
  v_talk uuid;
  v_text uuid;
  v_quote uuid;
  v_task uuid;
  v_done boolean;
begin
  insert into public.phone_numbers (company_id, country, status, provisioning_key) values (v_company, 'US', 'active', gen_random_uuid()::text) returning id into v_line;
  insert into public.contacts (company_id, phone_e164) values (v_company, '+14155550148') returning id into v_contact;
  insert into public.conversations (company_id, contact_id, contact_phone_e164, phone_number_id)
  values (v_company, v_contact, '+14155550148', v_line) returning id into v_talk;
  foreach v_done in array array[false, true] loop
    insert into public.messages (company_id, conversation_id, direction, body, status, sent_by_user_id)
    values (v_company, v_talk, 'outbound', 'The quote', 'delivered', v_owner) returning id into v_text;
    insert into public.quotes (company_id, conversation_id, contact_id, amount_cents, currency, description, status, expires_at, created_by, message_id)
    values (v_company, v_talk, v_contact, 9000, 'usd', 'Clean the ducts', 'draft', now() + interval '14 days', v_owner, v_text) returning id into v_quote;
    update public.quotes set status = 'sent', sent_at = now() where id = v_quote;
    perform public.api_mint_public_link(repeat(case when v_done then 'e' else 'd' end, 64), v_company, 'quote_view', 'quote', v_quote, now() + interval '14 days', null, v_owner);
    if not public.api_record_quote_decision(v_company, v_quote, 'accepted', v_owner, null, null, null, null) then
      raise exception 'OP-5 FAILED: the yes was refused'; end if;
    v_task := (public.create_task(v_company, v_text, 'Clean the ducts', null, null, null, v_owner) -> 'task' ->> 'id')::uuid;
    if pg_temp.people(v_task) is distinct from 'a' then raise exception 'OP-5 FAILED: the work is %', pg_temp.people(v_task); end if;
    if v_done then update public.messages set done_at = now(), done_by_user_id = v_owner where id = v_text; end if;
    if not public.api_undo_quote_acceptance(v_company, v_quote, v_owner) then raise exception 'OP-5 FAILED: the yes stays'; end if;
    if exists (select 1 from public.tasks where id = v_task and deleted_at is null) is distinct from v_done then
      raise exception 'OP-5 FAILED: taken back, a task that is done: % is there: %', v_done, not v_done; end if;
  end loop;
  raise notice 'OP-5 PASSED: a slip leaves no task behind, and finished work stays';
end $$;

rollback;
