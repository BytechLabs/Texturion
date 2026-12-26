-- A task can hold a short list of things to do, ticked off one at a time.
alter table public.tasks add column checklist jsonb not null default '[]';
comment on column public.tasks.checklist is
  'The things to do on this task, in order: [{id, text, done}]. Changed only through api_task_checklist.';
alter table public.tasks add constraint tasks_checklist_is_list
  check (jsonb_typeof(checklist) = 'array') not valid;
alter table public.tasks validate constraint tasks_checklist_is_list;

alter table public.task_series add column checklist jsonb not null default '[]';
comment on column public.task_series.checklist is
  'The list every new occurrence starts with, nothing ticked. The lines keep their ids on every occurrence.';

-- The Map's rows carry what the list's do.
create or replace view public.task_map_rows with (security_invoker = true) as
select t.id, t.company_id, t.message_id, t.conversation_id, t.title, t.description, t.assigned_user_id,
  t.due_at, t.created_by_user_id, t.created_at, t.updated_at,
  t.addr_street, t.addr_unit, t.addr_city, t.addr_state, t.addr_postal_code, t.addr_country, t.addr_provenance,
  t.lat, t.lng, t.deleted_at, public.task_done_at(t) as done_at, cv.phone_number_id,
  c.id as contact_id, c.name as contact_name, c.lat as contact_lat, c.lng as contact_lng,
  coalesce(t.lat, c.lat) as map_lat, coalesce(t.lng, c.lng) as map_lng,
  t.reminders_off, t.confirmed_at, t.confirmed_by, t.source_call_id, t.priority, t.priority_rank,
  t.series_id, t.occurrence_no, t.number, t.due_on, t.due_time_set, t.source_line_id, t.independent_source,
  t.checklist
from public.tasks t
left join public.conversations cv on cv.id = t.conversation_id
left join public.contacts c on c.id = coalesce(cv.contact_id, t.contact_id);

-- One change to a list: lines added, one reworded or ticked, or one removed.
-- A phone may send the same change twice, so each one can be repeated safely.
create function public.task_checklist_apply(p_list jsonb, p_change jsonb) returns jsonb
language sql immutable set search_path to '' as $$
  with lines as (
    select item, ord::numeric as place from jsonb_array_elements(p_list) with ordinality x(item, ord)
     where item ->> 'id' is distinct from p_change ->> 'remove'
  ), changed as (
    select case when item ->> 'id' = p_change ->> 'id' then item
        || jsonb_strip_nulls(jsonb_build_object('text', p_change -> 'text', 'done', p_change -> 'done'))
      else item end as item, place
    from lines
    union all
    -- A line that comes back goes where it was. A new one goes last.
    select jsonb_build_object('id', item ->> 'id', 'text', item ->> 'text', 'done', coalesce((item ->> 'done')::boolean, false)),
      coalesce((p_change ->> 'at')::numeric + 0.5, 1000) + ord / 1000.0
    from jsonb_array_elements(coalesce(p_change -> 'add', '[]')) with ordinality x(item, ord)
     where not exists (select 1 from lines where lines.item ->> 'id' = x.item ->> 'id')
  )
  select coalesce(jsonb_agg(item order by place), '[]') from changed
$$;

create function public.api_task_checklist(p_company_id uuid, p_task_id uuid, p_actor_user_id uuid, p_change jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_task public.tasks;
  v_list jsonb;
begin
  perform set_config('loonext.task_actor', coalesce(p_actor_user_id::text, ''), true);
  select * into v_task from public.tasks t
   where t.company_id = p_company_id and t.id = p_task_id and t.deleted_at is null for update;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  if p_change ? 'id' and not exists (
    select 1 from jsonb_array_elements(v_task.checklist) item where item ->> 'id' = p_change ->> 'id') then
    return jsonb_build_object('outcome', 'line_gone', 'checklist', v_task.checklist);
  end if;
  v_list := public.task_checklist_apply(v_task.checklist, p_change);
  if jsonb_array_length(v_list) > 50 and jsonb_array_length(v_list) > jsonb_array_length(v_task.checklist) then
    return jsonb_build_object('outcome', 'full', 'checklist', v_task.checklist);
  end if;
  if v_list = v_task.checklist then
    return jsonb_build_object('outcome', 'ok', 'checklist', v_list);
  end if;
  update public.tasks set checklist = v_list where id = v_task.id;

  -- The list belongs to the repeat, so a line added, reworded or taken off is
  -- on the later ones too. A tick is only ever about this one.
  if v_task.series_id is not null and not p_change ? 'done' then
    update public.task_series
       set checklist = public.task_checklist_untick(public.task_checklist_apply(checklist, p_change))
     where id = v_task.series_id;
    update public.tasks t
       set checklist = public.task_checklist_apply(t.checklist, case when p_change ? 'add'
         then p_change || jsonb_build_object('add', public.task_checklist_untick(p_change -> 'add')) else p_change end)
     where t.series_id = v_task.series_id and t.occurrence_no > v_task.occurrence_no
       and t.deleted_at is null and public.task_done_at(t) is null;
  end if;
  return jsonb_build_object('outcome', 'ok', 'checklist', v_list);
end $$;

create function public.task_checklist_untick(p_list jsonb) returns jsonb
language sql immutable set search_path to '' as $$
  select coalesce(jsonb_agg(item || '{"done": false}' order by ord), '[]')
  from jsonb_array_elements(p_list) with ordinality x(item, ord)
$$;

revoke all on function public.task_checklist_apply(jsonb, jsonb), public.task_checklist_untick(jsonb),
  public.api_task_checklist(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.task_checklist_apply(jsonb, jsonb), public.task_checklist_untick(jsonb),
  public.api_task_checklist(uuid, uuid, uuid, jsonb) to service_role;

drop function if exists pg_temp.reword(regprocedure, text, text);
create function pg_temp.reword(p_name regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_body text := pg_get_functiondef(p_name);
begin
  if strpos(v_body, p_old) = 0 then raise exception '% no longer has the text this changes', p_name; end if;
  execute replace(v_body, p_old, p_new);
end $$;

-- A new occurrence starts with the list, nothing ticked.
select pg_temp.reword(
  'public.task_series_spawn(public.task_series,integer,date,timestamptz)',
  $old$     reminders_off,
     series_id, occurrence_no, occurrence_on)$old$,
  $new$     reminders_off, checklist,
     series_id, occurrence_no, occurrence_on)$new$);
select pg_temp.reword(
  'public.task_series_spawn(public.task_series,integer,date,timestamptz)',
  $old$     s.id, p_no, p_on)$old$,
  $new$     s.checklist, s.id, p_no, p_on)$new$);

-- A task that already has a list repeats with it.
select pg_temp.reword(
  'public.api_set_task_repeat(uuid,uuid,uuid,jsonb)',
  $old$       case when v_old.kind = v_new.kind then v_old.visits end)
$old$,
  $new$       case when v_old.kind = v_new.kind then v_old.visits end),
         checklist = public.task_checklist_untick(v_task.checklist)
$new$);

-- What is erased for good takes the list with it.
select pg_temp.reword(name::regprocedure, $$description = '',$$, $$description = '', checklist = '[]',$$)
  from unnest(array[
    'public.purge_expired_task(text,uuid)',
    'public.api_finish_customer_erasure(uuid,uuid)',
    'public.api_purge_trash_item(text,uuid,uuid,uuid,uuid[])'
  ]) name;

drop function pg_temp.reword(regprocedure, text, text);
