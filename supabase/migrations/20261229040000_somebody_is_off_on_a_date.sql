-- Hours were weekly only, so a holiday or a sick day had nowhere to go. These are whole
-- days in the workspace's own calendar, and they win over whatever hours the person has.
create table public.member_time_off (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  user_id uuid not null,
  starts_on date not null,
  ends_on date not null,
  created_by_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (company_id, user_id) references public.company_members(company_id, user_id) on delete cascade,
  check (ends_on - starts_on between 0 and 365)
);
create index member_time_off_days_idx on public.member_time_off(company_id, user_id, ends_on);

alter table public.member_time_off enable row level security;
revoke all on public.member_time_off from public, anon, authenticated;
grant select, insert, update, delete on public.member_time_off to service_role;

create or replace function public.dispatch_worker_availability(p_company uuid, p_worker uuid, p_day date)
returns jsonb language sql stable set search_path = '' as $$
  select case when away.off then jsonb_build_object('start', null, 'end', null, 'breaks', '[]'::jsonb)
  else jsonb_build_object(
    'start', ((p_day + (shift ->> 'start')::time) at time zone co.timezone),
    'end', ((p_day + (shift ->> 'end')::time) at time zone co.timezone),
    'breaks', coalesce((select jsonb_agg(jsonb_build_object(
      'start', ((p_day + (item ->> 'start')::time) at time zone co.timezone),
      'end', ((p_day + (item ->> 'end')::time) at time zone co.timezone)
    ) order by item ->> 'start') from jsonb_array_elements(shift -> 'breaks') item), '[]'::jsonb)
  ) end
  from public.company_members cm join public.companies co on co.id = cm.company_id
  cross join lateral (select cm.dispatch_shifts -> extract(isodow from p_day)::text as shift) rule
  cross join lateral (select exists (select 1 from public.member_time_off o
    where o.company_id = cm.company_id and o.user_id = cm.user_id
      and p_day between o.starts_on and o.ends_on) as off) away
  where cm.company_id = p_company and cm.user_id = p_worker and (shift is not null or away.off)
$$;

/* Everybody says when they are away themselves. An owner or an admin can say it for anybody. */
create function public.api_time_off_add(
  p_company_id uuid, p_actor_id uuid, p_worker_id uuid, p_from date, p_to date
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_id uuid;
  v_booked integer;
  v_first timestamptz;
  v_zone text;
begin
  select co.timezone into v_zone from public.companies co
  join public.company_members actor on actor.company_id = co.id and actor.user_id = p_actor_id and actor.deactivated_at is null
  join public.company_members worker on worker.company_id = co.id and worker.user_id = p_worker_id and worker.deactivated_at is null
  where co.id = p_company_id and (p_actor_id = p_worker_id or actor.role in ('owner', 'admin'));
  if not found then return '{"outcome": "not_found"}'; end if;

  insert into public.member_time_off(company_id, user_id, starts_on, ends_on, created_by_user_id)
  values (p_company_id, p_worker_id, p_from, p_to, p_actor_id) returning id into v_id;
  update public.companies set dispatch_revision = dispatch_revision + 1 where id = p_company_id;

  select count(*), min(b.starts_at) into v_booked, v_first
  from public.task_schedule_blocks b join public.tasks t on t.company_id = b.company_id and t.id = b.task_id
  where b.company_id = p_company_id and b.assignee_id = p_worker_id and b.ends_at > now()
    and b.starts_at >= p_from::timestamp at time zone v_zone
    and b.starts_at < (p_to + 1)::timestamp at time zone v_zone
    and t.deleted_at is null and public.task_done_at(t) is null;

  perform public.broadcast_number_scoped(jsonb_build_object('conversation_id', null), 'task.changed', p_company_id, null);
  return jsonb_build_object('outcome', 'ok', 'id', v_id, 'visits', v_booked,
    'first_visit', (v_first at time zone v_zone)::date);
end;
$$;

create function public.api_time_off_remove(p_company_id uuid, p_actor_id uuid, p_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_gone public.member_time_off%rowtype;
begin
  delete from public.member_time_off o
  where o.company_id = p_company_id and o.id = p_id and exists (
    select 1 from public.company_members actor
    where actor.company_id = p_company_id and actor.user_id = p_actor_id and actor.deactivated_at is null
      and (actor.user_id = o.user_id or actor.role in ('owner', 'admin')))
  returning * into v_gone;
  if not found then return '{"outcome": "not_found"}'; end if;
  update public.companies set dispatch_revision = dispatch_revision + 1 where id = p_company_id;
  perform public.broadcast_number_scoped(jsonb_build_object('conversation_id', null), 'task.changed', p_company_id, null);
  return jsonb_build_object('outcome', 'ok', 'assignee_id', v_gone.user_id, 'from', v_gone.starts_on, 'to', v_gone.ends_on);
end;
$$;

revoke all on function public.api_time_off_add(uuid, uuid, uuid, date, date),
  public.api_time_off_remove(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.api_time_off_add(uuid, uuid, uuid, date, date),
  public.api_time_off_remove(uuid, uuid, uuid) to service_role;

do $$
declare
  definition text := pg_get_functiondef('public.api_dispatch_read(uuid,uuid,date,integer,uuid)'::regprocedure);
  needle constant text := $old$'shifts', cm.dispatch_shifts,$old$;
begin
  if strpos(definition, needle) = 0 then raise exception 'Dispatch member projection changed'; end if;
  execute replace(definition, needle, needle || $new$
        'time_off', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'from', o.starts_on, 'to', o.ends_on)
            order by o.starts_on, o.ends_on, o.id)
          from public.member_time_off o where o.company_id = w.id and o.user_id = cm.user_id
            and o.ends_on >= least((now() at time zone w.timezone)::date, p_day)), '[]'::jsonb),$new$);
end;
$$;
