-- Coming back to a customer is a visit of its own.
--
-- Bookings less than 4 days apart count as one visit, so nobody is told about every
-- day of a week's work. But a painter who books Thursday on Tuesday, because one more
-- coat is needed, was coming back: the customer got no text about Thursday, although
-- the form said they would, and no reminder of it.
--
-- What tells the two apart is when the day was booked. A day booked or moved once the
-- one before it has begun starts a new visit.

alter table public.task_schedule_blocks add column booked_at timestamptz;
alter table public.task_schedule_blocks alter column booked_at set default now();
comment on column public.task_schedule_blocks.booked_at is
  'When this day was booked, or last moved. Empty for days booked before this was kept.';

create function public.note_booking_moved() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.booked_at := now();
  return new;
end;
$$;

create trigger task_schedule_blocks_moved before update of starts_at on public.task_schedule_blocks for each row
  when (new.starts_at is distinct from old.starts_at) execute function public.note_booking_moved();

-- A visit counts until it ends, and for 12 hours at least, so finishing early doesn't
-- look like a change. Once somebody has booked the next one, it is over.
create or replace function public.task_visit_start(p_company_id uuid, p_task_id uuid) returns timestamptz
language sql stable set search_path = '' as $$
  with booked as (
    select b.starts_at, max(b.ends_at) as ends_at, min(coalesce(b.booked_at, '-infinity')) as booked_at
    from public.task_schedule_blocks b
    where b.company_id = p_company_id and b.task_id = p_task_id
    group by b.starts_at
  ), spaced as (
    select starts_at, ends_at,
      starts_at >= lag(starts_at) over days + interval '4 days' as after_gap,
      coalesce(booked_at >= lag(starts_at) over days, false) as comes_back
    from booked window days as (order by starts_at)
  ), numbered as (
    select *, count(*) filter (where after_gap or comes_back) over (order by starts_at) as visit from spaced
  ), visits as (
    select min(starts_at) as starts_at, max(ends_at) as ends_at, bool_or(comes_back) as comes_back
    from numbered group by visit
  ), followed as (
    select *, coalesce(lead(comes_back) over (order by starts_at), false) as is_over from visits
  )
  select coalesce(
    min(starts_at) filter (where not is_over and greatest(ends_at, starts_at + interval '12 hours') > now()),
    max(starts_at)
  ) from followed;
$$;

revoke execute on function public.note_booking_moved() from public, anon, authenticated;

do $migration$
declare
  v_edit record;
  v_body text;
begin
  for v_edit in select * from (values
    -- What follows a visit that has begun is no change to it.
    ('public.queue_booking_correction()',
      E'  if v_told_at <= now() - interval ''12 hours''\n',
      E'  if v_told_at <= now() - interval ''12 hours''\n'
        || E'     or (v_told_at <= now() and exists (select 1 from public.task_schedule_blocks b\n'
        || E'       where b.company_id = new.company_id and b.task_id = new.id and b.starts_at = v_told_at))\n'),
    -- A first text about this visit is still waiting, whatever they were told about the one before.
    ('public.queue_booking_correction()',
      E'  if not found then\n    if v_pending.id is not null and new.visit_at',
      E'  if not found or (v_pending.id is not null and v_pending.advertised_due_at is null\n'
        || E'      and v_pending.advertised_due_on is null) then\n    if v_pending.id is not null and new.visit_at'),
    -- The form offers a text only for the visit the customer hears about.
    ('public.api_dispatch_read(uuid,uuid,date,integer,uuid)',
      ' as last_visit_ends',
      E' as last_visit_ends,\n      (select min(b.starts_at) from public.task_schedule_blocks b\n'
        || E'        where b.company_id = w.id and b.task_id = t.id and b.starts_at > now()) as next_visit_starts')
  ) edits(name, old_text, new_text)
  loop
    v_body := pg_get_functiondef(v_edit.name::regprocedure);
    if strpos(v_body, v_edit.old_text) = 0 then
      raise exception '% no longer has the text this changes', v_edit.name;
    end if;
    execute replace(v_body, v_edit.old_text, v_edit.new_text);
  end loop;
end $migration$;
