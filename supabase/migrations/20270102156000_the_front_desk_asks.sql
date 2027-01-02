-- D301: when somebody new writes and nobody answers, the owner's own questions
-- go out one at a time. Off until an owner turns it on.
alter table public.companies
  add column front_desk_enabled boolean not null default false,
  add column front_desk_questions jsonb
    check (front_desk_questions is null
      or (jsonb_typeof(front_desk_questions) = 'array' and jsonb_array_length(front_desk_questions) between 1 and 3
        and pg_column_size(front_desk_questions) < 4096));

comment on column public.companies.front_desk_enabled is
  'The owner wants somebody new asked a few questions while nobody can answer.';
comment on column public.companies.front_desk_questions is
  'Up to three {kind, text}, in order. Null asks what the product asks.';

-- One round of questions to one phone number. The number is what counts, so
-- another line, a deleted conversation or a merged contact never starts over.
create table public.front_desk_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  phone_e164 text not null,
  started_at timestamptz not null default now(),
  -- When they last wrote. A text that was written before that is never sent.
  heard_at timestamptz not null default now(),
  due_at timestamptz,
  -- Which question comes next, and what was asked so far.
  position smallint not null default 0 check (position between 0 and 3),
  asked smallint not null default 0 check (asked between 0 and 3),
  asked_kind text check (asked_kind in ('address', 'photo', 'name', 'other')),
  asked_at timestamptz,
  first_asked_at timestamptz,
  ended_at timestamptz,
  ended_because text,
  -- The owner was told that it stopped asking for now.
  full_told_at timestamptz
);
create unique index front_desk_runs_open_idx on public.front_desk_runs (company_id, phone_e164) where ended_at is null;
create index front_desk_runs_phone_idx on public.front_desk_runs (company_id, phone_e164, started_at desc);
create index front_desk_runs_asked_idx on public.front_desk_runs (company_id, first_asked_at) where first_asked_at is not null;
create index front_desk_runs_due_idx on public.front_desk_runs (due_at) where ended_at is null and due_at is not null;
create index front_desk_runs_conversation_idx on public.front_desk_runs (conversation_id);
create index front_desk_runs_started_idx on public.front_desk_runs (started_at);

alter table public.front_desk_runs enable row level security;
revoke all on public.front_desk_runs from public, anon, authenticated;
grant select, insert, update, delete on public.front_desk_runs to service_role;
select public.keep_in_company('public.front_desk_runs');
-- Whoever was being asked when a copy was made is not asked on from there.
insert into restore.tables (name, how, why) values ('front_desk_runs', 'stays', 'Of the moment');

-- Whether a person wrote to this number or spoke with it, on any of our lines.
create function public.front_desk_person_since(p_company_id uuid, p_phone text, p_since timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.conversations c join public.contacts k on k.id = c.contact_id
      cross join lateral public.report_first_human_response(p_company_id, c.id, p_since) answered
     where c.company_id = p_company_id and coalesce(c.contact_phone_e164, k.phone_e164) = p_phone
       and answered.responded_at is not null);
$$;
revoke execute on function public.front_desk_person_since(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.front_desk_person_since(uuid, text, timestamptz) to service_role;

-- Why this conversation is not one to ask anything in, or null.
create function public.front_desk_keeps_out(p_company_id uuid, p_conversation_id uuid, p_phone text)
returns text language sql stable set search_path = '' as $$
  select case
    when c.id is null or c.deleted_at is not null or c.purged_at is not null or c.status = 'closed'
      or k.deleted_at is not null or k.purged_at is not null
      or coalesce(c.contact_phone_e164, k.phone_e164) is distinct from p_phone then 'closed'
    when c.is_spam or c.spam_suspected_at is not null
      or exists (select 1 from public.blocked_senders s where s.company_id = p_company_id and s.phone_e164 = p_phone) then 'spam'
    when n.status is distinct from 'active' then 'number'
    when exists (select 1 from public.opt_outs o where o.company_id = p_company_id and o.phone_e164 = p_phone and o.revoked_at is null)
      or exists (select 1 from public.conversations other where other.company_id = p_company_id
        and other.contact_phone_e164 = p_phone and other.opt_out_hint_at is not null) then 'opted_out'
  end
  from (select 1) one
    left join public.conversations c on c.id = p_conversation_id and c.company_id = p_company_id
    left join public.contacts k on k.id = c.contact_id
    left join public.phone_numbers n on n.id = c.phone_number_id;
$$;
revoke execute on function public.front_desk_keeps_out(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.front_desk_keeps_out(uuid, uuid, text) to service_role;

-- A customer's text arrived. True while the front desk is talking with them, so
-- nothing else answers by itself. p_leave: this text is for a person. p_asks:
-- it is once we asked something. p_may_start: a text that may start a round.
create function public.front_desk_hear(
  p_company_id uuid, p_conversation_id uuid, p_message_id uuid, p_phone text, p_leave boolean, p_asks boolean, p_may_start boolean
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_run public.front_desk_runs;
begin
  select * into v_run from public.front_desk_runs r
   where r.company_id = p_company_id and r.phone_e164 = p_phone and r.ended_at is null for update;
  if v_run.id is not null then
    if v_run.conversation_id is distinct from p_conversation_id then return false; end if;
    if p_leave or public.workspace_locked(p_company_id) or (p_asks and v_run.asked > 0) or coalesce(v_run.asked_at, v_run.started_at) < now() - interval '1 day'
      or public.front_desk_person_since(p_company_id, p_phone, v_run.started_at)
      or public.front_desk_keeps_out(p_company_id, p_conversation_id, p_phone) is not null
    then
      update public.front_desk_runs r set ended_at = now(), ended_because = 'person', due_at = null where r.id = v_run.id;
      return false;
    end if;
    -- People split one answer over two or three texts.
    update public.front_desk_runs r set heard_at = clock_timestamp(), due_at = now() + interval '1 minute' where r.id = v_run.id;
    return true;
  end if;

  if p_leave or not p_may_start or public.workspace_locked(p_company_id)
    or not exists (select 1 from public.companies c where c.id = p_company_id and c.front_desk_enabled and public.company_send_block(c) is null)
    or not exists (select 1 from public.messages m where m.id = p_message_id and m.company_id = p_company_id
      and m.conversation_id = p_conversation_id and m.direction = 'inbound' and m.source = 'carrier' and m.reaction_to_message_id is null)
    or public.front_desk_keeps_out(p_company_id, p_conversation_id, p_phone) is not null
    -- Another workspace, or a line of our own.
    or exists (select 1 from public.phone_numbers n where n.number_e164 = p_phone and n.status in ('active', 'suspended'))
    -- Somebody new: no round, no person and no open task.
    or exists (select 1 from public.front_desk_runs r where r.company_id = p_company_id and r.phone_e164 = p_phone
      and r.started_at > now() - interval '30 days')
    or public.front_desk_person_since(p_company_id, p_phone, now() - interval '30 days')
    or exists (select 1 from public.conversations c
      join public.tasks t on t.company_id = c.company_id and (t.conversation_id = c.id or t.contact_id = c.contact_id)
      where c.company_id = p_company_id and c.contact_phone_e164 = p_phone and t.deleted_at is null and public.task_done_at(t) is null)
    -- "How did it go?" or a reminder still waits for its own answer.
    or exists (select 1 from public.conversations c join public.messages m on m.conversation_id = c.id
      where c.company_id = p_company_id and c.contact_phone_e164 = p_phone and m.direction = 'outbound'
        and m.created_at > now() - interval '30 days'
        and m.automation is not null and m.automation not in ('away_reply', 'missed_call_text'))
  then return false; end if;

  insert into public.front_desk_runs (company_id, conversation_id, phone_e164, due_at)
  values (p_company_id, p_conversation_id, p_phone, now() + interval '1 minute')
  on conflict (company_id, phone_e164) where ended_at is null do nothing;
  return found;
end;
$$;
revoke execute on function public.front_desk_hear(uuid, uuid, uuid, text, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.front_desk_hear(uuid, uuid, uuid, text, boolean, boolean, boolean) to service_role;

-- The rounds whose next text is due, a few from each workspace in turn. Each is
-- handed to one run. Numbers older than a month are forgotten here.
create function public.api_claim_due_front_desk(p_limit integer)
returns setof public.front_desk_runs language sql security definer set search_path = '' as $$
  delete from public.front_desk_runs r where r.started_at < now() - interval '31 days';
  update public.front_desk_runs r set due_at = now() + interval '3 minutes'
   where r.id in (
     select turn.id from public.front_desk_runs turn
      join (select due.id, row_number() over (partition by due.company_id order by due.due_at) as place, due.due_at
        from public.front_desk_runs due where due.ended_at is null and due.due_at <= now()) line on line.id = turn.id
      where line.place <= 5 and turn.ended_at is null and turn.due_at <= now()
      order by line.place, line.due_at limit p_limit for update of turn skip locked)
  returning r.*;
$$;
revoke execute on function public.api_claim_due_front_desk(integer) from public, anon, authenticated;
grant execute on function public.api_claim_due_front_desk(integer) to service_role;

-- Not yet: in opening hours somebody may still answer.
create function public.front_desk_wait(p_company_id uuid, p_run_id uuid, p_heard_at timestamptz, p_until timestamptz)
returns void language sql security definer set search_path = '' as $$
  update public.front_desk_runs r set due_at = p_until
   where r.company_id = p_company_id and r.id = p_run_id and r.heard_at = p_heard_at and r.ended_at is null;
$$;
revoke execute on function public.front_desk_wait(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.front_desk_wait(uuid, uuid, timestamptz, timestamptz) to service_role;

create function public.front_desk_end(p_company_id uuid, p_run_id uuid, p_because text)
returns void language sql security definer set search_path = '' as $$
  update public.front_desk_runs r set ended_at = now(), ended_because = p_because, due_at = null
   where r.company_id = p_company_id and r.id = p_run_id and r.ended_at is null;
$$;
revoke execute on function public.front_desk_end(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.front_desk_end(uuid, uuid, text) to service_role;

-- Writes the next text, after asking everything again. p_kind null is the thank
-- you, which ends the round. p_was_due is when it was meant to go.
create function public.claim_front_desk_text(
  p_company_id uuid, p_run_id uuid, p_heard_at timestamptz, p_was_due timestamptz, p_position integer, p_kind text, p_body text, p_segments integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_company public.companies;
  v_run public.front_desk_runs;
  v_message public.messages;
  v_why text;
  v_tell boolean;
  v_used bigint;
begin
  -- The same order as every other text of this workspace, so a person's text and
  -- this one can't both be the first.
  select * into v_company from public.companies c where c.id = p_company_id for update;
  select * into v_run from public.front_desk_runs r where r.id = p_run_id and r.company_id = p_company_id;
  if v_company.id is null or v_run.id is null then return jsonb_build_object('skipped', 'changed'); end if;
  perform 1 from public.conversations c where c.id = v_run.conversation_id for update;
  select * into v_run from public.front_desk_runs r where r.id = p_run_id for update;
  -- They wrote again meanwhile, or another run was first.
  if v_run.ended_at is not null or v_run.heard_at <> p_heard_at or p_position <= v_run.position - (p_kind is null)::integer
  then return jsonb_build_object('skipped', 'changed'); end if;

  v_why := case
    when not v_company.front_desk_enabled then 'off'
    when public.company_send_block(v_company) is not null then 'paused'
    when now() > p_was_due + interval '15 minutes' then 'late'
    when v_run.asked >= 3 and p_kind is not null or v_run.asked = 0 and p_kind is null then 'done'
  end;
  v_why := coalesce(v_why, public.front_desk_keeps_out(p_company_id, v_run.conversation_id, v_run.phone_e164));
  if v_why is null and (public.front_desk_person_since(p_company_id, v_run.phone_e164, v_run.started_at)
    or exists (select 1 from public.messages m where m.conversation_id = v_run.conversation_id and m.direction = 'outbound'
      and m.created_at > v_run.started_at and m.automation is distinct from 'front_desk'))
  then v_why := 'person'; end if;

  -- A flood never uses up what the crew needs for its own texts.
  if v_why is null and v_run.asked = 0 and (select count(*) from public.front_desk_runs r
      where r.company_id = p_company_id and r.first_asked_at > now() - interval '24 hours') >= (case v_company.plan when 'pro' then 25 else 10 end)
  then v_why := 'full'; end if;
  if v_why is null and (public.outbound_spend_check(p_company_id, p_segments) is not null
    or (select coalesce(sum(coalesce(m.segments, 1)), 0) from public.messages m where m.company_id = p_company_id
      and m.direction = 'outbound' and m.created_at > now() - interval '1 hour') + p_segments > 125)
  then v_why := 'full'; end if;
  if v_why is null and v_company.overage_cap_multiplier is not null then
    select coalesce(sum(u.quantity), 0) into v_used from public.usage_events u
     where u.company_id = p_company_id and u.created_at >= coalesce(v_company.current_period_start, '-infinity');
    select v_used + coalesce(sum(coalesce(m.segments, 1)), 0) into v_used from public.messages m
      left join public.usage_events u on u.message_id = m.id
     where m.company_id = p_company_id and m.direction = 'outbound' and m.status in ('queued', 'sent')
       and m.created_at >= coalesce(v_company.current_period_start, '-infinity') and u.id is null;
    if v_used + p_segments > 0.8 * v_company.overage_cap_multiplier * (case v_company.plan when 'pro' then 2500 else 500 end)
    then v_why := 'full'; end if;
  end if;

  if v_why is not null then
    v_tell := v_why = 'full' and not exists (select 1 from public.front_desk_runs r
      where r.company_id = p_company_id and r.full_told_at > now() - interval '24 hours');
    update public.front_desk_runs r set ended_at = now(), ended_because = v_why, due_at = null,
        full_told_at = case when v_tell then now() end where r.id = v_run.id;
    return jsonb_build_object('skipped', v_why, 'tell', v_tell);
  end if;

  insert into public.messages (company_id, conversation_id, direction, body, status, segments, sent_by_user_id, automated, automation)
  values (p_company_id, v_run.conversation_id, 'outbound', p_body, 'queued', p_segments, v_company.owner_user_id, true, 'front_desk')
  returning * into v_message;
  update public.front_desk_runs r set due_at = null, position = least(p_position, 3), asked_at = v_message.created_at,
      asked = r.asked + (p_kind is not null)::integer, asked_kind = p_kind,
      first_asked_at = coalesce(r.first_asked_at, v_message.created_at),
      ended_at = case when p_kind is null then now() end, ended_because = case when p_kind is null then 'done' end
   where r.id = v_run.id;
  -- The away reply doesn't follow it.
  update public.conversations c set last_auto_reply_at = now(), last_message_at = greatest(c.last_message_at, v_message.created_at)
   where c.id = v_run.conversation_id;
  return jsonb_build_object('message', to_jsonb(v_message) - 'body_tsv');
end;
$$;
revoke execute on function public.claim_front_desk_text(uuid, uuid, timestamptz, timestamptz, integer, text, text, integer) from public, anon, authenticated;
grant execute on function public.claim_front_desk_text(uuid, uuid, timestamptz, timestamptz, integer, text, text, integer) to service_role;

-- What they answered fills in what was empty and never changes what is there.
-- The contact's history says that the customer said it.
create function public.front_desk_learn(p_company_id uuid, p_run_id uuid, p_field text, p_value text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_contact public.contacts;
begin
  if p_field not in ('name', 'address') or p_value is null or length(btrim(p_value)) = 0 or length(p_value) > 200 then return false; end if;
  select k.* into v_contact from public.front_desk_runs r
    join public.conversations c on c.id = r.conversation_id and c.company_id = r.company_id
    join public.contacts k on k.id = c.contact_id
   where r.id = p_run_id and r.company_id = p_company_id and r.ended_at is null and k.deleted_at is null and k.purged_at is null
     and k.erasure_started_at is null
   for update of k;
  if v_contact.id is null or (case p_field when 'name' then v_contact.name else v_contact.address end) is not null then return false; end if;
  perform set_config('loonext.activity_quiet', 'on', true);
  if p_field = 'name' then
    update public.contacts k set name = p_value where k.id = v_contact.id;
  else
    update public.contacts k set address = p_value, geocode_status = 'pending', geocoded_at = null, lat = null, lng = null where k.id = v_contact.id;
  end if;
  perform set_config('loonext.activity_quiet', 'off', true);
  perform public.record_activity_add(p_company_id, 'contact', v_contact.id, 'edited', null, 'customer',
    jsonb_build_object('field', p_field, 'from', null, 'to', p_value), 'contact', v_contact.id, null, null, null, null);
  return true;
end;
$$;
revoke execute on function public.front_desk_learn(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.front_desk_learn(uuid, uuid, text, text) to service_role;

alter table public.messages drop constraint messages_automation_check;
alter table public.messages add constraint messages_automation_check
  check (automation in ('away_reply', 'help_reply', 'off_ramp', 'emergency_ack', 'missed_call_text', 'job_rating', 'reminder',
    'quote_reminder', 'front_desk')) not valid;
alter table public.messages validate constraint messages_automation_check;

do $mig$
declare
  v_def text;
  v_new text;
begin
  -- A question that didn't go is not asked later by itself or by a press.
  v_def := pg_get_functiondef('public.claim_message_retry(uuid, uuid, integer)'::regprocedure);
  v_new := replace(v_def, $n$  -- Offered times go out again from the task$n$, $n$  if v_message.automation is not distinct from 'front_desk' then
    return jsonb_build_object('error', 'front_desk');
  end if;

  -- Offered times go out again from the task$n$);
  if v_new = v_def then raise exception 'claim_message_retry: an anchor was not found'; end if;
  execute v_new;

  v_def := pg_get_functiondef('public.api_finish_customer_erasure(uuid, uuid)'::regprocedure);
  v_new := replace(v_def, $n$  delete from public.widget_verifications where$n$, $n$  delete from public.front_desk_runs where company_id = p_company and (phone_e164 = any (numbers) or conversation_id = any (conversation_ids));
  delete from public.widget_verifications where$n$);
  if v_new = v_def then raise exception 'api_finish_customer_erasure: an anchor was not found'; end if;
  execute v_new;

  v_def := pg_get_functiondef('public.claim_stuck_sends_for_retry(integer, integer, integer)'::regprocedure);
  v_new := replace(v_def, $n$       and m.telnyx_message_id is null
$n$, $n$       and m.telnyx_message_id is null
       and m.automation is distinct from 'front_desk'
$n$);
  if v_new = v_def then raise exception 'claim_stuck_sends_for_retry: an anchor was not found'; end if;
  execute v_new;

  v_def := pg_get_functiondef('public.anonymize_purged_workspace(uuid)'::regprocedure);
  v_new := replace(v_def, $n$         mctb_message = null,
$n$, $n$         mctb_message = null,
         front_desk_questions = null,
$n$);
  if v_new = v_def then raise exception 'anonymize_purged_workspace: an anchor was not found'; end if;
  execute v_new;

  v_def := pg_get_functiondef('public.purge_workspace_step(uuid, integer)'::regprocedure);
  v_new := replace(v_def, $n$    'conversation_summaries',$n$, $n$    'conversation_summaries', 'front_desk_runs',$n$);
  if v_new = v_def then raise exception 'purge_workspace_step: an anchor was not found'; end if;
  execute v_new;
end $mig$;
