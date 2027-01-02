-- Crew members connect their own apps once whoever runs the workspace switches
-- that on, and the switch holds those apps (D275, D364).
--
-- The switch is there already (`companies.crew_apps_enabled`, 20270102015000),
-- and a press on Allow reads it. Nothing set it, and an app a crew member had
-- connected went on working with the switch off.
--
--   1. when the switch last changed is kept, and a step here is what sets it
--   2. `app_connection_hold`         why a connection is not at work now, as one word
--   3. a token and a count ask that word
--   4. `app_crew_switch_stop`        what stands in the way of changing the switch
--   5. `app_crew_switch_seen`        the switch, and that word, for the list
--   6. `app_connections_seen`        the list says which apps the switch holds
--   7. `app_crew_switch_set`         the press on the switch
--   8. "This wasn't me" (D331) also switches off what was switched on since
--   9. `app_let_in_word`             who lets an app in, as one word, and the
--                                    Allow page is told it before anything is stored
--
-- The rules:
--   - One rule for a person's app: it is at work only while its person could
--     let it in. So with the switch off, a crew member's app is held the way a
--     paused one is: it reads and changes nothing, and it keeps what it was
--     given, so switching on again gives it back as it was.
--   - The switch is changed by whoever runs the workspace (owner, admin).
--   - Switching off takes away, so nothing else is asked: no proof, and it is
--     taken while "This wasn't me" holds.
--   - Switching on gives back and lets more in. So it asks what a press on
--     Allow asks: proof that is newer than the last change of the switch and
--     was not used to give anything back before, a workspace that takes
--     changes, and room in the workspace's count of changes that take proof.
--   - A restore of one company leaves the switch as it is here, as it leaves
--     the connections.

create function pg_temp.reword(p_function regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare
  v_text text := pg_get_functiondef(p_function);
begin
  if (length(v_text) - length(replace(v_text, p_old, ''))) / length(p_old) <> 1 then
    raise exception '% does not hold the expected line once', p_function;
  end if;
  execute replace(v_text, p_old, p_new);
end $$;

-- ---------------------------------------------------------------------------
-- 1. When the switch last changed. The table says it by itself, whatever
--    writes, by the clock on the wall. And the server, which may write the
--    workspace's row, does not write the switch: a step here does.
-- ---------------------------------------------------------------------------
alter table public.companies add column crew_apps_changed_at timestamptz;
comment on column public.companies.crew_apps_changed_at is
  'When crew_apps_enabled last changed. Written by the table itself. Proof counts for switching on only when it is newer.';
comment on column public.companies.crew_apps_enabled is
  'Whether crew members connect apps of their own, and whether the ones they connected are at work. Set by app_crew_switch_set alone.';

insert into restore.columns (table_name, name, rule) values
  ('companies', 'crew_apps_enabled', 'here'),
  ('companies', 'crew_apps_changed_at', 'here');

create function public.companies_crew_switch_rules() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.crew_apps_enabled is distinct from old.crew_apps_enabled then
    if current_user in ('service_role', 'authenticated', 'anon') then
      raise exception 'the switch for crew apps is set by its own step' using errcode = '42501';
    end if;
    new.crew_apps_changed_at := clock_timestamp();
  else
    new.crew_apps_changed_at := old.crew_apps_changed_at;
  end if;
  return new;
end $$;
create trigger companies_crew_switch_rules
  before update of crew_apps_enabled, crew_apps_changed_at on public.companies
  for each row execute function public.companies_crew_switch_rules();

-- ---------------------------------------------------------------------------
-- 2. Why a connection is not at work now, as one word: `no` when nothing holds
--    it. Anything else is a hold, also a word nobody knows yet.
--      paused       somebody paused it, or we did
--      not_let_in   it works for a person who could not let it in now
--      gone         there is no such connection
-- ---------------------------------------------------------------------------
create function public.app_connection_hold(p_connection public.app_connections) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (p_connection).id is null then 'gone'
    when (p_connection).paused_at is not null then 'paused'
    when (p_connection).person_id is not null
         and public.app_may_let_in((p_connection).company_id, (p_connection).person_id, true) is not true
      then 'not_let_in'
    else 'no'
  end
$$;
revoke execute on function public.app_connection_hold(public.app_connections)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. A token and a count ask that word where they asked for a pause. An app
--    that is held is told what a paused one is told. Its refresh asks neither,
--    so it keeps its tokens and comes back as it was.
-- ---------------------------------------------------------------------------
select pg_temp.reword(
  'public.app_token_holder(text,text)',
  $old$   cross join lateral (select c.paused_at is null and not sw.is_off as is_live) live
$old$,
  $new$   cross join lateral (select public.app_connection_hold(c) as word) held
   cross join lateral (select coalesce(held.word = 'no', false) and not sw.is_off as is_live) live
$new$);
select pg_temp.reword(
  'public.app_token_holder(text,text)',
  $old$         c.paused_at is not null,
$old$,
  $new$         held.word is distinct from 'no',
$new$);
select pg_temp.reword(
  'public.app_count_do(uuid,text[],integer,text)',
  $old$     or (p_what = 'take' and (v_connection.paused_at is not null
$old$,
  $new$     or (p_what = 'take' and (public.app_connection_hold(v_connection) is distinct from 'no'
$new$);

-- ---------------------------------------------------------------------------
-- 4. What stands in the way of changing the switch, as one word.
--      go          nothing
--      not_yours   somebody at work here who does not run the workspace
--      gone        nobody at work here, or a workspace that was closed
-- ---------------------------------------------------------------------------
create function public.app_crew_switch_stop(p_company_id uuid, p_person_id uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select w.deleted_at is null from public.companies w where w.id = p_company_id) is not true then 'gone'
    when public.app_rules_member(p_company_id, p_person_id, false) is not true then 'gone'
    when public.app_rules_member(p_company_id, p_person_id, true) is not true then 'not_yours'
    else 'go'
  end
$$;
revoke execute on function public.app_crew_switch_stop(uuid, uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The switch as somebody is shown it: always one row. Off, and `gone`, for
--    anybody who is not at work here.
-- ---------------------------------------------------------------------------
create function public.app_crew_switch_seen(p_company_id uuid, p_person_id uuid)
returns table (is_on boolean, change text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(stop.word in ('go', 'not_yours')
                  and (select w.crew_apps_enabled from public.companies w where w.id = p_company_id), false),
         coalesce(stop.word, 'gone')
    from (select public.app_crew_switch_stop(p_company_id, p_person_id) as word) stop
$$;
revoke execute on function public.app_crew_switch_seen(uuid, uuid) from public, anon, authenticated;
grant execute on function public.app_crew_switch_seen(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 6. The list says which apps the switch holds: a person's app whose person is
--    still at work here and could not let it in now. Everything else as it was.
-- ---------------------------------------------------------------------------
drop function public.app_connections_seen(uuid, uuid);

create function public.app_connections_seen(p_company_id uuid, p_person_id uuid)
returns table (
  id               uuid,
  registered_app   text,
  company_app_id   uuid,
  own_app_name     text,
  person_id        uuid,
  connected_at     timestamptz,
  scopes           text[],
  all_numbers      boolean,
  number_ids       uuid[],
  expires_at       timestamptz,
  ran_out          boolean,
  paused           boolean,
  paused_by_us     boolean,
  paused_by_person boolean,
  held_by_switch   boolean,
  last_used_at     timestamptz,
  pause            text,
  turn_on          text,
  disconnect       text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now  constant timestamptz := clock_timestamp();
  v_runs constant boolean := public.app_rules_member(p_company_id, p_person_id, true);
begin
  if public.app_rules_member(p_company_id, p_person_id, false) is not true then
    return;
  end if;
  return query
    select c.id, c.registered_app, c.company_app_id,
           (select a.name from public.company_apps a where a.id = c.company_app_id),
           c.person_id, c.connected_at, c.scopes, c.all_numbers,
           coalesce((select array_agg(n.phone_number_id order by n.phone_number_id)
                       from public.app_connection_numbers n where n.connection_id = c.id), '{}'::uuid[]),
           c.expires_at,
           c.expires_at is not null and c.expires_at <= v_now,
           c.paused_at is not null,
           c.paused_at is not null and c.paused_by is null,
           -- Paused by the person it works for, which is theirs alone to lift.
           c.paused_at is not null and c.person_id is not null and c.paused_by is not distinct from c.person_id,
           -- Held because its person could not let it in now. Somebody who left
           -- is not held by the switch: their app does not stand at all.
           c.person_id is not null
             and public.app_may_let_in(c.company_id, c.person_id, true) is not true
             and public.app_rules_member(c.company_id, c.person_id, false) is true,
           c.last_used_at,
           public.app_connection_stop(c, p_person_id, 'pause'),
           public.app_connection_stop(c, p_person_id, 'turn_on'),
           public.app_connection_stop(c, p_person_id, 'disconnect')
      from public.app_connections c
     where c.company_id = p_company_id
       and c.disconnected_at is null
       and (v_runs or c.person_id = p_person_id)
     order by c.connected_at desc, c.id
     limit 500;
end $$;
revoke execute on function public.app_connections_seen(uuid, uuid) from public, anon, authenticated;
grant execute on function public.app_connections_seen(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 7. The press on the switch. It decides before any lock and asks again under
--    them. The workspace's row comes first, as a restore of one company and
--    "This wasn't me" take it, then whoever presses, then the count. The row
--    is locked the way a change of it is and no harder, so that a press that
--    writes a row pointing at the workspace does not wait for this one.
--      done               it is so now, or was already
--      gone, not_yours    from `app_crew_switch_stop`
--      changes_stopped    switching on, while "This wasn't me" holds
--      too_many_changes   switching on, with no room in the count
--      authenticator, email   switching on, and the proof that is missing
-- ---------------------------------------------------------------------------
create function public.app_crew_switch_set(
  p_company_id uuid,
  p_person_id  uuid,
  p_session_id uuid,
  p_on         boolean
) returns text
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_company public.companies;
  v_word    text;
  v_now     timestamptz;
  v_changes record;
begin
  if p_on is null then
    raise exception 'this press is incomplete' using errcode = 'check_violation';
  end if;
  v_word := public.app_crew_switch_stop(p_company_id, p_person_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;

  select * into v_company from public.companies w where w.id = p_company_id for no key update;
  perform pg_advisory_xact_lock(hashtextextended('app_connections:' || p_person_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(
    'app_counts:' || p_company_id::text || ':proof_changes:company', 0));
  v_word := public.app_crew_switch_stop(p_company_id, p_person_id);
  if v_word is distinct from 'go' or v_company.id is null then
    return coalesce(v_word, 'gone');
  end if;
  if v_company.crew_apps_enabled = p_on then
    return 'done';
  end if;

  if not p_on then
    update public.companies w set crew_apps_enabled = false where w.id = p_company_id;
    insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
    values (p_company_id, p_person_id, 'crew_apps.switched_off', 'company', p_company_id::text,
            '{"on":true}'::jsonb, '{"on":false}'::jsonb);
    return 'done';
  end if;

  v_now := clock_timestamp();
  -- Nothing is given while "This wasn't me" holds (D331).
  if (v_company.changes_stopped_until is null or v_company.changes_stopped_until <= v_now) is not true then
    return 'changes_stopped';
  end if;
  select * into v_changes from public.app_count_standing(p_company_id, 'proof_changes', 'company', v_now);
  if v_changes.used >= public.app_limit_in_force('proof_changes', p_company_id, null) then
    return 'too_many_changes';
  end if;
  -- Newer than the last change of the switch, than what this person's proof
  -- gave back before, and never older than ten minutes.
  v_word := public.app_allow_missing_proof(p_person_id, p_session_id,
    greatest(v_company.crew_apps_changed_at, public.app_proof_spent_at(p_person_id),
             v_now - interval '10 minutes'));
  if v_word is not null then
    return v_word;
  end if;

  update public.companies w set crew_apps_enabled = true where w.id = p_company_id;
  insert into public.app_proofs_spent as s (person_id, spent_at)
  values (p_person_id, clock_timestamp())
  on conflict (person_id) do update set spent_at = excluded.spent_at;
  -- The whole number, written under the count's lock, as every count is.
  insert into public.app_counts as n (company_id, limit_id, counted_for, period_start, period_end, used)
  values (p_company_id, 'proof_changes', 'company', v_changes.period_start, v_changes.period_end, v_changes.used + 1)
  on conflict on constraint app_counts_pkey
  do update set used = excluded.used, period_end = excluded.period_end;
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p_company_id, p_person_id, 'crew_apps.switched_on', 'company', p_company_id::text,
          '{"on":false}'::jsonb, '{"on":true}'::jsonb);
  return 'done';
end $$;
revoke execute on function public.app_crew_switch_set(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.app_crew_switch_set(uuid, uuid, uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 8. "This wasn't me" (D331) ends the ways in that are new. A switch that was
--    switched on since let apps in and gave held ones back, so it goes off
--    again, and the history says so with nobody's name.
-- ---------------------------------------------------------------------------
select pg_temp.reword(
  'public.end_ways_in_since(uuid,timestamptz)',
  $old$  get diagnostics v_apps = row_count;
$old$,
  $new$  get diagnostics v_apps = row_count;

  update public.companies w set crew_apps_enabled = false
   where w.id = p_company_id and w.crew_apps_enabled and w.crew_apps_changed_at > p_from;
  if found then
    insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
    values (p_company_id, null, 'crew_apps.switched_off', 'company', p_company_id::text,
            '{"on":true}'::jsonb, '{"on":false,"changes_stopped":true}'::jsonb);
  end if;
$new$);
-- It changes the workspace's row now, so it takes that row before the count,
-- in the order the switch's own step and a restore of one company take them.
select pg_temp.reword(
  'public.end_ways_in_since(uuid,timestamptz)',
  $old$  perform pg_advisory_xact_lock(hashtextextended(
    'app_counts:' || p_company_id::text || ':proof_changes:company', 0));
  update public.app_connections a set disconnected_at = now()
$old$,
  $new$  perform 1 from public.companies w where w.id = p_company_id for no key update;
  perform pg_advisory_xact_lock(hashtextextended(
    'app_counts:' || p_company_id::text || ':proof_changes:company', 0));
  update public.app_connections a set disconnected_at = now()
$new$);

-- It is run by the steps that call it, which run as their owner. The server
-- has its own step for it and never ran this one, which the switch's rules
-- would now refuse it.
revoke execute on function public.end_ways_in_since(uuid, timestamptz) from service_role;

-- ---------------------------------------------------------------------------
-- 9. Who lets an app in, as one word. `app_may_let_in` (20270102015000) said
--    yes or no. The Allow page has to say more to a crew member: that it is
--    the switch that stands in the way, which somebody who runs the workspace
--    can change, and not their role. So the rule is written once, here, as a
--    word, and yes is the word `go`:
--      go              this person lets that app in
--      crew_apps_off   they would, with the switch for crew apps on
--      ask_an_admin    they never do: a role that connects no app, a bot asked
--                      for by somebody who does not run the workspace, nobody
--                      at work here, or a workspace that is closed
-- ---------------------------------------------------------------------------
create function public.app_let_in_word(p_company_id uuid, p_person_id uuid, p_for_person boolean)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
             when m.role in ('owner', 'admin') then 'go'
             when m.role = 'member' and p_for_person is true
               then case when w.crew_apps_enabled then 'go' else 'crew_apps_off' end
             else 'ask_an_admin'
           end
      from public.company_members m
      join public.companies w on w.id = m.company_id
     where m.company_id = p_company_id
       and m.user_id = p_person_id
       and m.deactivated_at is null
       and w.deleted_at is null
  ), 'ask_an_admin')
$$;
revoke execute on function public.app_let_in_word(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;

-- The same question as before, asked of that one rule.
create or replace function public.app_may_let_in(p_company_id uuid, p_person_id uuid, p_for_person boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.app_let_in_word(p_company_id, p_person_id, p_for_person) = 'go'
$$;
revoke execute on function public.app_may_let_in(uuid, uuid, boolean) from public, anon, authenticated, service_role;

-- The word for the Allow page, before a request is stored: always one row.
create function public.app_let_in_seen(p_company_id uuid, p_person_id uuid, p_for_person boolean)
returns table (word text)
language sql
stable
security definer
set search_path = ''
as $$
  select public.app_let_in_word(p_company_id, p_person_id, p_for_person)
$$;
revoke execute on function public.app_let_in_seen(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.app_let_in_seen(uuid, uuid, boolean) to service_role;

drop function pg_temp.reword(regprocedure, text, text);
