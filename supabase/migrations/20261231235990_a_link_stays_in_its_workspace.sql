-- A record points only at records of its own workspace (D320).
--
-- The server asks for both by workspace. The database holds the same rule for
-- itself, for every way in, a script's as well.
--
-- One rule for all tables, and it is a trigger. The foreign keys keep their
-- names, columns and actions, which the server's embeds are written with, and
-- the largest tables get no further index.
--
-- It looks at a link when that link is written. A change to anything else in
-- the row never asks.

-- It waits for the tables behind the work of the day. Better to give up than to
-- hold everybody else up behind it.
set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The rule.
-- ---------------------------------------------------------------------------

-- What the trigger is given: the link's column, the table it points at, and the
-- column that says whose row this is.
--
-- It runs after the write, and by its name after the foreign keys, so it reads
-- what is kept, and the row a key points at is there. Whether a row is there at
-- all is the key's to say, not this rule's.
create function public.same_company()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_another boolean;
begin
  execute format('select exists (select 1 from public.%I p
                                  where p.id = ($1).%I and p.company_id is distinct from ($1).%I)',
                 tg_argv[1], tg_argv[0], tg_argv[2])
     into v_another using new;
  if v_another then
    raise exception 'A record points only at records of its own workspace'
      using errcode = 'foreign_key_violation',
            schema = tg_table_schema, table = tg_table_name, column = tg_argv[0],
            constraint = 'same_company';
  end if;
  return null;
end $$;

-- A row that others point at stays in the workspace it was made in.
create function public.company_never_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'A record stays in the workspace it was made in'
    using errcode = 'foreign_key_violation',
          schema = tg_table_schema, table = tg_table_name, column = 'company_id',
          constraint = 'company_never_changes';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Putting it on a table.
-- ---------------------------------------------------------------------------

-- One link: asked when it is written with the row, and when it is changed.
create function public.keep_link_in_company(p_table regclass, p_column text, p_target text, p_own text default 'company_id')
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format(
    'create or replace trigger %I after insert on %s for each row
       when (new.%I is not null) execute function public.same_company(%L, %L, %L)',
    'same_company_new_' || p_column, p_table, p_column, p_column, p_target, p_own);
  execute format(
    'create or replace trigger %1$I after update on %2$s for each row
       when (new.%3$I is not null and (new.%3$I is distinct from old.%3$I or new.%4$I is distinct from old.%4$I))
       execute function public.same_company(%3$L, %5$L, %4$L)',
    'same_company_changed_' || p_column, p_table, p_column, p_own, p_target);
  execute format(
    'create or replace trigger company_never_changes before update on public.%I for each row
       when (new.company_id is distinct from old.company_id)
       execute function public.company_never_changes()', p_target);
end $$;

-- Every link of a table: each foreign key that is one column and points at a
-- table with a company_id. A key that holds company_id itself needs nothing.
-- A migration that makes such a key calls this once more for the table:
--
--   select public.keep_links_in_company('public.tasks');
create function public.keep_links_in_company(p_table regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform public.keep_link_in_company(p_table, a.attname::text, t.relname::text)
     from pg_catalog.pg_constraint k
     join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
     join pg_catalog.pg_class t on t.oid = k.confrelid
    where k.conrelid = p_table and k.contype = 'f' and cardinality(k.conkey) = 1
      and exists (select 1 from pg_catalog.pg_attribute c
                   where c.attrelid = k.confrelid and c.attname = 'company_id' and not c.attisdropped);
  if not found then
    raise exception '% has no link to keep in its workspace', p_table;
  end if;
end $$;

revoke execute on function
  public.same_company(), public.company_never_changes(),
  public.keep_link_in_company(regclass, text, text, text), public.keep_links_in_company(regclass)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Every table that points at another.
-- ---------------------------------------------------------------------------

select public.keep_links_in_company('public.alert_escalations');
select public.keep_links_in_company('public.app_connection_numbers');
select public.keep_links_in_company('public.attachments');
select public.keep_links_in_company('public.call_records');
select public.keep_links_in_company('public.calls');
select public.keep_links_in_company('public.company_members');
select public.keep_links_in_company('public.contact_addresses');
select public.keep_links_in_company('public.contact_consent_events');
select public.keep_links_in_company('public.contact_phones');
select public.keep_links_in_company('public.contact_tags');
select public.keep_links_in_company('public.contacts');
select public.keep_links_in_company('public.conversation_events');
select public.keep_links_in_company('public.conversation_member_prefs');
select public.keep_links_in_company('public.conversation_snoozes');
select public.keep_links_in_company('public.conversation_summaries');
select public.keep_links_in_company('public.conversation_unread_basis');
select public.keep_links_in_company('public.conversations');
select public.keep_links_in_company('public.job_ratings');
select public.keep_links_in_company('public.message_attachments');
select public.keep_links_in_company('public.message_mentions');
select public.keep_links_in_company('public.messages');
select public.keep_links_in_company('public.number_access');
select public.keep_links_in_company('public.number_health');
select public.keep_links_in_company('public.on_call_shifts');
select public.keep_links_in_company('public.outbound_call_authorizations');
select public.keep_links_in_company('public.outbound_dial_leases');
select public.keep_links_in_company('public.payment_requests');
select public.keep_links_in_company('public.pending_notifications');
select public.keep_links_in_company('public.phone_numbers');
select public.keep_links_in_company('public.port_requests');
select public.keep_links_in_company('public.public_links');
select public.keep_links_in_company('public.quotes');
select public.keep_links_in_company('public.record_references');
select public.keep_links_in_company('public.scheduled_messages');
select public.keep_links_in_company('public.task_assignees');
select public.keep_links_in_company('public.task_comments');
select public.keep_links_in_company('public.task_events');
select public.keep_links_in_company('public.task_links');
select public.keep_links_in_company('public.task_notify_windows');
select public.keep_links_in_company('public.task_series');
select public.keep_links_in_company('public.task_subscribers');
select public.keep_links_in_company('public.task_tags');
select public.keep_links_in_company('public.tasks');
select public.keep_links_in_company('public.template_uses');
select public.keep_links_in_company('public.text_enablement_orders');
select public.keep_links_in_company('public.usage_events');
select public.keep_links_in_company('public.webhook_deliveries');
select public.keep_links_in_company('public.webhook_disable_emails');
select public.keep_links_in_company('public.webhook_endpoints');

-- A workspace's own two greetings: whose row it is stands in id there.
select public.keep_link_in_company('public.companies', 'voicemail_greeting_id', 'voicemail_greetings', 'id');
select public.keep_link_in_company('public.companies', 'after_hours_greeting_id', 'voicemail_greetings', 'id');

-- A label on a conversation names no workspace itself, so the two it joins are compared.
create function public.conversation_tag_same_company()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select v.company_id from public.conversations v where v.id = new.conversation_id)
     is distinct from (select t.company_id from public.tags t where t.id = new.tag_id) then
    raise exception 'A record points only at records of its own workspace'
      using errcode = 'foreign_key_violation',
            schema = tg_table_schema, table = tg_table_name, column = 'tag_id',
            constraint = 'same_company';
  end if;
  return null;
end $$;
revoke execute on function public.conversation_tag_same_company() from public, anon, authenticated, service_role;
create trigger same_company after insert or update on public.conversation_tags
  for each row execute function public.conversation_tag_same_company();

-- What a file hangs on and what a customer's link opens are named by a word and
-- an id, which no foreign key can hold. Neither changes once it is written.
create trigger same_company_note after insert or update of company_id, owner_type, owner_id on public.attachments
  for each row when (new.owner_type = 'note')
  execute function public.same_company('owner_id', 'messages', 'company_id');
create trigger same_company_task after insert or update of company_id, owner_type, owner_id on public.attachments
  for each row when (new.owner_type = 'task')
  execute function public.same_company('owner_id', 'tasks', 'company_id');
create trigger same_company_task_comment after insert or update of company_id, owner_type, owner_id on public.attachments
  for each row when (new.owner_type = 'task_comment')
  execute function public.same_company('owner_id', 'task_comments', 'company_id');

create trigger same_company_quote after insert or update of company_id, subject_type, subject_id on public.public_links
  for each row when (new.subject_type = 'quote')
  execute function public.same_company('subject_id', 'quotes', 'company_id');
create trigger same_company_payment_request after insert or update of company_id, subject_type, subject_id on public.public_links
  for each row when (new.subject_type = 'payment_request')
  execute function public.same_company('subject_id', 'payment_requests', 'company_id');
create trigger same_company_task_photos after insert or update of company_id, subject_type, subject_id on public.public_links
  for each row when (new.subject_type = 'task_photos')
  execute function public.same_company('subject_id', 'tasks', 'company_id');

-- Only files point at a comment, and only links at a request for money, so
-- nothing above has said yet that these two stay where they are.
create trigger company_never_changes before update on public.task_comments for each row
  when (new.company_id is distinct from old.company_id) execute function public.company_never_changes();
create trigger company_never_changes before update on public.payment_requests for each row
  when (new.company_id is distinct from old.company_id) execute function public.company_never_changes();

-- ---------------------------------------------------------------------------
-- 4. What is there already.
-- ---------------------------------------------------------------------------

-- Every link that was written before today, against the same rule. The tables
-- are still held, so nothing can slip in between. One that breaks it stops this
-- whole migration, and names the column and how many rows, never a row.
do $$
declare
  v_link  record;
  v_count bigint;
  v_found text[] := '{}';
begin
  for v_link in
    select distinct t.tgrelid::regclass as rel, arg.words[1] as col, arg.words[2] as target, arg.words[3] as own
      from pg_catalog.pg_trigger t,
           lateral (select string_to_array(encode(t.tgargs, 'escape'), '\000') as words) arg
     where t.tgfoid = 'public.same_company()'::regprocedure
  loop
    execute format('select count(*) from %s c join public.%I p on p.id = c.%I
                     where p.company_id is distinct from c.%I',
                   v_link.rel, v_link.target, v_link.col, v_link.own) into v_count;
    if v_count > 0 then
      v_found := v_found || format('%s.%s (%s)', v_link.rel, v_link.col, v_count);
    end if;
  end loop;
  select count(*) into v_count
    from public.conversation_tags x
    join public.conversations v on v.id = x.conversation_id
    join public.tags t on t.id = x.tag_id
   where v.company_id is distinct from t.company_id;
  if v_count > 0 then
    v_found := v_found || format('conversation_tags.tag_id (%s)', v_count);
  end if;
  if cardinality(v_found) > 0 then
    raise exception 'Rows that point at another workspace, to be mended first: %', array_to_string(v_found, ', ');
  end if;
end $$;

reset lock_timeout;
