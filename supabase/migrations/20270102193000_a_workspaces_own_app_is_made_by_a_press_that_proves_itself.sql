-- A workspace's own app is made, given more and given a new token by a press
-- that asks what a press on Allow asks (D275, D370).
--
-- The steps that make such an app (20261231235900) ask one thing: that whoever
-- presses runs the workspace. Since then every other press that gives an app
-- something asks more (D331, D344, D364). These are the same presses for an
-- app of a workspace's own, and the server asks these and no longer the ones
-- underneath.
--
--   1. `company_app_stop`        what stands in the way, as one word
--   2. `app_give_stop`           what a press that gives is asked, for any app
--      `app_give_written`        and what is written down once it gave
--      `company_app_numbers_fit` whether the numbers chosen are this workspace's
--   3. `company_app_make`        the press on "Create app"
--   4. `company_app_give`        other permissions, other numbers, another end
--   5. `company_app_new_token`   a new token in place of the one it carries
--   6. `company_app_name_set`    another name
--      `company_app_remove`      removing it, which ends its token for good
--   7. the server asks these, and not the steps underneath
--   8. "This wasn't me" (D331) also removes an app that was given more since
--
-- The rules:
--   - Making an app, giving it more and a new token give something. So each
--     asks proof that this sign-in is the person's own and was not used to
--     give anything before, a workspace that takes changes, and room in the
--     workspace's count of changes that take proof.
--   - Less for an app gives nothing: fewer permissions, fewer numbers, an
--     earlier end. Nothing is asked for it, it is taken while "This wasn't me"
--     holds, and it writes no stamp of somebody having given.
--   - Another name and removing the app give nothing either, and ask
--     nothing. They are steps that answer one word now, like the others.
--   - Each press decides before any lock and asks again under them: whoever
--     presses, then the count, then the app's connection.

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
-- 1. What stands in the way of a press on a workspace's own app, or on
--    "Create app" when no app is named.
--      go          nothing
--      gone        a closed workspace, nobody at work here, or no such app
--      not_yours   somebody at work here who does not run the workspace
-- ---------------------------------------------------------------------------
create function public.company_app_stop(p_company_id uuid, p_person_id uuid, p_company_app_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select w.deleted_at is null from public.companies w where w.id = p_company_id) is not true then 'gone'
    when public.app_rules_member(p_company_id, p_person_id, false) is not true then 'gone'
    when public.app_rules_member(p_company_id, p_person_id, true) is not true then 'not_yours'
    when p_company_app_id is not null and not exists (
      select 1
        from public.company_apps a
        join public.app_connections c
          on c.company_app_id = a.id and c.company_id = a.company_id and c.disconnected_at is null
       where a.id = p_company_app_id and a.company_id = p_company_id and a.removed_at is null) then 'gone'
    else 'go'
  end
$$;
-- Asked by the presses here, which run as their owner, and by nobody else.
revoke execute on function public.company_app_stop(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. What a press that gives is asked, under the lock of the workspace's
--    count. Null for nothing, or:
--      changes_stopped        "This wasn't me" holds (D331)
--      too_many_changes       no room in the hour's count
--      authenticator, email   the proof that is missing
--    Proof counts when it is newer than what this person's proof gave before,
--    and never when it is older than ten minutes.
-- ---------------------------------------------------------------------------
create function public.app_give_stop(p_company_id uuid, p_person_id uuid, p_session_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now     timestamptz := clock_timestamp();
  v_changes record;
begin
  if (select w.changes_stopped_until is null or w.changes_stopped_until <= v_now
        from public.companies w where w.id = p_company_id and w.deleted_at is null) is not true then
    return 'changes_stopped';
  end if;
  select * into v_changes from public.app_count_standing(p_company_id, 'proof_changes', 'company', v_now);
  if v_changes.used >= public.app_limit_in_force('proof_changes', p_company_id, null) then
    return 'too_many_changes';
  end if;
  return public.app_allow_missing_proof(p_person_id, p_session_id,
    greatest(public.app_proof_spent_at(p_person_id), v_now - interval '10 minutes'));
end $$;
-- Asked by the presses here, which run as their owner, and by nobody else.
revoke execute on function public.app_give_stop(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- What is written once it gave: the proof is spent, and the press is counted.
-- The whole number, written under the count's lock, as every count is.
create function public.app_give_written(p_company_id uuid, p_person_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now     timestamptz := clock_timestamp();
  v_changes record;
begin
  select * into v_changes from public.app_count_standing(p_company_id, 'proof_changes', 'company', v_now);
  insert into public.app_proofs_spent as s (person_id, spent_at)
  values (p_person_id, v_now)
  on conflict (person_id) do update set spent_at = excluded.spent_at;
  insert into public.app_counts as n (company_id, limit_id, counted_for, period_start, period_end, used)
  values (p_company_id, 'proof_changes', 'company', v_changes.period_start, v_changes.period_end, v_changes.used + 1)
  on conflict on constraint app_counts_pkey
  do update set used = excluded.used, period_end = excluded.period_end;
end $$;
-- Asked by the presses here, which run as their owner, and by nobody else.
revoke execute on function public.app_give_written(uuid, uuid) from public, anon, authenticated, service_role;

-- The numbers of a press: every number, or some of this workspace's own. No
-- number at all is an app that reaches nothing, which nobody means to make.
create function public.company_app_numbers_fit(p_company_id uuid, p_all_numbers boolean, p_numbers uuid[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_all_numbers then cardinality(p_numbers) = 0
    else cardinality(p_numbers) > 0 and not exists (
      select 1 from unnest(p_numbers) as chosen(number_id)
       where not exists (select 1 from public.phone_numbers n
                          where n.id = chosen.number_id and n.company_id = p_company_id))
  end
$$;
revoke execute on function public.company_app_numbers_fit(uuid, boolean, uuid[]) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The press on "Create app". One row, which says how it went:
--      done              the app, its connection and its token are there
--      gone, not_yours   from `company_app_stop`
--      too_many_today    this person connected as many apps as a day takes
--      too_many_apps     the workspace has as many apps and keys as it may
--      numbers           none was chosen, or one is not this workspace's
--      name_taken        the workspace has an app whose name reads the same
--      name              no name, one too long, or one with a character nobody sees
--      changes_stopped, too_many_changes, authenticator, email
--                        from `app_give_stop`
-- ---------------------------------------------------------------------------
create function public.company_app_make(
  p_company_id  uuid,
  p_person_id   uuid,
  p_session_id  uuid,
  p_name        text,
  p_scopes      text[],
  p_all_numbers boolean,
  p_number_ids  uuid[],
  p_expires_at  timestamptz,
  p_token_hash  text,
  p_shown       text
) returns table (
  word           text,
  company_app_id uuid,
  connection_id  uuid
)
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_numbers    uuid[] := public.app_numbers_of_a_press(p_all_numbers, p_number_ids);
  v_word       text;
  v_app        uuid;
  v_connection uuid;
  v_rule       text;
begin
  v_word := public.company_app_stop(p_company_id, p_person_id, null);
  if v_word is distinct from 'go' then
    return query select coalesce(v_word, 'gone'), null::uuid, null::uuid;
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('app_connections:' || p_person_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(
    'app_counts:' || p_company_id::text || ':proof_changes:company', 0));
  v_word := public.company_app_stop(p_company_id, p_person_id, null);
  if v_word is distinct from 'go' then
    return query select coalesce(v_word, 'gone'), null::uuid, null::uuid;
    return;
  end if;
  -- The day's count of new connections, which the step underneath holds too.
  -- Said here as a word, before a code is asked for.
  if (select count(*) from public.app_connections c
       where c.connected_by = p_person_id and c.connected_at > clock_timestamp() - interval '1 day')
     >= public.app_limit_highest('new_connections') then
    return query select 'too_many_today'::text, null::uuid, null::uuid;
    return;
  end if;
  -- Room for one more, which the table's own rule holds too. It waits its turn
  -- behind whoever else is making an app or a key here.
  if not public.app_rules_room_for_one_more(p_company_id) then
    return query select 'too_many_apps'::text, null::uuid, null::uuid;
    return;
  end if;
  if not public.company_app_numbers_fit(p_company_id, p_all_numbers, v_numbers) then
    return query select 'numbers'::text, null::uuid, null::uuid;
    return;
  end if;
  v_word := public.app_give_stop(p_company_id, p_person_id, p_session_id);
  if v_word is not null then
    return query select v_word, null::uuid, null::uuid;
    return;
  end if;

  begin
    select made.company_app_id, made.connection_id into v_app, v_connection
      from public.company_app_create(p_company_id, p_person_id, p_name, p_scopes, p_all_numbers,
                                     p_number_ids, p_expires_at, p_token_hash, p_shown) made;
  exception
    when unique_violation then
      get stacked diagnostics v_rule = constraint_name;
      if v_rule is distinct from 'company_apps_live_name_idx' then
        raise;
      end if;
      return query select 'name_taken'::text, null::uuid, null::uuid;
      return;
    when check_violation then
      -- Told by which of the table's rules refused it. The rules stay the table's.
      get stacked diagnostics v_rule = constraint_name;
      if v_rule is null or v_rule not in ('company_apps_name_check', 'company_apps_name_hides_nothing') then
        raise;
      end if;
      return query select 'name'::text, null::uuid, null::uuid;
      return;
  end;
  perform public.app_give_written(p_company_id, p_person_id);
  return query select 'done'::text, v_app, v_connection;
end $$;
revoke execute on function public.company_app_make(uuid, uuid, uuid, text, text[], boolean, uuid[], timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.company_app_make(uuid, uuid, uuid, text, text[], boolean, uuid[], timestamptz, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 4. Other permissions, other numbers, another end. The list given is the
--    whole list from now on.
--      done              it is so now, or was already
--      gone, not_yours   from `company_app_stop`
--      numbers           none was chosen, or one is not this workspace's
--      changes_stopped, too_many_changes, authenticator, email
--                        when it gives more, from `app_give_stop`
--    More is: a permission it did not hold, every number where it had some, a
--    number it did not have, a later end or none where it had one.
-- ---------------------------------------------------------------------------
create function public.company_app_give(
  p_company_id     uuid,
  p_company_app_id uuid,
  p_person_id      uuid,
  p_session_id     uuid,
  p_scopes         text[],
  p_all_numbers    boolean,
  p_number_ids     uuid[],
  p_expires_at     timestamptz
) returns text
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_numbers uuid[] := public.app_numbers_of_a_press(p_all_numbers, p_number_ids);
  v_word    text;
  v_before  public.app_connections;
  v_had     uuid[];
  v_name    text;
  v_more    boolean;
begin
  if p_company_app_id is null or p_scopes is null or p_all_numbers is null then
    raise exception 'this change of an app is incomplete' using errcode = 'check_violation';
  end if;
  v_word := public.company_app_stop(p_company_id, p_person_id, p_company_app_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('app_connections:' || p_person_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(
    'app_counts:' || p_company_id::text || ':proof_changes:company', 0));
  select c.* into v_before
    from public.app_connections c
   where c.company_app_id = p_company_app_id and c.company_id = p_company_id and c.disconnected_at is null
     for update;
  select a.name into v_name
    from public.company_apps a
   where a.id = p_company_app_id and a.company_id = p_company_id and a.removed_at is null;
  v_word := public.company_app_stop(p_company_id, p_person_id, p_company_app_id);
  if v_word is distinct from 'go' or v_before.id is null or v_name is null then
    return case when v_word is distinct from 'go' then coalesce(v_word, 'gone') else 'gone' end;
  end if;
  if p_expires_at is not null and p_expires_at <= clock_timestamp() then
    raise exception 'an app is changed with time left' using errcode = 'check_violation';
  end if;
  if not public.company_app_numbers_fit(p_company_id, p_all_numbers, v_numbers) then
    return 'numbers';
  end if;

  v_had := array(select n.phone_number_id from public.app_connection_numbers n where n.connection_id = v_before.id);
  v_more := not (p_scopes <@ v_before.scopes)
         or (p_all_numbers and not v_before.all_numbers)
         or (not p_all_numbers and not v_before.all_numbers and not (v_numbers <@ v_had))
         or (v_before.expires_at is not null and (p_expires_at is null or p_expires_at > v_before.expires_at));
  if v_more then
    v_word := public.app_give_stop(p_company_id, p_person_id, p_session_id);
    if v_word is not null then
      return v_word;
    end if;
    perform public.company_app_change(p_company_id, p_company_app_id, p_person_id, p_scopes, p_all_numbers,
                                      p_number_ids, p_expires_at);
    perform public.app_give_written(p_company_id, p_person_id);
    return 'done';
  end if;

  -- The same as it has: nothing is written.
  if p_scopes @> v_before.scopes and p_all_numbers = v_before.all_numbers and v_numbers @> v_had
     and p_expires_at is not distinct from v_before.expires_at then
    return 'done';
  end if;
  -- Less. Nothing is given, so nothing more is asked, and no stamp says that somebody gave.
  -- Its numbers first. One that had some keeps a part of them, so rows only go.
  -- One that had every number gets a row for each it keeps while it still has
  -- them all, and only then stops having them all.
  delete from public.app_connection_numbers n
   where n.connection_id = v_before.id and not (n.phone_number_id = any (v_numbers));
  insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
  select v_before.id, p_company_id, chosen.number_id
    from unnest(v_numbers) as chosen(number_id)
   where v_before.all_numbers;
  update public.app_connections c
     set scopes = p_scopes, all_numbers = p_all_numbers, expires_at = p_expires_at
   where c.id = v_before.id;
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p_company_id, p_person_id, 'company_app.changed', 'company_app', p_company_app_id::text,
          jsonb_build_object('name', v_name, 'scopes', to_jsonb(v_before.scopes),
                             'all_numbers', v_before.all_numbers, 'expires_at', v_before.expires_at),
          jsonb_build_object('name', v_name, 'scopes', to_jsonb(p_scopes), 'all_numbers', p_all_numbers,
                             'numbers', cardinality(v_numbers), 'expires_at', p_expires_at));
  return 'done';
end $$;
revoke execute on function public.company_app_give(uuid, uuid, uuid, uuid, text[], boolean, uuid[], timestamptz)
  from public, anon, authenticated;
grant execute on function public.company_app_give(uuid, uuid, uuid, uuid, text[], boolean, uuid[], timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- 5. A new token in place of the one it carries. A token is a way in, so this
--    asks what making the app asks.
--      done              the token it carried has stopped and the new one is kept
--      gone, not_yours   from `company_app_stop`
--      changes_stopped, too_many_changes, authenticator, email
--                        from `app_give_stop`
-- ---------------------------------------------------------------------------
create function public.company_app_new_token(
  p_company_id     uuid,
  p_company_app_id uuid,
  p_person_id      uuid,
  p_session_id     uuid,
  p_token_hash     text,
  p_shown          text
) returns text
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_word text;
begin
  if p_company_app_id is null then
    raise exception 'this press on Replace is incomplete' using errcode = 'check_violation';
  end if;
  v_word := public.company_app_stop(p_company_id, p_person_id, p_company_app_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('app_connections:' || p_person_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(
    'app_counts:' || p_company_id::text || ':proof_changes:company', 0));
  perform 1
     from public.app_connections c
    where c.company_app_id = p_company_app_id and c.company_id = p_company_id and c.disconnected_at is null
      for update;
  v_word := public.company_app_stop(p_company_id, p_person_id, p_company_app_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;
  v_word := public.app_give_stop(p_company_id, p_person_id, p_session_id);
  if v_word is not null then
    return v_word;
  end if;

  perform public.company_app_token_replace(p_company_id, p_company_app_id, p_person_id, p_token_hash, p_shown);
  perform public.app_give_written(p_company_id, p_person_id);
  return 'done';
end $$;
revoke execute on function public.company_app_new_token(uuid, uuid, uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.company_app_new_token(uuid, uuid, uuid, uuid, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 6. Another name, and removing it. Neither gives the app anything, so neither
--    asks for proof or counts, and both are taken while "This wasn't me" holds.
--      done         it has the name, or it is removed
--      gone, not_yours   from `company_app_stop`
--      name_taken   the workspace has another app whose name reads the same
--      name         no name, one too long, or one with a character nobody sees
-- ---------------------------------------------------------------------------
create function public.company_app_name_set(
  p_company_id     uuid,
  p_company_app_id uuid,
  p_person_id      uuid,
  p_name           text
) returns text
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_word text;
  v_rule text;
begin
  if p_company_app_id is null or p_name is null then
    raise exception 'this press on Rename is incomplete' using errcode = 'check_violation';
  end if;
  v_word := public.company_app_stop(p_company_id, p_person_id, p_company_app_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;
  perform 1 from public.company_apps a
    where a.id = p_company_app_id and a.company_id = p_company_id for update;
  v_word := public.company_app_stop(p_company_id, p_person_id, p_company_app_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;
  begin
    perform public.company_app_rename(p_company_id, p_company_app_id, p_person_id, p_name);
  exception
    when unique_violation then
      get stacked diagnostics v_rule = constraint_name;
      if v_rule is distinct from 'company_apps_live_name_idx' then
        raise;
      end if;
      return 'name_taken';
    when check_violation then
      get stacked diagnostics v_rule = constraint_name;
      if v_rule is null or v_rule not in ('company_apps_name_check', 'company_apps_name_hides_nothing') then
        raise;
      end if;
      return 'name';
  end;
  return 'done';
end $$;
revoke execute on function public.company_app_name_set(uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.company_app_name_set(uuid, uuid, uuid, text)
  to service_role;

create function public.company_app_remove(
  p_company_id     uuid,
  p_company_app_id uuid,
  p_person_id      uuid
) returns text
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_word text;
  v_done integer;
begin
  if p_company_app_id is null then
    raise exception 'this press on Remove is incomplete' using errcode = 'check_violation';
  end if;
  v_word := public.company_app_stop(p_company_id, p_person_id, p_company_app_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;
  perform 1 from public.company_apps a
    where a.id = p_company_app_id and a.company_id = p_company_id for update;
  v_word := public.company_app_stop(p_company_id, p_person_id, p_company_app_id);
  if v_word is distinct from 'go' then
    return coalesce(v_word, 'gone');
  end if;
  -- The table's own rules end its connection, and with it its token, and write
  -- the line in the workspace's history (`company_apps_removed`).
  update public.company_apps a
     set removed_at = now(), removed_by = p_person_id
   where a.id = p_company_app_id and a.company_id = p_company_id and a.removed_at is null;
  get diagnostics v_done = row_count;
  if v_done <> 1 then
    raise exception 'an app that is there was not removed' using errcode = 'internal_error';
  end if;
  return 'done';
end $$;
revoke execute on function public.company_app_remove(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.company_app_remove(uuid, uuid, uuid)
  to service_role;

-- A number's row is more for a connection that has some numbers, and nothing
-- for one that has them all. So a row is written with a press that gives, as it
-- was, or for a connection that has every number: the way from every number to
-- some of them, which takes away.
select pg_temp.reword(
  'public.app_connection_numbers_rules()',
  $old$          and c.disconnected_at is null and c.granted_at = now()) then
$old$,
  $new$          and c.disconnected_at is null and (c.granted_at = now() or c.all_numbers)) then
$new$);

-- ---------------------------------------------------------------------------
-- 7. The server asks the presses above. The steps underneath are run by them,
--    as their owner, and by nobody else.
-- ---------------------------------------------------------------------------
revoke execute on function
  public.company_app_create(uuid, uuid, text, text[], boolean, uuid[], timestamptz, text, text),
  public.company_app_change(uuid, uuid, uuid, text[], boolean, uuid[], timestamptz),
  public.company_app_token_replace(uuid, uuid, uuid, text, text),
  public.company_app_rename(uuid, uuid, uuid, text)
  from service_role;

-- ---------------------------------------------------------------------------
-- 8. "This wasn't me" (D331) removes a workspace's own app that is new, or
--    whose token is. One that was given more since is new in the same way.
-- ---------------------------------------------------------------------------
select pg_temp.reword(
  'public.end_ways_in_since(uuid,timestamptz)',
  $old$          where a.company_app_id = o.id and a.company_id = o.company_id and t.issued_at > p_from));
$old$,
  $new$          where a.company_app_id = o.id and a.company_id = o.company_id and t.issued_at > p_from)
         or exists (
         select 1 from public.app_connections a
          where a.company_app_id = o.id and a.company_id = o.company_id and a.granted_at > p_from));
$new$);

drop function pg_temp.reword(regprocedure, text, text);
