-- A workspace can be shut for a week and open on one day of it. Everything that
-- answers calls and texts goes by that one day (`exceptionFor` in the shared
-- package). The planner and repeating visits took whichever was entered first,
-- and the reminder about a customer nobody answered saw no dates at all.

-- What the workspace said about that date: the shortest range that covers it, and of two the same the earlier entry.
create function public.dispatch_day_exception(p_exceptions jsonb, p_day date) returns jsonb
language sql immutable set search_path to '' as $$
  select item from jsonb_array_elements(p_exceptions) with ordinality entries(item, place)
  where p_day::text between item ->> 'from' and item ->> 'to'
  order by (item ->> 'to')::date - (item ->> 'from')::date, place
  limit 1
$$;
revoke all on function public.dispatch_day_exception(jsonb, date) from public, anon, authenticated;
grant execute on function public.dispatch_day_exception(jsonb, date) to service_role;

create function pg_temp.reword(p_name regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_body text := pg_get_functiondef(p_name);
begin
  if strpos(v_body, p_old) = 0 then raise exception '% no longer has the text this changes', p_name; end if;
  execute replace(v_body, p_old, p_new);
end $$;

select pg_temp.reword('public.dispatch_day_closed(uuid, date)',
  $old$left join lateral (
    select item as entry from jsonb_array_elements(co.business_hours_exceptions) item
    where p_day::text between item ->> 'from' and item ->> 'to' limit 1
  ) away on true$old$,
  $new$cross join lateral (
    select public.dispatch_day_exception(co.business_hours_exceptions, p_day) as entry
  ) away$new$);

select pg_temp.reword('public.api_dispatch_read(uuid, uuid, date, integer, uuid)',
  $old$left join lateral (
      select item as entry from jsonb_array_elements(w.business_hours_exceptions) item
      where (p_day + n)::text between item ->> 'from' and item ->> 'to'
      limit 1
    ) e on true$old$,
  $new$cross join lateral (
      select public.dispatch_day_exception(w.business_hours_exceptions, p_day + n) as entry
    ) e$new$);

select pg_temp.reword('public.api_due_lead_chases(timestamptz, integer, integer)',
  $old$'business_hours',   co.business_hours$old$,
  $new$'business_hours',   co.business_hours,
             'business_hours_exceptions', co.business_hours_exceptions$new$);

drop function pg_temp.reword(regprocedure, text, text);
