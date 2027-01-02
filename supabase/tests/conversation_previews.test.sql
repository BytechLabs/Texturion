-- ===========================================================================
-- What a conversation last said, as the inbox and "For you" show it: who on the
-- crew texted, and the customer's own words in front of our automatic answer.
-- One transaction, rolled back. Ids start with "ca".
-- ===========================================================================
begin;

insert into auth.users (id, email) values
  ('ca000000-0000-4000-8000-000000000001', 'dana-previews@test.local'),
  ('ca000000-0000-4000-8000-000000000002', 'sam-previews@test.local'),
  ('ca000000-0000-4000-8000-000000000003', 'nobody-previews@test.local');
update public.profiles set display_name = 'Dana Whitfield' where user_id = 'ca000000-0000-4000-8000-000000000001';
update public.profiles set display_name = ' Sam Rivera' where user_id = 'ca000000-0000-4000-8000-000000000002';
update public.profiles set display_name = '' where user_id = 'ca000000-0000-4000-8000-000000000003';

insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('ca000000-0000-4000-8000-0000000000c1', 'Preview Plumbing', 'ca000000-0000-4000-8000-000000000001', 'US', '415', now()),
  ('ca000000-0000-4000-8000-0000000000c2', 'Another business', 'ca000000-0000-4000-8000-000000000001', 'US', '415', now());
insert into public.phone_numbers (id, company_id, status, provisioning_key, country, number_e164) values
  ('ca000000-0000-4000-8000-0000000000b1', 'ca000000-0000-4000-8000-0000000000c1', 'active', 'ca-key-1', 'US', '+14155550812');
insert into public.contacts (id, company_id, name, phone_e164) values
  ('ca000000-0000-4000-8000-0000000000e1', 'ca000000-0000-4000-8000-0000000000c1', 'Maria Lopez', '+14155550811');
insert into public.conversations (id, company_id, contact_id, phone_number_id, status) values
  ('ca000000-0000-4000-8000-0000000000d1', 'ca000000-0000-4000-8000-0000000000c1', 'ca000000-0000-4000-8000-0000000000e1',
   'ca000000-0000-4000-8000-0000000000b1', 'open');

create function pg_temp.say(p_direction text, p_body text, p_by text, p_at text, p_automated boolean default false)
returns uuid language sql as $$
  insert into public.messages (company_id, conversation_id, direction, body, status, sent_by_user_id, automated, automation, created_at)
  values ('ca000000-0000-4000-8000-0000000000c1', 'ca000000-0000-4000-8000-0000000000d1', p_direction::public.message_direction, p_body,
          case p_direction when 'outbound' then 'delivered' when 'inbound' then 'received' end::public.message_status,
          p_by::uuid, p_automated, case when p_automated then 'away_reply' end, ('2026-12-01 ' || p_at || '+00')::timestamptz)
  returning id
$$;
create function pg_temp.line(p_reader text, p_company text default 'ca000000-0000-4000-8000-0000000000c1')
returns jsonb language sql as $$
  select last_message from public.conversation_previews(p_company::uuid, p_reader::uuid, array['ca000000-0000-4000-8000-0000000000d1']::uuid[])
$$;

do $$
declare
  dana constant text := 'ca000000-0000-4000-8000-000000000001';
  sam constant text := 'ca000000-0000-4000-8000-000000000002';
  nameless constant text := 'ca000000-0000-4000-8000-000000000003';
  v jsonb;
  v_photo uuid;
begin
  if exists (select 1 from public.conversation_previews('ca000000-0000-4000-8000-0000000000c1', dana::uuid,
               array['ca000000-0000-4000-8000-0000000000d1']::uuid[])) then
    raise exception 'CP-1: a conversation where nothing was said has no line';
  end if;

  perform pg_temp.say('outbound', 'On my way', sam, '09:00');
  v := pg_temp.line(dana);
  if v ->> 'body' is distinct from 'On my way' or v ->> 'sent_by_name' is distinct from 'Sam Rivera' then
    raise exception 'CP-2: the colleague who texted is named: %', v;
  end if;
  if pg_temp.line(sam) -> 'sent_by_name' is distinct from 'null'::jsonb then
    raise exception 'CP-3: to Sam it is their own text: %', pg_temp.line(sam);
  end if;
  if pg_temp.line(dana, 'ca000000-0000-4000-8000-0000000000c2') is not null then
    raise exception 'CP-4: another business reads this conversation';
  end if;

  perform pg_temp.say('outbound', 'Parts are here', nameless, '09:10');
  if pg_temp.line(dana) ->> 'sent_by_name' is distinct from '' then
    raise exception 'CP-5: a colleague without a name is still not the reader: %', pg_temp.line(dana);
  end if;

  perform pg_temp.say('note', 'Gate code is 4521', sam, '09:20');
  if pg_temp.line(dana) ->> 'direction' is distinct from 'note' or pg_temp.line(dana) -> 'sent_by_name' is distinct from 'null'::jsonb then
    raise exception 'CP-6: a note is no text to the customer: %', pg_temp.line(dana);
  end if;

  perform pg_temp.say('inbound', 'The sink is leaking', null, '10:00');
  perform pg_temp.say('outbound', 'We are closed today', sam, '10:01', true);
  v := pg_temp.line(dana);
  if v ->> 'body' is distinct from 'The sink is leaking' or v -> 'sent_by_name' is distinct from 'null'::jsonb then
    raise exception 'CP-7: what they wrote stands in front of our automatic answer: %', v;
  end if;
  v := (select row -> 'last_message' from public.api_list_conversations('ca000000-0000-4000-8000-0000000000c1', dana::uuid, 10) row);
  if v is distinct from pg_temp.line(dana) then
    raise exception 'CP-8: the inbox shows another line than "For you": %', v;
  end if;

  perform pg_temp.say('outbound', 'Your visit is tomorrow', sam, '12:00', true);
  v := pg_temp.line(dana);
  if v ->> 'automated' is distinct from 'true' or v -> 'sent_by_name' is distinct from 'null'::jsonb then
    raise exception 'CP-9: nobody on the crew sent an automatic text: %', v;
  end if;

  v_photo := pg_temp.say('inbound', '', null, '13:00');
  insert into public.message_attachments (message_id, company_id, storage_path, content_type, size_bytes) values
    (v_photo, 'ca000000-0000-4000-8000-0000000000c1', 'ca/1.pdf', 'application/pdf', 10),
    (v_photo, 'ca000000-0000-4000-8000-0000000000c1', 'ca/1.jpg', 'image/jpeg', 10);
  v := pg_temp.line(dana);
  if v ->> 'attachment_kind' is distinct from 'image' or v ->> 'attachment_count' is distinct from '2' then
    raise exception 'CP-10: a line says what came with it: %', v;
  end if;

  update public.messages set deleted_at = now() where id = v_photo;
  if pg_temp.line(dana) ->> 'body' is distinct from 'Your visit is tomorrow' then
    raise exception 'CP-11: a text in the trash is still shown: %', pg_temp.line(dana);
  end if;
  if has_function_privilege('authenticated', 'public.conversation_previews(uuid, uuid, uuid[])', 'execute') then
    raise exception 'CP-12: a signed-in person can read every line';
  end if;
end $$;

rollback;
