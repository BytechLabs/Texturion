-- What Lou proposed does not outstay its use (D267, D324).
--
-- A proposal can hold words that are a customer's: a text to them, a title
-- with their name, what a record held before the change. Four things remove
-- it, and none of them waits for somebody to ask Lou again.
--
-- 1. Age. A month on nobody needs a proposal. Until now the old ones of a
--    workspace went only when that workspace proposed again. A job asks every
--    day now, for every workspace.
-- 2. A customer is erased. Nothing says which proposals hold that customer's
--    words, so all of the workspace's go, when the erasure starts and when it
--    ends.
-- 3. A record is deleted for good: a conversation, a text, a task, a comment,
--    a call, a voicemail, a file or a customer, from the Trash by hand or when
--    its 30 days there are over. Lou does not read the Trash, so only a
--    proposal written before the record went there can hold its words. Those
--    go, with an hour's margin for an answer that was under way. What was
--    proposed since stays.
-- 4. The workspace closes or is erased.
--
-- A workspace under a legal hold keeps its proposals, as it keeps everything
-- else, until the hold is lifted.
--
-- A proposal that is gone cannot be pressed or put back. The person asks Lou
-- again, which reads the records as they are now.

create index lou_proposals_age on lou_private.proposals (created_at);

-- At most five thousand an ask, so that no ask is too long to finish. Whoever
-- calls it asks again while it still removed something.
create function public.api_lou_sweep_proposals() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gone integer;
begin
  delete from lou_private.proposals p
   where p.id in (
     select o.id from lou_private.proposals o
      where o.created_at < now() - interval '30 days'
        and not public.is_on_legal_hold(o.company_id)
      order by o.created_at
      limit 5000
   );
  get diagnostics v_gone = row_count;
  return v_gone;
end;
$$;

-- The same month, where a workspace's own asking clears its old proposals.
create function pg_temp.reword(p_function regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare
  v_text text := pg_get_functiondef(p_function);
begin
  if (length(v_text) - length(replace(v_text, p_old, ''))) / length(p_old) <> 1 then
    raise exception '% does not hold the expected line once', p_function;
  end if;
  execute replace(v_text, p_old, p_new);
end $$;

select pg_temp.reword(
  'public.api_lou_propose(uuid,uuid,jsonb,integer)',
  $old$   where p.company_id = p_company_id and p.created_at < now() - interval '30 days';
$old$,
  $new$   where p.company_id = p_company_id and p.created_at < now() - interval '30 days'
     and not public.is_on_legal_hold(p_company_id);
$new$);

drop function pg_temp.reword(regprocedure, text, text);

-- All of a workspace's proposals, when one of its customers is erased.
create function lou_private.proposals_leave_with_customer() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from lou_private.proposals p where p.company_id = old.company_id;
  return null;
end;
$$;

create trigger lou_proposals_leave_erased
  after update of erasure_started_at, erasure_completed_at on public.contacts
  for each row when (
    (new.erasure_started_at is not null and new.erasure_started_at is distinct from old.erasure_started_at)
    or (new.erasure_completed_at is not null and new.erasure_completed_at is distinct from old.erasure_completed_at)
  )
  execute function lou_private.proposals_leave_with_customer();

-- A customer's row removed outright, which nothing does today.
create trigger lou_proposals_leave_removed
  after delete on public.contacts
  for each row execute function lou_private.proposals_leave_with_customer();

-- What was proposed while a record could still be read, when that record is
-- deleted for good. A record counts from when it went to the Trash: the
-- trigger names the columns that say so, the first that holds a time. One
-- with no such time of its own counts from when its conversation or its task
-- went there, and one that was never out of sight counts from now. The hour
-- is for an answer that read the record just before it went.
create function lou_private.proposals_leave_with_record() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row constant jsonb := to_jsonb(old);
  v_mark text;
  v_since timestamptz;
begin
  foreach v_mark in array case when tg_nargs = 0 then array['deleted_at'] else tg_argv end loop
    v_since := coalesce(v_since, (v_row ->> v_mark)::timestamptz);
  end loop;
  if v_since is null and v_row ->> 'conversation_id' is not null then
    select c.deleted_at into v_since
      from public.conversations c
     where c.id = (v_row ->> 'conversation_id')::uuid;
  end if;
  if v_since is null and v_row ->> 'task_id' is not null then
    select t.deleted_at into v_since
      from public.tasks t
     where t.id = (v_row ->> 'task_id')::uuid;
  end if;
  delete from lou_private.proposals p
   where p.company_id = old.company_id
     and p.created_at <= coalesce(v_since, now()) + interval '1 hour';
  return null;
end;
$$;

-- Every table whose records are deleted for good by a mark. A test keeps the
-- list whole: a new table with such a mark and no trigger fails it.
do $$
declare
  t text;
begin
  foreach t in array array['calls', 'contacts', 'conversations', 'messages', 'tasks'] loop
    execute format(
      'create trigger lou_proposals_leave_purged after update of purged_at on public.%I '
      'for each row when (new.purged_at is not null and old.purged_at is null) '
      'execute function lou_private.proposals_leave_with_record()', t);
  end loop;
end $$;

-- A voicemail goes without its call: its words are the transcript.
create trigger lou_proposals_leave_voicemail
  after update of voicemail_transcript on public.calls
  for each row when (old.voicemail_transcript is not null and new.voicemail_transcript is null)
  execute function lou_private.proposals_leave_with_record('voicemail_deleted_at', 'deleted_at');

-- Words are copied out of a text or a call: into the task made from it, into
-- a repeat of that task and into the conversation's summary. Deleting the
-- source for good takes the copies too, and a copy that was still in view
-- counts from now. A task loses its source, or is named 'Removed'.
create trigger lou_proposals_leave_copied
  after update of title, message_id, source_call_id on public.tasks
  for each row when (
    (new.title = 'Removed' and old.title is distinct from 'Removed')
    or (old.message_id is not null and new.message_id is null)
    or (old.source_call_id is not null and new.source_call_id is null)
  )
  execute function lou_private.proposals_leave_with_record();

create trigger lou_proposals_leave_copied
  after update of title on public.task_series
  for each row when (new.title = 'Removed' and old.title is distinct from 'Removed')
  execute function lou_private.proposals_leave_with_record();

create trigger lou_proposals_leave_copied
  after delete on public.conversation_summaries
  for each row execute function lou_private.proposals_leave_with_record();

-- A comment and a file are removed as rows. A comment counts from when it
-- or its task went to the Trash. A file that was in the Trash, by itself or
-- with its task, counts from then, and one that goes with its text is covered
-- by that text's own mark.
create trigger lou_proposals_leave_removed
  after delete on public.task_comments
  for each row execute function lou_private.proposals_leave_with_record();

create trigger lou_proposals_leave_removed
  after delete on public.attachments
  for each row when (old.deleted_at is not null)
  execute function lou_private.proposals_leave_with_record();

create function lou_private.proposals_leave_with_workspace() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.is_on_legal_hold(new.id) then
    return null;
  end if;
  delete from lou_private.proposals p where p.company_id = new.id;
  return null;
end;
$$;

create trigger lou_proposals_leave_closed
  after update of deleted_at, purged_at on public.companies
  for each row when (
    (new.deleted_at is not null and old.deleted_at is null)
    or (new.purged_at is not null and old.purged_at is null)
  )
  execute function lou_private.proposals_leave_with_workspace();

-- The server alone asks for the sweep, and nobody calls the trigger functions.
do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.api_lou_sweep_proposals()',
    'lou_private.proposals_leave_with_customer()',
    'lou_private.proposals_leave_with_record()',
    'lou_private.proposals_leave_with_workspace()'
  ] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon', 'authenticated', 'lou_reader', 'service_role'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function %s from %I', f, r);
      end if;
    end loop;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.api_lou_sweep_proposals() to service_role;
  end if;
end $$;
