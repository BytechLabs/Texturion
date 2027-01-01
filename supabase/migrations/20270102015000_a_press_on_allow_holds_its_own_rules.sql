-- The press on Allow holds its own rules (D275).
--
-- Until now the press held who the request was stored for, the bot's rule and
-- the highest numbers, and the server held the rest: the workspace, who may
-- let an app in, the numbers in force and the proof. From here on one step,
-- `app_allow_stop`, says what would stop a press, in one word. The page's
-- question before a press (`app_allow_standing`) and the press itself
-- (`app_allow`) both ask it, the press under its locks, so the two can never
-- answer by different rules.
--
--   ran_out           not this person's request in this workspace, answered, or over
--   ask_an_admin      this person lets no app of this kind in here
--   changes_stopped   somebody said a change here was not theirs (D331)
--   too_many_today    as many apps as one person connects in a day
--   too_many_at_once  as many of their own apps as one person has at work
--   too_many_changes  as many presses as one workspace makes in an hour
--   authenticator     proof by authenticator is missing for this press
--   email             proof by emailed code is missing for this press
--
-- Proof is for one press: it counts when it was given after the request was
-- stored, so a page has been seen before anything is proved for it, and after
-- this person's last press on Allow, so one proof lets one app in.

set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Who lets an app in. Somebody who runs the workspace, for every app. A
--    crew member for an app of their own, once the owner has switched that on
--    (D275): crew, and no other role. The switch is off, and nothing turns it
--    on yet.
-- ---------------------------------------------------------------------------

alter table public.companies add column crew_apps_enabled boolean not null default false;
comment on column public.companies.crew_apps_enabled is
  'The owner lets crew members connect apps of their own (D275). Off until switched on.';

create function public.app_may_let_in(p_company_id uuid, p_person_id uuid, p_for_person boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.company_members m
      join public.companies w on w.id = m.company_id
     where m.company_id = p_company_id
       and m.user_id = p_person_id
       and m.deactivated_at is null
       and w.deleted_at is null
       and (m.role in ('owner', 'admin')
            or (m.role = 'member' and p_for_person and w.crew_apps_enabled))
  )
$$;
revoke execute on function public.app_may_let_in(uuid, uuid, boolean) from public, anon, authenticated, service_role;

-- Storing a request asks the same. One line of `app_allow_open` changes, in place.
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
  'public.app_allow_open(text,text,text,text[],text,text,text,boolean,uuid,uuid,text,timestamptz)',
  $old$  if not public.app_rules_member(p_company_id, p_person_id, false)
     or not exists (select 1 from public.companies w where w.id = p_company_id and w.deleted_at is null) then
$old$,
  $new$  if not public.app_may_let_in(p_company_id, p_person_id, p_for_person) then
$new$);

drop function pg_temp.reword(regprocedure, text, text);

-- ---------------------------------------------------------------------------
-- 2. What proof a sign-in still owes for a request stored at `p_since`.
--
--    First whatever the rule for every proved action lacks
--    (`api_missing_proof`). Then the same proof once more when it is older than
--    the request: the kind that rule leans on for this sign-in. Whoever changes
--    that rule reads this beside it.
--
--      an authenticator from before this sign-in   proved again since
--      no authenticator                            signed in by emailed code
--                                                  since, or typed one since
--      an authenticator added during this sign-in  an emailed code typed since
--
--    An authenticator's proof and a sign-in by emailed code are kept as the
--    nearest whole second, which can be half a second after the proof itself.
--    So they count from the first second that is wholly after `p_since`.
-- ---------------------------------------------------------------------------

create function public.app_allow_missing_proof(p_person_id uuid, p_session_id uuid, p_since timestamptz)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when general.missing is not null then general.missing
           when general.kind = 'authenticator'
             then case when given.by_authenticator > extract(epoch from p_since) + 0.5 then null else 'authenticator' end
           when general.timing = 'none'
             and given.by_email_sign_in > extract(epoch from p_since) + 0.5 then null
           when given.by_emailed_code > p_since then null
           else 'email'
         end
    from (select public.api_missing_proof(p_person_id, p_session_id) as missing,
                 timing,
                 case when timing = 'before' then 'authenticator' else 'email' end as kind
            from (select public.second_factor_timing(p_person_id, p_session_id) as timing) asked) general,
         (select greatest((o.proofs ->> 'totp')::bigint, (o.proofs ->> 'mfa/webauthn')::bigint) as by_authenticator,
                 (o.proofs ->> 'otp')::bigint as by_email_sign_in,
                 p.proved_at as by_emailed_code
            from (select 1) one
            left join auth.sessions s on s.id = p_session_id and s.user_id = p_person_id
            left join sign_in.sessions o on o.session_id = s.id
            left join public.sign_in_proofs p on p.user_id = p_person_id and p.session_id = p_session_id) given
$$;
revoke execute on function public.app_allow_missing_proof(uuid, uuid, timestamptz)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. What would stop a press, in one word, or null for nothing. It reads and
--    writes nothing down: the press asks it under its locks, the page's
--    question without them.
--
--    The order is the order a person can do something about it: the request
--    itself, then who they are here, then whether the workspace takes changes
--    at all, then the numbers, and the proof last, so nobody proves anything
--    for a press that cannot be made.
-- ---------------------------------------------------------------------------

create function public.app_allow_stop(
  p_request_id uuid,
  p_person_id  uuid,
  p_company_id uuid,
  p_session_id uuid
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now     timestamptz := clock_timestamp();
  v_request public.app_allow_requests;
  v_here    public.app_connections;
  v_changes record;
begin
  select * into v_request
    from public.app_allow_requests r
   where r.id = p_request_id
     and r.person_id = p_person_id
     and r.asked_in = p_company_id
     and r.answered_at is null
     and r.expires_at > v_now;
  if v_request.id is null then
    return 'ran_out';
  end if;
  if not public.app_may_let_in(p_company_id, p_person_id, v_request.for_person) then
    return 'ask_an_admin';
  end if;
  -- While "This wasn't me" holds, nothing new is let in (D331).
  if (select w.changes_stopped_until > v_now from public.companies w where w.id = p_company_id) then
    return 'changes_stopped';
  end if;

  -- The connection this press would be for, when there is one already.
  select * into v_here
    from public.app_connections c
   where c.company_id = p_company_id
     and c.registered_app = v_request.registered_app
     and c.person_id is not distinct from (case when v_request.for_person then p_person_id end)
     and c.disconnected_at is null;

  if v_here.id is null
     and (select count(*) from public.app_connections c
           where c.connected_by = p_person_id and c.connected_at > v_now - interval '1 day')
         >= public.app_limit_in_force('new_connections', p_company_id, null) then
    return 'too_many_today';
  end if;
  -- One more app at work for this person: a new one, or one that had run out and
  -- comes back with this press. One that ran out holds no place meanwhile.
  if v_request.for_person
     and (v_here.id is null or (v_here.expires_at is not null and v_here.expires_at <= v_now))
     and (select count(*) from public.app_connections c
           where c.person_id = p_person_id and c.disconnected_at is null
             and (c.expires_at is null or c.expires_at > v_now))
         >= public.app_limit_in_force('ai_connections_at_once', p_company_id, null) then
    return 'too_many_at_once';
  end if;
  select * into v_changes from public.app_count_standing(p_company_id, 'proof_changes', 'company', v_now);
  if v_changes.used >= public.app_limit_in_force('proof_changes', p_company_id, null) then
    return 'too_many_changes';
  end if;

  -- One proof, one press: what was proved before this person last let an app
  -- in, here or anywhere, has been used.
  return public.app_allow_missing_proof(p_person_id, p_session_id, greatest(
    v_request.created_at,
    (select max(r.answered_at) from public.app_allow_requests r
      where r.person_id = p_person_id and r.allowed)));
end $$;
revoke execute on function public.app_allow_stop(uuid, uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The page's question before a press. One row, always: whether a press
--    would be stopped now, and by what.
-- ---------------------------------------------------------------------------

drop function public.app_allow_standing(uuid, uuid, uuid);

create function public.app_allow_standing(
  p_request_id uuid,
  p_person_id  uuid,
  p_company_id uuid,
  p_session_id uuid
) returns table (stopped boolean, stopped_by text)
language sql
security definer
set search_path = ''
as $$
  select asked.word is not null, asked.word
    from (select public.app_allow_stop(p_request_id, p_person_id, p_company_id, p_session_id) as word) asked
$$;
revoke execute on function public.app_allow_standing(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.app_allow_standing(uuid, uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 5. The press on Allow. The page sends which request, where, which numbers and
--    which sign-in. The app, its return address, its permissions and its
--    challenge are the stored ones. Returns where to send the browser back.
--
--    Every press that makes or changes a connection is one of the workspace's
--    changes that take proof, counted by the hour with the press itself.
-- ---------------------------------------------------------------------------

drop function public.app_allow(uuid, uuid, uuid, boolean, uuid[], text);

create function public.app_allow(
  p_request_id  uuid,
  p_person_id   uuid,
  p_company_id  uuid,
  p_session_id  uuid,
  p_all_numbers boolean,
  p_number_ids  uuid[],
  p_code_hash   text
) returns table (
  connection_id uuid,
  redirect_uri  text,
  state         text
)
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_now      timestamptz := clock_timestamp();
  v_request  public.app_allow_requests;
  v_id       uuid;
  v_is_new   boolean := false;
  v_numbers  uuid[] := coalesce(p_number_ids, '{}');
  v_stop     text;
  v_changes  record;
begin
  if p_all_numbers is null or p_company_id is null or p_person_id is null
     or not public.app_hash_well_formed(p_code_hash)
     or public.app_lifetime('code') <= interval '0' then
    raise exception 'this press on Allow is incomplete' using errcode = 'check_violation';
  end if;
  if array_ndims(v_numbers) is distinct from 1 and cardinality(v_numbers) <> 0 then
    raise exception 'the numbers are one list' using errcode = 'check_violation';
  end if;
  if (p_all_numbers and cardinality(v_numbers) <> 0) or cardinality(v_numbers) > 200
     or array_position(v_numbers, null) is not null then
    raise exception 'every number, or a list of some, and not both' using errcode = 'check_violation';
  end if;

  -- No such request has no lock to take either, and is stopped below like any other.
  select * into v_request from public.app_allow_requests r where r.id = p_request_id for update;

  -- One person's connections are counted one press at a time, two people
  -- allowing the same app in the same workspace go one after the other, so the
  -- second finds the connection the first one made, and a workspace's presses
  -- are counted one at a time. Always in this order.
  perform pg_advisory_xact_lock(hashtextextended('app_connections:' || p_person_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(
    'app_connection:' || p_company_id::text || ':' || v_request.registered_app || ':'
      || case when v_request.for_person then p_person_id::text else 'bot' end, 0));
  perform pg_advisory_xact_lock(hashtextextended(
    'app_counts:' || p_company_id::text || ':proof_changes:company', 0));

  -- The connection this press is for, when there is one, held from here on: what
  -- the stop step reads is what the press then writes.
  select c.id into v_id
    from public.app_connections c
   where c.company_id = p_company_id
     and c.registered_app = v_request.registered_app
     and c.person_id is not distinct from (case when v_request.for_person then p_person_id end)
     and c.disconnected_at is null
   for update;

  -- A word this does not know has no sentence, and a raise without one fails.
  v_stop := public.app_allow_stop(p_request_id, p_person_id, p_company_id, p_session_id);
  if v_stop is not null then
    raise exception using errcode = 'check_violation', message = case v_stop
      when 'ran_out'          then 'this request can no longer be answered'
      when 'ask_an_admin'     then 'this person may not allow that here'
      when 'changes_stopped'  then 'this workspace takes no such change for now'
      when 'too_many_today'   then 'this person has connected too many apps today'
      when 'too_many_at_once' then 'this person has too many apps connected'
      when 'too_many_changes' then 'this workspace has made too many changes that take proof this hour'
      when 'authenticator'    then 'this press takes proof by authenticator'
      when 'email'            then 'this press takes proof by emailed code'
    end;
  end if;
  -- The moment of this press is read once nothing stops it, after every wait,
  -- so the proof it was made on is older than the press and is used by it.
  v_now := clock_timestamp();

  if v_id is null then
    insert into public.app_connections
      (company_id, registered_app, person_id, connected_by, scopes, all_numbers)
    values
      (p_company_id, v_request.registered_app,
       case when v_request.for_person then p_person_id end,
       p_person_id, v_request.scopes, p_all_numbers)
    returning id into v_id;
    v_is_new := true;
  else
    -- Allowed again: what it may do is what this page showed, no more and no less.
    update public.app_connections c
       set scopes = v_request.scopes,
           all_numbers = p_all_numbers,
           expires_at = null,
           granted_by = p_person_id,
           granted_at = v_now
     where c.id = v_id;
    -- What it carried before stops here, and says so: a token from before this
    -- press, presented later, is from another time and ends nothing. The new
    -- code is the only way back in.
    update public.app_tokens t
       set ended_at = coalesce(t.ended_at, v_now), ended_because = 'allowed_again'
     where t.connection_id = v_id;
    update public.app_allow_requests r
       set code_tried_at = coalesce(r.code_tried_at, v_now)
     where r.connection_id = v_id and r.allowed;
  end if;

  delete from public.app_connection_numbers n where n.connection_id = v_id;
  insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
  select v_id, p_company_id, number_id from (select distinct unnest(v_numbers) as number_id) chosen;

  update public.app_allow_requests r
     set answered_at = v_now,
         allowed = true,
         company_id = p_company_id,
         connection_id = v_id,
         code_hash = p_code_hash,
         code_expires_at = v_now + public.app_lifetime('code')
   where r.id = p_request_id;

  -- The whole number, written under the count's lock, as every count is.
  select * into v_changes from public.app_count_standing(p_company_id, 'proof_changes', 'company', v_now);
  insert into public.app_counts as n (company_id, limit_id, counted_for, period_start, period_end, used)
  values (p_company_id, 'proof_changes', 'company', v_changes.period_start, v_changes.period_end, v_changes.used + 1)
  on conflict on constraint app_counts_pkey
  do update set used = excluded.used, period_end = excluded.period_end;

  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p_company_id, p_person_id, 'app_connection.allowed', 'app_connection', v_id::text,
          jsonb_build_object('first_time', v_is_new),
          jsonb_build_object('app', v_request.registered_app, 'for_person', v_request.for_person,
                             'scopes', to_jsonb(v_request.scopes), 'all_numbers', p_all_numbers,
                             'numbers', cardinality(v_numbers)));

  return query select v_id, v_request.redirect_uri, v_request.state;
end $$;
revoke execute on function public.app_allow(uuid, uuid, uuid, uuid, boolean, uuid[], text)
  from public, anon, authenticated;
grant execute on function public.app_allow(uuid, uuid, uuid, uuid, boolean, uuid[], text) to service_role;

-- ---------------------------------------------------------------------------
-- 6. The press on the other button, by the same person in the same workspace.
--    Returns where to send the browser back, and no row when nothing was
--    refused just now.
-- ---------------------------------------------------------------------------

drop function public.app_allow_refuse(uuid, uuid);

create function public.app_allow_refuse(p_request_id uuid, p_person_id uuid, p_company_id uuid)
returns table (redirect_uri text, state text)
language sql
security definer
set search_path = ''
as $$
  update public.app_allow_requests r
     set answered_at = clock_timestamp(), allowed = false
   where r.id = p_request_id
     and r.person_id = p_person_id
     and r.asked_in = p_company_id
     and r.answered_at is null
     and r.expires_at > clock_timestamp()
     and public.app_may_let_in(p_company_id, p_person_id, r.for_person)
  returning r.redirect_uri, r.state
$$;
revoke execute on function public.app_allow_refuse(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.app_allow_refuse(uuid, uuid, uuid) to service_role;
