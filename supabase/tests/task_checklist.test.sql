-- A task's checklist: lines change one at a time, can be sent twice, and
-- belong to the repeat while ticks belong to the visit.
\set ON_ERROR_STOP on
begin;

create function pg_temp.want(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception '% FAILED: got "%", wanted "%"', p_what, p_got, p_want; end if;
end $$;

-- "x Mop, Bins"
create function pg_temp.said(p_list jsonb) returns text language sql as $$
  select coalesce(string_agg(case when (item ->> 'done')::boolean then 'x ' else '' end || (item ->> 'text'), ', ' order by ord), '')
  from jsonb_array_elements(p_list) with ordinality y(item, ord)
$$;

create function pg_temp.lists(p_series uuid) returns text language sql as $$
  select string_agg(occurrence_no || ': ' || pg_temp.said(checklist), '; ' order by occurrence_no)
  from public.tasks where series_id = p_series and deleted_at is null and occurrence_no <= 3
$$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  tue date := date_trunc('week', now())::date + 15;
  mop constant text := gen_random_uuid();
  bins constant text := gen_random_uuid();
  keys constant text := gen_random_uuid();
  two jsonb := jsonb_build_object('add', jsonb_build_array(
    jsonb_build_object('id', mop, 'text', 'Mop'), jsonb_build_object('id', bins, 'text', 'Bins')));
  series uuid;
  result jsonb;
begin
  insert into auth.users(id, email) values (owner_id, 'checklist@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone) values
    (company, 'Checklist', owner_id, 'CA', '416', now(), 'America/Toronto'),
    (other, 'Somebody else', owner_id, 'CA', '416', now(), 'America/Toronto');
  insert into public.company_members(company_id, user_id, role) values (company, owner_id, 'owner');
  insert into public.tasks(id, company_id, created_by_user_id, title, due_on) values (task, company, owner_id, 'Clean', tue);

  -- CL-1  Lines are added in order, and sending them twice changes nothing.
  result := public.api_task_checklist(company, task, owner_id, two);
  perform pg_temp.want('CL-1 add', pg_temp.said(result -> 'checklist'), 'Mop, Bins');
  result := public.api_task_checklist(company, task, owner_id, two);
  perform pg_temp.want('CL-1 again', pg_temp.said(result -> 'checklist'), 'Mop, Bins');

  -- CL-2  Repeating the task takes the list along, nothing ticked.
  perform public.api_task_checklist(company, task, owner_id, jsonb_build_object('id', mop, 'done', true));
  perform public.api_set_task_repeat(company, task, owner_id, '{"kind": "schedule", "unit": "week", "every": 1}');
  select series_id into series from public.tasks where id = task;
  perform public.task_series_materialize(series, now() + interval '40 days');
  perform pg_temp.want('CL-2', pg_temp.lists(series), '1: x Mop, Bins; 2: Mop, Bins; 3: Mop, Bins');

  -- CL-3  A line added, reworded or removed is on the later ones too. A tick is not, and earlier ones stay.
  select id into task from public.tasks where series_id = series and occurrence_no = 2;
  perform public.api_task_checklist(company, task, owner_id, jsonb_build_object('id', bins, 'done', true));
  perform public.api_task_checklist(company, task, owner_id, jsonb_build_object('id', mop, 'text', 'Mop the hall'));
  perform public.api_task_checklist(company, task, owner_id,
    jsonb_build_object('add', jsonb_build_array(jsonb_build_object('id', keys, 'text', 'Return the keys'))));
  perform pg_temp.want('CL-3 change', pg_temp.lists(series),
    '1: x Mop, Bins; 2: Mop the hall, x Bins, Return the keys; 3: Mop the hall, Bins, Return the keys');
  perform public.api_task_checklist(company, task, owner_id, jsonb_build_object('remove', bins));
  perform pg_temp.want('CL-3 remove', pg_temp.lists(series),
    '1: x Mop, Bins; 2: Mop the hall, Return the keys; 3: Mop the hall, Return the keys');
  perform pg_temp.want('CL-3 series', (select pg_temp.said(checklist) from public.task_series where id = series),
    'Mop the hall, Return the keys');

  -- CL-4  Undo puts a line back where it was, ticked as it was.
  perform public.api_task_checklist(company, task, owner_id, jsonb_build_object('at', 1,
    'add', jsonb_build_array(jsonb_build_object('id', bins, 'text', 'Bins', 'done', true))));
  perform pg_temp.want('CL-4', pg_temp.lists(series),
    '1: x Mop, Bins; 2: Mop the hall, x Bins, Return the keys; 3: Mop the hall, Bins, Return the keys');

  -- CL-5  A line somebody else removed says so, a full list refuses more, and other workspaces see nothing.
  perform pg_temp.want('CL-5 gone', public.api_task_checklist(company, task, owner_id,
    jsonb_build_object('id', gen_random_uuid(), 'done', true)) ->> 'outcome', 'line_gone');
  perform pg_temp.want('CL-5 full', public.api_task_checklist(company, task, owner_id, jsonb_build_object('add',
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'text', n)) from generate_series(1, 48) n))) ->> 'outcome', 'full');
  perform pg_temp.want('CL-5 other', public.api_task_checklist(other, task, owner_id, two) ->> 'outcome', 'not_found');

  -- CL-6  Erasing a task for good takes its list.
  update public.tasks set deleted_at = now() - interval '60 days' where id = task;
  perform public.purge_expired_task('task', task);
  perform pg_temp.want('CL-6', (select checklist::text || (purged_at is not null) from public.tasks where id = task), '[]true');
end $$;

rollback;
