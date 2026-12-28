-- A limit a workspace lowered leaves a line in its history whenever it ends.
--
-- When another row takes an ended row's place, the new row's line says both
-- values, so the ended row writes none. Whether a row was replaced is now a
-- fact the table holds: the new row names the row it took the place of, and
-- only the rule below writes that name. It used to be read from how the ending
-- arrived. An ending with nothing in its place always writes its line.
--
-- The rule of the table is as it was written in 20261231235700 but for that.

-- Not a foreign key: a workspace is erased some rows at a time.
alter table public.app_limit_rows add column replaces uuid;
comment on column public.app_limit_rows.replaces is
  'The row of this table whose place this one took. Written by the table''s own rule only.';
create index app_limit_rows_replaces_idx on public.app_limit_rows (replaces) where replaces is not null;

create or replace function public.app_limit_rows_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_highest  integer;
  v_before   integer;
  v_replaced uuid;
begin
  if tg_op = 'UPDATE' then
    if old.ended_at is not null
       or new.ended_at is null
       or (to_jsonb(new) - 'ended_at' - 'ended_by') <> (to_jsonb(old) - 'ended_at' - 'ended_by') then
      raise exception 'a limit row is ended, never rewritten' using errcode = 'check_violation';
    end if;
    if old.set_by_owner and new.ended_by is not null
       and not public.app_rules_member(old.company_id, new.ended_by, true) then
      raise exception 'only somebody who runs the workspace ends its limit row'
        using errcode = 'check_violation';
    end if;
    new.ended_at := now();
    -- Its line in the history is written when the change is whole
    -- (app_limit_rows_ended, below).
    return new;
  end if;

  v_highest := public.app_limit_highest(new.limit_id);
  if v_highest is null then
    raise exception '% is not a limit a row can set', new.limit_id using errcode = 'check_violation';
  end if;
  if new.value > v_highest then
    raise exception '% goes no higher than %', new.limit_id, v_highest using errcode = 'check_violation';
  end if;
  if public.app_limit_counted_at_the_edge(new.limit_id) and new.value not in (10, 60, 300, 600) then
    raise exception '% is counted in fixed steps', new.limit_id using errcode = 'check_violation';
  end if;
  if new.set_by_owner and not public.app_rules_member(new.company_id, new.set_by, true) then
    raise exception 'only somebody who runs the workspace lowers its limits'
      using errcode = 'check_violation';
  end if;
  if new.ended_at is not null or new.ended_by is not null then
    raise exception 'a limit row starts in force' using errcode = 'check_violation';
  end if;
  new.set_at := now();

  -- The row this one replaces ends in the same step.
  update public.app_limit_rows r
     set ended_at = now(), ended_by = new.set_by
   where r.limit_id = new.limit_id
     and r.applies_to = new.applies_to
     and r.set_by_owner = new.set_by_owner
     and r.plan is not distinct from new.plan
     and r.company_id is not distinct from new.company_id
     and r.connection_id is not distinct from new.connection_id
     and r.ended_at is null
  returning r.value, r.id into v_before, v_replaced;
  -- Ended a moment ago in this same change, by itself, with nothing yet in its
  -- place: this row takes it.
  if v_replaced is null then
    select r.value, r.id into v_before, v_replaced
      from public.app_limit_rows r
     where r.limit_id = new.limit_id
       and r.applies_to = new.applies_to
       and r.set_by_owner = new.set_by_owner
       and r.plan is not distinct from new.plan
       and r.company_id is not distinct from new.company_id
       and r.connection_id is not distinct from new.connection_id
       and r.ended_at = now()
       and not exists (select 1 from public.app_limit_rows x where x.replaces = r.id)
     order by r.set_at desc
     limit 1;
  end if;
  new.replaces := v_replaced;

  if new.company_id is not null then
    insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
    values (new.company_id, new.set_by, 'app_limit.changed', 'app_limit', new.limit_id,
            jsonb_build_object('value', v_before, 'connection_id', new.connection_id),
            jsonb_build_object('value', new.value, 'connection_id', new.connection_id,
                               'by_owner', new.set_by_owner));
  end if;
  return new;
end $$;
revoke execute on function public.app_limit_rows_rules() from public, anon, authenticated;

create or replace function public.app_limit_rows_ended()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.app_limit_rows r where r.replaces = new.id) then
    return null;
  end if;
  -- A row is deleted only when its workspace is erased, and an erased workspace
  -- has no history to write in.
  if not exists (select 1 from public.app_limit_rows r where r.id = new.id)
     or not exists (select 1 from public.companies w where w.id = new.company_id) then
    return null;
  end if;
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (new.company_id, new.ended_by, 'app_limit.changed', 'app_limit', new.limit_id,
          jsonb_build_object('value', new.value, 'connection_id', new.connection_id),
          jsonb_build_object('connection_id', new.connection_id));
  return null;
end $$;
revoke execute on function public.app_limit_rows_ended() from public, anon, authenticated;

-- Deferred: it runs when the change is whole, after a row that replaces this one
-- is in the table.
create constraint trigger app_limit_rows_ended
  after update on public.app_limit_rows
  deferrable initially deferred
  for each row
  when (old.ended_at is null and new.ended_at is not null and new.company_id is not null)
  execute function public.app_limit_rows_ended();
