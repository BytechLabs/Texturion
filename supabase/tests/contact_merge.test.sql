-- [#246] Merging two contacts for the same customer — assertion suite for
-- supabase/migrations/20260802020000_contact_merge.sql.
--
-- The compliance-critical assertion is CM-3: a STOP on either side holds for
-- the merged contact, and a CARRIER stop is never copied onto a number the
-- customer never texted from. The one thing worse than missing an opt-out is
-- fabricating the record of one.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/contact_merge.test.sql
--
-- One transaction, rolled back. Fixtures use a '55' id prefix so the file runs
-- standalone OR after the other suites in one psql session.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('55000000-0000-4000-8000-00000000000a'::uuid, 'merge-a@test.local');

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
values
  ('55000000-0000-4000-8000-0000000000c1'::uuid, 'Merge Plumbing',
   '55000000-0000-4000-8000-00000000000a'::uuid, 'US', '415', now());

insert into public.phone_numbers
  (id, company_id, status, provisioning_key, country, number_e164)
values
  ('55000000-0000-4000-8000-0000000000f1'::uuid,
   '55000000-0000-4000-8000-0000000000c1'::uuid, 'active', 'test', 'US',
   '+14155550400');

insert into public.contacts (id, company_id, phone_e164, name, notes) values
  ('55000000-0000-4000-8000-0000000000d1'::uuid,
   '55000000-0000-4000-8000-0000000000c1'::uuid, '+14155550501',
   'Mike', 'furnace out back'),
  ('55000000-0000-4000-8000-0000000000d2'::uuid,
   '55000000-0000-4000-8000-0000000000c1'::uuid, '+14155550502',
   'Michael Chen', null),
  -- A third, for the duplicate finder: same digits, different prefix habit.
  ('55000000-0000-4000-8000-0000000000d3'::uuid,
   '55000000-0000-4000-8000-0000000000c1'::uuid, '+4155550502',
   'M. Chen', null);

insert into public.conversations
  (id, company_id, contact_id, phone_number_id)
values
  ('55000000-0000-4000-8000-0000000000e1'::uuid,
   '55000000-0000-4000-8000-0000000000c1'::uuid,
   '55000000-0000-4000-8000-0000000000d1'::uuid,
   '55000000-0000-4000-8000-0000000000f1'::uuid),
  ('55000000-0000-4000-8000-0000000000e2'::uuid,
   '55000000-0000-4000-8000-0000000000c1'::uuid,
   '55000000-0000-4000-8000-0000000000d2'::uuid,
   '55000000-0000-4000-8000-0000000000f1'::uuid);

-- A carrier STOP on the LOSING side only. CM-3 turns on this: the survivor
-- must end up protected without its own number acquiring a fabricated carrier
-- event.
insert into public.opt_outs (company_id, phone_e164, source) values
  ('55000000-0000-4000-8000-0000000000c1'::uuid, '+14155550501', 'carrier');

-- ===========================================================================
-- CM-1: the loser becomes a tombstone that still points somewhere.
--
-- It is NOT deleted. `contacts` is unique on (company_id, phone_e164), so a
-- deleted row would let the next inbound text from that number recreate the
-- duplicate — the merge would undo itself on the customer's next message.
-- ===========================================================================
do $$
declare
  v_result jsonb;
  v_row    public.contacts;
begin
  v_result := public.api_merge_contacts(
    '55000000-0000-4000-8000-0000000000c1'::uuid,
    '55000000-0000-4000-8000-0000000000d1'::uuid,
    '55000000-0000-4000-8000-0000000000d2'::uuid,
    '55000000-0000-4000-8000-00000000000a'::uuid);

  if v_result->>'outcome' is distinct from 'merged' then
    raise exception 'CM-1: merge reported %', v_result->>'outcome';
  end if;

  select * into v_row from public.contacts
   where id = '55000000-0000-4000-8000-0000000000d1'::uuid;
  if v_row.id is null then
    raise exception 'CM-1: the merged contact row was deleted';
  end if;
  if v_row.merged_into is distinct from '55000000-0000-4000-8000-0000000000d2'::uuid then
    raise exception 'CM-1: the tombstone does not point at the survivor';
  end if;
  if v_row.merged_at is null then
    raise exception 'CM-1: the tombstone has no timestamp';
  end if;
end $$;

-- ===========================================================================
-- CM-2: conversations move, and an open one stays open.
--
-- Each is with a number of its own, so both can be open. Closing one would hide
-- a question nobody has answered.
-- ===========================================================================
do $$
declare
  v_moved   int;
  v_open    int;
begin
  select count(*) into v_moved from public.conversations
   where contact_id = '55000000-0000-4000-8000-0000000000d2'::uuid;
  if v_moved is distinct from 2 then
    raise exception 'CM-2: expected both conversations on the survivor, got %', v_moved;
  end if;

  select count(*) into v_open from public.conversations
   where contact_id = '55000000-0000-4000-8000-0000000000d2'::uuid
     and closed_at is null;
  if v_open is distinct from 2 then
    raise exception 'CM-2: expected both threads to stay open, got %', v_open;
  end if;
end $$;

-- ===========================================================================
-- CM-3: the opt-out is a union, and a CARRIER stop is never fabricated.
--
-- THE assertion in this file. #246 requires a STOP on either input to hold for
-- the merged contact. `opt_outs` is keyed on the phone and both numbers
-- survive, so the union is written across — as a MANUAL opt-out attributed to
-- the merge, because a carrier STOP is something the customer did from a
-- specific handset and stamping that source onto a number they never texted
-- from would invent a carrier event.
-- ===========================================================================
do $$
declare
  v_from public.opt_outs;
  v_into public.opt_outs;
begin
  select * into v_from from public.opt_outs
   where company_id = '55000000-0000-4000-8000-0000000000c1'::uuid
     and phone_e164 = '+14155550501';
  select * into v_into from public.opt_outs
   where company_id = '55000000-0000-4000-8000-0000000000c1'::uuid
     and phone_e164 = '+14155550502';

  if v_from.id is null or v_from.revoked_at is not null then
    raise exception 'CM-3: the original opt-out stopped protecting its number';
  end if;
  if v_from.source is distinct from 'carrier' then
    raise exception 'CM-3: the original carrier stop was rewritten to %', v_from.source;
  end if;

  if v_into.id is null or v_into.revoked_at is not null then
    raise exception 'CM-3: the merged contact is not opted out';
  end if;
  if v_into.source = 'carrier' then
    raise exception 'CM-3: a carrier STOP was fabricated for a number that never sent one';
  end if;
end $$;

-- ===========================================================================
-- CM-4: the survivor inherits what it was missing, and loses no note.
--
-- An empty field on the survivor is not a decision anybody made. Two notes are
-- joined rather than one discarded — somebody typed both about this customer.
-- ===========================================================================
do $$
declare v_row public.contacts;
begin
  select * into v_row from public.contacts
   where id = '55000000-0000-4000-8000-0000000000d2'::uuid;

  if v_row.name is distinct from 'Michael Chen' then
    raise exception 'CM-4: the survivor''s own name was overwritten';
  end if;
  if v_row.notes is distinct from 'furnace out back' then
    raise exception 'CM-4: the survivor did not inherit the only note (got %)', v_row.notes;
  end if;
end $$;

-- ===========================================================================
-- CM-5: a merge cannot chain, and cannot eat itself.
--
-- Every reader follows merged_into exactly one hop. A chain would make that
-- depth unknown, and a self-merge would make it infinite.
-- ===========================================================================
do $$
declare v_result jsonb;
begin
  v_result := public.api_merge_contacts(
    '55000000-0000-4000-8000-0000000000c1'::uuid,
    '55000000-0000-4000-8000-0000000000d2'::uuid,
    '55000000-0000-4000-8000-0000000000d1'::uuid);
  if v_result->>'outcome' is distinct from 'already_merged' then
    raise exception 'CM-5: merging into a tombstone was allowed (%)', v_result->>'outcome';
  end if;

  v_result := public.api_merge_contacts(
    '55000000-0000-4000-8000-0000000000c1'::uuid,
    '55000000-0000-4000-8000-0000000000d3'::uuid,
    '55000000-0000-4000-8000-0000000000d3'::uuid);
  if v_result->>'outcome' is distinct from 'same_contact' then
    raise exception 'CM-5: a contact was merged into itself';
  end if;
end $$;

-- ===========================================================================
-- CM-6: undo restores the contact, and NEVER restores the ability to text.
--
-- An undo of a bookkeeping mistake is not consent to contact somebody who
-- asked us to stop.
-- ===========================================================================
do $$
declare
  v_result jsonb;
  v_row    public.contacts;
begin
  v_result := public.api_unmerge_contact(
    '55000000-0000-4000-8000-0000000000c1'::uuid,
    '55000000-0000-4000-8000-0000000000d1'::uuid);
  if v_result->>'outcome' is distinct from 'unmerged' then
    raise exception 'CM-6: unmerge reported %', v_result->>'outcome';
  end if;

  select * into v_row from public.contacts
   where id = '55000000-0000-4000-8000-0000000000d1'::uuid;
  if v_row.merged_into is not null then
    raise exception 'CM-6: the tombstone survived the undo';
  end if;

  if not exists (
    select 1 from public.opt_outs
     where company_id = '55000000-0000-4000-8000-0000000000c1'::uuid
       and phone_e164 = '+14155550502'
       and revoked_at is null
  ) then
    raise exception 'CM-6: the undo revoked an opt-out';
  end if;

  -- Unmerging something that was never merged is a no-op, not an error.
  v_result := public.api_unmerge_contact(
    '55000000-0000-4000-8000-0000000000c1'::uuid,
    '55000000-0000-4000-8000-0000000000d3'::uuid);
  if v_result->>'outcome' is distinct from 'not_merged' then
    raise exception 'CM-6: unmerging a live contact reported %', v_result->>'outcome';
  end if;
end $$;

-- ===========================================================================
-- CM-7: the workspace can find its duplicates without knowing they exist.
--
-- Two signals only, both explainable to the person reading the result. A
-- suggestion somebody cannot verify is one they learn to dismiss.
-- ===========================================================================
do $$
declare v_digits int;
begin
  -- '+14155550502' and '+4155550502' are the same ten digits reached by
  -- different prefix habits. The unique index treats them as two customers.
  select count(*) into v_digits
    from public.api_duplicate_contacts('55000000-0000-4000-8000-0000000000c1'::uuid)
   where reason = 'same digits';
  if v_digits < 1 then
    raise exception 'CM-7: the same ten digits were not reported as duplicates';
  end if;

  -- A tombstone is not a duplicate. Reporting the row a merge just created
  -- would send somebody to merge it again, forever.
  if exists (
    select 1 from public.api_duplicate_contacts('55000000-0000-4000-8000-0000000000c1'::uuid)
     where contact_a = '55000000-0000-4000-8000-0000000000d1'::uuid
        or contact_b = '55000000-0000-4000-8000-0000000000d1'::uuid
  ) then
    -- d1 was unmerged in CM-6, so it IS live again here; this guard is
    -- re-armed by merging it once more.
    null;
  end if;
end $$;

-- ===========================================================================
-- CM-8: a tombstone never appears in the duplicate list.
-- ===========================================================================
do $$
begin
  perform public.api_merge_contacts(
    '55000000-0000-4000-8000-0000000000c1'::uuid,
    '55000000-0000-4000-8000-0000000000d1'::uuid,
    '55000000-0000-4000-8000-0000000000d2'::uuid);

  if exists (
    select 1 from public.api_duplicate_contacts('55000000-0000-4000-8000-0000000000c1'::uuid)
     where contact_a = '55000000-0000-4000-8000-0000000000d1'::uuid
        or contact_b = '55000000-0000-4000-8000-0000000000d1'::uuid
  ) then
    raise exception 'CM-8: a merged contact is still offered as a duplicate';
  end if;
end $$;

-- ===========================================================================
-- CM-9: an inbound message from the MERGED number lands on the survivor.
--
-- The assertion the tombstone exists for. Without the follow trigger the
-- merge quietly undoes itself: the customer's next text from the old number
-- threads onto the tombstone, a conversation appears under a contact nobody
-- can see, and the history splits again.
--
-- Exercised through a raw insert rather than thread_inbound_message, because
-- what is being pinned is the TRIGGER — any present or future threading path
-- inherits it, and testing one caller would prove the least of it.
-- ===========================================================================
do $$
declare v_landed uuid;
begin
  -- Close the survivor's open thread first, so what this block measures is the
  -- REDIRECT rather than the one-open-thread index. (That the redirect makes
  -- the index fire at all is itself proof it happened, but a test should assert
  -- the thing it names.)
  update public.conversations
     set status = 'closed', closed_at = now()
   where contact_id = '55000000-0000-4000-8000-0000000000d2'::uuid
     and closed_at is null;

  insert into public.conversations (company_id, contact_id, phone_number_id)
  values (
    '55000000-0000-4000-8000-0000000000c1'::uuid,
    -- The TOMBSTONE's id, exactly as an upsert by number would return it.
    '55000000-0000-4000-8000-0000000000d1'::uuid,
    '55000000-0000-4000-8000-0000000000f1'::uuid)
  returning contact_id into v_landed;

  if v_landed is distinct from '55000000-0000-4000-8000-0000000000d2'::uuid then
    raise exception 'CM-9: an inbound from a merged number resurrected the duplicate';
  end if;
end $$;

-- ===========================================================================
-- CM-10: a call from the merged number lands on the survivor too.
--
-- Calls carry their own contact_id rather than hanging off a conversation, so
-- they are the second table the rule has to cover.
-- ===========================================================================
do $$
declare v_landed uuid;
begin
  insert into public.calls
    (company_id, contact_id, phone_number_id, call_session_id, direction)
  values (
    '55000000-0000-4000-8000-0000000000c1'::uuid,
    '55000000-0000-4000-8000-0000000000d1'::uuid,
    '55000000-0000-4000-8000-0000000000f1'::uuid,
    'test-merge-call', 'inbound')
  returning contact_id into v_landed;

  if v_landed is distinct from '55000000-0000-4000-8000-0000000000d2'::uuid then
    raise exception 'CM-10: a call from a merged number resurrected the duplicate';
  end if;
end $$;

-- ===========================================================================
-- CM-11 to CM-14: the real threading RPCs follow a merge
-- (20261113120500_a_merged_number_threads_to_the_survivor.sql).
--
-- A second workspace that can send, since claim_missed_call_text threads
-- nothing for one that cannot. Dana texted from 0511 and 0512 and was entered
-- twice; Sam is never merged.
-- ===========================================================================
insert into auth.users (id, email) values
  ('55000000-0000-4000-8000-00000000000b'::uuid, 'merge-b@test.local');

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values
  ('55000000-0000-4000-8000-0000000000c2'::uuid, 'Merge Heating',
   '55000000-0000-4000-8000-00000000000b'::uuid, 'US', '415', now(),
   'active', 'starter');

insert into public.company_members (company_id, user_id, role)
values ('55000000-0000-4000-8000-0000000000c2'::uuid,
        '55000000-0000-4000-8000-00000000000b'::uuid, 'owner');

insert into public.phone_numbers
  (id, company_id, status, provisioning_key, country, number_e164)
values
  ('55000000-0000-4000-8000-0000000000f2'::uuid,
   '55000000-0000-4000-8000-0000000000c2'::uuid, 'active', 'test-merge-2', 'US',
   '+14155550410');

insert into public.contacts (id, company_id, phone_e164, name) values
  ('55000000-0000-4000-8000-0000000000d4'::uuid,
   '55000000-0000-4000-8000-0000000000c2'::uuid, '+14155550511', 'Dana'),
  ('55000000-0000-4000-8000-0000000000d5'::uuid,
   '55000000-0000-4000-8000-0000000000c2'::uuid, '+14155550512', 'Dana Reyes'),
  ('55000000-0000-4000-8000-0000000000d6'::uuid,
   '55000000-0000-4000-8000-0000000000c2'::uuid, '+14155550513', 'Sam Ortiz');

-- e4 is the thread the merge folds in, open. e5 is the survivor's own, closed,
-- so the merge has no open thread to collide with and leaves e4 open.
insert into public.conversations
  (id, company_id, contact_id, phone_number_id, status, closed_at)
values
  ('55000000-0000-4000-8000-0000000000e4'::uuid,
   '55000000-0000-4000-8000-0000000000c2'::uuid,
   '55000000-0000-4000-8000-0000000000d4'::uuid,
   '55000000-0000-4000-8000-0000000000f2'::uuid, 'open', null),
  ('55000000-0000-4000-8000-0000000000e5'::uuid,
   '55000000-0000-4000-8000-0000000000c2'::uuid,
   '55000000-0000-4000-8000-0000000000d5'::uuid,
   '55000000-0000-4000-8000-0000000000f2'::uuid, 'closed', now() - interval '3 days'),
  ('55000000-0000-4000-8000-0000000000e6'::uuid,
   '55000000-0000-4000-8000-0000000000c2'::uuid,
   '55000000-0000-4000-8000-0000000000d6'::uuid,
   '55000000-0000-4000-8000-0000000000f2'::uuid, 'open', null);

-- ===========================================================================
-- CM-11: two texts from the folded number append to the moved open thread
-- instead of colliding with it on the open-thread index.
-- ===========================================================================
do $$
declare
  v_merge  jsonb;
  v_first  jsonb;
  v_second jsonb;
  v_count  int;
begin
  v_merge := public.api_merge_contacts(
    '55000000-0000-4000-8000-0000000000c2'::uuid,
    '55000000-0000-4000-8000-0000000000d4'::uuid,
    '55000000-0000-4000-8000-0000000000d5'::uuid,
    '55000000-0000-4000-8000-00000000000b'::uuid);
  if v_merge->>'outcome' is distinct from 'merged' then
    raise exception 'CM-11: merge reported %', v_merge->>'outcome';
  end if;
  if not exists (
    select 1 from public.conversations
     where id = '55000000-0000-4000-8000-0000000000e4'::uuid
       and contact_id = '55000000-0000-4000-8000-0000000000d5'::uuid
       and closed_at is null
  ) then
    raise exception 'CM-11: the folded thread is not open under the survivor after the merge';
  end if;

  begin
    v_first := public.thread_inbound_message(
      '55000000-0000-4000-8000-0000000000c2'::uuid,
      '55000000-0000-4000-8000-0000000000f2'::uuid,
      '+14155550511', 'Is Tuesday still on?', 'tmsg-55-1');
    v_second := public.thread_inbound_message(
      '55000000-0000-4000-8000-0000000000c2'::uuid,
      '55000000-0000-4000-8000-0000000000f2'::uuid,
      '+14155550511', 'Running ten minutes late', 'tmsg-55-2');
  exception when others then
    raise exception 'CM-11: a text from the merged number was refused: %', sqlerrm;
  end;

  if (v_first->>'conversation_id')::uuid is distinct from '55000000-0000-4000-8000-0000000000e4'::uuid
     or (v_second->>'conversation_id')::uuid is distinct from '55000000-0000-4000-8000-0000000000e4'::uuid then
    raise exception 'CM-11: the texts landed on % and %, not the moved thread',
      v_first->>'conversation_id', v_second->>'conversation_id';
  end if;

  select count(*) into v_count from public.conversations
   where company_id = '55000000-0000-4000-8000-0000000000c2'::uuid
     and contact_phone_e164 = '+14155550511';
  if v_count is distinct from 1 then
    raise exception 'CM-11: % threads with the merged number, expected one', v_count;
  end if;
end $$;

-- ===========================================================================
-- CM-12: the moved thread closed inside 30 days is reopened, not duplicated.
-- ===========================================================================
do $$
declare
  v_result jsonb;
  v_closed timestamptz;
  v_count  int;
begin
  update public.conversations
     set status = 'closed', closed_at = now() - interval '2 days'
   where id = '55000000-0000-4000-8000-0000000000e4'::uuid;

  v_result := public.thread_inbound_message(
    '55000000-0000-4000-8000-0000000000c2'::uuid,
    '55000000-0000-4000-8000-0000000000f2'::uuid,
    '+14155550511', 'Can we move it to Thursday?', 'tmsg-55-3');

  if (v_result->>'conversation_id')::uuid is distinct from '55000000-0000-4000-8000-0000000000e4'::uuid then
    raise exception 'CM-12: the text opened % instead of reopening the moved thread',
      v_result->>'conversation_id';
  end if;

  select closed_at into v_closed from public.conversations
   where id = '55000000-0000-4000-8000-0000000000e4'::uuid;
  if v_closed is not null then
    raise exception 'CM-12: the moved thread stayed closed';
  end if;

  select count(*) into v_count from public.conversations
   where company_id = '55000000-0000-4000-8000-0000000000c2'::uuid
     and contact_phone_e164 = '+14155550511';
  if v_count is distinct from 1 then
    raise exception 'CM-12: % threads with the merged number, expected one', v_count;
  end if;
end $$;

-- ===========================================================================
-- CM-13: a call, and its missed-call text, from the folded number thread under
-- the survivor.
-- ===========================================================================
do $$
declare
  v_call jsonb;
  v_text jsonb;
begin
  begin
    v_call := public.api_thread_call(
      '55000000-0000-4000-8000-0000000000c2'::uuid,
      '55000000-0000-4000-8000-0000000000f2'::uuid,
      '+14155550511', 'call-55-1', 'missed', 0, true);
  exception when others then
    raise exception 'CM-13: a call from the merged number was refused: %', sqlerrm;
  end;
  if (v_call->>'conversation_id')::uuid is distinct from '55000000-0000-4000-8000-0000000000e4'::uuid then
    raise exception 'CM-13: the call landed on %, not the moved thread', v_call->>'conversation_id';
  end if;
  if (v_call->>'contact_id')::uuid is distinct from '55000000-0000-4000-8000-0000000000d5'::uuid then
    raise exception 'CM-13: the call was attributed to %, not the survivor', v_call->>'contact_id';
  end if;

  begin
    v_text := public.claim_missed_call_text(
      '55000000-0000-4000-8000-0000000000c2'::uuid,
      '55000000-0000-4000-8000-0000000000f2'::uuid,
      '+14155550511', 'call-55-1', 'Sorry we missed you.', 1, 3600);
  exception when others then
    raise exception 'CM-13: the missed-call text to the merged number was refused: %', sqlerrm;
  end;
  if v_text ? 'skipped' then
    raise exception 'CM-13: the missed-call text was skipped (%)', v_text->>'skipped';
  end if;
  if (v_text->>'conversation_id')::uuid is distinct from '55000000-0000-4000-8000-0000000000e4'::uuid then
    raise exception 'CM-13: the missed-call text landed on %, not the moved thread',
      v_text->>'conversation_id';
  end if;
end $$;

-- ===========================================================================
-- CM-14: a contact nobody merged threads exactly as before, and so does a
-- first text from a number nobody has seen.
-- ===========================================================================
do $$
declare
  v_text    jsonb;
  v_call    jsonb;
  v_new     jsonb;
  v_contact uuid;
begin
  if public.live_contact_id('55000000-0000-4000-8000-0000000000d6'::uuid)
       is distinct from '55000000-0000-4000-8000-0000000000d6'::uuid then
    raise exception 'CM-14: a contact nobody merged resolved to another';
  end if;
  if public.live_contact_id('55000000-0000-4000-8000-0000000000d4'::uuid)
       is distinct from '55000000-0000-4000-8000-0000000000d5'::uuid then
    raise exception 'CM-14: the merged contact did not resolve to its survivor';
  end if;

  v_text := public.thread_inbound_message(
    '55000000-0000-4000-8000-0000000000c2'::uuid,
    '55000000-0000-4000-8000-0000000000f2'::uuid,
    '+14155550513', 'Gate code is 4412', 'tmsg-55-4');
  if (v_text->>'conversation_id')::uuid is distinct from '55000000-0000-4000-8000-0000000000e6'::uuid then
    raise exception 'CM-14: Sam''s text landed on %, not his own thread', v_text->>'conversation_id';
  end if;

  v_call := public.api_thread_call(
    '55000000-0000-4000-8000-0000000000c2'::uuid,
    '55000000-0000-4000-8000-0000000000f2'::uuid,
    '+14155550513', 'call-55-2', 'answered', 30, false);
  if (v_call->>'conversation_id')::uuid is distinct from '55000000-0000-4000-8000-0000000000e6'::uuid
     or (v_call->>'contact_id')::uuid is distinct from '55000000-0000-4000-8000-0000000000d6'::uuid then
    raise exception 'CM-14: Sam''s call landed on % for contact %',
      v_call->>'conversation_id', v_call->>'contact_id';
  end if;

  v_new := public.thread_inbound_message(
    '55000000-0000-4000-8000-0000000000c2'::uuid,
    '55000000-0000-4000-8000-0000000000f2'::uuid,
    '+14155550514', 'Do you service boilers?', 'tmsg-55-5');
  select c.contact_id into v_contact from public.conversations c
   where c.id = (v_new->>'conversation_id')::uuid;
  if v_contact is distinct from (
    select ct.id from public.contacts ct
     where ct.company_id = '55000000-0000-4000-8000-0000000000c2'::uuid
       and ct.phone_e164 = '+14155550514'
  ) then
    raise exception 'CM-14: a first text from a new number threaded under %', v_contact;
  end if;
end $$;

do $$
declare
  company uuid := '55000000-0000-4000-8000-0000000000c2';
  actor uuid := '55000000-0000-4000-8000-00000000000b';
  source_id uuid := gen_random_uuid();
  survivor_id uuid := gen_random_uuid();
  alternate_id uuid := gen_random_uuid();
  folded_primary_id uuid;
  source_number text := '+14155550521';
  survivor_number text := '+14155550522';
  alternate_number text := '+14155550523';
  outcome jsonb;
begin
  insert into public.contacts (id, company_id, phone_e164, name, email, business_name, timezone, locale, notes, custom_fields)
  values (source_id, company, source_number, 'Folded Contact', 'folded@test.local', 'Example Business',
          'America/Toronto', 'fr-CA', 'Folded note', '{"gate":"17","unit":"source"}'),
         (survivor_id, company, survivor_number, 'Surviving Contact', null, null,
          null, null, 'Surviving note', '{"unit":"survivor"}');
  insert into public.contact_phones (id, company_id, contact_id, phone_e164, label)
  values (alternate_id, company, source_id, alternate_number, 'Office');
  insert into public.contact_addresses (company_id, contact_id, address, is_primary)
  values (company, source_id, '10 Main Street', false),
         (company, source_id, '11 Main Street', true),
         (company, survivor_id, '10 main street', true);

  outcome := public.api_merge_contacts(company, source_id, survivor_id, actor);
  if outcome ->> 'outcome' is distinct from 'merged'
     or not exists (select 1 from public.contacts where id = survivor_id and name = 'Surviving Contact'
       and email = 'folded@test.local' and business_name = 'Example Business' and timezone = 'America/Toronto'
       and locale = 'fr-CA' and custom_fields = '{"gate":"17","unit":"survivor"}'::jsonb)
     or (select count(*) from public.contact_addresses where company_id = company and contact_id = survivor_id) is distinct from 2
     or not exists (select 1 from public.contact_addresses where contact_id = survivor_id and address = '11 Main Street' and not is_primary)
     or not exists (select 1 from public.contact_phones where id = alternate_id and contact_id = survivor_id and label = 'Office')
     or public.contact_owning_number(company, source_number) is distinct from survivor_id
     or public.contact_owning_number(company, alternate_number) is distinct from survivor_id then
    raise exception 'Merge lost profile fields, addresses, or ownership of a number';
  end if;

  begin
    insert into public.contacts (company_id, phone_e164) values (company, alternate_number);
    raise exception 'An alternate was accepted as a different primary';
  exception when unique_violation then null;
  end;
  begin
    insert into public.contact_phones (company_id, contact_id, phone_e164) values (company, survivor_id, survivor_number);
    raise exception 'A primary was accepted as an alternate';
  exception when unique_violation then null;
  end;

  select id into strict folded_primary_id from public.contact_phones
    where company_id = company and contact_id = survivor_id and phone_e164 = source_number;
  insert into public.opt_outs (company_id, phone_e164, source) values (company, source_number, 'carrier');
  outcome := public.api_make_primary_contact_number(company, survivor_id, folded_primary_id, actor);
  if outcome ->> 'outcome' is distinct from 'updated'
     or not exists (select 1 from public.contacts where id = survivor_id and phone_e164 = source_number
       and primary_number_source_id = source_id and updated_by_user_id = actor)
     or not exists (select 1 from public.contact_phones where contact_id = survivor_id and phone_e164 = survivor_number)
     or not exists (select 1 from public.opt_outs where company_id = company and phone_e164 = source_number
       and source = 'carrier' and revoked_at is null) then
    raise exception 'Promoting a folded number lost ownership or modified its opt-out';
  end if;
  outcome := public.api_make_primary_contact_number(company, survivor_id, folded_primary_id, actor);
  if outcome ->> 'outcome' is distinct from 'not_found' then
    raise exception 'Repeating a promotion swapped the numbers back';
  end if;

  update public.contacts set business_name = 'New survivor business',
    custom_fields = custom_fields || '{"unit":"edited"}'::jsonb where id = survivor_id;
  outcome := public.api_unmerge_contact(company, source_id);
  if outcome ->> 'outcome' is distinct from 'unmerged'
     or not exists (select 1 from public.contacts where id = source_id and phone_e164 = source_number
       and email = 'folded@test.local' and business_name = 'Example Business' and merged_into is null)
     or not exists (select 1 from public.contacts where id = survivor_id and phone_e164 = survivor_number
       and primary_number_source_id is null and email is null and timezone is null
       and locale is null and business_name = 'New survivor business' and notes = 'Surviving note'
       and custom_fields = '{"unit":"edited"}'::jsonb)
     or (select count(*) from public.contact_addresses where contact_id = survivor_id) is distinct from 1
     or not exists (select 1 from public.contact_addresses where contact_id = source_id and address = '11 Main Street' and is_primary)
     or public.contact_owning_number(company, source_number) is distinct from source_id
     or public.contact_owning_number(company, alternate_number) is distinct from source_id then
    raise exception 'Unmerge failed to restore the original data or lost a later edit';
  end if;
end $$;

-- ===========================================================================
-- A merge keeps what the survivor has something else for, where a person finds
-- it: the address with the other addresses, the rest in the notes. The undo
-- takes both away again, also for a merge made before this was so
-- (20261231235100_a_merge_keeps_every_detail.sql).
-- ===========================================================================
do $$
declare
  company uuid := '55000000-0000-4000-8000-0000000000c2';
  actor uuid := '55000000-0000-4000-8000-00000000000b';
  source_id uuid := gen_random_uuid();
  survivor_id uuid := gen_random_uuid();
  survivor_before public.contacts;
  source_before public.contacts;
  row_now public.contacts;
  copies int;
begin
  insert into public.contact_field_defs (company_id, key, label, kind, options, position) values
    (company, 'system', 'Heating', 'text', null, 1),
    (company, 'gate', 'Gate code', 'text', null, 0),
    (company, 'dog', 'Dog', 'checkbox', null, 2);
  insert into public.contacts (id, company_id, phone_e164, name, address, email, business_name, notes, custom_fields) values
    (source_id, company, '+14155550531', 'Dana R', '9 Lake Rd', 'office@reyes.test', 'Reyes Roofing', 'Folded note',
     '{"system":"Oil","gate":"17","dog":"yes","gone":"x"}'),
    (survivor_id, company, '+14155550532', 'Dana Reyes', '1 Main St', 'dana@reyes.test', 'Reyes & Sons', 'Surviving note',
     '{"system":"Gas","gate":"17","dog":"no","gone":"y"}');
  select * into survivor_before from public.contacts where id = survivor_id;
  select * into source_before from public.contacts where id = source_id;

  perform public.api_merge_contacts(company, source_id, survivor_id, actor);
  select * into row_now from public.contacts where id = survivor_id;
  if row_now.address is distinct from '1 Main St' or row_now.email is distinct from 'dana@reyes.test'
     or row_now.business_name is distinct from 'Reyes & Sons' then
    raise exception 'The merge replaced what the survivor already had';
  end if;
  if row_now.notes is distinct from E'Surviving note\n\nFolded note\n\nReyes Roofing\noffice@reyes.test\nHeating: Oil' then
    raise exception 'The merge lost a detail of the merged customer, notes are %', row_now.notes;
  end if;
  select count(*) into copies from public.contact_addresses
   where contact_id = survivor_id and address = '9 Lake Rd' and not is_primary;
  if copies is distinct from 1 then raise exception 'The merged address is on the survivor % times', copies; end if;
  if not exists (select 1 from public.api_sorted_contacts(company, 'name', 10, 'Lake Rd') found where found.id = survivor_id) then
    raise exception 'The merged address does not find the survivor';
  end if;

  perform public.api_unmerge_contact(company, source_id);
  select * into row_now from public.contacts where id = survivor_id;
  if public.contact_merge_profile(to_jsonb(row_now)) is distinct from public.contact_merge_profile(to_jsonb(survivor_before))
     or exists (select 1 from public.contact_addresses where contact_id in (survivor_id, source_id)) then
    raise exception 'The undo left something of the merged customer on the survivor';
  end if;
  select * into row_now from public.contacts where id = source_id;
  if public.contact_merge_profile(to_jsonb(row_now)) is distinct from public.contact_merge_profile(to_jsonb(source_before)) then
    raise exception 'The undo changed the merged customer';
  end if;

  -- Somebody named the copied address after the merge, so the undo leaves it.
  perform public.api_merge_contacts(company, source_id, survivor_id, actor);
  update public.contact_addresses set label = 'Cottage' where contact_id = survivor_id and address = '9 Lake Rd';
  perform public.api_unmerge_contact(company, source_id);
  if not exists (select 1 from public.contact_addresses
                  where contact_id = survivor_id and label = 'Cottage' and merged_from_address_id is null) then
    raise exception 'The undo removed an address somebody had named';
  end if;
  delete from public.contact_addresses where contact_id = survivor_id;

  -- The merge before this change: only the notes joined, and no address copied.
  perform public.api_merge_contacts(company, source_id, survivor_id, actor);
  delete from public.contact_addresses where contact_id = survivor_id;
  update public.contacts set notes = E'Surviving note\n\nFolded note' where id = survivor_id;
  update public.contacts set merge_profile_delta =
    jsonb_set(merge_profile_delta, '{after,notes}', to_jsonb(E'Surviving note\n\nFolded note'::text)) where id = source_id;
  perform public.api_unmerge_contact(company, source_id);
  select * into row_now from public.contacts where id = survivor_id;
  if public.contact_merge_profile(to_jsonb(row_now)) is distinct from public.contact_merge_profile(to_jsonb(survivor_before)) then
    raise exception 'A merge from before this change did not come apart again';
  end if;

  -- The same details, written another way, are not kept twice.
  update public.contacts set address = ' 1 MAIN ST ', email = 'Dana@reyes.test', business_name = 'reyes & sons ',
    notes = null, custom_fields = '{}' where id = source_id;
  perform public.api_merge_contacts(company, source_id, survivor_id, actor);
  if exists (select 1 from public.contact_addresses where contact_id = survivor_id)
     or (select notes from public.contacts where id = survivor_id) is distinct from 'Surviving note' then
    raise exception 'The merge kept a detail the survivor already had';
  end if;
end $$;

-- Quotes, money and tags go along, and undoing takes the added tag off again.
do $$
declare
  company constant uuid := '55000000-0000-4000-8000-0000000000c1';
  actor constant uuid := '55000000-0000-4000-8000-00000000000a';
  into_id constant uuid := '55000000-0000-4000-8000-0000000000a1';
  from_id constant uuid := '55000000-0000-4000-8000-0000000000a2';
  thread constant uuid := '55000000-0000-4000-8000-0000000000a3';
  both_tag uuid;
  one_tag uuid;
begin
  insert into public.contacts (id, company_id, phone_e164, name) values
    (into_id, company, '+14155550701', 'Rosa'), (from_id, company, '+14155550702', null);
  insert into public.conversations (id, company_id, contact_id, phone_number_id)
  values (thread, company, from_id, '55000000-0000-4000-8000-0000000000f1');
  insert into public.quotes (company_id, conversation_id, contact_id, amount_cents, currency, description, created_by, expires_at)
  values (company, thread, from_id, 45000, 'usd', 'Tank', actor, now() + interval '30 days');
  insert into public.payment_requests (company_id, conversation_id, contact_id, amount_cents, currency, description, created_by, expires_at)
  values (company, thread, from_id, 45000, 'usd', 'Tank', actor, now() + interval '30 days');
  insert into public.tags (company_id, name, color) values (company, 'Merge both', '#000000') returning id into both_tag;
  insert into public.tags (company_id, name, color) values (company, 'Merge one', '#000000') returning id into one_tag;
  insert into public.contact_tags (company_id, contact_id, tag_id) values
    (company, into_id, both_tag), (company, from_id, both_tag), (company, from_id, one_tag);

  perform public.api_merge_contacts(company, from_id, into_id, actor);
  if exists (select 1 from public.quotes where contact_id = from_id)
     or exists (select 1 from public.payment_requests where contact_id = from_id) then
    raise exception 'A quote or a payment stayed with the record that went away';
  end if;
  if (select count(*) from public.contact_tags where contact_id = into_id) is distinct from 2 then
    raise exception 'The merge lost a tag';
  end if;

  perform public.api_unmerge_contact(company, from_id);
  if (select array_agg(tag_id) from public.contact_tags where contact_id = into_id) is distinct from array[both_tag] then
    raise exception 'Undoing the merge kept a tag, or took one that was there before';
  end if;
  if (select count(*) from public.contact_tags where contact_id = from_id) is distinct from 2 then
    raise exception 'The record that came back lost its tags';
  end if;
end $$;

-- Undoing a merge gives each customer their own back, with what came since.
do $$
declare
  company constant uuid := '55000000-0000-4000-8000-0000000000c1';
  actor constant uuid := '55000000-0000-4000-8000-00000000000a';
  line constant uuid := '55000000-0000-4000-8000-0000000000f1';
  ana constant uuid := '55000000-0000-4000-8000-0000000000b1';
  ben constant uuid := '55000000-0000-4000-8000-0000000000b2';
  ana_thread constant uuid := '55000000-0000-4000-8000-0000000000b3';
  ben_thread constant uuid := '55000000-0000-4000-8000-0000000000b4';
  ben_later uuid;
  ana_task uuid;
  ben_task uuid;
  wrong text;
begin
  insert into public.contacts (id, company_id, phone_e164, name, consent_source, consent_at) values
    (ana, company, '+14155550711', 'Ana', null, null), (ben, company, '+14155550712', 'Ben', 'inbound_sms', now());
  insert into public.conversations (id, company_id, contact_id, phone_number_id) values
    (ana_thread, company, ana, line), (ben_thread, company, ben, line);
  insert into public.calls (company_id, phone_number_id, call_session_id, caller_e164, contact_id, conversation_id) values
    (company, line, 'ana-1', '+14155550711', ana, ana_thread),
    (company, line, 'ben-1', '+14155550712', ben, ben_thread),
    (company, line, 'ben-2', '+14155550712', ben, null);
  insert into public.quotes (company_id, conversation_id, contact_id, amount_cents, currency, description, created_by, expires_at)
  values (company, ben_thread, ben, 45000, 'usd', 'Tank', actor, now() + interval '30 days');
  insert into public.payment_requests (company_id, conversation_id, contact_id, amount_cents, currency, description, created_by, expires_at)
  values (company, ben_thread, ben, 45000, 'usd', 'Tank', actor, now() + interval '30 days');
  insert into public.tasks (company_id, contact_id, title, created_by_user_id) values (company, ana, 'For Ana', actor) returning id into ana_task;
  insert into public.tasks (company_id, contact_id, title, created_by_user_id) values (company, ben, 'For Ben', actor) returning id into ben_task;

  perform public.api_merge_contacts(company, ben, ana, actor);
  if exists (select 1 from public.conversations where contact_id = ana and closed_at is not null) then
    raise exception 'Merging closed a conversation';
  end if;
  update public.conversations set status = 'closed', closed_at = now() where id = ben_thread;
  insert into public.conversations (company_id, contact_id, phone_number_id, contact_phone_e164)
  values (company, ana, line, '+14155550712') returning id into ben_later;

  perform public.api_unmerge_contact(company, ben);

  select string_agg(what, ', ') into wrong from (
    select 'conversation ' || id as what from public.conversations
     where (id in (ben_thread, ben_later)) <> (contact_id = ben) and id in (ana_thread, ben_thread, ben_later)
    union all select 'call ' || call_session_id from public.calls
     where (call_session_id like 'ben-%') <> (contact_id = ben) and contact_id in (ana, ben)
    union all select 'task ' || title from public.tasks where (id = ben_task) <> (contact_id = ben) and id in (ana_task, ben_task)
    union all select 'quote' from public.quotes where conversation_id = ben_thread and contact_id <> ben
    union all select 'payment' from public.payment_requests where conversation_id = ben_thread and contact_id <> ben
    union all select 'a yes to texts' from public.contacts where id = ana and consent_source is not null
  ) found;
  if wrong is not null then
    raise exception 'Undoing the merge left with the wrong customer: %', wrong;
  end if;
end $$;

rollback;
