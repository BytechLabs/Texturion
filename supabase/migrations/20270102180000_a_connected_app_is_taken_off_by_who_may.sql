-- The connected apps somebody is shown, and the step that disconnects one (D275).
--
-- Until now the server could write the columns that end a connection, and
-- nothing said who may ask. Nothing asked yet either: no screen shows a
-- connected app. The list that does comes next, and these are its steps.
--
--   1. `app_connection_stop`     what stands in the way of a disconnect, as one word
--   2. `app_connections_seen`    the connections one person is shown, each with
--                                that word, so the screen offers only what the
--                                step below would take
--   3. `app_connection_end`      the disconnect itself, with its line in the history
--
-- The rules:
--   - Somebody sees and disconnects the apps that work for them. Whoever runs
--     the workspace (owner, admin) sees and disconnects every app connected to
--     it. Anybody else is told there is no such connection, whether there is
--     or not, and waits for nothing to be told so.
--   - Disconnecting takes away, so nothing else is asked: no proof, and it is
--     taken while "This wasn't me" holds (D331).
--   - It is not taken back here. The app is connected again by a new press on
--     Allow, with everything a press asks.
--   - A workspace's own app is not disconnected here: it ends when it is removed.
--
-- Pausing and starting again are not here yet. The list says how a connection
-- stands all the same, so a pause of ours shows.

-- ---------------------------------------------------------------------------
-- 1. What stands in the way of a disconnect, in one word.
--
--    'go'    nothing does
--    or why not: 'gone' (none such, ended already, or not this person's to
--    see) and 'own_app'.
--
--    Asked with the row as it is read: for the list, before the step takes a
--    lock, and again under it.
-- ---------------------------------------------------------------------------
create function public.app_connection_stop(
  p_connection public.app_connections,
  p_person_id  uuid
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
  return 'go';
end $$;
revoke execute on function public.app_connection_stop(public.app_connections, uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The connections one person is shown in one workspace: the ones that work
--    for them, and for whoever runs the workspace every one. Ended ones are not
--    shown. One that ran out is, until somebody disconnects it or allows it
--    again. Newest first, and no more than 500.
-- ---------------------------------------------------------------------------
create function public.app_connections_seen(p_company_id uuid, p_person_id uuid)
returns table (
  id             uuid,
  registered_app text,
  company_app_id uuid,
  own_app_name   text,
  person_id      uuid,
  connected_at   timestamptz,
  scopes         text[],
  all_numbers    boolean,
  number_ids     uuid[],
  expires_at     timestamptz,
  ran_out        boolean,
  paused         boolean,
  paused_by_us   boolean,
  last_used_at   timestamptz,
  disconnect     text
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
           c.last_used_at,
           public.app_connection_stop(c, p_person_id)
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
-- 3. The disconnect. One word, always: 'done', or why not, in the words of
--    step 1.
--
--    Whether this person is shown the connection at all is decided from a
--    plain read, before any lock: whose it is and where never change, and who
--    is on the team is under neither lock. So somebody who is not shown waits
--    behind nobody. Then the locks, in the order a press on Allow takes them
--    (the person the app works for, then the connection's row), and the same
--    question again under them.
-- ---------------------------------------------------------------------------
create function public.app_connection_end(
  p_connection_id uuid,
  p_person_id     uuid,
  p_company_id    uuid
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_connection public.app_connections;
  v_word       text;
begin
  select * into v_connection
    from public.app_connections c
   where c.id = p_connection_id and c.company_id = p_company_id;
  v_word := public.app_connection_stop(v_connection, p_person_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;

  if v_connection.person_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('app_connections:' || v_connection.person_id::text, 0));
  end if;
  select * into v_connection
    from public.app_connections c
   where c.id = p_connection_id and c.company_id = p_company_id
     for update;
  v_word := public.app_connection_stop(v_connection, p_person_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;

  update public.app_connections c
     set disconnected_at = clock_timestamp(), disconnected_by = p_person_id
   where c.id = v_connection.id;
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (v_connection.company_id, p_person_id, 'app_connection.disconnected', 'app_connection',
          v_connection.id::text, '{}'::jsonb,
          jsonb_build_object('app', v_connection.registered_app,
                             'for_person', v_connection.person_id is not null,
                             'their_own', v_connection.person_id is not distinct from p_person_id));
  return 'done';
end $$;
revoke execute on function public.app_connection_end(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.app_connection_end(uuid, uuid, uuid) to service_role;
