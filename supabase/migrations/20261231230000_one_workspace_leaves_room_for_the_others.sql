-- The ceiling on stored files is for every workspace together (20261231210000).
-- So that one of them can't use it up, each has a share of its own a month.

alter table public.stored_files_total
  add column most_uploads_each bigint not null default 100000,
  add column most_bytes_each   bigint not null default 50 * 1024 ^ 3;

-- The first part of a file's path is the workspace it belongs to.
create table public.stored_files_month (
  folder       text   not null,
  month        date   not null,
  uploads      bigint not null default 0,
  stored_bytes bigint not null default 0,
  primary key (folder, month)
);

comment on table public.stored_files_month is
  'What each workspace uploaded in a month, against its own share of the ceiling.';

alter table public.stored_files_month enable row level security;
revoke all on public.stored_files_month from public, anon, authenticated;
grant select, insert, update on public.stored_files_month to service_role;

-- Counts again, forgets months that are over, and answers how full the fullest
-- ceiling is, a workspace's own share included.
create or replace function public.settle_stored_files_total()
returns numeric
language sql
security definer
set search_path = ''
as $$
  delete from public.stored_files_month
  where month < (date_trunc('month', now()) - interval '2 months')::date;

  update public.stored_files_total set
    stored_bytes = (
      select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects
    )
  where only_row
  returning round(greatest(
    stored_bytes::numeric / most_bytes,
    case when month = date_trunc('month', now())::date
         then uploads::numeric / most_uploads else 0 end,
    (select max(greatest(m.uploads::numeric / most_uploads_each,
                         m.stored_bytes::numeric / most_bytes_each))
     from public.stored_files_month m
     where m.month = date_trunc('month', now())::date)
  ), 3)
$$;
revoke all on function public.settle_stored_files_total() from public, anon, authenticated;
grant execute on function public.settle_stored_files_total() to service_role;

-- The server reads and changes rows. It never empties a table or adds to one.
revoke truncate, references, trigger on all tables in schema public from service_role;
alter default privileges in schema public
  revoke truncate, references, trigger on tables from service_role;

-- Leaves room for a migration and for looking into trouble.
alter role api_server connection limit 60;
