-- A text that went to several people: 20270102161000_a_text_to_several_people_says_so.sql (D339).
--
--   AT-1  a received text keeps who else it went to, and a redelivery changes nothing
--   AT-2  a text to this number alone keeps nobody, and a sent one can't name anybody
--   AT-3  erasing a customer takes their number out of texts somebody else sent, and their webhooks
--   AT-4  deleting the text for good takes the numbers with it
--
-- One transaction, rolled back. Fixtures use a '9a' id prefix.

\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values ('9a000000-0000-4000-8000-00000000000a'::uuid, 'at-owner@test.local');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, subscription_status)
values ('9a000000-0000-4000-8000-0000000000c1', 'Group Co', '9a000000-0000-4000-8000-00000000000a', 'US', '415', now(), 'active');
insert into public.company_members (company_id, user_id, role)
values ('9a000000-0000-4000-8000-0000000000c1', '9a000000-0000-4000-8000-00000000000a', 'owner');
insert into public.phone_numbers (id, company_id, number_e164, status, country, provisioning_key)
values ('9a000000-0000-4000-8000-0000000000f1', '9a000000-0000-4000-8000-0000000000c1', '+14155550651', 'active', 'US', 'at-1');
insert into public.contacts (id, company_id, phone_e164, name)
values ('9a000000-0000-4000-8000-0000000000a2', '9a000000-0000-4000-8000-0000000000c1', '+14155550653', 'Dana Sample');

create function pg_temp.receive(p_id text, p_also text[]) returns uuid language sql as $$
  select (public.thread_inbound_message(
    p_company_id => '9a000000-0000-4000-8000-0000000000c1', p_phone_number_id => '9a000000-0000-4000-8000-0000000000f1',
    p_from_e164 => '+14155550652', p_body => 'We both want to be there', p_telnyx_message_id => p_id,
    p_timezone => null, p_email_limit => 200, p_push_limit => 200, p_notify_emergency => false,
    p_notify_media_count => 0, p_occurred_at => now(), p_also_to => p_also) ->> 'message_id')::uuid
$$;

do $$
declare
  v_both constant text[] := array['+14155550653', '+14155550654'];
  v_co constant uuid := '9a000000-0000-4000-8000-0000000000c1';
  v_first uuid := pg_temp.receive('at-1', v_both);
  v_alone uuid := pg_temp.receive('at-2', null);
  v_only_dana uuid := pg_temp.receive('at-3', array['+14155550653']);
begin
  if (select also_to from public.messages where id = v_first) is distinct from v_both
     or pg_temp.receive('at-1', v_both) is distinct from v_first then
    raise exception 'AT-1 FAILED: the others were not kept';
  end if;
  raise notice 'AT-1 PASSED: a received text keeps who else it went to';

  if (select also_to from public.messages where id = v_alone) is not null then
    raise exception 'AT-2 FAILED: a private text names somebody';
  end if;
  begin
    insert into public.messages (company_id, conversation_id, direction, body, status, also_to)
    select v_co, conversation_id, 'outbound', 'x', 'sent', v_both from public.messages where id = v_first;
    raise exception 'AT-2 FAILED: a sent text named others';
  exception when check_violation then null;
  end;
  raise notice 'AT-2 PASSED: only a received text names others';

  insert into public.webhook_events (provider, event_id, event_type, payload, processed_at)
  select 'telnyx', entry.id, 'message.received', jsonb_build_object('data', jsonb_build_object('payload', jsonb_build_object(
    'id', entry.id, 'to', jsonb_build_array(jsonb_build_object('phone_number', entry.line)), 'cc', to_jsonb(v_both)))), now()
    from (values ('at-ours', '+14155550651'), ('at-theirs', '+14155550699')) entry(id, line);

  update public.contacts set erasure_started_at = now(), erasure_requested_by = '9a000000-0000-4000-8000-00000000000a',
         deleted_at = now(), updated_by_user_id = '9a000000-0000-4000-8000-00000000000a'
   where id = '9a000000-0000-4000-8000-0000000000a2';
  if not public.api_finish_customer_erasure(v_co, '9a000000-0000-4000-8000-0000000000a2') then
    raise exception 'AT-3 FAILED: the erasure did not finish';
  end if;
  if (select also_to from public.messages where id = v_first) is distinct from array['+14155550654']
     or (select also_to from public.messages where id = v_only_dana) is not null then
    raise exception 'AT-3 FAILED: an erased number is still on a text';
  end if;
  if (select payload from public.webhook_events where event_id = 'at-ours') is distinct from '{}'::jsonb
     or (select payload from public.webhook_events where event_id = 'at-theirs') = '{}'::jsonb then
    raise exception 'AT-3 FAILED: the wrong webhooks were emptied';
  end if;
  raise notice 'AT-3 PASSED: an erased customer leaves the texts of others';

  update public.messages set deleted_at = now() where id = v_first;
  perform public.api_purge_trash_item(p_kind => 'message', p_id => v_first, p_company_id => v_co,
    p_actor => '9a000000-0000-4000-8000-00000000000a');
  if (select also_to from public.messages where id = v_first) is not null then
    raise exception 'AT-4 FAILED: a purged text kept a number';
  end if;
  raise notice 'AT-4 PASSED: a text deleted for good keeps nobody''s number';
end $$;

rollback;
