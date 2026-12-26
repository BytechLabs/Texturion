-- A missed call stays red, and keeps its Call back button, until somebody has
-- talked to them: called them, answered their next call, or texted. The list of
-- calls didn't know, so two people could ring the same customer.

create function public.api_call_returned(p_call_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select conv.status in ('waiting', 'closed')
        or exists (
             select 1 from public.conversation_unread_basis b
              where b.conversation_id = c.conversation_id and b.crew_said_at > c.started_at)
        or exists (
             select 1 from public.calls k
              where k.conversation_id = c.conversation_id
                and k.deleted_at is null
                and coalesce(k.answered_at, k.started_at) > c.started_at
                and ((k.direction = 'inbound' and k.outcome = 'answered')
                  or (k.direction = 'outbound' and k.answered_by_user_id is not null
                      and (k.outcome = 'answered' or k.forward_seconds >= 10))))
      from public.calls c
      join public.conversations conv on conv.id = c.conversation_id
     where c.id = p_call_id
       and c.direction = 'inbound'
       and c.outcome in ('missed', 'voicemail')
  ), false)
$$;

comment on function public.api_call_returned(uuid) is
  'Whether somebody has talked to the customer since a missed call or a voicemail. For you reads the same three things (needs_me in api_for_you). A new call or text takes "waiting" and "closed" off again.';

revoke execute on function public.api_call_returned(uuid) from public, anon, authenticated;
grant execute on function public.api_call_returned(uuid) to service_role;

do $migration$
declare v_body text := pg_get_functiondef(
  'public.api_list_calls(uuid,int,text,timestamptz,uuid,uuid[],uuid,text,uuid,boolean)'::regprocedure);
begin
  if position($$'started_at', c.started_at$$ in v_body) = 0 then
    raise exception 'api_list_calls is not the one this changes';
  end if;
  execute replace(v_body, $$'started_at', c.started_at$$,
    $$'started_at', c.started_at,
    'returned', public.api_call_returned(c.id)$$);
end $migration$;
