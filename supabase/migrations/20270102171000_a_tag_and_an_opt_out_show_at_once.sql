-- D333 left three changes out. A tag on a conversation, a customer who opted out, and a tag that
-- was renamed or deleted stayed as they were on a colleague's open page until it was loaded again.

set lock_timeout = '5s';

-- Runs at commit, and says at most two things in one save: this customer, then "several".
create function public.tell_contact_changed(p_company uuid, p_contact uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_contact text := p_contact::text;
  v_told text := coalesce(current_setting('loonext.contact_told', true), '');
begin
  if p_company is null or v_told = 'many' or v_told = v_contact then
    return;
  end if;
  if v_told <> '' then
    v_contact := null;
  end if;
  perform set_config('loonext.contact_told', coalesce(v_contact, 'many'), true);
  perform public.realtime_send_sequenced(
    jsonb_build_object('contact_id', v_contact),
    'contact.changed', 'company:' || p_company::text, p_company);
end;
$$;
revoke all on function public.tell_contact_changed(uuid, uuid) from public, anon, authenticated;

create or replace function public.broadcast_contact_changed()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
begin
  perform public.tell_contact_changed(
    (v_row ->> 'company_id')::uuid, coalesce(v_row ->> 'contact_id', v_row ->> 'id')::uuid);
  return null;
end;
$$;

-- The conversations already heard it. Calls, tasks and lists show "Opted out" too, and somebody who
-- only ever called has no conversation.
create function public.broadcast_opt_out_to_contact()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_contact uuid;
begin
  for v_contact in
    select id from public.contacts
     where company_id = new.company_id and phone_e164 = new.phone_e164
    union
    select contact_id from public.contact_phones
     where company_id = new.company_id and phone_e164 = new.phone_e164
  loop
    perform public.tell_contact_changed(new.company_id, v_contact);
  end loop;
  return null;
end;
$$;
revoke all on function public.broadcast_opt_out_to_contact() from public, anon, authenticated;

create constraint trigger opt_outs_insert_contact_broadcast
  after insert on public.opt_outs
  deferrable initially deferred
  for each row when (new.revoked_at is null)
  execute function public.broadcast_opt_out_to_contact();

create constraint trigger opt_outs_update_contact_broadcast
  after update on public.opt_outs
  deferrable initially deferred
  for each row when ((old.revoked_at is null) <> (new.revoked_at is null))
  execute function public.broadcast_opt_out_to_contact();

create function public.broadcast_conversation_tag()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_conversation record;
begin
  -- A deleted tag can be on thousands of conversations. broadcast_tag_changed says it once.
  if tg_op = 'DELETE' and not exists (select 1 from public.tags where id = old.tag_id) then
    return null;
  end if;
  select c.id, c.company_id, c.phone_number_id into v_conversation
    from public.conversations c
   where c.id = (v_row ->> 'conversation_id')::uuid;
  if not found then
    return null;
  end if;
  perform public.broadcast_number_scoped(
    jsonb_build_object('conversation_id', v_conversation.id, 'relist', true),
    'conversation.updated', v_conversation.company_id, v_conversation.phone_number_id);
  return null;
end;
$$;
revoke all on function public.broadcast_conversation_tag() from public, anon, authenticated;

-- At commit: merging two tags takes the doubles off first and deletes the tag last.
create constraint trigger conversation_tags_broadcast
  after insert or delete on public.conversation_tags
  deferrable initially deferred
  for each row execute function public.broadcast_conversation_tag();

-- The same for tasks, which told it once for each of them.
create or replace function public.broadcast_task_part_changed()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_task record;
begin
  if tg_table_name = 'task_tags' and tg_op = 'DELETE'
     and not exists (select 1 from public.tags where id = (v_row ->> 'tag_id')::uuid) then
    return null;
  end if;
  for v_task in
    select t.company_id, t.conversation_id, c.phone_number_id
      from public.tasks t
      left join public.conversations c on c.id = t.conversation_id
     where t.id in (
       (v_row ->> 'task_id')::uuid, (v_row ->> 'from_task_id')::uuid, (v_row ->> 'to_task_id')::uuid)
     order by c.phone_number_id nulls last, t.id
  loop
    perform public.broadcast_number_scoped(
      jsonb_build_object('conversation_id', v_task.conversation_id),
      'task.changed', v_task.company_id, v_task.phone_number_id);
  end loop;
  return null;
end;
$$;

drop trigger task_tags_broadcast on public.task_tags;
create constraint trigger task_tags_broadcast
  after insert or delete on public.task_tags
  deferrable initially deferred
  for each row execute function public.broadcast_task_part_changed();

-- On customers, conversations and tasks at once, so "several customers changed" is what fits.
create function public.broadcast_tag_changed()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.tell_contact_changed(old.company_id, null);
  return null;
end;
$$;
revoke all on function public.broadcast_tag_changed() from public, anon, authenticated;

create constraint trigger tags_update_broadcast
  after update on public.tags
  deferrable initially deferred
  for each row when ((old.name, old.color, old.description) is distinct from (new.name, new.color, new.description))
  execute function public.broadcast_tag_changed();

create constraint trigger tags_delete_broadcast
  after delete on public.tags
  deferrable initially deferred
  for each row execute function public.broadcast_tag_changed();

reset lock_timeout;
