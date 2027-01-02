-- Quiet broadcasts: assertion suite for
-- supabase/migrations/20261113131600_broadcasts_skip_bookkeeping_writes.sql.
--
--   QB-1  a conversation write of bookkeeping alone sends nothing
--   QB-2  a status or last_message_at change sends one conversation.updated
--   QB-3  a thread created in this transaction is announced by its first update
--   QB-4  a task write of bookkeeping alone sends nothing
--   QB-5  a task due change sends one task.changed, and so does a crew change
--   QB-6  a first read sends one read.conversation, a re-read of a read thread none
--   QB-7  a read after a new inbound sends one; the reader's own text does not count
--   QB-8  a watermark moved back over an unread message sends one
--   QB-9  STOP and START refresh only threads for the affected contact
--   QB-10 a note's file is announced once it is stored, and again when removed
--   QB-11 a changed customer is announced once, bookkeeping never, and many customers as two
--   QB-12 a note and a tag on a task each send one task.changed
--   QB-13 a reminder names nobody, and a conversation back from Spam says so
--   QB-14 a new and a changed quote are each told once
--   QB-16 a tag on a conversation says so, and a deleted one is told once however many had it
--   QB-17 an opt-out and its end each tell that customer's pages
--   QB-15 a workspace deleted together with its customers is told to nobody, and goes
--
-- One transaction, rolled back. Fixtures use a '3b' id prefix.

\set ON_ERROR_STOP on

begin;

delete from realtime.messages;

insert into auth.users (id, email) values
  ('3b000000-0000-4000-8000-00000000000a'::uuid, 'qb-owner@test.local'),
  ('3b000000-0000-4000-8000-00000000000b'::uuid, 'qb-member@test.local');

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status)
values
  ('3b000000-0000-4000-8000-0000000000c1'::uuid, 'Quiet Co',
   '3b000000-0000-4000-8000-00000000000a'::uuid, 'US', '415', now(), 'active');

insert into public.company_members (company_id, user_id, role) values
  ('3b000000-0000-4000-8000-0000000000c1'::uuid,
   '3b000000-0000-4000-8000-00000000000a'::uuid, 'owner'),
  ('3b000000-0000-4000-8000-0000000000c1'::uuid,
   '3b000000-0000-4000-8000-00000000000b'::uuid, 'member');

insert into public.phone_numbers
  (id, company_id, number_e164, status, country, provisioning_key)
values
  ('3b000000-0000-4000-8000-0000000000f1'::uuid,
   '3b000000-0000-4000-8000-0000000000c1'::uuid, '+14155550631', 'active', 'US', 'qb-1');

insert into public.contacts (id, company_id, phone_e164) values
  ('3b000000-0000-4000-8000-0000000000a1'::uuid,
   '3b000000-0000-4000-8000-0000000000c1'::uuid, '+14155550632'),
  ('3b000000-0000-4000-8000-0000000000a2'::uuid,
   '3b000000-0000-4000-8000-0000000000c1'::uuid, '+14155550633');

-- Created yesterday, so its updates are judged on what they change.
insert into public.conversations
  (id, company_id, contact_id, phone_number_id, status, last_message_at, created_at)
values
  ('3b000000-0000-4000-8000-0000000000e1'::uuid,
   '3b000000-0000-4000-8000-0000000000c1'::uuid,
   '3b000000-0000-4000-8000-0000000000a1'::uuid,
   '3b000000-0000-4000-8000-0000000000f1'::uuid, 'open',
   now() - interval '1 day', now() - interval '1 day');

-- now() does not move inside the transaction, so every time below is stated.
insert into public.messages
  (id, company_id, conversation_id, direction, body, status, sent_by_user_id, created_at)
values
  ('3b000000-0000-4000-8000-0000000000d1'::uuid,
   '3b000000-0000-4000-8000-0000000000c1'::uuid,
   '3b000000-0000-4000-8000-0000000000e1'::uuid,
   'inbound', 'can you come tuesday', 'received', null, now() - interval '2 hours');

insert into public.tasks
  (id, company_id, message_id, conversation_id, title, created_by_user_id,
   assigned_user_id, due_at)
values
  ('3b000000-0000-4000-8000-0000000000b1'::uuid,
   '3b000000-0000-4000-8000-0000000000c1'::uuid,
   '3b000000-0000-4000-8000-0000000000d1'::uuid,
   '3b000000-0000-4000-8000-0000000000e1'::uuid,
   'Tuesday visit',
   '3b000000-0000-4000-8000-00000000000a'::uuid,
   '3b000000-0000-4000-8000-00000000000a'::uuid,
   now() + interval '1 day');

create or replace function pg_temp.sends(p_event text) returns int
language sql as $$
  select count(*)::int from realtime.messages m where m.event = p_event;
$$;

create or replace function pg_temp.read_at(p_at timestamptz) returns void
language sql as $$
  insert into public.conversation_reads (conversation_id, user_id, last_read_at)
  values ('3b000000-0000-4000-8000-0000000000e1'::uuid,
          '3b000000-0000-4000-8000-00000000000a'::uuid, p_at)
  on conflict (conversation_id, user_id)
  do update set last_read_at = excluded.last_read_at;
$$;

do $$
declare
  v_conv constant uuid := '3b000000-0000-4000-8000-0000000000e1';
begin
  delete from realtime.messages;
  update public.conversations set last_notified_at = now() where id = v_conv;
  if pg_temp.sends('conversation.updated') is distinct from 0 then
    raise exception 'QB-1 FAILED: a last_notified_at stamp sent % conversation.updated',
      pg_temp.sends('conversation.updated');
  end if;

  update public.conversations
     set last_auto_reply_at = now(), last_emergency_ack_at = now(),
         offramp_sent_at = now(), chase_level = 1
   where id = v_conv;
  if pg_temp.sends('conversation.updated') is distinct from 0 then
    raise exception 'QB-1 FAILED: the other bookkeeping stamps sent % conversation.updated',
      pg_temp.sends('conversation.updated');
  end if;
  raise notice 'QB-1 PASSED: a bookkeeping-only conversation write sends nothing';
end $$;

do $$
declare
  v_conv constant uuid := '3b000000-0000-4000-8000-0000000000e1';
begin
  delete from realtime.messages;
  update public.conversations set status = 'waiting' where id = v_conv;
  if pg_temp.sends('conversation.updated') is distinct from 1 then
    raise exception 'QB-2 FAILED: a status change sent % conversation.updated (want 1)',
      pg_temp.sends('conversation.updated');
  end if;

  delete from realtime.messages;
  update public.conversations
     set last_message_at = now() - interval '1 hour', last_notified_at = now()
   where id = v_conv;
  if pg_temp.sends('conversation.updated') is distinct from 1 then
    raise exception 'QB-2 FAILED: a last_message_at change sent % conversation.updated (want 1)',
      pg_temp.sends('conversation.updated');
  end if;
  raise notice 'QB-2 PASSED: a change a client shows sends one conversation.updated';
end $$;

-- api_thread_call creates a thread for a first call and touches it in the same transaction.
do $$
declare
  v_conv constant uuid := '3b000000-0000-4000-8000-0000000000e2';
begin
  insert into public.conversations (id, company_id, contact_id, phone_number_id, status)
  values (v_conv, '3b000000-0000-4000-8000-0000000000c1',
          '3b000000-0000-4000-8000-0000000000a2',
          '3b000000-0000-4000-8000-0000000000f1', 'new');
  delete from realtime.messages;
  update public.conversations
     set last_message_at = greatest(last_message_at, now())
   where id = v_conv;
  if pg_temp.sends('conversation.updated') is distinct from 1 then
    raise exception 'QB-3 FAILED: a new thread''s first update sent % conversation.updated (want 1)',
      pg_temp.sends('conversation.updated');
  end if;
  raise notice 'QB-3 PASSED: a thread created in this transaction is announced';
end $$;

do $$
declare
  v_task constant uuid := '3b000000-0000-4000-8000-0000000000b1';
begin
  delete from realtime.messages;
  update public.tasks set overdue_notified_at = now() where id = v_task;
  if pg_temp.sends('task.changed') is distinct from 0 then
    raise exception 'QB-4 FAILED: an overdue_notified_at stamp sent % task.changed',
      pg_temp.sends('task.changed');
  end if;

  update public.tasks set due_notified_at = now(), geocoded_at = now() where id = v_task;
  if pg_temp.sends('task.changed') is distinct from 0 then
    raise exception 'QB-4 FAILED: the other bookkeeping stamps sent % task.changed',
      pg_temp.sends('task.changed');
  end if;
  raise notice 'QB-4 PASSED: a bookkeeping-only task write sends nothing';
end $$;

do $$
declare
  v_task constant uuid := '3b000000-0000-4000-8000-0000000000b1';
begin
  delete from realtime.messages;
  update public.tasks set due_at = due_at + interval '1 hour' where id = v_task;
  if pg_temp.sends('task.changed') is distinct from 1 then
    raise exception 'QB-5 FAILED: a due change sent % task.changed (want 1)',
      pg_temp.sends('task.changed');
  end if;

  -- The due change cleared both stamps; set them again so the add's re-arm writes the row too.
  update public.tasks set due_notified_at = now(), overdue_notified_at = now() where id = v_task;
  -- The first assignee stays the owner, so only the crew changed.
  delete from realtime.messages;
  insert into public.task_assignees (company_id, task_id, user_id, added_by)
  values ('3b000000-0000-4000-8000-0000000000c1', v_task,
          '3b000000-0000-4000-8000-00000000000b',
          '3b000000-0000-4000-8000-00000000000a');
  if (select assigned_user_id from public.tasks where id = v_task)
     is distinct from '3b000000-0000-4000-8000-00000000000a'::uuid then
    raise exception 'QB-5 FAILED: the fixture moved the first assignee';
  end if;
  if (select due_notified_at from public.tasks where id = v_task) is not null then
    raise exception 'QB-5 FAILED: the add did not re-arm the due notice';
  end if;
  if pg_temp.sends('task.changed') is distinct from 1 then
    raise exception 'QB-5 FAILED: a crew change sent % task.changed (want 1)',
      pg_temp.sends('task.changed');
  end if;
  raise notice 'QB-5 PASSED: a due change and a crew change each send one task.changed';
end $$;

do $$
begin
  delete from realtime.messages;
  perform pg_temp.read_at(now() - interval '1 hour');
  if pg_temp.sends('read.conversation') is distinct from 1 then
    raise exception 'QB-6 FAILED: a first read sent % read.conversation (want 1)',
      pg_temp.sends('read.conversation');
  end if;

  delete from realtime.messages;
  perform pg_temp.read_at(now() - interval '50 minutes');
  if pg_temp.sends('read.conversation') is distinct from 0 then
    raise exception 'QB-6 FAILED: a re-read of a read thread sent % read.conversation',
      pg_temp.sends('read.conversation');
  end if;
  raise notice 'QB-6 PASSED: a first read sends one, a re-read of a read thread none';
end $$;

do $$
begin
  insert into public.messages
    (id, company_id, conversation_id, direction, body, status, sent_by_user_id, created_at)
  values
    ('3b000000-0000-4000-8000-0000000000d2'::uuid,
     '3b000000-0000-4000-8000-0000000000c1'::uuid,
     '3b000000-0000-4000-8000-0000000000e1'::uuid,
     'inbound', 'tuesday works', 'received', null, now() - interval '30 minutes');
  delete from realtime.messages;
  perform pg_temp.read_at(now() - interval '20 minutes');
  if pg_temp.sends('read.conversation') is distinct from 1 then
    raise exception 'QB-7 FAILED: a read after a new inbound sent % read.conversation (want 1)',
      pg_temp.sends('read.conversation');
  end if;
  if (select payload->>'is_read' from realtime.messages where event = 'read.conversation')
       is distinct from 'true' then
    raise exception 'QB-7 FAILED: the read event must allow the viewer to clear notifications';
  end if;

  insert into public.messages
    (id, company_id, conversation_id, direction, body, status, sent_by_user_id, created_at)
  values
    ('3b000000-0000-4000-8000-0000000000d3'::uuid,
     '3b000000-0000-4000-8000-0000000000c1'::uuid,
     '3b000000-0000-4000-8000-0000000000e1'::uuid,
     'outbound', 'see you then', 'queued',
     '3b000000-0000-4000-8000-00000000000a'::uuid, now() - interval '10 minutes');
  delete from realtime.messages;
  perform pg_temp.read_at(now() - interval '5 minutes');
  if pg_temp.sends('read.conversation') is distinct from 0 then
    raise exception 'QB-7 FAILED: a re-read after the reader''s own text sent % read.conversation',
      pg_temp.sends('read.conversation');
  end if;
  raise notice 'QB-7 PASSED: a new inbound makes the next read heard, the reader''s own text does not';
end $$;

do $$
begin
  delete from realtime.messages;
  perform pg_temp.read_at(now() - interval '40 minutes');
  if pg_temp.sends('read.conversation') is distinct from 1 then
    raise exception 'QB-8 FAILED: a watermark moved back over an unread message sent % (want 1)',
      pg_temp.sends('read.conversation');
  end if;
  if (select payload->>'is_read' from realtime.messages where event = 'read.conversation')
       is distinct from 'false' then
    raise exception 'QB-8 FAILED: a thread marked unread must keep its notifications';
  end if;
  raise notice 'QB-8 PASSED: a read that makes the thread unread again is heard';
end $$;

do $$
declare
  v_company constant uuid := '3b000000-0000-4000-8000-0000000000c1';
  v_contact constant uuid := '3b000000-0000-4000-8000-0000000000a1';
  v_first_line constant uuid := '3b000000-0000-4000-8000-0000000000f1';
  v_second_line constant uuid := '3b000000-0000-4000-8000-0000000000f2';
  v_phone constant text := '+14155550632';
  v_topics text[];
begin
  insert into public.phone_numbers
    (id, company_id, number_e164, status, country, provisioning_key)
  values (v_second_line, v_company, '+14155550634', 'active', 'US', 'qb-2');

  insert into public.conversations (company_id, contact_id, phone_number_id, status)
  values (v_company, v_contact, v_second_line, 'open');

  delete from realtime.messages;
  insert into public.opt_outs (company_id, phone_e164, source)
  values (v_company, v_phone, 'stop_keyword');

  select array_agg(topic order by topic) into v_topics
    from realtime.messages where event = 'conversation.updated';
  if v_topics is distinct from array[
    'company:' || v_company || ':number:' || v_first_line,
    'company:' || v_company || ':number:' || v_second_line
  ] then
    raise exception 'QB-9 FAILED: opt-out went to unexpected topics %', v_topics;
  end if;
  if exists (
    select 1 from realtime.messages
    where event = 'conversation.updated'
      and (payload ->> 'contact_id' is distinct from v_contact::text
        or payload ->> 'conversation_id' is null
        or payload - 'id' - 'seq' - 'contact_id' - 'conversation_id' is distinct from '{}'::jsonb)
  ) then
    raise exception 'QB-9 FAILED: opt-out payload contained unexpected data';
  end if;

  delete from realtime.messages;
  update public.opt_outs set source = 'stop_keyword'
    where company_id = v_company and phone_e164 = v_phone;
  if pg_temp.sends('conversation.updated') is distinct from 0 then
    raise exception 'QB-9 FAILED: a replay broadcast unchanged opt-out state';
  end if;

  update public.opt_outs set revoked_at = now()
    where company_id = v_company and phone_e164 = v_phone;
  if pg_temp.sends('conversation.updated') is distinct from 2 then
    raise exception 'QB-9 FAILED: START did not refresh both threads';
  end if;
  raise notice 'QB-9 PASSED: consent state changes reach both lines by ID';
end $$;

do $$
declare
  v_company constant uuid := '3b000000-0000-4000-8000-0000000000c1';
  v_conv constant uuid := '3b000000-0000-4000-8000-0000000000e1';
  v_note uuid;
  v_file uuid;
  v_task_file uuid;
begin
  insert into public.messages (company_id, conversation_id, direction, body, sent_by_user_id)
  values (v_company, v_conv, 'note', 'Photos of the roof', '3b000000-0000-4000-8000-00000000000a')
  returning id into v_note;
  delete from realtime.messages;
  insert into public.attachments (company_id, owner_type, owner_id, conversation_id, storage_path)
  values (v_company, 'note', v_note, v_conv, 'qb/note-file')
  returning id into v_file;
  insert into public.attachments (company_id, owner_type, owner_id, conversation_id, storage_path)
  values (v_company, 'task', '3b000000-0000-4000-8000-0000000000b1', v_conv, 'qb/task-file')
  returning id into v_task_file;
  if pg_temp.sends('conversation.updated') is distinct from 0 then
    raise exception 'QB-10 FAILED: a file was announced before it was stored';
  end if;

  update public.attachments set content_sha256 = 'aa' where id in (v_file, v_task_file);
  if pg_temp.sends('conversation.updated') is distinct from 1 then
    raise exception 'QB-10 FAILED: storing a note file sent % conversation.updated (want 1)',
      pg_temp.sends('conversation.updated');
  end if;

  delete from realtime.messages;
  update public.attachments set preview_bytes = 10 where id = v_file;
  if pg_temp.sends('conversation.updated') is distinct from 0 then
    raise exception 'QB-10 FAILED: a write that changes nothing on screen was announced';
  end if;

  update public.attachments set deleted_at = now() where id = v_file;
  if pg_temp.sends('conversation.updated') is distinct from 1 then
    raise exception 'QB-10 FAILED: removing a note file sent % conversation.updated (want 1)',
      pg_temp.sends('conversation.updated');
  end if;
  raise notice 'QB-10 PASSED: a note file reaches everyone with the thread open';
end $$;

do $$
declare
  v_co constant uuid := '3b000000-0000-4000-8000-0000000000c1';
  v_contact constant uuid := '3b000000-0000-4000-8000-0000000000a1';
  v_tag uuid;
  v_sent jsonb;
begin
  -- The fixtures were made in this transaction, so what they said is cleared first.
  set constraints all immediate;
  set constraints all deferred;
  perform set_config('loonext.contact_told', '', true);
  delete from realtime.messages;

  update public.contacts set last_activity_at = now(), geocoded_at = now() where id = v_contact;
  set constraints all immediate;
  if pg_temp.sends('contact.changed') is distinct from 0 then
    raise exception 'QB-11 FAILED: a bookkeeping write sent % contact.changed', pg_temp.sends('contact.changed');
  end if;

  set constraints all deferred;
  insert into public.tags (company_id, name) values (v_co, 'VIP') returning id into v_tag;
  update public.contacts set name = 'Dana', notes = 'Dog in the yard' where id = v_contact;
  insert into public.contact_tags (company_id, contact_id, tag_id) values (v_co, v_contact, v_tag);
  set constraints all immediate;
  select jsonb_agg(payload - 'seq' - 'id') into v_sent from realtime.messages
   where event = 'contact.changed' and topic = 'company:' || v_co::text;
  if v_sent is distinct from jsonb_build_array(jsonb_build_object('contact_id', v_contact)) then
    raise exception 'QB-11 FAILED: one changed customer sent %', v_sent;
  end if;

  set constraints all deferred;
  perform set_config('loonext.contact_told', '', true);
  delete from realtime.messages;
  insert into public.contacts (company_id, phone_e164)
  select v_co, '+1415555' || n from generate_series(7000, 7049) n;
  set constraints all immediate;
  select jsonb_agg(payload -> 'contact_id' = 'null'::jsonb order by payload -> 'seq') into v_sent
    from realtime.messages where event = 'contact.changed';
  if v_sent is distinct from '[false, true]'::jsonb then
    raise exception 'QB-11 FAILED: fifty new customers sent %', v_sent;
  end if;
  raise notice 'QB-11 PASSED: a changed customer is announced once, and many as two events';
end $$;

do $$
declare
  v_co constant uuid := '3b000000-0000-4000-8000-0000000000c1';
  v_task constant uuid := '3b000000-0000-4000-8000-0000000000b1';
  v_tag uuid;
  v_sent text[];
begin
  delete from realtime.messages;
  insert into public.task_comments (company_id, task_id, author_user_id, body)
  values (v_co, v_task, '3b000000-0000-4000-8000-00000000000a', 'Bring the ladder');
  insert into public.tags (company_id, name) values (v_co, 'Ladder') returning id into v_tag;
  insert into public.task_tags (company_id, task_id, tag_id) values (v_co, v_task, v_tag);
  select array_agg(topic || ' ' || (payload ->> 'conversation_id')) into v_sent
    from realtime.messages where event = 'task.changed';
  if v_sent is distinct from array_fill(
    'company:' || v_co::text || ':number:3b000000-0000-4000-8000-0000000000f1 3b000000-0000-4000-8000-0000000000e1',
    array[2]) then
    raise exception 'QB-12 FAILED: a note and a tag sent %', v_sent;
  end if;
  raise notice 'QB-12 PASSED: a note and a tag on a task are heard by whoever has it open';
end $$;

do $$
declare
  v_co constant uuid := '3b000000-0000-4000-8000-0000000000c1';
  v_conv constant uuid := '3b000000-0000-4000-8000-0000000000e1';
  v_user constant uuid := '3b000000-0000-4000-8000-00000000000a';
  v_back text[];
begin
  delete from realtime.messages;
  insert into public.conversation_snoozes (company_id, conversation_id, user_id, until)
  values (v_co, v_conv, v_user, now() + interval '1 day');
  delete from public.conversation_snoozes where conversation_id = v_conv;
  if (select count(*) from realtime.messages
       where event = 'conversation.updated' and payload - 'id' - 'seq'
         = jsonb_build_object('conversation_id', v_conv, 'relist', true)) is distinct from 2 then
    raise exception 'QB-13 FAILED: a reminder set and taken away sent %',
      (select jsonb_agg(payload) from realtime.messages);
  end if;

  delete from realtime.messages;
  update public.conversations set is_spam = true where id = v_conv;
  update public.conversations set is_spam = false where id = v_conv;
  select array_agg(coalesce(payload ->> 'relist', 'no') order by payload ->> 'relist' nulls first)
    into v_back from realtime.messages where event = 'conversation.updated';
  if v_back is distinct from array['no', 'true'] then
    raise exception 'QB-13 FAILED: into Spam and back said %', v_back;
  end if;
  raise notice 'QB-13 PASSED: a reminder names nobody, and coming back from Spam says so';
end $$;

do $$
declare
  v_co constant uuid := '3b000000-0000-4000-8000-0000000000c1';
  v_conv constant uuid := '3b000000-0000-4000-8000-0000000000e1';
  v_quote uuid;
begin
  delete from realtime.messages;
  insert into public.quotes (company_id, conversation_id, contact_id, amount_cents, currency, description, status, expires_at)
  select v_co, v_conv, c.contact_id, 45000, 'usd', 'New pump', 'draft', now() + interval '30 days'
    from public.conversations c where c.id = v_conv
  returning id into v_quote;
  update public.quotes set amount_cents = 46000 where id = v_quote;
  update public.quotes set updated_at = now() where id = v_quote;
  if pg_temp.sends('quote.updated') is distinct from 2 then
    raise exception 'QB-14 FAILED: a new and a changed quote sent % quote.updated (want 2)', pg_temp.sends('quote.updated');
  end if;
  raise notice 'QB-14 PASSED: a colleague hears of a price somebody is preparing';
end $$;

do $$
declare
  v_co constant uuid := '3b000000-0000-4000-8000-0000000000c1';
  v_conv constant uuid := '3b000000-0000-4000-8000-0000000000e1';
  v_tag uuid;
  v_double uuid;
  v_sent jsonb;
begin
  set constraints all deferred;
  insert into public.tags (company_id, name) values (v_co, 'Won back') returning id into v_tag;
  set constraints all immediate;
  delete from realtime.messages;
  insert into public.conversation_tags (conversation_id, tag_id) values (v_conv, v_tag);
  delete from public.conversation_tags where tag_id = v_tag;
  select jsonb_agg(payload - 'seq' - 'id') into v_sent from realtime.messages
   where event = 'conversation.updated';
  if v_sent is distinct from jsonb_build_array(
       jsonb_build_object('conversation_id', v_conv, 'relist', true),
       jsonb_build_object('conversation_id', v_conv, 'relist', true)) then
    raise exception 'QB-16 FAILED: a tag put on and taken off sent %', v_sent;
  end if;

  insert into public.conversation_tags (conversation_id, tag_id)
  select id, v_tag from public.conversations where company_id = v_co;
  delete from realtime.messages;
  perform set_config('loonext.contact_told', '', true);
  delete from public.tags where id = v_tag;
  select jsonb_agg(jsonb_build_object(event, payload - 'seq' - 'id')) into v_sent from realtime.messages;
  if v_sent is distinct from '[{"contact.changed": {"contact_id": null}}]'::jsonb then
    raise exception 'QB-16 FAILED: a deleted tag sent %', v_sent;
  end if;

  -- Two tags that are on the same conversations and tasks become one, and that is told once as well.
  set constraints all deferred;
  insert into public.tags (company_id, name) values (v_co, 'Regular') returning id into v_tag;
  insert into public.tags (company_id, name) values (v_co, 'Regulars') returning id into v_double;
  insert into public.conversation_tags (conversation_id, tag_id)
  select c.id, t.id from public.conversations c, public.tags t where c.company_id = v_co and t.id in (v_tag, v_double);
  insert into public.task_tags (company_id, task_id, tag_id)
  select v_co, k.id, t.id from public.tasks k, public.tags t where k.company_id = v_co and t.id in (v_tag, v_double);
  if not found then
    raise exception 'QB-16 FAILED: there is no task to try it on';
  end if;
  set constraints all immediate;
  delete from realtime.messages;
  perform set_config('loonext.contact_told', '', true);
  set constraints all deferred;
  perform public.api_merge_tags(v_co, v_double, v_tag);
  set constraints all immediate;
  select jsonb_agg(jsonb_build_object(event, payload - 'seq' - 'id')) into v_sent from realtime.messages;
  if v_sent is distinct from '[{"contact.changed": {"contact_id": null}}]'::jsonb then
    raise exception 'QB-16 FAILED: two tags made one sent %', v_sent;
  end if;
  raise notice 'QB-16 PASSED: a tag shows at once, and a deleted one is told once';
end $$;

do $$
declare
  v_co constant uuid := '3b000000-0000-4000-8000-0000000000c1';
  v_contact uuid;
  v_sent jsonb;
begin
  set constraints all immediate;
  insert into public.contacts (company_id, phone_e164) values (v_co, '+14155557100') returning id into v_contact;
  delete from realtime.messages;
  perform set_config('loonext.contact_told', '', true);
  insert into public.opt_outs (company_id, phone_e164, source) values (v_co, '+14155557100', 'manual');
  perform set_config('loonext.contact_told', '', true);
  update public.opt_outs set updated_at = now() where phone_e164 = '+14155557100';
  update public.opt_outs set revoked_at = now() where phone_e164 = '+14155557100';
  select jsonb_agg(payload - 'seq' - 'id') into v_sent from realtime.messages where event = 'contact.changed';
  if v_sent is distinct from jsonb_build_array(
       jsonb_build_object('contact_id', v_contact), jsonb_build_object('contact_id', v_contact)) then
    raise exception 'QB-17 FAILED: an opt-out and its end sent %', v_sent;
  end if;
  raise notice 'QB-17 PASSED: an opt-out tells the pages of a customer without a conversation';
end $$;

do $$
declare
  v_co constant uuid := '3b000000-0000-4000-8000-0000000000c2';
  v_contact constant uuid := '3b000000-0000-4000-8000-0000000000a9';
  v_tag uuid;
begin
  set constraints all immediate;
  insert into public.companies
    (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, subscription_status)
  values (v_co, 'Leaving Co', '3b000000-0000-4000-8000-00000000000a', 'US', '415', now(), 'active');
  insert into public.contacts (id, company_id, phone_e164) values (v_contact, v_co, '+14155550639');
  insert into public.tags (company_id, name, color) values (v_co, 'Leaving', 'gray')
  returning id into v_tag;
  insert into public.contact_tags (company_id, contact_id, tag_id) values (v_co, v_contact, v_tag);

  -- From here as in a real delete: what the rows tell waits until the end.
  set constraints all deferred;
  perform set_config('loonext.contact_told', '', true);
  delete from realtime.messages;
  delete from public.contact_tags where company_id = v_co;
  delete from public.contact_phones where company_id = v_co;
  delete from public.tags where company_id = v_co;
  delete from public.contacts where company_id = v_co;
  delete from public.record_activity where company_id = v_co;
  delete from public.companies where id = v_co;
  set constraints all immediate;

  if exists (select 1 from public.companies where id = v_co)
     or exists (select 1 from public.realtime_topic_seq where company_id = v_co) then
    raise exception 'QB-15 FAILED: something of the deleted workspace is left';
  end if;
  if exists (select 1 from realtime.messages where topic like 'company:' || v_co || '%') then
    raise exception 'QB-15 FAILED: a deleted workspace was told something';
  end if;
  raise notice 'QB-15 PASSED: a workspace goes with its customers, and nobody is told';
end $$;

rollback;
