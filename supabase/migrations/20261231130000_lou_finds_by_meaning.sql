-- Lou finds things by what they mean (D264).
--
-- "The customer with the leaking skylight" has to find a text that says "water is
-- coming in around the roof window". Words alone do not, so each text, note, task,
-- contact, voicemail and comment gets a short list of numbers that stands for its
-- meaning, and a question is matched to the nearest ones.
--
-- What is kept is the numbers and where they came from. None of the words are copied,
-- so there is one place where a text lives and one rule about who may read it.
--
-- Three things hold whatever the server asks:
--   * Lou reads the index as it reads everything else: one workspace, and as one
--     person. An entry can be read only while the row it stands for can be, so a
--     search returns nothing from a hidden number or the Trash.
--   * An entry never outlives its row. Deleting the row deletes the entry in the same
--     transaction, so erasing a customer erases what stood for their words.
--   * Nothing is queued for a workspace where Lou is not switched on, and nothing
--     here can stop a text from being saved.

create schema lou_search;
revoke all on schema lou_search from public;

-- pgvector, in a schema Lou's role may use. The schema other extensions live in holds
-- more than Lou should be able to call. Nothing else uses pgvector, so one that is
-- installed elsewhere is moved here.
do $$
begin
  if exists (
    select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'vector' and n.nspname <> 'lou_search'
  ) then
    alter extension vector set schema lou_search;
  else
    create extension if not exists vector with schema lou_search;
  end if;
end $$;

-- Workspaces where Lou is switched on. Empty until somebody switches one on.
create table lou_search.workspaces (
  company_id uuid primary key references public.companies (id) on delete cascade,
  since timestamptz not null default now()
);

-- What stands for a row. 256 numbers at half precision: about half a kilobyte.
create table lou_search.entries (
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('message', 'task', 'contact', 'call', 'task_comment')),
  source_id uuid not null,
  embedding lou_search.halfvec(256) not null,
  model text not null,
  indexed_at timestamptz not null default now(),
  primary key (company_id, kind, source_id)
);

-- Rows waiting to be read again: new ones, and ones whose words changed.
create table lou_search.todo (
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('message', 'task', 'contact', 'call', 'task_comment')),
  source_id uuid not null,
  -- Old rows, queued when a workspace is switched on, wait behind new ones.
  backfill boolean not null default false,
  -- The clock's time and not the transaction's, so rows queued together keep their order.
  queued_at timestamptz not null default clock_timestamp(),
  claimed_at timestamptz,
  primary key (company_id, kind, source_id)
);
create index todo_next_idx on lou_search.todo (backfill, queued_at);

alter table lou_search.workspaces enable row level security;
alter table lou_search.entries enable row level security;
alter table lou_search.todo enable row level security;

-- ---------------------------------------------------------------------------
-- What Lou may read: where an entry came from and its numbers, in one workspace,
-- and only while the person asking may read the row itself. The row's own rules
-- answer that, so they are written once.
-- ---------------------------------------------------------------------------
grant usage on schema lou_search to lou_reader;
grant select (company_id, kind, source_id, embedding) on lou_search.entries to lou_reader;

create policy lou_reads_one_workspace on lou_search.entries
  for select to lou_reader
  using (company_id = (select public.lou_company_id()));

create policy lou_reads_as_one_person on lou_search.entries
  as restrictive for select to lou_reader
  using (
    case kind
      when 'message' then exists (select 1 from public.messages seen where seen.id = entries.source_id)
      when 'task' then exists (select 1 from public.tasks seen where seen.id = entries.source_id)
      when 'contact' then exists (select 1 from public.contacts seen where seen.id = entries.source_id)
      when 'call' then exists (select 1 from public.calls seen where seen.id = entries.source_id)
      when 'task_comment' then exists (select 1 from public.task_comments seen where seen.id = entries.source_id)
      else false
    end
  );

-- ---------------------------------------------------------------------------
-- The words a row is read by, or nothing when it has none worth reading, is in
-- the Trash, or is gone. Cut to what the model reads at once.
-- ---------------------------------------------------------------------------
create function lou_search.words_of(p_company_id uuid, p_kind text, p_source_id uuid)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_words text;
begin
  case p_kind
    when 'message' then
      select m.body into v_words from public.messages m
       where m.company_id = p_company_id and m.id = p_source_id and m.deleted_at is null;
    when 'task' then
      select concat_ws(E'\n', nullif(btrim(t.title), ''), nullif(btrim(t.description), '')) into v_words from public.tasks t
       where t.company_id = p_company_id and t.id = p_source_id and t.deleted_at is null;
    when 'contact' then
      select concat_ws(E'\n', nullif(btrim(c.name), ''), nullif(btrim(c.business_name), ''), nullif(btrim(c.notes), '')) into v_words from public.contacts c
       where c.company_id = p_company_id and c.id = p_source_id and c.deleted_at is null;
    when 'call' then
      select k.voicemail_transcript into v_words from public.calls k
       where k.company_id = p_company_id and k.id = p_source_id
         and k.deleted_at is null and k.voicemail_deleted_at is null;
    when 'task_comment' then
      select c.body into v_words from public.task_comments c
       where c.company_id = p_company_id and c.id = p_source_id and c.deleted_at is null;
    else
      return null;
  end case;
  v_words := btrim(v_words);
  -- "ok" and a thumbs up mean nothing by themselves.
  if v_words is null or char_length(v_words) < 4 then
    return null;
  end if;
  return left(v_words, 2000);
end;
$$;

-- ---------------------------------------------------------------------------
-- Queue a row whose words are new or changed. Only for a workspace with Lou on.
-- A fault here must never stop the row from being saved: the queue can be filled
-- again, a lost text cannot be had again.
-- ---------------------------------------------------------------------------
create function lou_search.queue_row() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if exists (select 1 from lou_search.workspaces w where w.company_id = new.company_id) then
      insert into lou_search.todo (company_id, kind, source_id)
      values (new.company_id, tg_argv[0], new.id)
      on conflict (company_id, kind, source_id)
        do update set queued_at = clock_timestamp(), claimed_at = null, backfill = false;
    end if;
  exception when others then
    raise warning 'lou_search: % % was not queued: %', tg_argv[0], new.id, sqlerrm;
  end;
  return null;
end;
$$;

-- Forget a row that is gone. Not guarded: a row must not be deleted while what
-- stood for its words stays.
create function lou_search.forget_row() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from lou_search.entries e
   where e.company_id = old.company_id and e.kind = tg_argv[0] and e.source_id = old.id;
  delete from lou_search.todo t
   where t.company_id = old.company_id and t.kind = tg_argv[0] and t.source_id = old.id;
  return null;
end;
$$;

revoke all on function lou_search.queue_row() from public;
revoke all on function lou_search.forget_row() from public;
revoke all on function lou_search.words_of(uuid, text, uuid) from public;

create trigger lou_search_new after insert on public.messages
  for each row execute function lou_search.queue_row('message');
create trigger lou_search_changed after update of body on public.messages
  for each row when (old.body is distinct from new.body) execute function lou_search.queue_row('message');
create trigger lou_search_gone after delete on public.messages
  for each row execute function lou_search.forget_row('message');

create trigger lou_search_new after insert on public.tasks
  for each row execute function lou_search.queue_row('task');
create trigger lou_search_changed after update of title, description on public.tasks
  for each row when (old.title is distinct from new.title or old.description is distinct from new.description)
  execute function lou_search.queue_row('task');
create trigger lou_search_gone after delete on public.tasks
  for each row execute function lou_search.forget_row('task');

create trigger lou_search_new after insert on public.contacts
  for each row execute function lou_search.queue_row('contact');
create trigger lou_search_changed after update of name, business_name, notes on public.contacts
  for each row when (old.name is distinct from new.name or old.business_name is distinct from new.business_name
    or old.notes is distinct from new.notes)
  execute function lou_search.queue_row('contact');
create trigger lou_search_gone after delete on public.contacts
  for each row execute function lou_search.forget_row('contact');

-- A call has words once its voicemail is written down.
create trigger lou_search_changed after update of voicemail_transcript on public.calls
  for each row when (old.voicemail_transcript is distinct from new.voicemail_transcript)
  execute function lou_search.queue_row('call');
create trigger lou_search_gone after delete on public.calls
  for each row execute function lou_search.forget_row('call');

create trigger lou_search_new after insert on public.task_comments
  for each row execute function lou_search.queue_row('task_comment');
create trigger lou_search_changed after update of body on public.task_comments
  for each row when (old.body is distinct from new.body) execute function lou_search.queue_row('task_comment');
create trigger lou_search_gone after delete on public.task_comments
  for each row execute function lou_search.forget_row('task_comment');

-- ---------------------------------------------------------------------------
-- The server's side, for the job that reads rows and writes their entries.
-- ---------------------------------------------------------------------------

-- Switch a workspace on and queue what it already has, behind anything new.
create function public.api_lou_search_start(p_company_id uuid) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_queued integer;
begin
  insert into lou_search.workspaces (company_id) values (p_company_id) on conflict do nothing;
  with old_rows as (
    select 'message' as kind, m.id from public.messages m where m.company_id = p_company_id and m.deleted_at is null
    union all
    select 'task', t.id from public.tasks t where t.company_id = p_company_id and t.deleted_at is null
    union all
    select 'contact', c.id from public.contacts c where c.company_id = p_company_id and c.deleted_at is null
    union all
    select 'call', k.id from public.calls k
     where k.company_id = p_company_id and k.deleted_at is null and k.voicemail_transcript is not null
    union all
    select 'task_comment', c.id from public.task_comments c where c.company_id = p_company_id and c.deleted_at is null
  ), queued as (
    insert into lou_search.todo (company_id, kind, source_id, backfill)
    select p_company_id, o.kind, o.id, true from old_rows o
    where not exists (
      select 1 from lou_search.entries e
      where e.company_id = p_company_id and e.kind = o.kind and e.source_id = o.id
    )
    on conflict do nothing
    returning 1
  )
  select count(*) into v_queued from queued;
  return v_queued;
end;
$$;

-- Switch a workspace off: nothing more is queued and everything kept is dropped.
create function public.api_lou_search_stop(p_company_id uuid) returns void
language sql
security definer
set search_path = ''
as $$
  delete from lou_search.workspaces where company_id = p_company_id;
  delete from lou_search.todo where company_id = p_company_id;
  delete from lou_search.entries where company_id = p_company_id;
$$;

-- The next rows to read, with their words. A row handed out is not handed out again
-- for five minutes, so two runs that overlap do not do the same work.
create function public.api_lou_search_next(p_limit integer)
returns table (company_id uuid, kind text, source_id uuid, words text)
language sql
security definer
set search_path = ''
as $$
  with picked as (
    select t.company_id, t.kind, t.source_id from lou_search.todo t
     where t.claimed_at is null or t.claimed_at < now() - interval '5 minutes'
     order by t.backfill, t.queued_at
     limit least(greatest(p_limit, 1), 200)
     for update skip locked
  ), claimed as (
    update lou_search.todo t set claimed_at = now()
      from picked p
     where t.company_id = p.company_id and t.kind = p.kind and t.source_id = p.source_id
    returning t.company_id, t.kind, t.source_id
  )
  select c.company_id, c.kind, c.source_id, lou_search.words_of(c.company_id, c.kind, c.source_id)
    from claimed c;
$$;

-- Write what was read. `p_rows` is a list of {company_id, kind, source_id, embedding}:
-- 256 numbers, or null for a row that has no words now. An entry is kept only for a
-- row that is still there and still in a workspace with Lou on.
create function public.api_lou_search_put(p_model text, p_rows jsonb) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kept integer;
begin
  with put as materialized (
    select (r ->> 'company_id')::uuid as company_id, r ->> 'kind' as kind, (r ->> 'source_id')::uuid as source_id,
           (r ->> 'embedding')::lou_search.halfvec(256) as embedding
      from jsonb_array_elements(p_rows) r
  ), dropped as (
    delete from lou_search.entries e using put p
     where e.company_id = p.company_id and e.kind = p.kind and e.source_id = p.source_id
       and p.embedding is null
  ), kept as (
    insert into lou_search.entries (company_id, kind, source_id, embedding, model)
    select p.company_id, p.kind, p.source_id, p.embedding, p_model
      from put p
     where p.embedding is not null
       and exists (select 1 from lou_search.workspaces w where w.company_id = p.company_id)
       and lou_search.words_of(p.company_id, p.kind, p.source_id) is not null
    on conflict (company_id, kind, source_id)
      do update set embedding = excluded.embedding, model = excluded.model, indexed_at = now()
    returning 1
  ), done as (
    -- Done, unless its words changed again while it was being read.
    delete from lou_search.todo t using put p
     where t.company_id = p.company_id and t.kind = p.kind and t.source_id = p.source_id
       and t.claimed_at is not null
  )
  select count(*) into v_kept from kept;
  return v_kept;
end;
$$;

do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.api_lou_search_start(uuid)', 'public.api_lou_search_stop(uuid)',
    'public.api_lou_search_next(integer)', 'public.api_lou_search_put(text, jsonb)'
  ] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function %s from %I', f, r);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
