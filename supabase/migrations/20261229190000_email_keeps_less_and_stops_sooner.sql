-- What an email said is not needed to know whether it arrived, so its subject is no
-- longer kept, and the outcomes themselves go after two years. The function still takes
-- p_subject, because the server that is running now sends it.
update public.email_events set subject = null where subject is not null;
update public.webhook_events set payload = payload #- '{data,subject}'
 where provider = 'resend' and payload->'data' ? 'subject';

-- An address that somebody cleared stops again when it bounces again.
create or replace function public.record_email_event(
  p_email       text,
  p_event       text,
  p_occurred_at timestamptz,
  p_bounce_type text default null,
  p_resend_id   text default null,
  p_subject     text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $function$
declare
  v_email      text := lower(trim(p_email));
  v_suppress   text;
begin
  if v_email is null or v_email = '' then
    return jsonb_build_object('suppressed', false, 'reason', 'no_address');
  end if;

  insert into public.email_events
    (email, event, bounce_type, resend_email_id, occurred_at)
  values
    (v_email, p_event, p_bounce_type, p_resend_id, p_occurred_at);
  delete from public.email_events where occurred_at < now() - interval '2 years';

  -- A COMPLAINT is permanent, no exceptions. A PERMANENT bounce suppresses; a
  -- transient one does not — a full mailbox is not a dead address, and
  -- treating it as one silences a paying customer's crew over a bad week.
  if p_event = 'complained' then
    v_suppress := 'complaint';
  elsif p_event = 'bounced' and coalesce(lower(p_bounce_type), '') like 'permanent%' then
    v_suppress := 'hard_bounce';
  end if;

  if v_suppress is null then
    return jsonb_build_object('suppressed', false);
  end if;

  insert into public.email_suppressions (email, reason, first_seen_at, last_event_at)
  values (v_email, v_suppress, p_occurred_at, p_occurred_at)
  on conflict (email) do update
     set last_event_at = greatest(public.email_suppressions.last_event_at, p_occurred_at),
         -- A complaint outranks a bounce and always re-arms a cleared row:
         -- somebody who pressed "spam" after fixing a typo is still somebody we
         -- must stop mailing. A bounce re-arms it when it happened after the
         -- clearing, and an older one that arrives late doesn't.
         reason = case
                    when v_suppress = 'complaint' then 'complaint'
                    else public.email_suppressions.reason
                  end,
         cleared_at = case
                        when v_suppress = 'complaint'
                          or p_occurred_at > public.email_suppressions.cleared_at then null
                        else public.email_suppressions.cleared_at
                      end;

  return jsonb_build_object('suppressed', true, 'reason', v_suppress);
end;
$function$;

-- An emergency always emails the crew the first time in an hour, for the first 20 in a
-- day. After that its email follows the same limits as any other text. The push is unchanged.
create or replace function public.thread_inbound_message(
  p_company_id uuid,
  p_phone_number_id uuid,
  p_from_e164 text,
  p_body text,
  p_telnyx_message_id text,
  p_timezone text,
  p_email_limit integer,
  p_push_limit integer,
  p_notify_emergency boolean,
  p_notify_media_count integer,
  p_reaction jsonb default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_id uuid;
  v_state text;
  v_verdict jsonb;
  v_reply_users uuid[];
  v_emergency_claimed boolean := false;
  v_emergency_email boolean := false;
begin
  if p_reaction is null then
    v_result := public.thread_inbound_message(
      p_company_id, p_phone_number_id, p_from_e164, p_body, p_telnyx_message_id,
      p_timezone, p_email_limit, p_push_limit
    );
  else
    v_result := public.thread_inbound_message(
      p_company_id, p_phone_number_id, p_from_e164, p_body, p_telnyx_message_id,
      p_timezone, p_email_limit, p_push_limit, p_reaction
    );
    if v_result->>'notify_reason' = 'reaction' then
      return v_result;
    end if;
  end if;
  v_id := (v_result->>'message_id')::uuid;

  if (v_result->>'created')::boolean and p_notify_emergency then
    select (c.emergency_at is null or c.emergency_at <= now() - interval '1 hour')
      and not exists (
        select 1 from public.messages m
         where m.company_id = c.company_id and m.conversation_id = c.id
           and m.id <> v_id and m.created_at > now() - interval '1 hour'
           and m.crew_notify_verdict->>'emergency' = 'true'
      )
      into v_emergency_claimed
      from public.conversations c
     where c.id = (v_result->>'conversation_id')::uuid and c.company_id = p_company_id;

    v_emergency_email := v_emergency_claimed and (
      select count(*) < 20 from public.messages m
       where m.company_id = p_company_id and m.created_at > now() - interval '1 day'
         and m.crew_notify_verdict->>'emergency_claimed' = 'true'
    );
  end if;

  if (v_result->>'created')::boolean and not p_notify_emergency
     and v_result->>'notify_reason' = 'append'
     and not (v_result->>'notify_email')::boolean and not (v_result->>'notify_push')::boolean then
    select array_agg(distinct m.sent_by_user_id) into v_reply_users
      from public.conversations c
      join public.messages m on m.conversation_id = c.id and m.company_id = c.company_id
     where c.id = (v_result->>'conversation_id')::uuid and c.company_id = p_company_id
       and not c.is_spam and c.deleted_at is null
       and c.last_notified_at > now() - interval '15 minutes'
       and m.direction = 'outbound' and not m.automated and m.sent_by_user_id is not null
       and m.created_at > c.last_notified_at and m.deleted_at is null
       and m.status <> 'failed';
    if cardinality(v_reply_users) > 0 then
      v_result := v_result || jsonb_build_object('notify_push', true, 'notify_reason', 'reply');
      update public.conversations set last_notified_at = now()
       where id = (v_result->>'conversation_id')::uuid and company_id = p_company_id;
    end if;
  end if;

  if (v_result->>'created')::boolean and (
    p_notify_emergency or (v_result->>'notify_email')::boolean or (v_result->>'notify_push')::boolean
  ) then
    update public.messages
       set crew_notify_state = 'pending',
           crew_notify_verdict = jsonb_build_object(
             'allow_email', v_emergency_email or coalesce((v_result->>'notify_email')::boolean, false),
             'allow_push', p_notify_emergency or coalesce((v_result->>'notify_push')::boolean, false),
             'notify_reason', v_result->>'notify_reason',
             'emergency', p_notify_emergency,
             'emergency_claimed', v_emergency_claimed,
             'emergency_email', v_emergency_email,
             'reply_user_ids', v_reply_users,
             'media_count', p_notify_media_count
           )
     where id = v_id and company_id = p_company_id;
  end if;

  select crew_notify_state, crew_notify_verdict into v_state, v_verdict
    from public.messages
   where id = v_id and company_id = p_company_id;
  return v_result || jsonb_build_object(
    'crew_notify_state', v_state, 'crew_notify_verdict', v_verdict
  );
end
$$;
