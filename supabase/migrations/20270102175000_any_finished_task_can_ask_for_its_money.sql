-- D345: money can be asked for a task that was never quoted, and the task then says where it stands.
alter table public.payment_requests
  add column task_id uuid references public.tasks (id) on delete set null;
select public.keep_in_company('public.payment_requests');
create index payment_requests_task_idx on public.payment_requests (task_id) where task_id is not null;
comment on column public.payment_requests.task_id is 'The finished task this asks for, when no quote says it already.';

-- An amount for other work says so now, and no longer counts for a quote of the same customer.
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
select pg_temp.reword('public.api_work_to_bill(uuid, uuid, uuid)',
  'p.quote_id is null and p.created_at >= q.decided_at',
  'p.quote_id is null and (p.task_id is null or p.task_id = t.id) and p.created_at >= q.decided_at');
drop function pg_temp.reword(regprocedure, text, text);
