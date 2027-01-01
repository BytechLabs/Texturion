-- One press for a set names the proposals its person was shown (D267, D324).
--
-- A set's press covers the changes that stay inside the crew. Which of them
-- still wait can differ from what stands on the person's screen: the same
-- request asked for again takes one out of an earlier answer's set. So the
-- press says which proposals it is for, and the database hands them over only
-- when they are exactly the ones that wait. Otherwise it hands over nothing,
-- marks nothing, and answers which ones wait, so a screen can say what is no
-- longer there.
--
-- It is decided and marked in one step, under the lock an answer writes its
-- proposals under: nothing is taken out of the set in between.
--
-- A press, a set's press and Undo are for somebody who is in the workspace
-- now, as writing a proposal down already is.

create or replace function public.api_lou_press(p_id uuid, p_company_id uuid, p_user_id uuid)
returns table (
  id uuid, set_id uuid, op text, ids jsonb, body jsonb, query jsonb, press text, reaches text[], before jsonb,
  left_out text[], more boolean, saw text, place smallint
)
language sql
security definer
set search_path = ''
as $$
  update lou_private.proposals p
     set status = 'pressed', pressed_at = now()
   where p.id = p_id and p.company_id = p_company_id and p.user_id = p_user_id
     and p.status = 'waiting' and p.expires_at > now()
     and exists (
       select 1 from public.company_members m
        where m.company_id = p_company_id and m.user_id = p_user_id and m.deactivated_at is null
     )
  returning p.id, p.set_id, p.op, p.ids, p.body, p.query, p.press, p.reaches, p.before, p.left_out, p.more, p.saw, p.place;
$$;

drop function public.api_lou_press_set(uuid, uuid, uuid);

-- `handed` says which answer this is. True: these are pressed now, in the
-- order they were proposed. False: nothing was pressed, and these are the ones
-- that wait, by their ids alone.
create function public.api_lou_press_set(p_set_id uuid, p_company_id uuid, p_user_id uuid, p_ids uuid[])
returns table (
  handed boolean, id uuid, set_id uuid, op text, ids jsonb, body jsonb, query jsonb, press text, reaches text[],
  before jsonb, left_out text[], more boolean, saw text, place smallint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_waiting uuid[];
begin
  if p_set_id is null or p_company_id is null or p_user_id is null then
    return;
  end if;
  if not exists (
    select 1 from public.company_members m
     where m.company_id = p_company_id and m.user_id = p_user_id and m.deactivated_at is null
  ) then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('lou_propose:' || p_company_id::text || ':' || p_user_id::text, 0));
  select coalesce(array_agg(w.id order by w.place), '{}') into v_waiting
    from (
      select p.id, p.place
        from lou_private.proposals p
       where p.set_id = p_set_id and p.company_id = p_company_id and p.user_id = p_user_id
         and p.status = 'waiting' and p.expires_at > now()
         and p.press = 'crew_change' and p.reaches = '{}'
         for update
    ) w;
  if cardinality(v_waiting) = 0 then
    return;
  end if;

  -- Exactly the ones that wait: each named once, none left out, none besides.
  if p_ids is not null and array_position(p_ids, null) is null
     and cardinality(p_ids) = cardinality(v_waiting) and p_ids @> v_waiting and v_waiting @> p_ids then
    return query
    with pressed as (
      update lou_private.proposals p
         set status = 'pressed', pressed_at = now()
       where p.id = any (v_waiting) and p.company_id = p_company_id and p.user_id = p_user_id and p.status = 'waiting'
      returning p.id, p.set_id, p.op, p.ids, p.body, p.query, p.press, p.reaches, p.before, p.left_out, p.more, p.saw, p.place
    )
    select true, d.id, d.set_id, d.op, d.ids, d.body, d.query, d.press, d.reaches, d.before, d.left_out, d.more, d.saw, d.place
      from pressed d
     order by d.place;
    return;
  end if;

  return query
  select false, w.id, null::uuid, null::text, null::jsonb, null::jsonb, null::jsonb, null::text, null::text[],
         null::jsonb, null::text[], null::boolean, null::text, null::smallint
    from unnest(v_waiting) with ordinality as w(id, at)
   order by w.at;
end;
$$;

create or replace function public.api_lou_undo(p_id uuid, p_company_id uuid, p_user_id uuid)
returns table (id uuid, undo jsonb)
language sql
security definer
set search_path = ''
as $$
  update lou_private.proposals p
     set undo_taken_at = now()
   where p.id = p_id and p.company_id = p_company_id and p.user_id = p_user_id
     and p.status = 'done' and p.undo is not null and p.undo_taken_at is null
     and p.finished_at > now() - interval '1 day'
     and exists (
       select 1 from public.company_members m
        where m.company_id = p_company_id and m.user_id = p_user_id and m.deactivated_at is null
     )
  returning p.id, p.undo;
$$;

do $$
declare
  f text := 'public.api_lou_press_set(uuid, uuid, uuid, uuid[])';
  r text;
begin
  execute format('revoke all on function %s from public', f);
  foreach r in array array['anon', 'authenticated', 'lou_reader'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function %s from %I', f, r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute format('grant execute on function %s to service_role', f);
  end if;
end $$;
