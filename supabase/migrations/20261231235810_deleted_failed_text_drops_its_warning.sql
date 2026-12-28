-- "A text wasn't delivered" stays on a conversation until a later text goes out.
-- Somebody who deleted the failed text kept a warning with nothing left to find.
-- Deleting it takes the warning away, and Undo or the Trash brings it back.
--
-- The time is when the text was written, not now: somebody has just dealt with
-- it, so it must not come back as news in For you.
create function public.outbound_failure_left(p_company_id uuid, p_conversation_id uuid)
returns timestamptz
language sql stable security definer set search_path = '' as $$
  select case when last_send.status = 'failed' then last_send.created_at end
    from (
      select m.status, m.created_at
        from public.messages m
       where m.conversation_id = p_conversation_id
         and m.company_id = p_company_id
         and m.direction = 'outbound'
         -- A text that went out still counts after it is deleted.
         and ((m.status = 'failed' and m.deleted_at is null)
              or (m.status <> 'failed' and m.telnyx_message_id is not null))
       order by m.created_at desc, m.id desc
       limit 1
    ) last_send;
$$;

create function public.refresh_outbound_failure_marker() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations c
     set last_outbound_failed_at = public.outbound_failure_left(new.company_id, new.conversation_id)
   where c.id = new.conversation_id and c.company_id = new.company_id;
  return null;
end $$;

revoke execute on function public.outbound_failure_left(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.refresh_outbound_failure_marker()
  from public, anon, authenticated;

create trigger refresh_outbound_failure_marker
after update of deleted_at on public.messages
for each row when (new.direction = 'outbound' and new.status = 'failed'
  and (old.deleted_at is null) <> (new.deleted_at is null))
execute function public.refresh_outbound_failure_marker();

-- The warnings that were already left behind.
update public.conversations c
   set last_outbound_failed_at = null
 where c.last_outbound_failed_at is not null
   and public.outbound_failure_left(c.company_id, c.id) is null;
