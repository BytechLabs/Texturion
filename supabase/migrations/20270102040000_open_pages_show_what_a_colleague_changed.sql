-- A customer somebody had open kept the old name, address and notes until the page was loaded
-- again. Every device in the workspace now hears which customer changed and reads it again.
-- Everybody may see every customer, so this goes to the company's topic, with only the id.

-- A workspace that is deleted has nobody left to tell. Without this its last rows, told at commit,
-- would number an event for a company that is gone and stop the whole delete.
create or replace function public.realtime_send_sequenced(
  p_payload jsonb, p_event text, p_topic text, p_company uuid
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_seq bigint;
begin
  insert into public.realtime_topic_seq as s (topic, company_id, seq)
  select p_topic, c.id, 1 from public.companies c where c.id = p_company
  on conflict (topic) do update set seq = s.seq + 1
  returning s.seq into v_seq;
  if v_seq is null then
    return;
  end if;

  perform realtime.send(
    coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('seq', v_seq),
    p_event, p_topic, true);
end;
$$;

-- Runs at commit: a sent event holds its topic's sequence until then, and a text and a merge
-- take the number's topic first. An import tells about its first customer and then says once
-- that there are more (contact_id null).
create function public.broadcast_contact_changed()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_company uuid := (v_row ->> 'company_id')::uuid;
  v_contact text := coalesce(v_row ->> 'contact_id', v_row ->> 'id');
  v_told text := coalesce(current_setting('loonext.contact_told', true), '');
begin
  if v_company is null or v_told in (v_contact, 'many') then
    return null;
  end if;
  if v_told <> '' then
    v_contact := null;
  end if;
  perform set_config('loonext.contact_told', coalesce(v_contact, 'many'), true);
  perform public.realtime_send_sequenced(
    jsonb_build_object('contact_id', v_contact),
    'contact.changed', 'company:' || v_company::text, v_company);
  return null;
end;
$$;
revoke all on function public.broadcast_contact_changed() from public, anon, authenticated;

create constraint trigger contacts_insert_broadcast
  after insert on public.contacts
  deferrable initially deferred
  for each row execute function public.broadcast_contact_changed();

-- Only what a screen shows. Every text moves last_activity_at.
create constraint trigger contacts_update_broadcast
  after update on public.contacts
  deferrable initially deferred
  for each row
  when (
    (old.name, old.business_name, old.phone_e164, old.primary_number_label, old.address, old.email,
     old.notes, old.custom_fields, old.timezone, old.locale, old.consent_source, old.deleted_at,
     old.merged_into, old.erasure_started_at)
    is distinct from
    (new.name, new.business_name, new.phone_e164, new.primary_number_label, new.address, new.email,
     new.notes, new.custom_fields, new.timezone, new.locale, new.consent_source, new.deleted_at,
     new.merged_into, new.erasure_started_at)
  )
  execute function public.broadcast_contact_changed();

create constraint trigger contact_tags_broadcast
  after insert or delete on public.contact_tags
  deferrable initially deferred
  for each row execute function public.broadcast_contact_changed();

create constraint trigger contact_phones_broadcast
  after insert or update or delete on public.contact_phones
  deferrable initially deferred
  for each row execute function public.broadcast_contact_changed();

create constraint trigger contact_addresses_broadcast
  after insert or update or delete on public.contact_addresses
  deferrable initially deferred
  for each row execute function public.broadcast_contact_changed();

-- A note, a tag or a link on a task has its own table, so the open task never heard of one.
create function public.broadcast_task_part_changed()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_task record;
begin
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
revoke all on function public.broadcast_task_part_changed() from public, anon, authenticated;

create trigger task_comments_broadcast
  after insert or update or delete on public.task_comments
  for each row execute function public.broadcast_task_part_changed();

create trigger task_tags_broadcast
  after insert or delete on public.task_tags
  for each row execute function public.broadcast_task_part_changed();

create trigger task_links_broadcast
  after insert or delete on public.task_links
  for each row execute function public.broadcast_task_part_changed();

-- One person's reminder, mute and follow show on their other devices too. They are private, so the
-- event names nobody: each device reads its own person's answer.
create function public.broadcast_own_conversation()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_conversation uuid := (to_jsonb(coalesce(new, old)) ->> 'conversation_id')::uuid;
  v_company uuid;
  v_number uuid;
begin
  select c.company_id, c.phone_number_id into v_company, v_number
    from public.conversations c
   where c.id = v_conversation;
  perform public.broadcast_number_scoped(
    jsonb_build_object('conversation_id', v_conversation, 'relist', true),
    'conversation.updated', v_company, v_number);
  return null;
end;
$$;
revoke all on function public.broadcast_own_conversation() from public, anon, authenticated;

create trigger conversation_snoozes_broadcast
  after insert or update or delete on public.conversation_snoozes
  for each row execute function public.broadcast_own_conversation();

create trigger conversation_member_prefs_broadcast
  after insert or update or delete on public.conversation_member_prefs
  for each row execute function public.broadcast_own_conversation();

-- A conversation back from Spam, the Trash or closed belongs in lists that don't hold it, and a
-- device can't tell from the id alone. `relist` says so, and is left out otherwise.
create or replace function public.broadcast_conversation_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  -- Server bookkeeping that no client, route select or api_thread_call reads.
  v_quiet constant text[] := array[
    'updated_at', 'last_notified_at', 'last_auto_reply_at', 'last_emergency_ack_at',
    'offramp_sent_at', 'chase_level'];
  v_payload jsonb := jsonb_build_object('conversation_id', new.id);
begin
  -- A thread created in this transaction has never been announced: the trigger fires on update only.
  if tg_op = 'UPDATE' then
    if old.created_at < now()
       and (to_jsonb(new) - v_quiet) = (to_jsonb(old) - v_quiet) then
      return null;
    end if;
    if (old.is_spam and not new.is_spam)
       or (old.deleted_at is not null and new.deleted_at is null)
       or (old.status = 'closed' and new.status <> 'closed') then
      v_payload := v_payload || '{"relist": true}';
    end if;
  end if;

  perform public.broadcast_number_scoped(
    v_payload, 'conversation.updated', new.company_id, new.phone_number_id);
  return null;
end;
$$;

-- Two people who both prepared a price for one customer didn't see each other's. The apps already
-- listen for quote.updated, which only an answer sent.
create function public.broadcast_quote_changed()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_number uuid;
begin
  select c.phone_number_id into v_number
    from public.conversations c
   where c.id = new.conversation_id and c.company_id = new.company_id and c.deleted_at is null;
  if v_number is not null then
    perform public.broadcast_number_scoped(
      jsonb_build_object('conversation_id', new.conversation_id, 'quote_id', new.id),
      'quote.updated', new.company_id, v_number);
  end if;
  return null;
end;
$$;
revoke all on function public.broadcast_quote_changed() from public, anon, authenticated;

create trigger quotes_insert_broadcast
  after insert on public.quotes
  for each row execute function public.broadcast_quote_changed();

create trigger quotes_update_broadcast
  after update on public.quotes
  for each row
  when ((new.amount_cents, new.description, new.expires_at, new.status, new.viewed_at, new.auto_remind, new.next_reminder_at)
    is distinct from
    (old.amount_cents, old.description, old.expires_at, old.status, old.viewed_at, old.auto_remind, old.next_reminder_at))
  execute function public.broadcast_quote_changed();
