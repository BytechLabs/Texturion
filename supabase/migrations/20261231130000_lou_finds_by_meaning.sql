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
--   * An entry never outlives its words. Deleting a row, changing its words or
--     blanking them deletes the entry in the same transaction, so erasing a customer
--     erases what stood for their words whether the row goes or is only emptied.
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
  -- Which run holds the row. A run may write only what it still holds.
  claim uuid,
  primary key (company_id, kind, source_id)
);
create index todo_next_idx on lou_search.todo (backfill, queued_at);

-- What reading words into numbers has cost, by day (UTC), for every workspace
-- together. The job stops for the day at its ceiling.
create table lou_search.spend (
  day date primary key,
  -- A row costs a tiny part of a cent, so the count keeps ten places.
  cents numeric(20, 10) not null default 0 check (cents >= 0)
);

alter table lou_search.workspaces enable row level security;
alter table lou_search.entries enable row level security;
alter table lou_search.spend enable row level security;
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
-- A row is new, or its words or its place in the Trash changed.
--
-- First, and not guarded: what stood for the old words goes, in the same
-- transaction as the change. A text that was emptied or erased must not stay
-- findable by what it used to say, even for a minute and even if the queue is
-- broken. The row is missing from search until the job has read it again.
--
-- Then, guarded: the row is queued, only for a workspace with Lou on. A fault in
-- the queue must never stop the row from being saved: the queue can be filled
-- again, a lost text cannot be had again.
-- ---------------------------------------------------------------------------
create function lou_search.queue_row() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    delete from lou_search.entries e
     where e.company_id = old.company_id and e.kind = tg_argv[0] and e.source_id = old.id;
  end if;
  begin
    if exists (select 1 from lou_search.workspaces w where w.company_id = new.company_id) then
      insert into lou_search.todo (company_id, kind, source_id)
      values (new.company_id, tg_argv[0], new.id)
      on conflict (company_id, kind, source_id)
        do update set queued_at = clock_timestamp(), claimed_at = null, claim = null, backfill = false;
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

-- "Changed" is the words, and going into or coming out of the Trash: a row that
-- comes back has to be read again, since its entry went when it left.
create trigger lou_search_new after insert on public.messages
  for each row execute function lou_search.queue_row('message');
create trigger lou_search_changed after update of body, deleted_at on public.messages
  for each row when (old.body is distinct from new.body or old.deleted_at is distinct from new.deleted_at)
  execute function lou_search.queue_row('message');
create trigger lou_search_gone after delete on public.messages
  for each row execute function lou_search.forget_row('message');

create trigger lou_search_new after insert on public.tasks
  for each row execute function lou_search.queue_row('task');
create trigger lou_search_changed after update of title, description, deleted_at on public.tasks
  for each row when (old.title is distinct from new.title or old.description is distinct from new.description
    or old.deleted_at is distinct from new.deleted_at)
  execute function lou_search.queue_row('task');
create trigger lou_search_gone after delete on public.tasks
  for each row execute function lou_search.forget_row('task');

create trigger lou_search_new after insert on public.contacts
  for each row execute function lou_search.queue_row('contact');
create trigger lou_search_changed after update of name, business_name, notes, deleted_at on public.contacts
  for each row when (old.name is distinct from new.name or old.business_name is distinct from new.business_name
    or old.notes is distinct from new.notes or old.deleted_at is distinct from new.deleted_at)
  execute function lou_search.queue_row('contact');
create trigger lou_search_gone after delete on public.contacts
  for each row execute function lou_search.forget_row('contact');

-- A call has words once its voicemail is written down.
create trigger lou_search_changed after update of voicemail_transcript, deleted_at, voicemail_deleted_at on public.calls
  for each row when (old.voicemail_transcript is distinct from new.voicemail_transcript
    or old.deleted_at is distinct from new.deleted_at
    or old.voicemail_deleted_at is distinct from new.voicemail_deleted_at)
  execute function lou_search.queue_row('call');
create trigger lou_search_gone after delete on public.calls
  for each row execute function lou_search.forget_row('call');

create trigger lou_search_new after insert on public.task_comments
  for each row execute function lou_search.queue_row('task_comment');
create trigger lou_search_changed after update of body, deleted_at on public.task_comments
  for each row when (old.body is distinct from new.body or old.deleted_at is distinct from new.deleted_at)
  execute function lou_search.queue_row('task_comment');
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

-- The next rows to read, with their words and the claim this run holds them by.
--
-- A row handed out is not handed out again for five minutes, so two runs that
-- overlap do not do the same work. Workspaces take turns, new rows before old
-- ones, so one busy workspace cannot hold the others back.
--
-- Reading costs money, so the run pays before it reads: `p_row_cents`, the most
-- one row can cost, is counted for every row handed out, and no row is handed
-- out that would take the day past `p_day_limit`. What was not spent comes back
-- with the put. A ceiling or a price that is not an amount above zero hands out
-- nothing.
create function public.api_lou_search_next(p_limit integer, p_day_limit numeric, p_row_cents numeric)
returns table (company_id uuid, kind text, source_id uuid, claim uuid, words text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_spent numeric;
  v_rows integer;
  v_claim uuid := gen_random_uuid();
  v_taken integer;
begin
  if coalesce(p_day_limit > 0 and p_day_limit < 1000000 and p_row_cents > 0 and p_row_cents < 1000, false) is not true then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lou_search:spend', 0));
  select coalesce((select s.cents from lou_search.spend s where s.day = v_day), 0) into v_spent;
  v_rows := least(greatest(coalesce(p_limit, 0), 0)::numeric, 200::numeric, floor((p_day_limit - v_spent) / p_row_cents))::integer;
  if v_rows is null or v_rows < 1 then
    return;
  end if;

  with ranked as (
    select t.company_id, t.kind, t.source_id, t.backfill, t.queued_at,
           row_number() over (partition by t.company_id, t.backfill order by t.queued_at) as turn
      from lou_search.todo t
     where t.claimed_at is null or t.claimed_at < now() - interval '5 minutes'
  ), picked as (
    select t.company_id, t.kind, t.source_id
      from lou_search.todo t
      join ranked r on r.company_id = t.company_id and r.kind = t.kind and r.source_id = t.source_id
     order by r.backfill, r.turn, r.queued_at
     limit v_rows
     for update of t skip locked
  )
  update lou_search.todo t set claimed_at = now(), claim = v_claim
    from picked p
   where t.company_id = p.company_id and t.kind = p.kind and t.source_id = p.source_id;
  get diagnostics v_taken = row_count;
  if v_taken < 1 then
    return;
  end if;

  insert into lou_search.spend as s (day, cents) values (v_day, v_taken * p_row_cents)
  on conflict (day) do update set cents = s.cents + excluded.cents;

  return query
    select t.company_id, t.kind, t.source_id, t.claim,
           lou_search.words_of(t.company_id, t.kind, t.source_id)
      from lou_search.todo t
     where t.claim = v_claim;
end;
$$;

-- One row of what a run hands back.
create type lou_search.put_row as (
  company_id uuid, kind text, source_id uuid, claim uuid, embedding lou_search.halfvec(256), key text
);

-- Write what was read. `p_rows` is a list of {company_id, kind, source_id, claim,
-- embedding}: 256 numbers, or null for a row that has no words now.
--
-- An entry is written only when all of this holds as the write happens:
--   * the run still holds the row: it was not changed, and not handed to another
--     run, since this run took it;
--   * the row is still there and nobody is changing or deleting it right now. It
--     is held against both until this write is over, so a deletion that comes
--     next finds the entry and removes it;
--   * the workspace still has Lou on, held the same way against a switch-off;
--   * the row still has words.
-- A row that somebody is busy with is skipped, never waited for, and stays in
-- the queue. `p_unspent_cents` is what the run paid for and did not use.
create function public.api_lou_search_put(p_model text, p_rows jsonb, p_unspent_cents numeric)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_put lou_search.put_row[];
  v_on uuid[];
  v_there text[] := '{}';
  v_some text[];
  v_held text[];
  v_kept integer;
begin
  if coalesce(p_unspent_cents > 0 and p_unspent_cents < 1000000, false) then
    perform pg_advisory_xact_lock(hashtextextended('lou_search:spend', 0));
    update lou_search.spend s set cents = greatest(s.cents - p_unspent_cents, 0) where s.day = v_day;
  end if;
  if p_rows is null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then
    return 0;
  end if;

  select coalesce(array_agg(row(
           (r ->> 'company_id')::uuid, r ->> 'kind', (r ->> 'source_id')::uuid, (r ->> 'claim')::uuid,
           (r ->> 'embedding')::lou_search.halfvec(256),
           ((r ->> 'company_id')::uuid)::text || ':' || (r ->> 'kind') || ':' || ((r ->> 'source_id')::uuid)::text
         )::lou_search.put_row), '{}')
    into v_put
    from jsonb_array_elements(p_rows) r;

  -- The workspaces, held against a switch-off.
  with held as (
    select w.company_id from lou_search.workspaces w
     where w.company_id in (select p.company_id from unnest(v_put) p)
       for share
  )
  select coalesce(array_agg(h.company_id), '{}') into v_on from held h;

  -- The rows themselves, held against a change or a deletion. Busy ones are skipped.
  with held as (
    select m.company_id, m.id from public.messages m
      join unnest(v_put) p on p.kind = 'message' and p.source_id = m.id and p.company_id = m.company_id
       for share of m skip locked
  )
  select coalesce(array_agg(h.company_id::text || ':message:' || h.id::text), '{}') into v_some from held h;
  v_there := v_there || v_some;
  with held as (
    select t.company_id, t.id from public.tasks t
      join unnest(v_put) p on p.kind = 'task' and p.source_id = t.id and p.company_id = t.company_id
       for share of t skip locked
  )
  select coalesce(array_agg(h.company_id::text || ':task:' || h.id::text), '{}') into v_some from held h;
  v_there := v_there || v_some;
  with held as (
    select c.company_id, c.id from public.contacts c
      join unnest(v_put) p on p.kind = 'contact' and p.source_id = c.id and p.company_id = c.company_id
       for share of c skip locked
  )
  select coalesce(array_agg(h.company_id::text || ':contact:' || h.id::text), '{}') into v_some from held h;
  v_there := v_there || v_some;
  with held as (
    select k.company_id, k.id from public.calls k
      join unnest(v_put) p on p.kind = 'call' and p.source_id = k.id and p.company_id = k.company_id
       for share of k skip locked
  )
  select coalesce(array_agg(h.company_id::text || ':call:' || h.id::text), '{}') into v_some from held h;
  v_there := v_there || v_some;
  with held as (
    select c.company_id, c.id from public.task_comments c
      join unnest(v_put) p on p.kind = 'task_comment' and p.source_id = c.id and p.company_id = c.company_id
       for share of c skip locked
  )
  select coalesce(array_agg(h.company_id::text || ':task_comment:' || h.id::text), '{}') into v_some from held h;
  v_there := v_there || v_some;

  -- What this run still holds in the queue.
  with held as (
    select t.company_id, t.kind, t.source_id from lou_search.todo t
      join unnest(v_put) p on p.company_id = t.company_id and p.kind = t.kind and p.source_id = t.source_id
     where t.claim is not null and t.claim = p.claim
       for update of t skip locked
  )
  select coalesce(array_agg(h.company_id::text || ':' || h.kind || ':' || h.source_id::text), '{}') into v_held from held h;

  -- A row with no words now has no entry.
  delete from lou_search.entries e using unnest(v_put) p
   where e.company_id = p.company_id and e.kind = p.kind and e.source_id = p.source_id
     and p.embedding is null and p.key = any(v_held);

  with kept as (
    insert into lou_search.entries (company_id, kind, source_id, embedding, model)
    select p.company_id, p.kind, p.source_id, p.embedding, p_model
      from unnest(v_put) p
     where p.embedding is not null
       and p.key = any(v_held) and p.key = any(v_there)
       and p.company_id = any(v_on)
       and lou_search.words_of(p.company_id, p.kind, p.source_id) is not null
    on conflict (company_id, kind, source_id)
      do update set embedding = excluded.embedding, model = excluded.model, indexed_at = now()
    returning 1
  )
  select count(*) into v_kept from kept;

  -- Done: what this run held and could look at, or had no words for. A row that
  -- was busy stays, and is handed out again.
  delete from lou_search.todo t using unnest(v_put) p
   where t.company_id = p.company_id and t.kind = p.kind and t.source_id = p.source_id
     and p.key = any(v_held) and (p.key = any(v_there) or p.embedding is null);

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
    'public.api_lou_search_next(integer, numeric, numeric)', 'public.api_lou_search_put(text, jsonb, numeric)'
  ] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon', 'authenticated', 'lou_reader'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function %s from %I', f, r);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
