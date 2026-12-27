-- R2, which keeps the files, has no spending limit of its own, so this is it.
-- An upload is counted here in the same statement that lists the file, and past
-- either ceiling the statement lists nothing and the upload is refused
-- (apps/api/src/storage/files.ts). To raise a ceiling, update the row.

create table public.stored_files_total (
  only_row     boolean primary key default true check (only_row),
  stored_bytes bigint not null default 0,
  most_bytes   bigint not null default 300 * 1024 ^ 3,
  month        date   not null default date_trunc('month', now())::date,
  uploads      bigint not null default 0,
  most_uploads bigint not null default 2000000
);

comment on table public.stored_files_total is
  'What every workspace''s files add up to, and where uploads stop. One row.';

alter table public.stored_files_total enable row level security;
revoke all on public.stored_files_total from anon, authenticated;
grant select, update on public.stored_files_total to service_role;

insert into public.stored_files_total (stored_bytes)
select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects;

-- Files are also taken off the list outside the server, so the total is counted
-- again once a day. Answers how full the fuller of the two ceilings is.
create function public.settle_stored_files_total()
returns numeric
language sql
set search_path = ''
as $$
  update public.stored_files_total set
    stored_bytes = (
      select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects
    )
  where only_row
  returning round(greatest(
    stored_bytes::numeric / most_bytes,
    case when month = date_trunc('month', now())::date
         then uploads::numeric / most_uploads else 0 end
  ), 3)
$$;

revoke all on function public.settle_stored_files_total() from public, anon, authenticated;
grant execute on function public.settle_stored_files_total() to service_role;
