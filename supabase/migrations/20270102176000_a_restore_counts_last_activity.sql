-- [D334] After a restore, and after taking one back, a customer's last activity is counted
-- again from their conversations. The automatic reaction that keeps it is off while a restore
-- writes, so somebody whose conversations came back was listed as if nobody had ever written.
create function restore.count_activity(p_company uuid) returns void
language sql set search_path = '' as $$
  update public.contacts ct set last_activity_at = a.latest
    from (select c.id, max(v.last_message_at) as latest
            from public.contacts c
            left join public.conversations v on v.company_id = c.company_id and v.contact_id = c.id and v.deleted_at is null
           where c.company_id = p_company group by c.id) a
   where ct.id = a.id and ct.last_activity_at is distinct from a.latest;
$$;
revoke all on function restore.count_activity(uuid) from public, anon, authenticated, service_role;

-- Changed in place, so the rest of both stays as it is today.
do $$
declare
  f regprocedure;
  v_text text;
  v_was constant text := 'perform restore.tell_lou(p_run);';
begin
  foreach f in array array['restore.apply(uuid)', 'restore.undo(uuid)']::regprocedure[] loop
    v_text := pg_get_functiondef(f);
    if (length(v_text) - length(replace(v_text, v_was, ''))) / length(v_was) <> 1 then
      raise exception '% does not hold the expected line once', f;
    end if;
    execute replace(v_text, v_was, v_was || E'\n  perform restore.count_activity(v_run.company_id);');
  end loop;
end $$;
