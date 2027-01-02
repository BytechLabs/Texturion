-- A connected app is paused and turned back on, by one step each that holds
-- who may (D275).
--
-- The list of connected apps and the disconnect are there already
-- (20270102180000). These are the two changes in between, and what has to hold
-- around them.
--
--   1. when an app was turned back on, and by whom, is kept on its row
--   2. a pause is written by a step here and by nothing else
--   3. `app_proof_spent_at`          one proof gives back one thing
--   4. `app_connection_stop`         what stands in the way of one change, as one word
--   5. `app_connections_seen`        the list says that word for each change
--   6. `app_connection_end`          the disconnect, as it was
--   7. `app_connection_pause`        the pause
--   8. `app_connection_turn_on`      the pause lifted
--   9. "This wasn't me" (D331) also ends what was turned back on since
--
-- The rules:
--   - Somebody sees and changes the apps that work for them. Whoever runs the
--     workspace (owner, admin) sees and changes every app connected to it.
--     Anybody else is told there is no such connection, whether there is or not.
--   - Pausing takes away, so nothing else is asked: no proof, and it is taken
--     while "This wasn't me" holds.
--   - A pause by whoever runs the workspace goes over the pause somebody set
--     for their own app, and is then theirs to lift.
--   - Turning back on gives back. What we paused, nobody here turns back on.
--     What somebody paused for their own app, only they turn back on, and only
--     while they could still let an app in for themselves. Anything else is
--     turned back on by whoever runs the workspace.
--   - So it asks what a press on Allow asks: proof that is newer than the
--     pause and was not used to give anything back before, a workspace that
--     takes changes (not while "This wasn't me" holds), and room in the
--     workspace's count of changes that take proof. A workspace that was
--     closed has nothing to turn on.
--   - A workspace's own app is not paused here: its page is where it ends.

-- ---------------------------------------------------------------------------
-- 1. When it was turned back on, and by whom. Empty for an app that never was,
--    and the person is empty when we lifted a pause of ours.
-- ---------------------------------------------------------------------------
alter table public.app_connections
  add column turned_on_at timestamptz,
  add column turned_on_by uuid references auth.users(id) on delete restrict,
  add constraint app_connections_turned_on_check check (turned_on_by is null or turned_on_at is not null);
create index app_connections_turned_on_by_idx on public.app_connections (turned_on_by)
  where turned_on_by is not null;

-- ---------------------------------------------------------------------------
-- 2. A pause is written by a step of the database and by nothing else. The
--    server keeps what it could write before, but for these two columns.
--
--    The table says three things by itself, whatever writes:
--      - a pause starts at the moment it is written, by the clock on the wall,
--        and a pause that changes hands starts again: proof counts for turning
--        an app back on only when it is newer than the pause
--      - a pause that is lifted says when, by the same clock, and who: somebody
--        at work in this workspace, or nobody for a pause of ours
--      - nothing else writes when or who
-- ---------------------------------------------------------------------------
revoke update (paused_at, paused_by) on table public.app_connections from service_role;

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

select pg_temp.reword(
  'public.app_connections_rules()',
  $old$    new.last_used_at := null;
$old$,
  $new$    new.last_used_at := null;
    new.turned_on_at := null;
    new.turned_on_by := null;
$new$);

select pg_temp.reword(
  'public.app_connections_rules()',
  $old$  if new.paused_at is not null and old.paused_at is null then
    new.paused_at := now();
  end if;
$old$,
  $new$  if new.paused_at is not null
     and (old.paused_at is null
          or new.paused_at is distinct from old.paused_at
          or new.paused_by is distinct from old.paused_by) then
    new.paused_at := clock_timestamp();
  end if;
  if old.paused_at is not null and new.paused_at is null then
    if old.paused_by is null then
      new.turned_on_by := null;
    elsif public.app_rules_member(new.company_id, new.turned_on_by, false) is not true then
      raise exception 'an app is turned back on by somebody at work here' using errcode = 'check_violation';
    end if;
    new.turned_on_at := clock_timestamp();
  elsif new.turned_on_at is distinct from old.turned_on_at
     or new.turned_on_by is distinct from old.turned_on_by then
    raise exception 'when an app was turned back on is written as its pause is lifted'
      using errcode = 'check_violation';
  end if;
$new$);

-- ---------------------------------------------------------------------------
-- 3. One proof gives back one thing. The moment this person last let an app
--    in or turned one back on, here or anywhere: what was proved before it has
--    been used. A press on Allow asks this too, from here on.
--
--    Turning back on is remembered in a row of the person's own, since a
--    connection's row keeps one moment and the next person to turn the same
--    app back on writes over it. The step writes that row under the person's
--    lock, and nobody else reads or writes it.
-- ---------------------------------------------------------------------------
create table public.app_proofs_spent (
  person_id uuid primary key references auth.users (id) on delete cascade,
  spent_at  timestamptz not null
);
alter table public.app_proofs_spent enable row level security;
revoke all on table public.app_proofs_spent from public, anon, authenticated, service_role;
comment on table public.app_proofs_spent is
  'When somebody last turned a connected app back on: what they proved before it has been used.';

insert into restore.tables (name, how, why) values
  ('app_proofs_spent', 'stays', 'A person''s');

create function public.app_proof_spent_at(p_person_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    (select max(r.answered_at) from public.app_allow_requests r
      where r.person_id = p_person_id and r.allowed),
    (select s.spent_at from public.app_proofs_spent s
      where s.person_id = p_person_id))
$$;
revoke execute on function public.app_proof_spent_at(uuid)
  from public, anon, authenticated, service_role;

select pg_temp.reword(
  'public.app_allow_stop(uuid,uuid,uuid,uuid)',
  $old$  -- One proof, one press: what was proved before this person last let an app
  -- in, here or anywhere, has been used.
  return public.app_allow_missing_proof(p_person_id, p_session_id, greatest(
    v_request.created_at,
    (select max(r.answered_at) from public.app_allow_requests r
      where r.person_id = p_person_id and r.allowed)));
$old$,
  $new$  -- One proof, one press: what was proved before this person last let an app
  -- in or turned one back on, here or anywhere, has been used.
  return public.app_allow_missing_proof(p_person_id, p_session_id, greatest(
    v_request.created_at, public.app_proof_spent_at(p_person_id)));
$new$);

-- ---------------------------------------------------------------------------
-- 4. What stands in the way of one change, in one word.
--
--    'go'    nothing does
--    'done'  it is so already, and nothing is written
--    or why not: 'gone' (none such, ended already, or not this person's to
--    see), 'own_app', 'ours' and 'not_yours'.
--
--    This is who may, which is what the list shows. What else turning back on
--    asks (a workspace that takes changes, the count, proof) is asked by that
--    step alone, so nobody is told about a proof for an app that is not theirs
--    to turn on.
--
--    Asked with the row as it is read: for the list, before a step takes a
--    lock, and again under it.
-- ---------------------------------------------------------------------------
drop function public.app_connection_stop(public.app_connections, uuid);

create function public.app_connection_stop(
  p_connection public.app_connections,
  p_person_id  uuid,
  p_what       text
) returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_runs   boolean;
  v_theirs boolean;
begin
  if p_what is null or p_what not in ('pause', 'turn_on', 'disconnect') then
    raise exception 'a connection is paused, turned back on or disconnected'
      using errcode = 'check_violation';
  end if;
  if p_connection.id is null or p_person_id is null then
    return 'gone';
  end if;
  v_runs := public.app_rules_member(p_connection.company_id, p_person_id, true);
  -- Theirs is what works for them. Who connected it says nothing about that.
  v_theirs := p_connection.person_id is not distinct from p_person_id
    and public.app_rules_member(p_connection.company_id, p_person_id, false);
  if (v_runs or v_theirs) is not true then
    return 'gone';
  end if;
  if p_connection.disconnected_at is not null then
    return 'gone';
  end if;
  if p_connection.company_app_id is not null then
    return 'own_app';
  end if;
  if p_what = 'disconnect' then
    return 'go';
  end if;

  if p_what = 'pause' then
    -- A pause stays whose it is: nobody pauses over somebody else's.
    return case when p_connection.paused_at is null then 'go' else 'done' end;
  end if;

  if p_connection.paused_at is null then
    return 'done';
  end if;
  if p_connection.paused_by is null then
    return 'ours';
  end if;
  if p_connection.person_id is not null and p_connection.paused_by = p_connection.person_id then
    if v_theirs is not true
       or public.app_may_let_in(p_connection.company_id, p_person_id, true) is not true then
      return 'not_yours';
    end if;
  elsif v_runs is not true then
    return 'not_yours';
  end if;
  return 'go';
end $$;
revoke execute on function public.app_connection_stop(public.app_connections, uuid, text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The connections one person is shown in one workspace: the ones that work
--    for them, and for whoever runs the workspace every one. Ended ones are not
--    shown. One that ran out is, until somebody disconnects it or allows it
--    again. Newest first, and no more than 500. Each says the word of step 4
--    for every change, so the screen offers only what a step would take.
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
-- 6. The disconnect, as it was: it asks step 4 by its new name.
-- ---------------------------------------------------------------------------
select pg_temp.reword(
  'public.app_connection_end(uuid,uuid,uuid)',
  $old$  v_word := public.app_connection_stop(v_connection, p_person_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;

  if v_connection.person_id is not null then$old$,
  $new$  v_word := public.app_connection_stop(v_connection, p_person_id, 'disconnect');
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;

  if v_connection.person_id is not null then$new$);

select pg_temp.reword(
  'public.app_connection_end(uuid,uuid,uuid)',
  $old$     for update;
  v_word := public.app_connection_stop(v_connection, p_person_id);
$old$,
  $new$     for update;
  v_word := public.app_connection_stop(v_connection, p_person_id, 'disconnect');
$new$);

-- ---------------------------------------------------------------------------
-- 7. The pause. One word, always: 'done', or why not, in the words of step 4.
--    'done' also when it was paused already, and then nothing is written.
--
--    Whether this person is shown the connection at all is decided from a
--    plain read, before any lock, so somebody who is not shown waits behind
--    nobody. Then the locks, in the order a press on Allow takes them (the
--    person the app works for, then the connection's row), and the same
--    question again under them: also whether it is paused already, which a
--    turning back on that is under way can change.
-- ---------------------------------------------------------------------------
create function public.app_connection_pause(
  p_connection_id uuid,
  p_person_id     uuid,
  p_company_id    uuid
) returns text
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_connection public.app_connections;
  v_word       text;
begin
  select * into v_connection
    from public.app_connections c
   where c.id = p_connection_id and c.company_id = p_company_id;
  v_word := public.app_connection_stop(v_connection, p_person_id, 'pause');
  -- "Paused already" is only true under the lock: somebody may be turning it
  -- back on at this moment.
  if v_word is null or v_word not in ('go', 'done') then
    return coalesce(v_word, 'gone');
  end if;

  if v_connection.person_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('app_connections:' || v_connection.person_id::text, 0));
  end if;
  select * into v_connection
    from public.app_connections c
   where c.id = p_connection_id and c.company_id = p_company_id
     for update;
  v_word := public.app_connection_stop(v_connection, p_person_id, 'pause');
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;
  -- A workspace that was closed has nothing to pause.
  if (select w.deleted_at is null from public.companies w where w.id = p_company_id) is not true then
    return 'gone';
  end if;

  update public.app_connections c
     set paused_at = clock_timestamp(), paused_by = p_person_id
   where c.id = v_connection.id;
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (v_connection.company_id, p_person_id, 'app_connection.paused', 'app_connection',
          v_connection.id::text, '{}'::jsonb,
          jsonb_build_object('app', v_connection.registered_app,
                             'for_person', v_connection.person_id is not null,
                             'their_own', v_connection.person_id is not distinct from p_person_id));
  return 'done';
end $$;
revoke execute on function public.app_connection_pause(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.app_connection_pause(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 8. The pause lifted. One word, always: 'done', or why not: the words of
--    step 4, then 'gone' for a workspace that was closed, 'changes_stopped',
--    'too_many_changes', and the proof that is still owed ('authenticator',
--    'email'), in that order, so nobody proves anything for a change that
--    cannot be made. 'done' also when it was not paused, and then nothing is
--    written.
--
--    The locks in the order a press on Allow takes them: the people, the
--    workspace's count of changes that take proof, then the connection's row.
--    The people are whoever presses, as for a press on Allow, so that one
--    proof of theirs is never read by two presses at once in two workspaces,
--    and the person the app works for. Two people are locked smaller id
--    first, so two who turn on each other's apps wait and never hold each
--    other. "This wasn't me" waits at that count before it ends apps
--    (end_ways_in_since), so it finds what is being turned back on at that
--    moment, or this finds the workspace stopped.
--
--    The proof is newer than the pause and than anything this person gave
--    back with a proof before. The moment it is spent is the clock's, read
--    after every wait and written to the person's own row (step 3), so that
--    proof is older than it and is used by it.
-- ---------------------------------------------------------------------------
create function public.app_connection_turn_on(
  p_connection_id uuid,
  p_person_id     uuid,
  p_company_id    uuid,
  p_session_id    uuid
) returns text
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_connection public.app_connections;
  v_word       text;
  v_now        timestamptz;
  v_changes    record;
  v_first      uuid;
  v_second     uuid;
begin
  select * into v_connection
    from public.app_connections c
   where c.id = p_connection_id and c.company_id = p_company_id;
  v_word := public.app_connection_stop(v_connection, p_person_id, 'turn_on');
  -- "At work already" is only true under the lock: somebody may be pausing it
  -- at this moment.
  if v_word is null or v_word not in ('go', 'done') then
    return coalesce(v_word, 'gone');
  end if;

  v_first := least(p_person_id, coalesce(v_connection.person_id, p_person_id));
  v_second := greatest(p_person_id, coalesce(v_connection.person_id, p_person_id));
  perform pg_advisory_xact_lock(hashtextextended('app_connections:' || v_first::text, 0));
  if v_second is distinct from v_first then
    perform pg_advisory_xact_lock(hashtextextended('app_connections:' || v_second::text, 0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'app_counts:' || p_company_id::text || ':proof_changes:company', 0));
  select * into v_connection
    from public.app_connections c
   where c.id = p_connection_id and c.company_id = p_company_id
     for update;
  v_word := public.app_connection_stop(v_connection, p_person_id, 'turn_on');
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;

  v_now := clock_timestamp();
  -- A workspace that was closed has nothing to turn on.
  if (select w.deleted_at is null from public.companies w where w.id = p_company_id) is not true then
    return 'gone';
  end if;
  -- Nothing is given back while "This wasn't me" holds (D331).
  if (select w.changes_stopped_until is null or w.changes_stopped_until <= v_now
        from public.companies w where w.id = p_company_id) is not true then
    return 'changes_stopped';
  end if;
  select * into v_changes from public.app_count_standing(p_company_id, 'proof_changes', 'company', v_now);
  if v_changes.used >= public.app_limit_in_force('proof_changes', p_company_id, null) then
    return 'too_many_changes';
  end if;
  v_word := public.app_allow_missing_proof(p_person_id, p_session_id,
    greatest(v_connection.paused_at, public.app_proof_spent_at(p_person_id)));
  if v_word is not null then
    return v_word;
  end if;

  update public.app_connections c
     set paused_at = null, paused_by = null, turned_on_by = p_person_id
   where c.id = v_connection.id;
  insert into public.app_proofs_spent as s (person_id, spent_at)
  values (p_person_id, clock_timestamp())
  on conflict (person_id) do update set spent_at = excluded.spent_at;
  -- The whole number, written under the count's lock, as every count is.
  insert into public.app_counts as n (company_id, limit_id, counted_for, period_start, period_end, used)
  values (p_company_id, 'proof_changes', 'company', v_changes.period_start, v_changes.period_end, v_changes.used + 1)
  on conflict on constraint app_counts_pkey
  do update set used = excluded.used, period_end = excluded.period_end;
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (v_connection.company_id, p_person_id, 'app_connection.turned_on', 'app_connection',
          v_connection.id::text, '{}'::jsonb,
          jsonb_build_object('app', v_connection.registered_app,
                             'for_person', v_connection.person_id is not null,
                             'their_own', v_connection.person_id is not distinct from p_person_id));
  return 'done';
end $$;
revoke execute on function public.app_connection_turn_on(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.app_connection_turn_on(uuid, uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 9. "This wasn't me" (D331) ends the apps that were let in since. One that
--    was turned back on since was given back just the same.
-- ---------------------------------------------------------------------------
select pg_temp.reword(
  'public.end_ways_in_since(uuid,timestamptz)',
  $old$     and a.granted_at > p_from;
$old$,
  $new$     and greatest(a.granted_at, a.turned_on_at) > p_from;
$new$);

drop function pg_temp.reword(regprocedure, text, text);
