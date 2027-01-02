-- Whoever is on call may answer customers.
--
-- A call never rings somebody on "View only" or a bookkeeper, yet either could be put on
-- call. Then nobody was singled out: the call rang everyone, and the list named a person
-- whose phone stays silent. They hold no phone now, like somebody who has left the team, so
-- the shift under theirs counts again. It is also what happens to the shifts of somebody
-- whose role changes.

create or replace function public.on_call_shift_at(p_company_id uuid, p_phone_number_id uuid, p_at timestamptz)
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
                    and m.deactivated_at is null
                    and m.role in ('owner', 'admin', 'member'))
   order by (s.phone_number_id is not null) desc, s.starts_at desc, s.created_at desc, s.id desc
   limit 1
$$;
