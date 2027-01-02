-- Somebody told a customer when they'd be there, and then pushed the visit back without telling them (D313).
-- This writes the text about the new time again, for somebody to press Send on. One that still waits is that text.
create function public.api_offer_late_text(
  p_company_id uuid, p_user_id uuid, p_task_id uuid, p_clock_timezone text, p_clock_source text
) returns jsonb language plpgsql set search_path to '' as $$
declare
  v_task public.tasks;
  v_waiting public.scheduled_messages;
begin
  -- Two people who press it at once are asked about one text.
  select * into v_task from public.tasks where company_id = p_company_id and id = p_task_id and deleted_at is null for update;
  if not found or public.task_done_at(v_task) is not null or not exists (
    select 1 from public.conversations cv where cv.company_id = p_company_id and cv.id = v_task.conversation_id
      and public.member_may_text_from(p_company_id, p_user_id, cv.phone_number_id)
  ) then return '[]'; end if;

  select * into v_waiting from public.scheduled_messages
   where company_id = p_company_id and task_id = p_task_id and origin = 'correction'
     and status in ('pending', 'held') and expires_at > now();
  if not found then
    perform public.queue_visit_text(v_task, p_user_id, now(), p_clock_timezone, p_clock_source);
    update public.scheduled_messages s
       set body = public.late_visit_words(co.name, v_task.visit_at, s.clock_timezone, coalesce(c.locale, co.locale, 'en') like 'fr%')
      from public.companies co
        join public.conversations cv on cv.company_id = co.id and cv.id = v_task.conversation_id
        left join public.contacts c on c.company_id = cv.company_id and c.id = cv.contact_id
     where co.id = p_company_id and s.company_id = p_company_id and s.task_id = p_task_id
       and s.origin = 'correction' and s.status = 'held' and s.created_at = now()
    returning s.* into v_waiting;
  end if;
  return public.texts_offered(p_company_id, p_user_id, array[v_waiting.id]);
end;
$$;
revoke all on function public.api_offer_late_text(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.api_offer_late_text(uuid, uuid, uuid, text, text) to service_role;
