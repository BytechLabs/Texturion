-- Lou says who is on call as the app's list says it (D368).
--
-- Since one person at a time is on call, the shifts written down no longer say
-- who is rung. A shift that a later one covers is rung later or never, and a
-- shift of somebody who left the team rings nobody. The app's list follows
-- that (api_on_call_rota). Lou read the shifts themselves (20270102190000), so
-- asked who is on call tonight it named everybody with a shift over tonight.
--
-- Lou now reads the list and not the shifts: each shift that is rung now or
-- will be, from the moment it is rung, and none that is covered to its end.
-- The view below is what lou_reader is given, and the table is taken from it.
--
-- The list is worked out over every shift of the workspace, so it cannot be
-- read through a rule on each row. It is read through one function that runs
-- with its owner's rights, held the way lou_pass() is: it takes no argument,
-- so nobody can name a workspace to it. The workspace is the one on the signed
-- pass, and a pass that does not say which numbers are hidden from the person
-- reads nothing, as everywhere else. It asks the app's own function and copies
-- none of it, so Lou and the app cannot come to say two different things.
--
-- One thing the list cannot show is told beside each shift: whether another
-- shift is written down for the same person, the same number and the same
-- time, to the minute as the app shows a time. Such a one is on the list too,
-- or under this one and not on it. Lou offers to remove no shift like that,
-- because the other would stand in its place and the person would see nothing
-- change (D324).
--
-- Who wrote a shift down stays unread.
set lock_timeout = '5s';

create function public.lou_on_call_rota()
returns table (
  id uuid, company_id uuid, user_id uuid, phone_number_id uuid, starts_at timestamptz, ends_at timestamptz,
  written_twice boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with pass as (
    select public.lou_company_id() as company_id, public.lou_hidden_numbers() as hidden
  ),
  rota as (
    select pass.company_id, r.id, r.user_id, r.phone_number_id, r.starts_at, r.ends_at
      from pass
     cross join lateral public.api_on_call_rota(pass.company_id) r
     where pass.company_id is not null
       and pass.hidden is not null
  )
  select r.id, r.company_id, r.user_id, r.phone_number_id, r.starts_at, r.ends_at,
         exists (
           select 1
             from public.on_call_shifts o
             left join rota listed on listed.id = o.id
            where o.company_id = r.company_id
              and o.id <> r.id
              and o.user_id = r.user_id
              and o.phone_number_id is not distinct from r.phone_number_id
              and date_trunc('minute', o.ends_at) = date_trunc('minute', r.ends_at)
              and case when listed.id is null
                       then date_trunc('minute', o.starts_at) <= date_trunc('minute', r.starts_at)
                       else date_trunc('minute', listed.starts_at) = date_trunc('minute', r.starts_at)
                  end
         )
    from rota r
$$;

create view public.on_call_rota as
  select id, company_id, user_id, phone_number_id, starts_at, ends_at, written_twice
    from public.lou_on_call_rota();

-- Supabase hands new functions and views to its API roles by default. Take that
-- back wherever those roles exist.
do $$
declare
  r text;
begin
  revoke all on function public.lou_on_call_rota() from public;
  revoke all on table public.on_call_rota from public;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.lou_on_call_rota() from %I', r);
      execute format('revoke all on table public.on_call_rota from %I', r);
    end if;
  end loop;
end $$;
grant execute on function public.lou_on_call_rota() to lou_reader;
grant select on table public.on_call_rota to lou_reader;

-- destructive-ok: the two rules only let lou_reader read the shifts table. They go
-- together with its grant on that table, so nothing is left open, and no row changes.
drop policy lou_reads_as_one_person on public.on_call_shifts;
drop policy lou_reads_one_workspace on public.on_call_shifts;
revoke select (id, company_id, user_id, phone_number_id, starts_at, ends_at)
  on public.on_call_shifts from lou_reader;

reset lock_timeout;
