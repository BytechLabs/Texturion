-- Lou sees what the person asking may see, and the database is what says so (D264).
--
-- The role from the migration before this one is fenced to one workspace. Inside a
-- workspace a member can be kept off a phone number (#106): its conversations, and
-- everything that hangs off them, are hidden from that member everywhere in the app.
-- Lou answers one member, so the same numbers have to be hidden from Lou while it
-- works for them. Leaving that to each tool would mean one forgotten filter shows a
-- crew member a line the owner closed to them.
--
-- So the pass the server signs also carries the numbers hidden from the person
-- asking, worked out by the same function the app uses, and a second rule on every
-- table Lou reads applies it. The second rule is RESTRICTIVE: it can only narrow what
-- the workspace rule lets through, never add to it.
--
--   * A pass that does not say which numbers are hidden reads nothing. An empty list
--     is an answer; a missing one is not.
--   * A hidden number is not listed, and neither are its calls, its conversations, or
--     their texts, tasks, quotes, payment requests and files.
--   * What is in the Trash is not read, and neither is anything that hangs off it: the
--     texts of a deleted conversation, the comments on a deleted task, the phones and
--     addresses of a deleted contact, a file whose text or task is gone.
--   * A call whose voicemail was deleted is not read. A rule can hide a row and not a
--     column, and the transcript is the part that was thrown away.
--   * A customer that was merged into another is not read as a second customer.
--
-- A row that hangs off another is seen only when the row it hangs off is seen, and
-- that question runs under these same rules. It is asked for everybody, whether or
-- not a number is closed to them, so the answer never depends on who asks.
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
  piece text;
  pieces text[];
  parts text[];
  rule text;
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
    -- What each table's rows hang off. 'line' is the phone number a row names,
    -- 'under x.y' the row of table x that column y points to, 'gone y' a column
    -- that is set once the row was thrown away, 'owner' the text, task or comment
    -- a file was put on, and 'open' a table where nothing hangs off anything.
    pieces := case t
      when 'phone_numbers' then array['line id']
      when 'conversations' then array['line phone_number_id']
      when 'calls' then array[
        'line phone_number_id', 'under conversations.conversation_id', 'gone voicemail_deleted_at']
      when 'messages' then array['under conversations.conversation_id']
      when 'conversation_events' then array['under conversations.conversation_id']
      when 'conversation_summaries' then array['under conversations.conversation_id']
      when 'payment_requests' then array['under conversations.conversation_id']
      when 'quotes' then array['under conversations.conversation_id']
      when 'job_ratings' then array['under conversations.conversation_id', 'under tasks.task_id']
      when 'scheduled_messages' then array[
        'under conversations.conversation_id', 'under tasks.task_id']
      when 'tasks' then array['under conversations.conversation_id']
      when 'task_series' then array[
        'under conversations.conversation_id', 'under contacts.contact_id']
      when 'attachments' then array['under conversations.conversation_id', 'owner']
      when 'message_attachments' then array['under messages.message_id']
      when 'task_assignees' then array['under tasks.task_id']
      when 'task_comments' then array['under tasks.task_id']
      when 'task_events' then array['under tasks.task_id']
      when 'task_schedule_blocks' then array['under tasks.task_id']
      when 'task_tags' then array['under tasks.task_id']
      when 'contact_addresses' then array['under contacts.contact_id']
      when 'contact_phones' then array['under contacts.contact_id']
      when 'contact_tags' then array['under contacts.contact_id']
      -- A customer that was merged into another lives on as that other one.
      when 'contacts' then array['gone merged_into']
      when 'company_members' then array['open']
      when 'lead_sources' then array['open']
      when 'member_time_off' then array['open']
      when 'opt_outs' then array['open']
      when 'tags' then array['open']
      when 'templates' then array['open']
    end;
    -- A table Lou reads that this file does not know is a table nobody decided about.
    if pieces is null then
      raise exception 'lou_reader: no rule says who may see public.%', t;
    end if;

    -- A row that was thrown away is never read, whatever table it is in.
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t and column_name = 'deleted_at'
    ) then
      pieces := array_append(pieces, 'gone deleted_at');
    end if;

    rule := format('%s is not null', hidden);
    foreach piece in array pieces loop
      parts := regexp_split_to_array(piece, '[ .]');
      rule := rule || ' and ' || case parts[1]
        when 'open' then 'true'
        when 'line' then
          format('(%1$I is null or %1$I <> all (%2$s))', parts[2], hidden)
        when 'under' then
          format(
            '(%1$I.%3$I is null or exists (select 1 from public.%2$I seen where seen.id = %1$I.%3$I))',
            t, parts[2], parts[3]
          )
        when 'gone' then
          format('%I is null', parts[2])
        when 'owner' then
          format(
            '(case %1$I.owner_type '
            'when ''note'' then exists (select 1 from public.messages seen where seen.id = %1$I.owner_id) '
            'when ''task'' then exists (select 1 from public.tasks seen where seen.id = %1$I.owner_id) '
            'when ''task_comment'' then exists (select 1 from public.task_comments seen where seen.id = %1$I.owner_id) '
            'else false end)',
            t
          )
      end;
    end loop;
    if rule is null then
      raise exception 'lou_reader: the rule for public.% could not be written', t;
    end if;

    execute format(
      'create policy lou_reads_as_one_person on public.%I as restrictive for select to lou_reader '
      'using (%s)',
      t, rule
    );
  end loop;
end $$;

reset lock_timeout;
