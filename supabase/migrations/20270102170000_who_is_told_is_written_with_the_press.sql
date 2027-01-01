-- Who is told about an app that was let in is written with the press (D275).
--
-- Until now the server wrote the emails after it had answered the press, once.
-- A server that stopped in that moment told nobody, and the connection stood.
-- From here on the press itself writes down who is told and at which address,
-- in the step that makes the connection, and a task sends what is written and
-- tries again until it has gone.
--
-- Told are the person who pressed, the owner, and everybody who ran the
-- workspace a week ago (D331), every time.

set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. One row for each address that is told about one press. It goes when its
--    email has gone, or after three days.
-- ---------------------------------------------------------------------------

create table public.app_connection_notices (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  connection_id uuid not null references public.app_connections(id) on delete cascade,
  -- Whose address it is, and the address as it was when the press was made.
  user_id       uuid not null references auth.users(id) on delete cascade,
  email         text not null check (email <> ''),
  -- This one is to the person who pressed.
  pressed       boolean not null,
  pressed_by    uuid not null references auth.users(id) on delete cascade,
  tries         integer not null default 0,
  -- The server that answered the press sends at once. The task takes what is left.
  next_try_at   timestamptz not null default now() + interval '2 minutes',
  created_at    timestamptz not null default now()
);
comment on table public.app_connection_notices is
  'D275: who is still to be told about a press on Allow. Written by the press, sent by a task.';

create index app_connection_notices_next_try_idx on public.app_connection_notices (next_try_at);
create index app_connection_notices_connection_idx on public.app_connection_notices (connection_id);
create index app_connection_notices_company_idx on public.app_connection_notices (company_id);
create index app_connection_notices_user_idx on public.app_connection_notices (user_id);
create index app_connection_notices_pressed_by_idx on public.app_connection_notices (pressed_by);
create index app_connection_notices_created_idx on public.app_connection_notices (created_at);

alter table public.app_connection_notices enable row level security;
revoke all on public.app_connection_notices from public, anon, authenticated, service_role;

select public.keep_in_company('public.app_connection_notices');

insert into restore.tables (name, how, why) values
  ('app_connection_notices', 'stays', 'Waiting to be sent');

-- ---------------------------------------------------------------------------
-- 2. Who is told about a press, written down by the press.
--
--    The owner and whoever ran the workspace a week ago, at the address they
--    had a week ago when it changed since, so somebody who took an account
--    over does not get its email in its place. The person who pressed, at the
--    address they have now, and at the one of a week ago too when it changed.
--    One row for an address, however many of these a person is.
-- ---------------------------------------------------------------------------

create function public.app_tell_of_press(p_connection_id uuid, p_company_id uuid, p_person_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.app_connection_notices (company_id, connection_id, user_id, email, pressed, pressed_by)
  select distinct on (lower(told.email))
         p_company_id, p_connection_id, told.user_id, told.email, told.pressed, p_person_id
    from (
      select u.id as user_id, u.email::text as email, true as pressed
        from auth.users u
       where u.id = p_person_id
      union all
      select f.user_id, f.email, true
        from (select b.user_id, b.email from public.former_sign_in_emails b
               where b.user_id = p_person_id and b.replaced_at > now() - interval '7 days'
               order by b.replaced_at limit 1) f
      union all
      select u.id,
             coalesce(
               (select f.email from public.former_sign_in_emails f
                 where f.user_id = u.id and f.replaced_at > now() - interval '7 days'
                 order by f.replaced_at limit 1),
               u.email::text),
             false
        from public.companies w
        join auth.users u on u.id = w.owner_user_id
       where w.id = p_company_id
      union all
      select l.user_id, l.email, false
        from public.api_workspace_leaders(p_company_id) l
    ) told
   -- No address is no row either: nothing compares with it.
   where told.email <> ''
     and told.email not like '%@account.invalid'
   -- The person who pressed is told as themselves, whatever else they are here.
   order by lower(told.email), told.pressed desc
$$;
revoke execute on function public.app_tell_of_press(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- Deleting an account takes its address away, and so must this: what was
-- still to be sent to that person is not sent.
create function public.forget_app_notices_of() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.app_connection_notices n where n.user_id = new.id;
  return null;
end;
$$;
revoke execute on function public.forget_app_notices_of() from public, anon, authenticated, service_role;

create trigger forget_app_notices_of after update of email on auth.users
  for each row when (new.email is null or new.email like '%@account.invalid')
  execute function public.forget_app_notices_of();

-- The press writes it down with everything else it writes. One line of
-- `app_allow` is added, in place.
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
  'public.app_allow(uuid,uuid,uuid,uuid,boolean,uuid[],text)',
  $old$  return query select v_id, v_request.redirect_uri, v_request.state;
$old$,
  $new$  perform public.app_tell_of_press(v_id, p_company_id, p_person_id);

  return query select v_id, v_request.redirect_uri, v_request.state;
$new$);

-- ---------------------------------------------------------------------------
-- 3. The emails whose turn it is, with what each one says. Named with a
--    connection, the ones no server has tried yet for that connection: the
--    server that answered the press asks so, right after it. Each waits twice
--    as long for the try after this one, up to four hours. After three days it
--    is old news and goes, a bite at a time.
-- ---------------------------------------------------------------------------

create function public.app_notices_claim(p_limit integer, p_connection_id uuid default null)
returns table (
  id             uuid,
  email          text,
  locale         text,
  workspace      text,
  registered_app text,
  for_person     boolean,
  pressed        boolean,
  member         text
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'a batch is 1 to 200 emails' using errcode = 'check_violation';
  end if;

  with old as materialized (
    select n.id from public.app_connection_notices n
     where n.created_at < now() - interval '3 days'
     limit 500
       for update skip locked)
  delete from public.app_connection_notices gone using old where gone.id = old.id;

  return query
  with batch as materialized (
    select n.id from public.app_connection_notices n
     where case when p_connection_id is null then n.next_try_at <= now()
                else n.connection_id = p_connection_id and n.tries = 0 end
     order by n.next_try_at, n.id
     limit p_limit
       for update skip locked),
  taken as (
    update public.app_connection_notices n
       set tries = n.tries + 1,
           next_try_at = now() + least(interval '10 minutes' * (2 ^ least(n.tries, 5)), interval '4 hours')
      from batch
     where n.id = batch.id
    returning n.id, n.company_id, n.connection_id, n.user_id, n.email, n.pressed, n.pressed_by)
  select t.id, t.email, p.locale, w.name, c.registered_app, c.person_id is not null, t.pressed,
         -- Somebody whose account is gone since is not named.
         case when m.email not like '%@account.invalid' then m.email::text end
    from taken t
    join public.companies w on w.id = t.company_id
    join public.app_connections c on c.id = t.connection_id
    left join public.profiles p on p.user_id = t.user_id
    join auth.users m on m.id = t.pressed_by;
end $$;
revoke execute on function public.app_notices_claim(integer, uuid) from public, anon, authenticated;
grant execute on function public.app_notices_claim(integer, uuid) to service_role;

-- These have gone out, or have nobody to go to. Answers how many rows went.
create function public.app_notices_told(p_ids uuid[])
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.app_connection_notices n
     where n.id = any (p_ids)
       and n.tries > 0
    returning 1)
  select count(*)::integer from gone
$$;
revoke execute on function public.app_notices_told(uuid[]) from public, anon, authenticated;
grant execute on function public.app_notices_told(uuid[]) to service_role;

-- ---------------------------------------------------------------------------
-- 4. "This wasn't me" (D331) ends the apps that were let in since, also one
--    that is being let in at that moment. A press is made under the
--    workspace's count of presses, so this waits there for a press in flight
--    and then finds the connection it made.
-- ---------------------------------------------------------------------------

select pg_temp.reword(
  'public.end_ways_in_since(uuid,timestamptz)',
  $old$  update public.app_connections a set disconnected_at = now()
   where a.company_id = p_company_id and a.disconnected_at is null and a.company_app_id is null
$old$,
  $new$  perform pg_advisory_xact_lock(hashtextextended(
    'app_counts:' || p_company_id::text || ':proof_changes:company', 0));
  update public.app_connections a set disconnected_at = now()
   where a.company_id = p_company_id and a.disconnected_at is null and a.company_app_id is null
$new$);

drop function pg_temp.reword(regprocedure, text, text);
