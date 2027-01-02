-- One person at a time is on call, and it is always the same answer.
--
-- Two people put down for "tonight" before six have the very same start, and nothing said
-- which of the two was rung: the call and the alert after it could each pick another one.
-- The shift written down last now wins. Nothing changes where the starts differ: the later
-- start covers the earlier one, and a shift for one number covers one for every number.
-- Somebody who has left the team holds no phone, so they cover nobody.
--
-- The list in Settings said that both were on call. It now gets each shift from the moment
-- it is rung: somebody covered tonight comes back tomorrow, and a shift that is covered to
-- its end is left out. End the one above it and it is there again.

create function public.on_call_shift_at(p_company_id uuid, p_phone_number_id uuid, p_at timestamptz)
returns uuid
language sql
stable
set search_path = ''
as $$
  select s.id
    from public.on_call_shifts s
   where s.company_id = p_company_id
     and p_at >= s.starts_at
     and p_at <  s.ends_at
     and (s.phone_number_id is null or s.phone_number_id = p_phone_number_id)
     and exists (select 1 from public.company_members m
                  where m.company_id = s.company_id and m.user_id = s.user_id
                    and m.deactivated_at is null)
   order by (s.phone_number_id is not null) desc, s.starts_at desc, s.created_at desc, s.id desc
   limit 1
$$;

create or replace function public.api_on_call_now(
  p_company_id uuid, p_phone_number_id uuid, p_at timestamptz default now()
) returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.user_id
    from public.on_call_shifts s
   where s.id = public.on_call_shift_at(p_company_id, p_phone_number_id, p_at)
$$;

create function public.api_on_call_rota(p_company_id uuid, p_at timestamptz default now())
returns table (
  id uuid, user_id uuid, phone_number_id uuid, starts_at timestamptz, ends_at timestamptz, created_by uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  with open_shifts as (
    select s.* from public.on_call_shifts s
     where s.company_id = p_company_id and s.ends_at > p_at
     order by s.starts_at, s.id
     limit 100
  )
  select s.id, s.user_id, s.phone_number_id,
         case when rung.since <= p_at then s.starts_at else rung.since end,
         s.ends_at, s.created_by
    from open_shifts s
    -- A covered shift can only come back when one that covers it ends.
    cross join lateral (
      select min(moment.at) as since
        from (select greatest(s.starts_at, p_at) as at
              union
              select o.ends_at from public.on_call_shifts o
               where o.company_id = p_company_id
                 and o.ends_at > greatest(s.starts_at, p_at)
                 and o.ends_at < s.ends_at) moment
       where public.on_call_shift_at(p_company_id, s.phone_number_id, moment.at) = s.id
    ) rung
   where rung.since is not null
   order by 4, s.id
$$;

revoke all on function public.on_call_shift_at(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.api_on_call_rota(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.api_on_call_rota(uuid, timestamptz) to service_role;
