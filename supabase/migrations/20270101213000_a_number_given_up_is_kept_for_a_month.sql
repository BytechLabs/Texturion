-- A number somebody gives up is kept at the carrier until `kept_until`, so that they can take it back (D322).
-- To the workspace it is released at once: it frees its place on the plan, costs nothing and answers nobody.

alter table public.phone_numbers add column kept_until timestamptz;
alter table public.phone_numbers add constraint phone_numbers_kept_until_released
  check (kept_until is null or status = 'released');
comment on column public.phone_numbers.kept_until is
  'Until when the carrier still holds a released number for its workspace. Null once it went back.';
create index phone_numbers_kept_until_idx on public.phone_numbers (kept_until) where kept_until is not null;

create or replace function public.phone_numbers_transition_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and (not (
       (old.status = 'provisioning' and new.status in ('active', 'provision_failed', 'released'))
    or (old.status = 'active' and new.status in ('suspended', 'released', 'ported_out'))
    or (old.status = 'suspended' and new.status in ('active', 'released', 'ported_out'))
    or (old.status = 'provision_failed' and new.status in ('provisioning', 'released'))
    -- Only its owner's word brings one back, and only while the carrier keeps it for them.
    or (old.status = 'released' and new.status in ('active', 'suspended')
        and old.kept_until is not null and coalesce(current_setting('loonext.takes_back', true), '') = old.id::text)
  )) then
    raise exception 'number % cannot go from % to %', old.id, old.status, new.status
      using errcode = 'check_violation';
  end if;
  if new.status <> 'released' then
    new.kept_until := null;
  end if;
  return new;
end $$;

alter function public.state_transition_expected(text, text, text) rename to state_transition_expected_before_kept_numbers;

create function public.state_transition_expected(p_machine text, p_from text, p_to text)
returns boolean
language sql immutable set search_path = '' as $$
  select public.state_transition_expected_before_kept_numbers(p_machine, p_from, p_to) or exists (
    select 1 from (values
      ('phone_number', 'released', 'active'),
      ('phone_number', 'released', 'suspended')
    ) e(machine, from_state, to_state)
    where e.machine = p_machine and e.from_state = p_from and e.to_state = p_to
  );
$$;

revoke execute on function public.state_transition_expected(text, text, text) from public, anon, authenticated;

/*
 * Gives a kept number back to its workspace: 'active' when the plan has room for it, else
 * 'suspended', as a number the plan no longer covers is. Or why it stays given up. Holding
 * costs the workspace nothing and us a month's rent each month, so only one comes back on hold.
 */
create function public.api_take_back_number(
  p_company_id uuid,
  p_number_id  uuid,
  p_included   integer
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowance integer;
  v_count     integer;
  v_held      integer;
  v_status    public.number_status;
begin
  -- The lock every claim of a place on the plan takes.
  select p_included + paid_extra_numbers into v_allowance
    from public.companies
   where id = p_company_id
     and deleted_at is null
     and subscription_status = 'active'
     and paused_at is null
     for update;
  if not found then
    return 'needs_plan';
  end if;

  perform 1
    from public.phone_numbers
   where id = p_number_id
     and company_id = p_company_id
     and status = 'released'
     and kept_until > now()
     for update;
  if not found then
    return 'gone';
  end if;

  select count(*), count(*) filter (where status = 'suspended') into v_count, v_held
    from public.phone_numbers
   where company_id = p_company_id
     and status <> 'released';
  if v_count >= 1 and exists (
    select 1
      from public.messaging_registrations
     where company_id = p_company_id
       and kind = 'brand'
       and sole_proprietor
  ) then
    return 'sole_prop_cap';
  end if;

  if v_count >= v_allowance and v_held > 0 then
    return 'no_room';
  end if;

  v_status := case when v_count < v_allowance then 'active' else 'suspended' end;
  perform set_config('loonext.takes_back', p_number_id::text, true);
  update public.phone_numbers
     set status = v_status,
         suspended_at = case when v_status = 'suspended' then now() end,
         released_at = null
   where id = p_number_id;
  perform set_config('loonext.takes_back', '', true);
  return v_status;
end $$;

revoke all on function public.api_take_back_number(uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.api_take_back_number(uuid, uuid, integer) to service_role;
