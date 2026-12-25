-- D237: which numbers one person can use is chosen on that person, and on their invite,
-- instead of on each number in turn.

-- Leaving one person out of a number everybody has used to mean listing everybody else.
alter table public.number_access drop constraint number_access_level_check;
alter table public.number_access add constraint number_access_level_check
  check (level in ('text', 'note') or (level = 'none' and principal_kind = 'user'));

-- {number id: level}, only what the inviter chose. The rest follow each number's own rules.
alter table public.invites add column numbers jsonb not null default '{}'
  constraint invites_numbers_is_an_object check (jsonb_typeof(numbers) = 'object');

-- The rules, for a person and a role. The person can be nobody yet, for an invite. This is
-- the one copy of the order the rules go in; `member_number_access_explained` asks it.
create function public.number_access_for(p_company_id uuid, p_role text, p_user_id uuid default null)
returns table (phone_number_id uuid, level text, decided_by text, principal text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_role in ('owner', 'admin') then
    return query
      select pn.id, 'text'::text, 'role-override'::text, p_role
      from public.phone_numbers pn
      where pn.company_id = p_company_id;
    return;
  end if;

  -- At most one row of each kind matches per number, so each aggregate holds one value.
  return query
    with matched as (
      select
        na.phone_number_id as pid,
        max(case when na.principal_kind = 'user' and na.principal = p_user_id::text then na.level end) as by_user,
        max(case when na.principal_kind = 'role' and na.principal = p_role then na.level end) as by_role,
        max(case when na.principal_kind = 'all' then na.level end) as by_all
      from public.number_access na
      where na.company_id = p_company_id
      group by na.phone_number_id
    )
    select
      pn.id,
      case when m.pid is null then 'text' else coalesce(m.by_user, m.by_role, m.by_all, 'none') end,
      case
        when m.pid is null then 'unruled'
        when m.by_user is not null then 'user'
        when m.by_role is not null then 'role'
        when m.by_all is not null then 'all'
        else 'no-match'
      end,
      case when m.by_user is null and m.by_role is not null then p_role end
    from public.phone_numbers pn
    left join matched m on m.pid = pn.id
    where pn.company_id = p_company_id;
end;
$$;

create or replace function public.member_number_access_explained(p_user_id uuid, p_company_id uuid)
returns table (phone_number_id uuid, level text, decided_by text, principal text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  select cm.role into v_role
  from public.company_members cm
  where cm.user_id = p_user_id and cm.company_id = p_company_id and cm.deactivated_at is null;

  -- Somebody who isn't here is told so for every number. No rows would read as no limits.
  if v_role is null then
    return query
      select pn.id, 'none'::text, 'not-a-member'::text, null::text
      from public.phone_numbers pn
      where pn.company_id = p_company_id;
    return;
  end if;
  return query select * from public.number_access_for(p_company_id, v_role, p_user_id);
end;
$$;

-- One person's level on one number, whatever the rules say for everybody else.
create function public.api_set_member_number(
  p_company_id uuid, p_user_id uuid, p_phone_number_id uuid, p_level text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_rules integer;
begin
  -- Two changes to one number at once would each miss the other's.
  perform 1 from public.phone_numbers
  where id = p_phone_number_id and company_id = p_company_id and status <> 'released'
  for update;
  if not found then return 'number_not_found'; end if;

  select role into v_role from public.company_members
  where company_id = p_company_id and user_id = p_user_id and deactivated_at is null;
  if v_role is null then return 'person_not_found'; end if;
  if v_role in ('owner', 'admin') then return 'has_every_number'; end if;

  if (select a.level from public.number_access_for(p_company_id, v_role, p_user_id) a
      where a.phone_number_id = p_phone_number_id) = p_level then
    return 'ok';
  end if;

  -- The first rule closes a number to everybody it doesn't name, so the rest are named.
  if not exists (select 1 from public.number_access where phone_number_id = p_phone_number_id) then
    insert into public.number_access (company_id, phone_number_id, principal_kind, level)
    values (p_company_id, p_phone_number_id, 'all', 'text');
  end if;
  insert into public.number_access (company_id, phone_number_id, principal_kind, principal, level)
  values (p_company_id, p_phone_number_id, 'user', p_user_id::text, p_level)
  on conflict (phone_number_id, principal_kind, principal) do update set level = excluded.level;

  -- Back to what everybody has: the exception goes, and a rule that says "everybody" is no rule.
  if (select coalesce(
        max(level) filter (where principal_kind = 'role' and principal = v_role),
        max(level) filter (where principal_kind = 'all'))
      from public.number_access where phone_number_id = p_phone_number_id) = p_level then
    delete from public.number_access
    where phone_number_id = p_phone_number_id and principal_kind = 'user' and principal = p_user_id::text;
  end if;
  select count(*) into v_rules from public.number_access where phone_number_id = p_phone_number_id;
  if v_rules = 1 then
    delete from public.number_access
    where phone_number_id = p_phone_number_id and principal_kind = 'all' and level = 'text';
  end if;
  return 'ok';
end;
$$;

-- What the inviter chose, once they have joined. A number that went since is left out.
create function public.api_apply_invite_numbers(p_invite_id uuid, p_user_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
  v record;
begin
  select company_id into v_company from public.invites where id = p_invite_id;
  for v in
    select pn.id, chosen.value as level
    from public.invites i
    cross join lateral jsonb_each_text(i.numbers) chosen
    join public.phone_numbers pn on pn.company_id = i.company_id and pn.id::text = chosen.key
    where i.id = p_invite_id
    order by pn.id
  loop
    perform public.api_set_member_number(v_company, p_user_id, v.id, v.level);
  end loop;
end;
$$;

revoke all on function public.number_access_for(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.api_set_member_number(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.api_apply_invite_numbers(uuid, uuid) from public, anon, authenticated;
grant execute on function public.number_access_for(uuid, text, uuid) to service_role;
grant execute on function public.api_set_member_number(uuid, uuid, uuid, text) to service_role;
grant execute on function public.api_apply_invite_numbers(uuid, uuid) to service_role;
