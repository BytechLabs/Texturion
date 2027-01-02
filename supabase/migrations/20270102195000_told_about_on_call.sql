-- Whoever the phone passes to hears about it (D373).
--
-- `is_rung` is what the last look found: whether this shift's person is the one who is on
-- call. A look that finds a shift rung which wasn't before hands it out once. That covers a
-- shift that starts, and one that counts again when the shift over it ends or is taken off.

alter table public.on_call_shifts add column is_rung boolean not null default false;
comment on column public.on_call_shifts.is_rung is
  'Whether its person was on call when claim_on_call_starts last looked. Nothing rings by it.';

-- Nobody hears about a shift that was going on before this was here.
update public.on_call_shifts set is_rung = true where starts_at <= now() and ends_at > now();

create index on_call_shifts_ends_at_idx on public.on_call_shifts (ends_at);

create function public.claim_on_call_starts(
  p_now timestamptz, p_company_id uuid default null, p_limit integer default 200
) returns table (id uuid, company_id uuid, user_id uuid, ends_at timestamptz, timezone text)
language sql
set search_path = ''
as $$
  with turned as (
    select s.id from public.on_call_shifts s
     where s.starts_at <= p_now and s.ends_at > p_now
       and (p_company_id is null or s.company_id = p_company_id)
       and s.is_rung is distinct from
           coalesce(public.on_call_shift_at(s.company_id, s.phone_number_id, p_now) = s.id, false)
     order by s.starts_at limit p_limit for update of s skip locked
  ), looked_at as (
    update public.on_call_shifts s set is_rung = not s.is_rung
     where s.id in (select t.id from turned t)
    returning s.*
  )
  select l.id, l.company_id, l.user_id, l.ends_at, c.timezone
    from looked_at l
    join public.companies c on c.id = l.company_id
   where l.is_rung and c.deleted_at is null
     -- Their own shift took over from their own: they were on call all along.
     and not exists (select 1 from public.on_call_shifts o
                      where o.company_id = l.company_id and o.user_id = l.user_id and o.id <> l.id
                        and o.is_rung and o.ends_at > p_now - interval '10 minutes'
                        and (o.phone_number_id is null or o.phone_number_id = l.phone_number_id))
   order by l.id
$$;

revoke all on function public.claim_on_call_starts(timestamptz, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_on_call_starts(timestamptz, uuid, integer) to service_role;
