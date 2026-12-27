-- A deleted task waits in the Trash for 30 days, like a text, a call or a customer.
-- It used to be out of reach at once, and its files were erased after 15 minutes.

create function pg_temp.reword(p_name regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_body text := pg_get_functiondef(p_name);
begin
  if strpos(v_body, p_old) = 0 then raise exception '% no longer has the text this changes', p_name; end if;
  execute replace(v_body, p_old, p_new);
end $$;

-- When somebody put this one in the Trash. Empty for a task that went along with its
-- conversation, its text, or an earlier one of its repeat.
alter table public.tasks
  add column trashed_at timestamptz,
  add column deleted_by_user_id uuid references auth.users(id) on delete set null;

create index tasks_trashed_idx on public.tasks (company_id, trashed_at desc)
  where trashed_at is not null and purged_at is null;

/** The later ones of a repeat that went in the same press as this one. */
create function public.tasks_deleted_with(p_task public.tasks) returns setof uuid
language sql stable set search_path = '' as $$
  select later.id
    from public.tasks later
   where later.company_id = p_task.company_id and later.series_id = p_task.series_id
     and later.occurrence_no > p_task.occurrence_no
     and later.deleted_at = p_task.deleted_at
     and later.trashed_at is null and later.trashed_with_conversation_at is null
     and later.trashed_with_source_at is null and later.purged_at is null;
$$;

/** What the Trash shows. A task whose conversation is there too comes back with that. */
create function public.trashed_tasks(p_company_id uuid, p_hidden_number_ids uuid[])
returns table (
  id uuid, trashed_at timestamptz, deleted_by_user_id uuid, number integer, title text,
  later integer, contact_name text, contact_phone text,
  scheduled_at timestamptz, due_on date, due_at timestamptz)
language sql stable set search_path = '' as $$
  select t.id, t.trashed_at, t.deleted_by_user_id, t.number, t.title,
         (select count(*)::integer from public.tasks_deleted_with(t)),
         ct.name, coalesce(c.contact_phone_e164, ct.phone_e164),
         public.task_scheduled_start(t.company_id, t.id), t.due_on, t.due_at
    from public.tasks t
    left join public.conversations c on c.id = t.conversation_id
    left join public.contacts ct on ct.id = coalesce(t.contact_id, c.contact_id)
   where t.company_id = p_company_id and t.trashed_at is not null and t.purged_at is null
     and c.deleted_at is null and c.purged_at is null
     and (p_hidden_number_ids is null or c.phone_number_id is null
          or not (c.phone_number_id = any (p_hidden_number_ids)))
     and (ct.id is null or not public.customer_erasure_pending(ct.id))
     -- Its words went when the text or call it was made from was erased.
     and not exists (select 1 from public.messages m
                      where m.id = t.message_id and m.purged_at is not null)
     and not exists (select 1 from public.calls k
                      where k.id = t.source_call_id and k.purged_at is not null);
$$;

create or replace function public.delete_task(
  p_company_id uuid, p_task_id uuid, p_actor_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_task  public.tasks%rowtype;
  v_now   timestamptz := now();
  v_notes uuid[];
begin
  -- #689 E: who is making this change, for the task_events triggers.
  perform set_config('loonext.task_actor', coalesce(p_actor_user_id::text, ''), true);
  update public.tasks
     set deleted_at = v_now, trashed_at = v_now, deleted_by_user_id = p_actor_user_id
   where company_id = p_company_id
     and id = p_task_id
     and deleted_at is null
  returning * into v_task;
  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  -- Its files, and those on its notes, wait in the Trash with it.
  update public.attachments a
     set deleted_at = v_now, trashed_at = v_now, deleted_by_user_id = p_actor_user_id
   where a.company_id = p_company_id and a.deleted_at is null
     and ((a.owner_type = 'task' and a.owner_id = p_task_id)
       or (a.owner_type = 'task_comment' and a.owner_id in (
             select k.id from public.task_comments k where k.task_id = p_task_id)));

  -- The conversation's notes are let go, so one can become a task again. The event
  -- remembers which they were, for when this one comes back.
  with released as (
    update public.messages set task_id = null
     where company_id = p_company_id and task_id = p_task_id
    returning id
  )
  select array_agg(id) into v_notes from released;

  insert into public.conversation_events
    (company_id, conversation_id, actor_user_id, type, payload)
  values
    (p_company_id, v_task.conversation_id, p_actor_user_id, 'task_deleted',
     jsonb_strip_nulls(jsonb_build_object('task_id', p_task_id, 'note_ids', to_jsonb(v_notes))));

  -- #693: deleting an open occurrence of a repeat skips it. A schedule series
  -- has its next ones already; an after-done series would end here, so the next
  -- is made now.
  perform public.task_series_on_skip(v_task);

  return jsonb_build_object('outcome', 'deleted', 'correction', public.booking_correction_notice(p_company_id, p_task_id, p_actor_user_id));
end $$;

-- Several at once left their files in the conversation, and their notes on a task that was gone.
select pg_temp.reword(
  'public.api_bulk_tasks(uuid,uuid,text,uuid[],uuid,uuid[],text,uuid,uuid[])',
  $old$      update public.tasks set deleted_at = v_now where id = v_row.id
      returning * into v_task;

      insert into public.conversation_events
        (company_id, conversation_id, actor_user_id, type, payload)
      values
        (p_company_id, v_row.conversation_id, p_user_id, 'task_deleted',
         jsonb_build_object('task_id', v_row.id));

      -- #693: deleting an open occurrence skips it.
      perform public.task_series_on_skip(v_task);

$old$,
  $new$      perform public.delete_task(p_company_id, v_row.id, p_user_id);
      insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id)
      values (p_company_id, p_user_id, 'record.deleted', 'task', v_row.id::text);
$new$);
select pg_temp.reword(
  'public.api_bulk_tasks(uuid,uuid,text,uuid[],uuid,uuid[],text,uuid,uuid[])',
  $old$  v_task     public.tasks;
$old$, '');

-- The task an undone yes had made has nothing on it, so it isn't kept.
select pg_temp.reword(
  'public.api_undo_quote_acceptance(uuid,uuid,uuid)',
  $old$    perform public.delete_task(p_company_id, made, p_actor);
$old$,
  $new$    perform public.delete_task(p_company_id, made, p_actor);
    update public.tasks set trashed_at = null where id = made;
$new$);

/**
 * Puts a task back as it was: its files, notes, visits, photo links and reminders, and
 * the later ones of its repeat that went with it.
 */
create function public.restore_trashed_task(
  p_company_id uuid, p_user_id uuid, p_id uuid, p_hidden_number_ids uuid[]
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_task public.tasks;
  v_all uuid[];
  v_next uuid;
  v_text public.scheduled_messages;
  v_hidden uuid[] := p_hidden_number_ids;
  v_told jsonb;
begin
  select t.* into v_task from public.tasks t
   where t.id = p_id and t.company_id = p_company_id
     and t.trashed_at is not null and t.purged_at is null
     for update;
  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  -- Undo works for whoever deleted it, also on a line whose texts they can't see.
  if v_task.deleted_by_user_id = p_user_id then v_hidden := null; end if;
  if exists (
    select 1 from public.conversations c
     where c.id = v_task.conversation_id and c.phone_number_id = any (v_hidden)
  ) then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  if exists (select 1 from public.conversations c
              where c.id = v_task.conversation_id and c.deleted_at is not null) then
    return jsonb_build_object('outcome', 'conversation_trashed');
  end if;
  if not exists (select 1 from public.trashed_tasks(p_company_id, v_hidden) w where w.id = p_id) then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  perform set_config('loonext.task_actor', coalesce(p_user_id::text, ''), true);

  -- The text or call was made into a task again meanwhile. Each keeps its own tick then.
  if not v_task.independent_source and exists (
    select 1 from public.tasks other
     where other.company_id = p_company_id and other.deleted_at is null and not other.independent_source
       and (other.message_id = v_task.message_id or other.source_call_id = v_task.source_call_id)
  ) then
    update public.tasks t
       set independent_source = true,
           done_at = public.task_done_at(v_task), done_by_user_id = public.task_done_by(v_task)
     where t.id = p_id;
  end if;

  v_all := p_id || array(select public.tasks_deleted_with(v_task));
  update public.tasks
     set deleted_at = null, trashed_at = null, deleted_by_user_id = null
   where id = any (v_all);

  -- They were told that it's off, so they hear that it is on again. `booking_correction_notice`
  -- names only a time that changed, and to them there was none left.
  select jsonb_build_object('id', s.id, 'body', s.body, 'recipient', ct.name) into v_told
    from public.scheduled_messages s
    join public.conversations c on c.id = s.conversation_id
    join public.contacts ct on ct.id = c.contact_id
   where s.company_id = p_company_id and s.task_id = p_id and s.origin = 'correction'
     and s.status = 'pending' and s.created_at = now()
     and public.calendar_task_access_allowed(p_user_id, p_company_id, s.conversation_id);

  -- It was never gone, so nothing says that it was.
  delete from public.task_events e
   where e.task_id = any (v_all) and e.kind = 'deleted' and e.created_at = v_task.deleted_at;

  update public.attachments a
     set deleted_at = null, trashed_at = null, deleted_by_user_id = null
   where a.company_id = p_company_id and a.trashed_at = v_task.trashed_at
     and ((a.owner_type = 'task' and a.owner_id = p_id)
       or (a.owner_type = 'task_comment' and a.owner_id in (
             select k.id from public.task_comments k where k.task_id = p_id)));

  with gone as (
    delete from public.conversation_events e
     where e.company_id = p_company_id and e.conversation_id = v_task.conversation_id
       and e.type = 'task_deleted' and e.created_at = v_task.deleted_at
       and e.payload ->> 'task_id' = p_id::text
    returning e.payload
  )
  update public.messages m
     set task_id = p_id
    from gone, jsonb_array_elements_text(coalesce(gone.payload -> 'note_ids', '[]')) note(id)
   where m.company_id = p_company_id and m.id = note.id::uuid
     and m.task_id is null and m.purged_at is null
     and not exists (select 1 from public.tasks t
                      where t.message_id = m.id and t.deleted_at is null);

  update public.public_links l
     set revoked_at = null, revoke_reason = null
   where l.company_id = p_company_id and l.subject_type = 'task_photos'
     and l.subject_id = any (v_all) and l.revoked_at = v_task.deleted_at;

  -- Whoever has left the business since.
  delete from public.task_assignees a using public.tasks t
   where a.task_id = t.id and t.id = any (v_all) and public.task_done_at(t) is null
     and not exists (select 1 from public.company_members cm
                      where cm.company_id = a.company_id and cm.user_id = a.user_id
                        and cm.deactivated_at is null);

  if v_task.series_id is not null then
    perform 1 from public.task_series s where s.id = v_task.series_id for update;
    update public.task_series set stopped_at = null
     where id = v_task.series_id and stopped_at = v_task.deleted_at;

    -- A repeat that waits until the last one is done had made the next one instead.
    -- That one goes again, unless somebody has worked with it.
    select t.id into v_next
      from public.tasks t join public.task_series s on s.id = t.series_id
     where s.id = v_task.series_id and s.kind = 'after_done'
       and t.occurrence_no = v_task.occurrence_no + 1 and t.occurrence_no = s.tail_no
       and t.created_at = v_task.deleted_at and t.deleted_at is null
       and public.task_done_at(t) is null and t.checklist = s.checklist
       and not exists (select 1 from public.task_events e
                        where e.task_id = t.id and e.created_at > t.created_at)
       and not exists (select 1 from public.task_comments k where k.task_id = t.id)
       and not exists (select 1 from public.attachments a
                        where a.owner_type = 'task' and a.owner_id = t.id)
       and not exists (select 1 from public.task_schedule_blocks b
                        where b.task_id = t.id and b.booked_at > t.created_at);
    if v_next is not null then
      update public.task_series
         set tail_no = v_task.occurrence_no, tail_on = prev_on, prev_on = null
       where id = v_task.series_id;
      update public.tasks
         set series_id = null, occurrence_no = null, occurrence_on = null,
             deleted_at = now(), purged_at = now()
       where id = v_next;
    end if;
  end if;

  -- "You're booked" was still waiting to go out, and nobody has told them yet.
  select s.* into v_text from public.scheduled_messages s
   where s.company_id = p_company_id and s.task_id = p_id and s.origin = 'correction'
     and s.status = 'canceled' and s.canceled_at = v_task.deleted_at
     and s.advertised_due_at is null and s.advertised_due_on is null
   order by s.created_at desc limit 1;
  if found and v_task.visit_at is not null and public.task_done_at(v_task) is null then
    perform public.queue_visit_text(v_task, v_text.created_by,
      greatest(v_text.send_at, now() + interval '10 minutes'), v_text.clock_timezone, v_text.clock_source);
  end if;

  perform public.calendar_enqueue_reminder_replan(p_company_id, t.id, p_user_id)
     from public.tasks t
    where t.id = any (v_all) and t.conversation_id is not null and not t.reminders_off
      and public.task_done_at(t) is null and public.task_appointment_at(t) > now();

  return jsonb_build_object(
    'outcome', 'restored', 'kind', 'task', 'id', p_id, 'correction', v_told);
end $$;

select pg_temp.reword(
  'public.api_restore_trash(uuid,uuid,text,uuid,uuid[])',
  $old$    return public.restore_trashed_file(p_company_id, p_id, p_hidden_number_ids);
$old$,
  $new$    return public.restore_trashed_file(p_company_id, p_id, p_hidden_number_ids);
  elsif p_kind = 'task' then
    return public.restore_trashed_task(p_company_id, p_user_id, p_id, p_hidden_number_ids);
$new$);

-- An app from before this doesn't ask for tasks, and couldn't show one.
select pg_temp.reword(
  'public.api_list_trash(uuid,integer,timestamptz,uuid,uuid[],boolean)',
  $old$p_include_files boolean DEFAULT false)$old$,
  $new$p_include_files boolean DEFAULT false, p_include_tasks boolean DEFAULT false)$new$);
drop function public.api_list_trash(uuid, integer, timestamptz, uuid, uuid[], boolean);
revoke execute on function public.api_list_trash(uuid, integer, timestamptz, uuid, uuid[], boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.api_list_trash(uuid, integer, timestamptz, uuid, uuid[], boolean, boolean)
  to service_role;
select pg_temp.reword(
  'public.api_list_trash(uuid,integer,timestamptz,uuid,uuid[],boolean,boolean)',
  $old$  with items as (
$old$,
  $new$  with items as (
    select 'task'::text as kind, t.id, t.trashed_at as deleted_at,
           t.deleted_by_user_id as deleted_by,
           jsonb_build_object(
             'contact_name', t.contact_name,
             'contact_phone', t.contact_phone,
             'number', t.number,
             'title', t.title,
             'later', t.later,
             'scheduled_at', t.scheduled_at,
             'due_on', t.due_on,
             'due_at', t.due_at) as detail
      from public.trashed_tasks(p_company_id, p_hidden_number_ids) t
     where p_include_tasks
    union all
$new$);

/**
 * The tasks to erase now. The nightly sweep names one that has waited 30 days, or whose
 * customer asked to be forgotten. A person names what the Trash shows them, and the later
 * ones of its repeat go with it.
 */
create function public.tasks_to_erase(p_id uuid, p_company_id uuid, p_hidden_number_ids uuid[])
returns setof uuid
language sql stable set search_path = '' as $$
  select t.id from public.tasks t
   where p_company_id is null and t.id = p_id and t.purged_at is null and (
     (t.deleted_at < now() - interval '30 days' and t.trashed_with_conversation_at is null)
     or (t.deleted_at is not null and public.customer_erasure_pending(t.contact_id)))
  union all
  select erased.id
    from public.tasks t
    cross join lateral (select t.id union all select public.tasks_deleted_with(t)) erased(id)
   where p_company_id is not null and t.id = p_id and exists (
     select 1 from public.trashed_tasks(p_company_id, p_hidden_number_ids) w where w.id = p_id);
$$;

drop function public.purge_expired_task(text, uuid);
create function public.purge_task(
  p_kind text, p_id uuid, p_actor uuid default null, p_company_id uuid default null,
  p_hidden_number_ids uuid[] default null
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  company uuid;
  gone uuid[] := '{}';
  cutoff timestamptz := now() - interval '30 days';
begin
  if p_kind = 'task' then
    select t.company_id into company from public.tasks t
     where t.id = p_id and (p_company_id is null or t.company_id = p_company_id)
     for update;
    gone := array(select public.tasks_to_erase(p_id, p_company_id, p_hidden_number_ids));
    if cardinality(gone) = 0 then company := null; end if;
  elsif p_company_id is null then
    perform 1 from public.tasks t
      join public.task_comments c on c.company_id = t.company_id and c.task_id = t.id
     where c.id = p_id and c.deleted_at < cutoff
     for update of t;
    select c.company_id into company from public.task_comments c
     where c.id = p_id and c.deleted_at < cutoff
     for update;
  end if;
  if company is null then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  perform 1 from public.companies where id = company and deleted_at is null for share;
  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  if public.is_on_legal_hold(company) then
    return jsonb_build_object('outcome', 'legal_hold');
  end if;

  if p_kind = 'task' then
    delete from public.attachments a where a.id in (
      select f from unnest(gone) t(id), public.expired_task_attachments(company, 'task', t.id) f);
    update public.tasks
       set title = 'Removed', description = '', checklist = '[]',
           addr_street = null, addr_unit = null, addr_city = null, addr_state = null,
           addr_postal_code = null, addr_country = null, addr_provenance = null,
           lat = null, lng = null, geocoded_at = null, geocode_status = 'no_address',
           purged_at = now()
     where id = any (gone);
    update public.task_events set from_value = null, to_value = null
     where company_id = company and task_id = any (gone)
       and kind in ('created', 'title', 'description', 'address');
    update public.record_activity set payload = '{}'::jsonb
     where company_id = company and source_type = 'task' and source_id = any (gone);
    delete from public.record_references
     where company_id = company and source_task_id = any (gone);
    delete from public.task_comments where company_id = company and task_id = any (gone);
    -- A repeat that has ended keeps its own copy of the words, until none of its tasks do.
    update public.task_series s
       set title = 'Removed', description = '', checklist = '[]',
           addr_street = null, addr_unit = null, addr_city = null, addr_state = null,
           addr_postal_code = null, addr_country = null, addr_provenance = null
     where s.stopped_at is not null
       and s.id in (select t.series_id from public.tasks t where t.id = any (gone))
       and not exists (select 1 from public.tasks t
                        where t.series_id = s.id and t.purged_at is null);
  else
    delete from public.attachments a where a.id in (
      select public.expired_task_attachments(company, p_kind, p_id));
    delete from public.record_references
     where company_id = company and source_kind = 'task_comment' and source_id = p_id;
    delete from public.task_comments where company_id = company and id = p_id;
  end if;

  insert into public.audit_log
    (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (company, p_actor, 'record.purged', p_kind, p_id::text, '{}',
    jsonb_build_object('by', case when p_actor is null then 'trash_expiry' else 'delete_forever' end));

  return jsonb_build_object(
    'outcome', 'purged', 'kind', p_kind, 'id', p_id, 'company_id', company
  );
end $$;

select pg_temp.reword(
  'public.api_purge_trash_item(text,uuid,uuid,uuid,uuid[])',
  $old$    if p_actor is not null or p_company_id is not null or p_hidden_number_ids is not null then
      return jsonb_build_object('outcome', 'not_found');
    end if;
    return public.purge_expired_task(p_kind, p_id);
$old$,
  $new$    return public.purge_task(p_kind, p_id, p_actor, p_company_id, p_hidden_number_ids);
$new$);

select pg_temp.reword(
  'public.api_trash_object_paths(text,uuid,uuid,uuid[])',
  $old$    if p_company_id is not null or p_hidden_number_ids is not null then return; end if;
    if p_kind = 'task' then
      select t.company_id into v_company from public.tasks t
       where t.id = p_id and t.purged_at is null and (
         (t.deleted_at < now() - interval '30 days' and t.trashed_with_conversation_at is null)
         or (t.deleted_at is not null and public.customer_erasure_pending(t.contact_id)));
    else
      select c.company_id into v_company from public.task_comments c
       where c.id = p_id and c.deleted_at < now() - interval '30 days';
    end if;
$old$,
  $new$    if p_kind = 'task' then
      v_msgs := array(select public.tasks_to_erase(p_id, p_company_id, p_hidden_number_ids));
      select t.company_id into v_company from public.tasks t where t.id = v_msgs[1];
    elsif p_company_id is null then
      v_msgs := array[p_id];
      select c.company_id into v_company from public.task_comments c
       where c.id = p_id and c.deleted_at < now() - interval '30 days';
    end if;
$new$);
select pg_temp.reword(
  'public.api_trash_object_paths(text,uuid,uuid,uuid[])',
  $old$    select array(select public.expired_task_attachments(v_company, p_kind, p_id)) into v_att;
$old$,
  $new$    v_att := array(
      select f from unnest(v_msgs) t(id), public.expired_task_attachments(v_company, p_kind, t.id) f);
$new$);

-- The history called an erased task "Removed", which is what stands in for its title.
select pg_temp.reword(
  'public.audit_target_name(uuid,text,text,jsonb)',
  $old$       where t.id = v_id and t.company_id = p_company_id;$old$,
  $new$       where t.id = v_id and t.company_id = p_company_id and t.purged_at is null;$new$);

-- What was deleted in the last 30 days, and the files the sweep hasn't reached.
update public.tasks t
   set trashed_at = t.deleted_at, deleted_by_user_id = e.actor_user_id
  from public.task_events e
 where e.task_id = t.id and e.kind = 'deleted' and e.created_at = t.deleted_at
   and t.purged_at is null and t.trashed_with_conversation_at is null
   and t.trashed_with_source_at is null
   -- Changing a repeat also takes its later ones away, which nobody asked for by name.
   and (t.series_id is null or exists (
     select 1 from public.conversation_events c
      where c.conversation_id = t.conversation_id and c.type = 'task_deleted'
        and c.created_at = t.deleted_at and c.payload ->> 'task_id' = t.id::text));
update public.attachments a
   set trashed_at = a.deleted_at
  from public.tasks t
 where a.trashed_at is null and a.deleted_at = t.trashed_at and a.company_id = t.company_id
   and ((a.owner_type = 'task' and a.owner_id = t.id)
     or (a.owner_type = 'task_comment' and a.owner_id in (
           select k.id from public.task_comments k where k.task_id = t.id)));

drop function pg_temp.reword(regprocedure, text, text);

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.tasks_deleted_with(public.tasks)', 'public.trashed_tasks(uuid,uuid[])',
    'public.restore_trashed_task(uuid,uuid,uuid,uuid[])', 'public.tasks_to_erase(uuid,uuid,uuid[])',
    'public.purge_task(text,uuid,uuid,uuid,uuid[])'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
