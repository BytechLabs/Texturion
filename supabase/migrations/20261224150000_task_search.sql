-- What the Tasks search box looks through: the title, notes, address and customer
-- a person sees on the task.
create function public.task_search_text(t public.tasks)
returns text language sql stable set search_path = '' as $$
  select concat_ws(E'\n', t.title, t.description,
    concat_ws(', ', nullif(t.addr_street, ''), nullif(t.addr_city, '')),
    (select c.name from public.contacts c
      where c.company_id = t.company_id and c.deleted_at is null
        and c.id = coalesce(t.contact_id, (select v.contact_id from public.conversations v
          where v.company_id = t.company_id and v.id = t.conversation_id))))
$$;

revoke all on function public.task_search_text(public.tasks) from public, anon, authenticated;
grant execute on function public.task_search_text(public.tasks) to service_role;
