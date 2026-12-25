-- When an authenticator was added, and an email to its owner saying so.
--
-- Supabase Auth adds one without telling the API, and records when setting it up
-- started rather than when it finished. So a job reads auth.mfa_factors, and this
-- table remembers when each one was first seen working and whether its owner was told.

create table public.second_factor_notices (
  factor_id  uuid primary key,
  seen_at    timestamptz not null default now(),
  claimed_at timestamptz
);

alter table public.second_factor_notices enable row level security;

-- Nobody is told about an authenticator they set up before this existed.
insert into public.second_factor_notices (factor_id, seen_at, claimed_at)
select f.id, f.created_at, now() from auth.mfa_factors f where f.status = 'verified';

create function public.second_factor_timing(p_user_id uuid, p_session_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when count(*) = 0 then 'none'
           -- Several, and the one just used is an older one.
           when bool_and(f.before) or bool_or(f.before and f.just_used) then 'before'
           when bool_or(f.before) then 'both'
           else 'during'
         end
    from (
      -- One the job has not seen yet counts as new.
      select coalesce(n.seen_at < a.created_at, false) as before,
             coalesce(f.id = a.factor_id, false) as just_used
        from auth.mfa_factors f
        left join public.second_factor_notices n on n.factor_id = f.id
        left join auth.sessions a on a.id = p_session_id and a.user_id = p_user_id
       where f.user_id = p_user_id
         and f.status = 'verified'
    ) f
$$;

comment on function public.second_factor_timing(uuid, uuid) is
  'Whether the verified factor behind this sign-in was added before it began, during it, there are both kinds and a new one was used, or there are none.';

create function public.claim_second_factor_notices(p_limit int default 50)
returns table (factor_id uuid, user_id uuid, email text, locale text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.second_factor_notices n
   where not exists (select 1 from auth.mfa_factors f where f.id = n.factor_id);

  insert into public.second_factor_notices (factor_id)
  select f.id from auth.mfa_factors f
   where f.status = 'verified'
     and not exists (select 1 from public.second_factor_notices n where n.factor_id = f.id)
  on conflict on constraint second_factor_notices_pkey do nothing;

  return query
  with claimed as (
    update public.second_factor_notices n
       set claimed_at = now()
     where n.factor_id in (
       select due.factor_id from public.second_factor_notices due
        where due.claimed_at is null
          -- An address that has refused the email for a day is left alone.
          and due.seen_at > now() - interval '1 day'
        order by due.seen_at
        limit greatest(p_limit, 0)
        for update skip locked
     )
    returning n.factor_id
  )
  select c.factor_id, u.id, u.email::text, coalesce(p.locale, u.raw_user_meta_data ->> 'locale')
    from claimed c
    join auth.mfa_factors f on f.id = c.factor_id
    join auth.users u on u.id = f.user_id
    left join public.profiles p on p.user_id = u.id
   where coalesce(u.email, '') <> '';
end $$;

create function public.release_second_factor_notice(p_factor_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$ update public.second_factor_notices n set claimed_at = null where n.factor_id = p_factor_id $$;

revoke execute on function public.second_factor_timing(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.claim_second_factor_notices(int)
  from public, anon, authenticated;
revoke execute on function public.release_second_factor_notice(uuid)
  from public, anon, authenticated;
grant execute on function public.second_factor_timing(uuid, uuid) to service_role;
grant execute on function public.claim_second_factor_notices(int) to service_role;
grant execute on function public.release_second_factor_notice(uuid) to service_role;
