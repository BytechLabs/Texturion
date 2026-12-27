-- Lou sees what the person asking may see, and the database is what says so (D264).
--
-- The role from the migration before this one is fenced to one workspace. Inside a
-- workspace a member can be kept off a phone number (#106): its conversations, and
-- everything that hangs off them, are hidden from that member everywhere in the app.
-- Lou answers one member, so the same numbers have to be hidden from Lou while it
-- works for them. Leaving that to each tool would mean one forgotten filter shows a
-- crew member a line the owner closed to them.
--
-- So the pass the server signs now also carries the numbers hidden from the person
-- asking, worked out by the same function the app uses, and a second rule on every
-- table Lou reads applies it. The second rule is RESTRICTIVE: it can only narrow what
-- the workspace rule lets through, never add to it.
--
--   * A pass that does not say which numbers are hidden reads nothing. An empty list
--     is an answer; a missing one is not.
--   * A hidden number is not listed, and neither are its access rules, its calls, its
--     conversations, or their texts, tasks, quotes, payment requests and files.
--   * What is in the Trash is not read.
--
-- A row on a hidden line is found by asking whether its conversation, task or text can
-- be seen, which runs under these same rules. Nobody who is kept off no number pays
-- for that lookup: with nothing hidden the rule stops at the empty list.
set lock_timeout = '5s';

-- The numbers hidden from the person Lou is working for, from the signed pass. NULL
-- when the pass does not say, which every rule below treats as "show nothing".
create function public.lou_hidden_numbers()
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select case
    when jsonb_typeof(c.claims -> 'h') = 'array'
      then array(select jsonb_array_elements_text(c.claims -> 'h')::uuid)
  end
  from (select public.lou_pass() as claims) c
$$;

do $$
declare
  r text;
begin
  revoke all on function public.lou_hidden_numbers() from public;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.lou_hidden_numbers() from %I', r);
    end if;
  end loop;
end $$;
grant execute on function public.lou_hidden_numbers() to lou_reader;

do $$
declare
  t text;
  seen text;
  alive text;
  hidden constant text := '((select public.lou_hidden_numbers())::uuid[])';
begin
  for t in
    select c.relname
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and p.polname = 'lou_reads_one_workspace'
    order by c.relname
  loop
    seen := case
      -- The number itself.
      when t = 'phone_numbers' then
        format('id <> all (%s)', hidden)
      -- Rows that name their number.
      when t in ('conversations', 'calls', 'call_records', 'number_access') then
        format('(phone_number_id is null or phone_number_id <> all (%s))', hidden)
      -- Rows that hang off a conversation.
      when t in (
        'attachments', 'conversation_events', 'conversation_summaries', 'job_ratings',
        'messages', 'payment_requests', 'quotes', 'scheduled_messages', 'task_series', 'tasks'
      ) then
        format(
          '(cardinality(%s) = 0 or conversation_id is null or exists ('
          'select 1 from public.conversations seen where seen.id = %I.conversation_id))',
          hidden, t
        )
      -- Rows that hang off a task.
      when t in (
        'task_assignees', 'task_comments', 'task_events', 'task_schedule_blocks', 'task_tags'
      ) then
        format(
          '(cardinality(%s) = 0 or exists ('
          'select 1 from public.tasks seen where seen.id = %I.task_id))',
          hidden, t
        )
      -- A file on a text.
      when t = 'message_attachments' then
        format(
          '(cardinality(%s) = 0 or exists ('
          'select 1 from public.messages seen where seen.id = %I.message_id))',
          hidden, t
        )
      -- Nothing about these belongs to one number.
      when t in (
        'company_members', 'contact_addresses', 'contact_phones', 'contact_tags', 'contacts',
        'lead_sources', 'member_time_off', 'opt_outs', 'tags', 'templates'
      ) then
        'true'
    end;
    -- A table Lou reads that this file does not know is a table nobody decided about.
    if seen is null then
      raise exception 'lou_reader: no rule says who may see public.%', t;
    end if;

    alive := case
      when exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = t and column_name = 'deleted_at'
      ) then ' and deleted_at is null'
      else ''
    end;

    execute format(
      'create policy lou_reads_as_one_person on public.%I as restrictive for select to lou_reader '
      'using (%s is not null and %s%s)',
      t, hidden, seen, alive
    );
  end loop;
end $$;

reset lock_timeout;
