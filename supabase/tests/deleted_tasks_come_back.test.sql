-- A deleted task waits in the Trash and comes back as it was. One transaction, rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.want(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception '% FAILED: got "%", wanted "%"', p_what, p_got, p_want; end if;
end $$;

-- The Trash as somebody sees it: "Fix the sink (Ann), Clean the gutters (Ann) +2".
create function pg_temp.trash(p_company uuid, p_hidden uuid[] default null) returns text language sql as $$
  select string_agg(concat(item ->> 'title', ' (', item ->> 'contact_name', ')',
      case when (item ->> 'later')::int > 0 then ' +' || (item ->> 'later') end), ', ' order by item ->> 'title')
    from public.api_list_trash(p_company, 50, null, null, p_hidden, false, true) item
   where item ->> 'kind' = 'task'
$$;

create function pg_temp.waiting(p_task uuid) returns text language sql as $$
  select string_agg(body, ' | ') from public.scheduled_messages
   where task_id = p_task and origin = 'correction' and status = 'held'
$$;

create function pg_temp.brought_back(p_record uuid, p_who uuid) returns text language sql as $$
  select count(*)::text from public.record_activity
   where record_id = p_record and kind = 'restored' and actor_type = 'member' and actor_id = p_who
$$;

-- `now()` stands still in one transaction. This is what tells two deletions apart.
create function pg_temp.earlier(p_task uuid, p_ago interval) returns void language plpgsql as $$
declare
  v_was timestamptz;
begin
  select deleted_at into v_was from public.tasks where id = p_task;
  update public.tasks set deleted_at = deleted_at - p_ago,
      trashed_at = trashed_at - p_ago
   where deleted_at = v_was and (id = p_task or series_id = (select series_id from public.tasks where id = p_task));
  update public.attachments set deleted_at = deleted_at - p_ago, trashed_at = trashed_at - p_ago
   where deleted_at = v_was and owner_id in (select id from public.tasks where id = p_task
     union all select id from public.task_comments where task_id = p_task);
  update public.conversation_events set created_at = created_at - p_ago
   where type = 'task_deleted' and created_at = v_was and payload ->> 'task_id' = p_task::text;
  update public.task_events set created_at = created_at - p_ago
   where kind = 'deleted' and created_at = v_was and task_id = p_task;
  update public.task_series set stopped_at = stopped_at - p_ago
   where stopped_at = v_was and id = (select series_id from public.tasks where id = p_task);
  update public.tasks set created_at = created_at - p_ago
   where created_at = v_was and series_id = (select series_id from public.tasks where id = p_task) and id <> p_task;
  update public.task_events set created_at = created_at - p_ago
   where created_at = v_was and task_id in (select id from public.tasks
     where series_id = (select series_id from public.tasks where id = p_task) and id <> p_task);
  update public.public_links set revoked_at = revoked_at - p_ago
   where revoked_at = v_was and subject_id = p_task;
  update public.scheduled_messages set canceled_at = canceled_at - p_ago
   where canceled_at = v_was and task_id = p_task;
end $$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  other_company uuid := gen_random_uuid();
  line uuid := gen_random_uuid();
  ann uuid := gen_random_uuid();
  thread uuid := gen_random_uuid();
  inbound uuid := gen_random_uuid();
  note uuid := gen_random_uuid();
  other_note uuid := gen_random_uuid();
  sink uuid := gen_random_uuid();
  comment uuid := gen_random_uuid();
  photo uuid := gen_random_uuid();
  receipt uuid := gen_random_uuid();
  gone_before uuid := gen_random_uuid();
  link uuid := gen_random_uuid();
  weekly uuid := gen_random_uuid();
  service uuid := gen_random_uuid();
  gutters uuid := gen_random_uuid();
  porch uuid := gen_random_uuid();
  roof uuid := gen_random_uuid();
  roof_note uuid := gen_random_uuid();
  again uuid;
  series uuid;
  tomorrow timestamptz := date_trunc('hour', now()) + interval '30 hours';
  result jsonb;
begin
  insert into auth.users(id, email) values (owner_id, 'olive-trash@example.test'), (sam, 'sam-trash@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone) values
    (company, 'Deleted tasks', owner_id, 'CA', '416', now(), 'America/Toronto'),
    (other_company, 'Somebody else', owner_id, 'CA', '416', now(), 'America/Toronto');
  insert into public.company_members(company_id, user_id, role) values
    (company, owner_id, 'owner'), (company, sam, 'member');
  insert into public.phone_numbers(id, company_id, provisioning_key, country, number_e164, status)
  values (line, company, 'deleted-tasks', 'CA', '+14165557311', 'active');
  insert into public.contacts(id, company_id, phone_e164, name) values (ann, company, '+14165559311', 'Ann');
  insert into public.conversations(id, company_id, contact_id, phone_number_id) values (thread, company, ann, line);
  insert into public.messages(id, company_id, conversation_id, direction, body, sent_by_user_id, status) values
    (inbound, company, thread, 'inbound', 'The sink leaks', null, 'received'),
    (note, company, thread, 'note', 'Bring the long wrench', owner_id, null),
    (other_note, company, thread, 'note', 'Gate code is on the fence', owner_id, null);
  insert into public.tasks(id, company_id, conversation_id, message_id, created_by_user_id, title)
  values (sink, company, thread, inbound, owner_id, 'Fix the sink');
  update public.messages set task_id = sink where id in (note, other_note);
  insert into public.task_assignees(company_id, task_id, user_id) values (company, sink, sam);
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at)
  values (gen_random_uuid(), company, sink, sam, tomorrow, tomorrow + interval '2 hours');
  update public.tasks set visit_at = tomorrow where id = sink;
  insert into public.task_comments(id, company_id, task_id, author_user_id, body) values (comment, company, sink, sam, 'Shut-off is in the garage');
  insert into public.attachments(id, company_id, owner_type, owner_id, conversation_id, storage_path, file_name, content_type, size_bytes, uploaded_by_user_id) values
    (photo, company, 'task', sink, thread, 'sink.jpg', 'sink.jpg', 'image/jpeg', 100, sam),
    (receipt, company, 'task_comment', comment, thread, 'receipt.pdf', 'receipt.pdf', 'application/pdf', 100, sam),
    (gone_before, company, 'task', sink, thread, 'old.jpg', 'old.jpg', 'image/jpeg', 100, sam);
  update public.attachments set deleted_at = now() - interval '1 day', trashed_at = now() - interval '1 day' where id = gone_before;
  insert into public.public_links(id, token_hash, company_id, purpose, subject_type, subject_id, expires_at)
  values (link, 'shown once', company, 'photo_set', 'task_photos', sink, now() + interval '7 days');

  -- DT-1  It is in the Trash with its customer, for whoever may see that number, and its files stay.
  result := public.delete_task(company, sink, owner_id);
  perform pg_temp.earlier(sink, interval '2 days');
  perform pg_temp.want('DT-1 deleted', result ->> 'outcome', 'deleted');
  perform pg_temp.want('DT-1 the Trash', pg_temp.trash(company), 'Fix the sink (Ann)');
  perform pg_temp.want('DT-1 when it was booked', (select (item ->> 'scheduled_at')::timestamptz::text
    from public.api_list_trash(company, 50, null, null, null, false, true) item), tomorrow::text);
  perform pg_temp.want('DT-1 a number they can''t see', pg_temp.trash(company, array[line]), null);
  perform pg_temp.want('DT-1 another business', pg_temp.trash(other_company), null);
  perform pg_temp.want('DT-1 an app from before', (select count(*)::text from public.api_list_trash(company, 50, null, null, null, true)), '0');
  if exists (select 1 from public.attachments where id in (photo, receipt) and trashed_at is null)
  then raise exception 'DT-1 FAILED: the nightly sweep would erase its files'; end if;
  if exists (select 1 from public.messages where task_id = sink) then raise exception 'DT-1 FAILED: its notes are held back'; end if;

  -- DT-2  Nobody else can bring it back, and everything on it returns.
  perform pg_temp.want('DT-2 another business', public.api_restore_trash(other_company, owner_id, 'task', sink) ->> 'outcome', 'not_found');
  perform pg_temp.want('DT-2 a hidden number', public.api_restore_trash(company, sam, 'task', sink, array[line]) ->> 'outcome', 'not_found');
  -- One of its notes became a task of its own meanwhile.
  insert into public.tasks(company_id, conversation_id, message_id, created_by_user_id, title)
  values (company, thread, other_note, owner_id, 'Ask for the gate code');
  result := public.api_restore_trash(company, owner_id, 'task', sink);
  perform pg_temp.want('DT-2', result ->> 'outcome', 'restored');
  perform pg_temp.want('DT-2 the Trash', pg_temp.trash(company), null);
  if not exists (select 1 from public.tasks where id = sink and deleted_at is null and deleted_by_user_id is null and visit_at = tomorrow)
  then raise exception 'DT-2 FAILED: the task or its visit is not back'; end if;
  perform pg_temp.want('DT-2 files', (select string_agg(file_name, ', ' order by file_name) from public.attachments
    where company_id = company and deleted_at is null and trashed_at is null), 'receipt.pdf, sink.jpg');
  perform pg_temp.want('DT-2 notes', (select string_agg(body, ', ') from public.messages where task_id = sink), 'Bring the long wrench');
  if exists (select 1 from public.public_links where id = link and revoked_at is not null)
  then raise exception 'DT-2 FAILED: the customer''s photo page stays shut'; end if;
  if exists (select 1 from public.conversation_events where conversation_id = thread and type = 'task_deleted')
     or exists (select 1 from public.task_events where task_id = sink and kind = 'deleted')
  then raise exception 'DT-2 FAILED: the history says it was deleted'; end if;
  perform pg_temp.want('DT-2 twice', public.api_restore_trash(company, owner_id, 'task', sink) ->> 'outcome', 'not_found');

  -- DT-3  Its text was made into a task again, and somebody left. Both tasks stay, and tick by themselves.
  perform public.delete_task(company, sink, owner_id);
  insert into public.tasks(company_id, conversation_id, message_id, created_by_user_id, title)
  values (company, thread, inbound, owner_id, 'Fix the sink again') returning id into again;
  update public.company_members set deactivated_at = now() where company_id = company and user_id = sam;
  result := public.api_restore_trash(company, owner_id, 'task', sink);
  perform pg_temp.want('DT-3', result ->> 'outcome', 'restored');
  perform public.set_task_done(company, again, true, owner_id);
  if (select public.task_done_at(t) from public.tasks t where id = sink) is not null
  then raise exception 'DT-3 FAILED: ticking one ticked the other'; end if;
  if exists (select 1 from public.task_assignees where task_id = sink)
  then raise exception 'DT-3 FAILED: somebody who left is on it'; end if;
  update public.company_members set deactivated_at = null where company_id = company and user_id = sam;

  -- DT-4  With its conversation in the Trash it comes back with that, and not before.
  perform public.delete_task(company, sink, owner_id);
  perform public.api_trash_conversations(company, owner_id, array[thread]);
  perform pg_temp.want('DT-4 the Trash', pg_temp.trash(company), null);
  perform pg_temp.want('DT-4', public.api_restore_trash(company, owner_id, 'task', sink) ->> 'outcome', 'conversation_trashed');
  perform public.api_restore_trash(company, owner_id, 'conversation', thread);
  perform pg_temp.want('DT-4 after', pg_temp.trash(company), 'Fix the sink (Ann)');

  -- DT-5  Deleted for good: the words and the files go, for whoever may see it.
  perform pg_temp.want('DT-5 a hidden number', public.api_purge_trash_item('task', sink, owner_id, company, array[line]) ->> 'outcome', 'not_found');
  perform pg_temp.want('DT-5 another business', public.api_purge_trash_item('task', sink, owner_id, other_company) ->> 'outcome', 'not_found');
  if exists (select 1 from public.api_trash_object_paths('task', sink, other_company))
  then raise exception 'DT-5 FAILED: another business was told where the files are'; end if;
  perform pg_temp.want('DT-5 files', (select string_agg(path, ', ' order by path) from public.api_trash_object_paths('task', sink, company)),
    'old.jpg, receipt.pdf, sink.jpg');
  perform pg_temp.want('DT-5', public.api_purge_trash_item('task', sink, owner_id, company) ->> 'outcome', 'purged');
  if exists (select 1 from public.attachments where company_id = company)
     or exists (select 1 from public.task_comments where task_id = sink)
     or not exists (select 1 from public.tasks where id = sink and title = 'Removed' and purged_at is not null)
  then raise exception 'DT-5 FAILED: something of it is left'; end if;
  perform pg_temp.want('DT-5 who did it', (select concat_ws(' ', target_type, after ->> 'by') from public.audit_log
    where company_id = company and action = 'record.purged' and actor_user_id = owner_id), 'task delete_forever');
  perform pg_temp.want('DT-5 a task that is not in the Trash',
    public.api_purge_trash_item('task', again, owner_id, company) ->> 'outcome', 'not_found');

  -- DT-6  A repeat deleted from here on is one line, and comes back whole.
  insert into public.tasks(id, company_id, created_by_user_id, title, due_on, contact_id)
  values (weekly, company, owner_id, 'Clean the office', current_date + 1, ann);
  perform public.api_set_task_repeat(company, weekly, owner_id, '{"kind": "schedule", "unit": "week", "every": 1}');
  select series_id into series from public.tasks where id = weekly;
  perform public.task_series_materialize(series, now() + interval '20 days');
  perform pg_temp.want('DT-6 before', (select count(*)::text from public.tasks where series_id = series and deleted_at is null), '4');
  perform public.api_delete_task_series(company, weekly, owner_id);
  perform pg_temp.earlier(weekly, interval '1 day');
  perform pg_temp.want('DT-6 the Trash', pg_temp.trash(company), 'Clean the office (Ann) +3');
  perform public.api_restore_trash(company, owner_id, 'task', weekly);
  perform pg_temp.want('DT-6 after', (select count(*)::text from public.tasks where series_id = series and deleted_at is null), '4');
  if exists (select 1 from public.task_series where id = series and stopped_at is not null)
  then raise exception 'DT-6 FAILED: the repeat has stopped'; end if;
  -- Changing the repeat takes later ones away too. Nobody deleted those.
  perform public.api_set_task_repeat(company, weekly, owner_id, '{"kind": "schedule", "unit": "month", "every": 1}');
  perform pg_temp.want('DT-6 a changed repeat', pg_temp.trash(company), null);

  -- DT-7  Erasing that line erases the later ones and the repeat's own copy of the words.
  select series_id into series from public.tasks where id = weekly;
  perform public.api_delete_task_series(company, weekly, owner_id);
  perform public.api_purge_trash_item('task', weekly, owner_id, company);
  if exists (select 1 from public.tasks where series_id = series and purged_at is null)
     or not exists (select 1 from public.task_series where id = series and title = 'Removed')
  then raise exception 'DT-7 FAILED: the repeat still has its words'; end if;

  -- DT-8  Deleting work that repeats after it is done made the next one. Undo takes that away again.
  insert into public.tasks(id, company_id, created_by_user_id, title, due_on)
  values (service, company, owner_id, 'Service the furnace', current_date + 1);
  perform public.api_set_task_repeat(company, service, owner_id, '{"kind": "after_done", "unit": "month", "every": 1}');
  select series_id into series from public.tasks where id = service;
  perform public.delete_task(company, service, owner_id);
  perform pg_temp.earlier(service, interval '1 hour');
  perform pg_temp.want('DT-8 skipped', (select string_agg(occurrence_no::text, ', ') from public.tasks where series_id = series and deleted_at is null), '2');
  perform public.api_restore_trash(company, owner_id, 'task', service);
  perform pg_temp.want('DT-8', (select string_agg(occurrence_no::text, ', ') from public.tasks where series_id = series and deleted_at is null), '1');
  perform pg_temp.want('DT-8 the Trash', pg_temp.trash(company), null);
  perform public.set_task_done(company, service, true, owner_id);
  perform pg_temp.want('DT-8 done', (select string_agg(occurrence_no::text, ', ' order by occurrence_no) from public.tasks where series_id = series and deleted_at is null), '1, 2');
  -- With something ticked off on the next one, both stay.
  select id into service from public.tasks where series_id = series and occurrence_no = 2;
  perform public.delete_task(company, service, owner_id);
  update public.tasks set checklist = '[{"id": "a", "text": "Filter", "done": true}]' where series_id = series and occurrence_no = 3;
  perform public.api_restore_trash(company, owner_id, 'task', service);
  perform pg_temp.want('DT-8 worked on', (select string_agg(occurrence_no::text, ', ' order by occurrence_no) from public.tasks where series_id = series and deleted_at is null), '1, 2, 3');

  -- DT-9  Several at once are treated the same way.
  result := public.api_bulk_tasks(company, owner_id, 'delete', array[again, service]);
  perform pg_temp.want('DT-9', jsonb_array_length(result -> 'applied')::text, '2');
  perform pg_temp.want('DT-9 the Trash', pg_temp.trash(company), 'Fix the sink again (Ann), Service the furnace ()');

  -- DT-10  A customer who was reminded hears that it's off, and nothing at all when it comes back at once.
  insert into public.tasks(id, company_id, conversation_id, created_by_user_id, title, visit_at)
  values (gutters, company, thread, owner_id, 'Clean the gutters', tomorrow);
  insert into public.scheduled_messages(company_id, conversation_id, task_id, origin, reminder_offset_minutes, body, send_at,
    clock_timezone, clock_source, expires_at, created_by, status, advertised_due_at)
  values (company, thread, gutters, 'reminder', 1440, 'See you tomorrow', now() - interval '1 hour',
    'America/Toronto', 'company', now() + interval '1 day', owner_id, 'sent', tomorrow);
  result := public.delete_task(company, gutters, owner_id);
  perform pg_temp.want('DT-10 told', result #>> '{offers,0,body}',
    'Your appointment on ' || public.appointment_words(tomorrow, null, 'America/Toronto', false) || ' was canceled.');
  result := public.api_restore_trash(company, owner_id, 'task', gutters);
  perform pg_temp.want('DT-10 back', result ->> 'offers', '[]');
  perform pg_temp.want('DT-10 waiting', pg_temp.waiting(gutters), null);
  -- In French, and with only a day booked.
  update public.contacts set locale = 'fr-CA' where company_id = company and id = (select contact_id from public.conversations where id = thread);
  update public.scheduled_messages set advertised_due_at = null, advertised_due_on = date '2031-01-01' where task_id = gutters and status = 'sent';
  result := public.delete_task(company, gutters, owner_id);
  perform pg_temp.want('DT-10 in French', result #>> '{offers,0,body}', 'Votre rendez-vous du mercredi 1er janvier a été annulé.');
  perform public.api_restore_trash(company, owner_id, 'task', gutters);
  update public.contacts set locale = null where company_id = company and id = (select contact_id from public.conversations where id = thread);
  update public.scheduled_messages set status = 'canceled', canceled_at = now() where task_id = gutters and status = 'held';
  update public.scheduled_messages set advertised_due_at = tomorrow, advertised_due_on = null where task_id = gutters and status = 'sent';
  -- Once that text is out, they hear that it is on again.
  perform public.delete_task(company, gutters, owner_id);
  update public.scheduled_messages set status = 'sent', approved_at = now(), updated_at = now() + interval '1 minute'
   where task_id = gutters and origin = 'correction' and status = 'held';
  result := public.api_restore_trash(company, owner_id, 'task', gutters);
  perform pg_temp.want('DT-10 on again', left(result #>> '{offers,0,body}', 23), 'Your appointment is now');

  -- DT-11  "You're booked" waits for a yes. Deleting drops it, and Undo asks again.
  insert into public.tasks(id, company_id, conversation_id, created_by_user_id, title, visit_at)
  values (porch, company, thread, owner_id, 'Paint the porch', tomorrow);
  perform public.queue_visit_text(t, owner_id, now() + interval '10 minutes', 'America/Toronto', 'company')
     from public.tasks t where t.id = porch;
  perform public.delete_task(company, porch, owner_id);
  perform pg_temp.want('DT-11 stopped', pg_temp.waiting(porch), null);
  perform public.api_restore_trash(company, owner_id, 'task', porch);
  perform pg_temp.want('DT-11', left(pg_temp.waiting(porch), 18), 'You''re booked with');

  -- DT-12  A note that was made into a task belongs to it again.
  insert into public.messages(id, company_id, conversation_id, direction, body, sent_by_user_id)
  values (roof_note, company, thread, 'note', 'Look at the roof', owner_id);
  insert into public.tasks(id, company_id, conversation_id, message_id, created_by_user_id, title)
  values (roof, company, thread, roof_note, owner_id, 'Look at the roof');
  update public.messages set task_id = roof where id = roof_note;
  perform public.delete_task(company, roof, owner_id);
  perform pg_temp.want('DT-12 let go', (select task_id::text from public.messages where id = roof_note), null);
  perform public.api_restore_trash(company, owner_id, 'task', roof);
  perform pg_temp.want('DT-12', (select task_id::text from public.messages where id = roof_note), roof::text);

  -- DT-13  The history says who brought a task or a conversation back.
  perform pg_temp.want('DT-13 a task', pg_temp.brought_back(roof, owner_id), '1');
  perform public.api_trash_conversations(company, sam, array[thread]);
  perform public.api_restore_trash(company, sam, 'conversation', thread);
  perform pg_temp.want('DT-13 a conversation', pg_temp.brought_back(thread, sam), '1');
end $$;

rollback;
