-- ===========================================================================
-- #722: a text's status only moves forward along the message machine.
-- ===========================================================================
begin;

\set co  '\'72200000-0000-4000-8000-000000000101\''
\set own '\'72200000-0000-4000-8000-000000000102\''
\set cv  '\'72200000-0000-4000-8000-000000000103\''

insert into auth.users (id, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, aud, role)
values (:own, 'ml-own@test.local', '', now(), now(), now(), 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values (:co, 'Message Lifecycle Co', :own, 'US', '212', now(), 'active', 'pro');

insert into public.contacts (id, company_id, phone_e164, name)
values ('72200000-0000-4000-8000-000000000104', :co, '+12125559104', 'Lifecycle Customer');

insert into public.phone_numbers
  (id, company_id, provisioning_key, country, number_e164, status)
values ('72200000-0000-4000-8000-000000000105', :co, 'ml-line', 'US', '+12125550105', 'active');

insert into public.conversations (id, company_id, contact_id, phone_number_id, status, last_message_at)
values (:cv, :co, '72200000-0000-4000-8000-000000000104',
        '72200000-0000-4000-8000-000000000105', 'open', now());

insert into public.messages
  (id, company_id, conversation_id, direction, body, status, sent_by_user_id)
values ('72200000-0000-4000-8000-000000000110', :co, :cv, 'outbound', 'hi', 'queued', :own),
       ('72200000-0000-4000-8000-000000000111', :co, :cv, 'outbound', 'hi', 'failed', :own);

do $$
declare
  delivered uuid := '72200000-0000-4000-8000-000000000110';
  failed uuid := '72200000-0000-4000-8000-000000000111';
begin
  update public.messages set status = 'delivered' where id = delivered;
  -- A late `message.sent` replay.
  update public.messages set status = 'sent' where id = delivered;
  if (select status::text from public.messages where id = delivered) is distinct from 'delivered' then
    raise exception 'ML-1 FAILED: a late event moved a delivered text back';
  end if;

  update public.messages set status = 'queued' where id = failed;
  if (select status::text from public.messages where id = failed) is distinct from 'queued' then
    raise exception 'ML-2 FAILED: a retry could not re-queue a failed text';
  end if;
  raise notice 'ML PASSED: texts only move forward, and a failed one can be retried';
end $$;

do $$
declare
  v_company constant uuid := '72200000-0000-4000-8000-000000000101';
  v_owner constant uuid := '72200000-0000-4000-8000-000000000102';
  v_conversation constant uuid := '72200000-0000-4000-8000-000000000103';
  v_message constant uuid := '72200000-0000-4000-8000-000000000111';
  v_failure_at timestamptz;
begin
  update public.messages set status = 'failed', error_code = 'send_interrupted'
   where id = v_message;
  select last_outbound_failed_at into v_failure_at
    from public.conversations where id = v_conversation;
  if v_failure_at is null then
    raise exception 'A failed outbound did not mark its thread';
  end if;

  if (select (item->>'last_outbound_failed_at')::timestamptz
        from public.api_list_conversations(v_company, v_owner, 10) as listed(item)
       where item->>'id' = v_conversation::text) is distinct from v_failure_at then
    raise exception 'The inbox row did not include the failed-send marker';
  end if;

  update public.messages set status = 'queued' where id = v_message;
  if (select last_outbound_failed_at from public.conversations where id = v_conversation)
      is distinct from v_failure_at then
    raise exception 'Queuing a retry cleared the failed-send marker';
  end if;
  update public.messages set telnyx_message_id = 'test-retried-message' where id = v_message;
  if (select last_outbound_failed_at from public.conversations where id = v_conversation) is not null then
    raise exception 'Carrier acceptance did not clear the failed-send marker';
  end if;
end $$;

-- A failed text that is deleted takes its warning along, and Undo brings it back.
do $$
declare
  v_company constant uuid := '72200000-0000-4000-8000-000000000101';
  v_owner constant uuid := '72200000-0000-4000-8000-000000000102';
  v_conversation constant uuid := '72200000-0000-4000-8000-000000000103';
  v_older constant uuid := '72200000-0000-4000-8000-000000000112';
  v_newer constant uuid := '72200000-0000-4000-8000-000000000113';
begin
  insert into public.messages
    (id, company_id, conversation_id, direction, body, status, sent_by_user_id, created_at)
  values (v_older, v_company, v_conversation, 'outbound', 'hi', 'queued', v_owner, now() + interval '1 minute'),
         (v_newer, v_company, v_conversation, 'outbound', 'hi', 'queued', v_owner, now() + interval '2 minutes');
  update public.messages set status = 'failed' where id in (v_older, v_newer);

  update public.messages set deleted_at = now() where id = v_newer;
  if (select last_outbound_failed_at from public.conversations where id = v_conversation)
      is distinct from now() + interval '1 minute' then
    raise exception 'The other failed text lost its warning';
  end if;
  update public.messages set deleted_at = now() where id = v_older;
  if (select last_outbound_failed_at from public.conversations where id = v_conversation) is not null then
    raise exception 'A deleted failed text left its warning behind';
  end if;
  update public.messages set deleted_at = null where id = v_newer;
  if (select last_outbound_failed_at from public.conversations where id = v_conversation)
      is distinct from now() + interval '2 minutes' then
    raise exception 'Undo did not bring the warning back';
  end if;

  -- One that went out later settles it, also once that one is deleted.
  insert into public.messages
    (company_id, conversation_id, direction, body, status, sent_by_user_id, telnyx_message_id, created_at)
  values (v_company, v_conversation, 'outbound', 'hi', 'sent', v_owner, 'test-later-text', now() + interval '3 minutes');
  update public.messages set deleted_at = now()
   where conversation_id = v_conversation and telnyx_message_id = 'test-later-text';
  update public.messages set deleted_at = now() where id = v_newer;
  update public.messages set deleted_at = null where id = v_newer;
  if (select last_outbound_failed_at from public.conversations where id = v_conversation) is not null then
    raise exception 'An old failure came back although a later text went out';
  end if;
end $$;

rollback;
