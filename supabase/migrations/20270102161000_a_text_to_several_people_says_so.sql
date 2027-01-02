-- A customer can text the crew and somebody else at once, such as their partner. The message kept
-- only who sent it, so it read like a private text and the answer reached one of them.

set lock_timeout = '5s';
alter table public.messages add column also_to text[];
comment on column public.messages.also_to is
  'Who else a received text went to, as phone numbers. Null for a text to this number alone.';
-- Every row from before is null, so nothing needs a scan while the table is locked.
alter table public.messages add constraint messages_also_to_received
  check (also_to is null or (direction = 'inbound' and cardinality(also_to) between 1 and 20)) not valid;

-- In one transaction with the message, so the event about it never arrives before the others.
create function public.thread_inbound_message(
  p_company_id uuid, p_phone_number_id uuid, p_from_e164 text, p_body text, p_telnyx_message_id text,
  p_timezone text, p_email_limit integer, p_push_limit integer, p_notify_emergency boolean,
  p_notify_media_count integer, p_occurred_at timestamptz, p_also_to text[],
  p_notify_opt_out_hint boolean default false, p_reaction jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_result jsonb := public.thread_inbound_message(
    p_company_id, p_phone_number_id, p_from_e164, p_body, p_telnyx_message_id, p_timezone,
    p_email_limit, p_push_limit, p_notify_emergency, p_notify_media_count, p_occurred_at,
    p_notify_opt_out_hint, p_reaction);
begin
  update public.messages set also_to = p_also_to
   where id = (v_result ->> 'message_id')::uuid and company_id = p_company_id
     and direction = 'inbound' and purged_at is null and also_to is distinct from p_also_to
     and cardinality(p_also_to) between 1 and 20;
  return v_result;
end;
$$;
revoke all on function public.thread_inbound_message(
  uuid, uuid, text, text, text, text, integer, integer, boolean, integer, timestamptz, text[], boolean, jsonb
) from public, anon, authenticated;
grant execute on function public.thread_inbound_message(
  uuid, uuid, text, text, text, text, integer, integer, boolean, integer, timestamptz, text[], boolean, jsonb
) to service_role;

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

-- A text deleted for good keeps nobody's number.
select pg_temp.reword(
  'public.api_purge_trash_item(text,uuid,uuid,uuid,uuid[])',
  $old$set body = '', error_detail = null, purged_at = now(),$old$,
  $new$set body = '', also_to = null, error_detail = null, purged_at = now(),$new$);

-- A customer who is erased also leaves the texts somebody else sent to both.
select pg_temp.reword(
  'public.api_finish_customer_erasure(uuid,uuid)',
  $old$  update public.task_series set title = 'Removed',$old$,
  $new$  update public.messages m set also_to = case when m.conversation_id = any (conversation_ids) then null
      else nullif(array(select n from unnest(m.also_to) with ordinality t(n, at) where not (n = any (numbers)) order by at), '{}') end
   where m.company_id = p_company and m.also_to is not null
     and (m.conversation_id = any (conversation_ids) or m.also_to && numbers);
  update public.task_series set title = 'Removed',$new$);
-- And the webhooks that brought those texts, which are kept for a while.
select pg_temp.reword(
  'public.api_finish_customer_erasure(uuid,uuid)',
  $old$     and (w.payload #>> '{data,payload,id}' = any (provider_ids)$old$,
  $new$     and (w.payload #>> '{data,payload,id}' = any (provider_ids)
       or w.payload #> '{data,payload,cc}' ?| numbers and w.payload #>> '{data,payload,to,0,phone_number}' in (
         select number_e164 from public.phone_numbers where company_id = p_company)$new$);

reset lock_timeout;
drop function pg_temp.reword(regprocedure, text, text);
