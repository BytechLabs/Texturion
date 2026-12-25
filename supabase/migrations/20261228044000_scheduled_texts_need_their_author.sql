-- A text a person scheduled goes out in their name, so it needs them to still be on
-- the team and still allowed to text from that line. When that stops being true the
-- text is closed as not sent, and the job tells everyone who can see the conversation.
-- Reminders, rating questions and corrections come from the business and are not
-- affected.

-- The roles here are the ones with conversations.send in
-- packages/shared/src/capabilities.ts.
create function public.member_may_text_from(
  p_company_id uuid, p_user_id uuid, p_phone_number_id uuid
) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.company_members m
     where m.company_id = p_company_id and m.user_id = p_user_id
       and m.deactivated_at is null and m.role in ('owner', 'admin', 'member'))
    and (p_phone_number_id is null
         or public.member_number_level(p_user_id, p_phone_number_id) = 'text')
$$;

create function public.api_close_scheduled_texts_without_author(p_limit integer)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  with authors as materialized (
    select distinct s.company_id, s.created_by, c.phone_number_id
      from public.scheduled_messages s
      join public.conversations c on c.id = s.conversation_id
     where s.status in ('pending', 'held') and s.origin = 'human'
  ), lost as materialized (
    select a.* from authors a
     where not public.member_may_text_from(a.company_id, a.created_by, a.phone_number_id)
  ), due as (
    select s.id
      from public.scheduled_messages s
      join public.conversations c on c.id = s.conversation_id
      join lost l on l.company_id = s.company_id and l.created_by = s.created_by
                 and l.phone_number_id is not distinct from c.phone_number_id
     where s.status in ('pending', 'held') and s.origin = 'human'
     order by s.send_at, s.id
     limit p_limit
       for update of s skip locked
  ), closed as (
    update public.scheduled_messages s
       set status = 'failed',
           held_reason = 'The person who scheduled this can no longer text from this number, so it was not sent.',
           held_reason_key = 'domain.scheduledHoldAuthorLostAccess',
           claimed_at = null,
           updated_at = now()
      from due
     where s.id = due.id
    returning s.*
  )
  select coalesce(jsonb_agg(to_jsonb(closed)), '[]'::jsonb) from closed
$$;

revoke execute on function
  public.member_may_text_from(uuid, uuid, uuid),
  public.api_close_scheduled_texts_without_author(integer)
  from public, anon, authenticated;
grant execute on function
  public.member_may_text_from(uuid, uuid, uuid),
  public.api_close_scheduled_texts_without_author(integer)
  to service_role;

do $migration$
declare
  v_definition text := pg_get_functiondef(
    'public.api_fire_scheduled_message(uuid,integer,timestamptz)'::regprocedure);
  v_anchor constant text := $anchor$  if exists (
    select 1
      from public.opt_outs o$anchor$;
  v_updated text;
begin
  v_updated := replace(v_definition, v_anchor, $check$  if v_scheduled.origin = 'human' and not public.member_may_text_from(
       v_scheduled.company_id, v_scheduled.created_by,
       (select c.phone_number_id from public.conversations c
         where c.id = v_scheduled.conversation_id)) then
    return public.api_fail_scheduled_message(
      p_id,
      'The person who scheduled this can no longer text from this number, so it was not sent.',
      'domain.scheduledHoldAuthorLostAccess'
    ) || jsonb_build_object('reason_key', 'author_lost_access');
  end if;

$check$ || v_anchor);
  if v_updated = v_definition then
    raise exception 'api_fire_scheduled_message: the opt-out check was not found';
  end if;
  execute v_updated;
end $migration$;
