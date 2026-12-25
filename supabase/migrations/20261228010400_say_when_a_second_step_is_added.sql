-- When an authenticator was added, and an email to its owner saying so.
--
-- Supabase Auth adds one without telling the API, so a job reads auth.mfa_factors
-- and this table remembers which ones have been announced.

create function public.second_factor_timing(p_user_id uuid, p_session_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when count(*) = 0 then 'none'
           when bool_and(f.before) then 'before'
           when bool_or(f.before) then 'both'
           else 'during'
         end
    from (
      select coalesce(f.created_at < a.created_at, false) as before
        from auth.mfa_factors f
        left join auth.sessions a on a.id = p_session_id and a.user_id = p_user_id
       where f.user_id = p_user_id
         and f.status = 'verified'
    ) f
$$;

comment on function public.second_factor_timing(uuid, uuid) is
  'Whether a person''s verified factors were added before this sign-in began, during it, both, or there are none.';

create table public.second_factor_notices (
  factor_id  uuid primary key,
  claimed_at timestamptz not null default now()
);

alter table public.second_factor_notices enable row level security;

-- Nobody is told about an authenticator they set up before this existed.
insert into public.second_factor_notices (factor_id)
select f.id from auth.mfa_factors f where f.status = 'verified';

create function public.claim_second_factor_notices(p_limit int default 50)
returns table (factor_id uuid, user_id uuid, email text, locale text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.second_factor_notices n
   where not exists (select 1 from auth.mfa_factors f where f.id = n.factor_id);

  return query
  with claimed as (
    insert into public.second_factor_notices as n (factor_id)
    select f.id
      from auth.mfa_factors f
     where f.status = 'verified'
       and not exists (
         select 1 from public.second_factor_notices seen where seen.factor_id = f.id
       )
     order by f.created_at
     limit greatest(p_limit, 0)
    on conflict on constraint second_factor_notices_pkey do nothing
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
as $$ delete from public.second_factor_notices n where n.factor_id = p_factor_id $$;

revoke execute on function public.second_factor_timing(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.claim_second_factor_notices(int)
  from public, anon, authenticated;
revoke execute on function public.release_second_factor_notice(uuid)
  from public, anon, authenticated;
grant execute on function public.second_factor_timing(uuid, uuid) to service_role;
grant execute on function public.claim_second_factor_notices(int) to service_role;
grant execute on function public.release_second_factor_notice(uuid) to service_role;
