-- The daily erasure of closed workspaces takes a few workspaces per run, oldest
-- first. One that failed or ran out of time now waits for a later run instead
-- of taking the same place in tomorrow's.
--
-- purge_due_at is what the job reads: the erasure date, or the later retry date.
-- It is null while no erasure is scheduled.

alter table public.companies
  add column if not exists purge_retry_at timestamptz,
  add column if not exists purge_failures integer not null default 0
    check (purge_failures >= 0),
  add column if not exists purge_due_at timestamptz generated always as (
    case when purge_after is null then null
         else greatest(purge_after, purge_retry_at) end
  ) stored;

comment on column public.companies.purge_retry_at is
  'When the erasure job may next try this closed workspace. Null until a run has failed or stopped partway.';
comment on column public.companies.purge_failures is
  'Erasure runs in a row that failed for this workspace. Sets how long it waits before the next try.';
comment on column public.companies.purge_due_at is
  'The erasure date, or the later retry date. What the erasure job orders by.';

create index if not exists companies_purge_due_idx
  on public.companies (purge_due_at)
  where purge_due_at is not null and purged_at is null;
