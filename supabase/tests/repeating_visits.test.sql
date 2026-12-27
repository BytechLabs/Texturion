-- A repeating task books itself: every occurrence comes with the visit of the
-- one before it, and somebody who can't go is left out rather than the visit.
\set ON_ERROR_STOP on
begin;

create function pg_temp.booking(p_id uuid, p_task_id uuid, p_assignee_id uuid, p_starts_at timestamptz, p_remove boolean default false)
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'id', p_id, 'task_id', p_task_id, 'updated_at', null,
    'assignee_id', p_assignee_id, 'starts_at', p_starts_at, 'ends_at', p_starts_at + interval '2 hours',
    'remove', p_remove, 'locked', false, 'visit', false, 'confirm_address', false, 'reschedule', true))
$$;

-- "2: Sam 2026-12-29 09:00, 3: -" for every open occurrence.
create function pg_temp.booked(p_series uuid) returns text language sql as $$
  select string_agg(t.occurrence_no || ': ' || coalesce((
    select string_agg(coalesce(split_part(u.email, '-', 1), 'nobody') || ' ' ||
        to_char(b.starts_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), ' + ' order by b.starts_at, u.email)
      from public.task_schedule_blocks b left join auth.users u on u.id = b.assignee_id where b.task_id = t.id
  ), '-'), ', ' order by t.occurrence_no)
  from public.tasks t where t.series_id = p_series and t.deleted_at is null and public.task_done_at(t) is null
$$;

create function pg_temp.want(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception '% FAILED: got "%", wanted "%"', p_what, p_got, p_want; end if;
end $$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  mia uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  busy uuid := gen_random_uuid();
  yearly uuid := gen_random_uuid();
  weekly_clean uuid := gen_random_uuid();
  service uuid := gen_random_uuid();
  ended uuid := gen_random_uuid();
  skipped uuid := gen_random_uuid();
  kept jsonb;
  block uuid := gen_random_uuid();
  -- A Tuesday two weeks out, so every occurrence is ahead of now.
  tue date := date_trunc('week', now() at time zone 'America/Toronto')::date + 15;
  at_nine timestamptz := (tue + time '09:00') at time zone 'America/Toronto';
  yearly_again constant jsonb := '{"kind": "after_done", "unit": "month", "every": 12, "books_itself": false}';
  weekly constant jsonb := '{"kind": "schedule", "unit": "week", "every": 1}';
  series uuid;
  result jsonb;
  third uuid;
begin
  insert into auth.users(id, email) values (owner_id, 'Olive-repeat@example.test'),
    (sam, 'Sam-repeat@example.test'), (mia, 'Mia-repeat@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone)
  values (company, 'Repeating visits', owner_id, 'CA', '416', now(), 'America/Toronto');
  insert into public.company_members(company_id, user_id, role) values
    (company, owner_id, 'owner'), (company, sam, 'member'), (company, mia, 'member');
  insert into public.tasks(id, company_id, created_by_user_id, title, due_on) values
    (task, company, owner_id, 'Clean the office', tue), (busy, company, owner_id, 'Paint the hall', null);
  result := public.api_set_task_repeat(company, task, owner_id, weekly);
  select series_id into series from public.tasks where id = task;
  perform public.task_series_materialize(series, at_nine + interval '1 day');
  perform pg_temp.want('Repeating without a visit books nothing', pg_temp.booked(series), '1: -, 2: -, 3: -');

  -- RV-1  Booking one books the ones after it, and somebody already busy is left out.
  result := public.api_planner_save_repeating(company, owner_id,
    pg_temp.booking(gen_random_uuid(), busy, sam, at_nine + interval '14 days'), '[]');
  perform pg_temp.want('A plain task says nothing about repeating', result ->> 'repeated', 'false');
  result := public.api_planner_save_repeating(company, owner_id, pg_temp.booking(block, task, sam, at_nine), '[]');
  perform pg_temp.want('RV-1', pg_temp.booked(series), format('1: Sam %s 09:00, 2: Sam %s 09:00, 3: nobody %s 09:00', tue, tue + 7, tue + 14));
  perform pg_temp.want('RV-1 answer', concat_ws(' ', result ->> 'repeated', jsonb_array_length(result #> '{later,added}'),
    jsonb_array_length(result #> '{later,removed}'), jsonb_array_length(result #> '{later,tasks}')), 'true 2 0 2');
  if not exists (select 1 from public.task_assignees a join public.tasks t on t.id = a.task_id
    where t.series_id = series and t.occurrence_no = 2 and a.user_id = sam)
  then raise exception 'RV-1 FAILED: Sam is booked on the next one but not on the task'; end if;
  if exists (select 1 from public.tasks t where t.series_id = series and t.visit_at is null)
  then raise exception 'RV-1 FAILED: an occurrence does not know its visit'; end if;

  -- RV-2  Moving one moves only that one.
  result := public.api_planner_save_repeating(company, owner_id, pg_temp.booking(block, task, sam, at_nine + interval '1 day'), '[]');
  perform pg_temp.want('RV-2', pg_temp.booked(series), format('1: Sam %s 09:00, 2: Sam %s 09:00, 3: nobody %s 09:00', tue + 1, tue + 7, tue + 14));
  perform pg_temp.want('RV-2 answer', result ->> 'repeated', 'false');

  -- RV-3  Asked to, it changes the later ones too: the day, the time and who goes.
  result := public.api_planner_save_repeating(company, owner_id, pg_temp.booking(block, task, mia, at_nine + interval '25 hours'), '[]', p_later => true);
  perform pg_temp.want('RV-3', pg_temp.booked(series), format('1: Mia %s 10:00, 2: Mia %s 10:00, 3: Mia %s 10:00', tue + 1, tue + 8, tue + 15));
  perform pg_temp.want('RV-3 answer', concat_ws(' ', jsonb_array_length(result #> '{later,added}'),
    jsonb_array_length(result #> '{later,removed}')), '2 2');
  if exists (select 1 from public.task_assignees a join public.tasks t on t.id = a.task_id
    where t.series_id = series and t.occurrence_no > 1 and a.user_id = sam)
  then raise exception 'RV-3 FAILED: Sam is still on tasks that went to Mia'; end if;

  -- RV-4  The next one made is booked the same way, unless they are off that day.
  insert into public.member_time_off(company_id, user_id, starts_on, ends_on) values (company, mia, tue + 22, tue + 22);
  perform public.task_series_materialize(series, at_nine + interval '8 days');
  perform pg_temp.want('RV-4', split_part(pg_temp.booked(series), ', ', 4), format('4: nobody %s 10:00', tue + 22));

  -- RV-5  A closed day counts too, a crew keeps whoever can go, and a holiday stops everybody.
  update public.companies set business_hours = '{"mon": {"open": "08:00", "close": "17:00"}, "tue": {"open": "08:00", "close": "17:00"}, "wed": {"open": "08:00", "close": "17:00"}, "thu": {"open": "08:00", "close": "17:00"}, "fri": {"open": "08:00", "close": "17:00"}, "sat": null, "sun": null}',
    business_hours_exceptions = jsonb_build_array(jsonb_build_object('from', tue + 28, 'to', tue + 28, 'hours', null))
   where id = company;
  perform pg_temp.want('A weekend is closed', public.dispatch_day_closed(company, tue + 4), 'closed');
  perform pg_temp.want('A holiday is closed', public.dispatch_day_closed(company, tue + 28), 'holiday');
  perform pg_temp.want('A working day is open', public.dispatch_day_closed(company, tue), null);

  -- A shut week with one day open in it: the day counts, whichever was entered first.
  update public.companies set business_hours_exceptions = business_hours_exceptions || jsonb_build_array(
      jsonb_build_object('from', tue + 34, 'to', tue + 38, 'hours', null),
      jsonb_build_object('from', tue + 36, 'to', tue + 36, 'hours', jsonb_build_object('open', '10:00', 'close', '12:00')))
   where id = company;
  perform pg_temp.want('The shut week', public.dispatch_day_closed(company, tue + 35), 'holiday');
  perform pg_temp.want('The open day in it', public.dispatch_day_closed(company, tue + 36), null);
  perform pg_temp.want('The Planner says the same',
    (select string_agg(day ->> 'closed', ' ' order by day ->> 'date')
       from jsonb_array_elements(public.api_dispatch_read(company, owner_id, tue + 35, 3, null) -> 'days') day), 'true false true');

  select id into third from public.tasks where series_id = series and occurrence_no = 3;
  delete from public.task_schedule_blocks b using public.tasks t where t.id = b.task_id and t.series_id = series;
  result := public.api_planner_save_repeating(company, owner_id,
    pg_temp.booking(block, task, sam, at_nine) || pg_temp.booking(gen_random_uuid(), task, mia, at_nine), '[]', p_later => true);
  perform pg_temp.want('RV-5 crew', split_part(pg_temp.booked(series), ', ', 3), format('3: Mia %s 09:00', tue + 14));
  perform public.task_series_materialize(series, at_nine + interval '15 days');
  perform pg_temp.want('RV-5 holiday', split_part(pg_temp.booked(series), ', ', 5), format('5: nobody %s 09:00', tue + 28));

  -- RV-6  Taking the visits off for good stops the booking.
  result := public.api_planner_save_repeating(company, owner_id,
    (select jsonb_agg(pg_temp.booking(b.id, b.task_id, null, at_nine, true) -> 0) from public.task_schedule_blocks b where b.task_id = task),
    '[]', p_later => true);
  perform pg_temp.want('RV-6', pg_temp.booked(series), '1: -, 2: -, 3: -, 4: -, 5: -');
  perform public.task_series_materialize(series, at_nine + interval '29 days');
  perform pg_temp.want('RV-6 next', split_part(pg_temp.booked(series), ', ', 6), '6: -');

  -- RV-7  When the next one waits for this one to be done, it is booked on the day it falls due.
  insert into public.tasks(id, company_id, created_by_user_id, title, due_on) values (yearly, company, owner_id, 'Service the boiler', tue);
  update public.companies set business_hours = '{}', business_hours_exceptions = '[]' where id = company;
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at) values
    (gen_random_uuid(), company, yearly, sam, at_nine + interval '3 days', at_nine + interval '3 days 2 hours'),
    (gen_random_uuid(), company, yearly, sam, at_nine + interval '4 days', at_nine + interval '4 days 2 hours');
  result := public.api_set_task_repeat(company, yearly, owner_id, '{"kind": "after_done", "unit": "day", "every": 90}');
  select series_id into series from public.tasks where id = yearly;
  update public.tasks set done_at = now() where id = yearly;
  perform pg_temp.want('RV-7', pg_temp.booked(series), format('2: Sam %s 09:00 + Sam %s 09:00',
    (now() at time zone 'America/Toronto')::date + 90, (now() at time zone 'America/Toronto')::date + 91));

  -- RV-8  Giving this one and the ones after to somebody else gives them the visits still to be made.
  select id into third from public.tasks where series_id = series and occurrence_no = 2;
  perform public.api_edit_task_series(company, third, owner_id, jsonb_build_object('assignee_ids', jsonb_build_array(mia)));
  perform pg_temp.want('RV-8', (select string_agg(distinct w ->> 'assignee_id', ',') from public.task_series s, jsonb_array_elements(s.visits) w where s.id = series), mia::text);

  -- Somebody who leaves hands them over too.
  perform public.hand_over_bookings(company, mia, sam);
  perform pg_temp.want('RV-8 handed over', (select string_agg(distinct w ->> 'assignee_id', ',') || ' ' || (s.assignee_ids = array[sam])
    from public.task_series s, jsonb_array_elements(s.visits) w where s.id = series group by s.assignee_ids), sam || ' true');

  -- RV-10  A booking can make its task repeat. It counts from the visit when the task was due before it, or never.
  insert into public.tasks(id, company_id, created_by_user_id, title, due_on) values (weekly_clean, company, owner_id, 'Clean the clinic', tue - 6);
  result := public.api_planner_save_with_repeat(company, owner_id, pg_temp.booking(block, weekly_clean, sam, at_nine + interval '1 day'),
    '[]', '[]', '[]', false, jsonb_build_object('task_id', weekly_clean, 'unit', 'week', 'every', 2));
  select series_id into series from public.tasks where id = weekly_clean;
  perform pg_temp.want('RV-10', pg_temp.booked(series), format('1: Sam %s 09:00, 2: Sam %s 09:00', tue + 1, tue + 15));
  perform pg_temp.want('RV-10 answer', concat_ws(' ', result ->> 'outcome', result ->> 'repeated', result #>> '{repeat_undo,due_on}'),
    format('ok true %s', tue - 6));
  perform pg_temp.want('RV-10 due', (select due_on::text from public.tasks where id = weekly_clean), (tue + 1)::text);

  -- Undo takes away the visit, the repeat and the day it was given.
  result := public.api_planner_save_with_repeat(company, owner_id,
    pg_temp.booking(block, weekly_clean, sam, at_nine + interval '1 day', true), '[]', '[]', '[]', false, result -> 'repeat_undo');
  perform pg_temp.want('RV-10 undone', result ->> 'outcome', 'ok');
  if pg_temp.booked(series) is not null or exists (select 1 from public.tasks
      where id = weekly_clean and (series_id is not null or due_on is distinct from tue - 6))
    or exists (select 1 from public.task_schedule_blocks where task_id = weekly_clean)
  then raise exception 'RV-10 FAILED: Undo left something behind'; end if;

  -- RV-9  The Planner knows which tasks repeat.
  if (select bool_or((t ->> 'repeats')::boolean) from jsonb_array_elements(
      public.api_dispatch_read(company, owner_id, tue, 7) -> 'tasks') t where (t ->> 'id')::uuid = busy)
    or (select bool_and((t ->> 'repeats')::boolean) from jsonb_array_elements(
      public.api_dispatch_read(company, owner_id, tue, 7, third) -> 'tasks') t where (t ->> 'id')::uuid = third) is distinct from true
  then raise exception 'RV-9 FAILED: the Planner has the wrong tasks repeating'; end if;
  if exists (select 1 from public.tasks x join public.task_series s on s.id = x.series_id, jsonb_array_elements(
      public.api_dispatch_read(company, owner_id, tue, 7, third) -> 'tasks') t
    where x.id = third and (t ->> 'id')::uuid = third
      and (t -> 'series' ->> 'unit', (t -> 'series' ->> 'every')::integer, t -> 'series' ? 'visits')
        is distinct from (s.unit, s.every, false))
  then raise exception 'RV-9 FAILED: the Planner says the wrong thing about how it repeats'; end if;

  -- RV-11  Done again months later: the next one has a day, no time and no visit, because nobody agreed to one.
  insert into public.tasks(id, company_id, created_by_user_id, title, due_at, done_at)
    values (service, company, owner_id, 'Service the furnace', at_nine, now());
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at)
    values (gen_random_uuid(), company, service, sam, at_nine, at_nine + interval '2 hours');
  result := public.api_set_task_repeat(company, service, owner_id, '{"kind": "after_done", "unit": "month", "every": 6, "books_itself": false}');
  select series_id into series from public.tasks where id = service;
  perform pg_temp.want('RV-11', pg_temp.booked(series), '2: -');
  select id into third from public.tasks where series_id = series and occurrence_no = 2;
  perform pg_temp.want('RV-11 day', (select concat_ws(' ', due_on, due_at) from public.tasks where id = third),
    ((now() at time zone 'America/Toronto')::date + interval '6 months')::date::text);

  -- It waits for a place in the week its day is in, and no sooner.
  if exists (select 1 from jsonb_array_elements(public.api_dispatch_read(company, owner_id, tue, 14) -> 'tasks') t where (t ->> 'id')::uuid = third)
  then raise exception 'RV-11 FAILED: work for six months from now waits in the Planner today'; end if;
  if not exists (select 1 from public.tasks x, jsonb_array_elements(public.api_dispatch_read(company, owner_id, x.due_on - 3, 7) -> 'tasks') t
    where x.id = third and (t ->> 'id')::uuid = third)
  then raise exception 'RV-11 FAILED: it does not wait in the week its day is in'; end if;

  -- Booking it by hand says nothing about the one after it.
  result := public.api_planner_save_repeating(company, owner_id, pg_temp.booking(gen_random_uuid(), third, sam, at_nine + interval '8 days'), '[]');
  perform pg_temp.want('RV-11 by hand', result ->> 'repeated', 'false');
  update public.tasks set done_at = now() where id = third;
  perform pg_temp.want('RV-11 after that', pg_temp.booked(series), '3: -');

  -- Undo: the one that was made goes, and this one is finished work again.
  perform public.api_set_task_repeat(company, service, owner_id, null);
  if pg_temp.booked(series) is not null or exists (select 1 from public.tasks where id = service and (series_id is not null or done_at is null))
  then raise exception 'RV-11 FAILED: Undo left something behind'; end if;

  -- RV-13  Undo puts back what the repeat said, though the one on screen had been changed by itself.
  update public.tasks set deleted_at = null, due_on = tue where id = weekly_clean;
  result := public.api_planner_save_with_repeat(company, owner_id, pg_temp.booking(block, weekly_clean, sam, at_nine),
    '[]', '[]', '[]', false, jsonb_build_object('task_id', weekly_clean, 'unit', 'week', 'every', 1));
  select series_id into series from public.tasks where id = weekly_clean;
  update public.task_series set assignee_ids = array[owner_id, sam], assigned_user_id = owner_id where id = series;
  -- This one only goes to Mia, a day later.
  perform public.api_planner_save_repeating(company, owner_id, pg_temp.booking(block, weekly_clean, mia, at_nine + interval '1 day'), '[]');
  select to_jsonb(s) into kept from public.task_series s where s.id = series;
  result := public.api_planner_save_repeating(company, owner_id, pg_temp.booking(block, weekly_clean, null, at_nine + interval '2 days'), '[]', p_later => true);
  perform pg_temp.want('RV-13 later', pg_temp.booked(series), format('1: nobody %s 09:00, 2: nobody %s 09:00', tue + 2, tue + 9));
  result := public.api_planner_save_repeating(company, owner_id, pg_temp.booking(block, weekly_clean, mia, at_nine + interval '1 day'), '[]',
    p_later => true, p_series => result -> 'series');
  if (select to_jsonb(s) - 'updated_at' from public.task_series s where s.id = series) is distinct from kept - 'updated_at'
  then raise exception 'RV-13 FAILED: Undo changed what the repeat says'; end if;
  -- Somebody who has left since doesn't come back with it.
  perform public.api_planner_save_repeating(company, owner_id, pg_temp.booking(block, weekly_clean, mia, at_nine + interval '1 day'), '[]',
    p_series => jsonb_build_array(jsonb_build_object('id', series, 'visits', null, 'assignee_ids', jsonb_build_array(gen_random_uuid(), sam))));
  if not exists (select 1 from public.task_series s where s.id = series and s.visits is null and s.assignee_ids = array[sam] and s.assigned_user_id = sam)
  then raise exception 'RV-13 FAILED: a stranger is on the repeat'; end if;

  -- RV-14  A repeat that ran out can start again where the task is booked.
  insert into public.tasks(id, company_id, created_by_user_id, title, due_on) values (ended, company, owner_id, 'Mow the lawn', tue);
  perform public.api_set_task_repeat(company, ended, owner_id, '{"kind": "schedule", "unit": "week", "every": 1, "ends": {"kind": "after", "after": 1}}');
  result := public.api_planner_save_with_repeat(company, owner_id, pg_temp.booking(gen_random_uuid(), ended, sam, at_nine + interval '5 hours'),
    '[]', '[]', '[]', false, jsonb_build_object('task_id', ended, 'unit', 'month', 'every', 1));
  perform pg_temp.want('RV-14', result ->> 'repeated', 'true');
  perform pg_temp.want('RV-14 made', (select count(*)::text from public.tasks t join public.tasks this on this.series_id = t.series_id where this.id = ended), '2');

  -- RV-15  Work due months from now that is deleted is skipped, and the next one counts from its day.
  insert into public.tasks(id, company_id, created_by_user_id, title, due_on) values (skipped, company, owner_id, 'Service the pump', tue + 100);
  perform public.api_set_task_repeat(company, skipped, owner_id, '{"kind": "after_done", "unit": "day", "every": 30}');
  select series_id into series from public.tasks where id = skipped;
  perform public.delete_task(company, skipped, owner_id);
  perform pg_temp.want('RV-15', (select due_on::text from public.tasks where series_id = series and occurrence_no = 2), (tue + 130)::text);

  -- RV-16  Each one is still agreed on first when somebody else is put on all of them.
  update public.tasks set done_at = now() where id = service;
  perform public.api_set_task_repeat(company, service, owner_id, yearly_again);
  select series_id into series from public.tasks where id = service;
  select id into third from public.tasks where series_id = series and occurrence_no = 2;
  perform public.api_edit_task_series(company, third, owner_id, jsonb_build_object('assignee_ids', jsonb_build_array(mia)));
  perform pg_temp.want('RV-16', (select s.visits::text || ' ' || (s.assignee_ids = array[mia]) from public.task_series s where s.id = series), '[] true');
  perform public.api_set_task_repeat(company, service, owner_id, null);

  -- RV-12  Work finished long ago comes back a year from today, also after an earlier repeat was stopped.
  update public.tasks set done_at = now() - interval '3 years' where id = service;
  result := public.api_set_task_repeat(company, service, owner_id, yearly_again);
  select series_id into series from public.tasks where id = service;
  select id into third from public.tasks where series_id = series and occurrence_no = 2;
  perform pg_temp.want('RV-12', (select due_on::text from public.tasks where id = third),
    ((now() at time zone 'America/Toronto')::date + interval '1 year')::date::text);
  perform public.api_set_task_repeat(company, third, owner_id, null);
  update public.tasks set deleted_at = now() where id = third;
  result := public.api_set_task_repeat(company, service, owner_id, yearly_again);
  perform pg_temp.want('RV-12 again', (select string_agg(t.occurrence_no || ' ' || t.due_on, ', ') from public.tasks t
      join public.tasks this on this.series_id = t.series_id where this.id = service and t.id <> service and t.deleted_at is null),
    '2 ' || ((now() at time zone 'America/Toronto')::date + interval '1 year')::date);
end $$;

rollback;
