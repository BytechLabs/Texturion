-- How many questions Lou is answering right now, for one person and for one
-- workspace (D267).
--
-- Before a question runs, the most it could cost is taken from the workspace's
-- purse and held until it ends. With no limit, one person could hold a whole
-- day's purse with questions that are still running, and fill the few
-- connections Lou reads through. So the server asks here first, and a question
-- that is not let in is not run.
--
-- A question lasts under a minute. One that ended without saying so stops
-- counting after two.

create table lou_private.asking (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null,
  started_at timestamptz not null default now()
);

create index asking_company_idx on lou_private.asking (company_id);

alter table lou_private.asking enable row level security;
revoke all on table lou_private.asking from public;

-- Let one question in, if this person and this workspace both have room.
-- Returns what to end it with, or null when it is not let in.
create function public.api_lou_asking_begin(
  p_company_id uuid, p_user_id uuid, p_person_limit integer, p_workspace_limit integer
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person integer;
  v_workspace integer;
  v_id uuid;
begin
  if p_company_id is null or p_user_id is null then
    raise exception 'api_lou_asking_begin: no workspace or no person';
  end if;
  -- One at a time for a workspace.
  perform pg_advisory_xact_lock(hashtextextended('lou_asking:' || p_company_id::text, 0));
  delete from lou_private.asking a
   where a.company_id = p_company_id and a.started_at < now() - interval '2 minutes';
  select count(*) filter (where a.user_id = p_user_id), count(*)
    into v_person, v_workspace
    from lou_private.asking a
   where a.company_id = p_company_id;

  -- Each limit has to be a real number above zero. Anything else lets nothing in.
  if coalesce(
        p_person_limit > 0 and p_person_limit <= 100
    and p_workspace_limit > 0 and p_workspace_limit <= 100
    and v_person < p_person_limit
    and v_workspace < p_workspace_limit, false) is not true then
    return null;
  end if;

  insert into lou_private.asking (company_id, user_id)
  values (p_company_id, p_user_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- The question ended, however it ended.
create function public.api_lou_asking_end(p_id uuid) returns void
language sql
security definer
set search_path = ''
as $$
  delete from lou_private.asking a where a.id = p_id;
$$;

do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.api_lou_asking_begin(uuid, uuid, integer, integer)',
    'public.api_lou_asking_end(uuid)'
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
