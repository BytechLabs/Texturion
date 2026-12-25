-- The email an owner gets when somebody takes or deletes a lot of customers.
--
-- One row per person and kind of action. It adds up small ones over a day, so ten
-- exports of ten count as a hundred, and allows one email an hour. What happens
-- inside that hour is carried into the next email.

create table public.bulk_contact_notices (
  company_id      uuid not null,
  actor_user_id   uuid not null,
  event           text not null check (char_length(event) between 1 and 40),
  counting_since  timestamptz not null default now(),
  pending_count   bigint not null default 0,
  pending_actions integer not null default 0,
  last_sent_at    timestamptz,
  primary key (company_id, actor_user_id, event),
  -- Goes with the membership, so closing or erasing a workspace takes it along.
  -- No second key to companies: with both, the API could no longer tell which way
  -- a membership leads to its workspace, and reading somebody's workspaces fails.
  foreign key (company_id, actor_user_id)
    references public.company_members(company_id, user_id) on delete cascade
);

alter table public.bulk_contact_notices enable row level security;
revoke all on public.bulk_contact_notices from public, anon, authenticated;
grant select, insert, update, delete on public.bulk_contact_notices to service_role;

create function public.claim_bulk_contact_notice(
  p_company_id    uuid,
  p_actor_user_id uuid,
  p_event         text,
  p_count         bigint,
  p_min_count     bigint
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.bulk_contact_notices%rowtype;
  v_send boolean;
begin
  insert into public.bulk_contact_notices (company_id, actor_user_id, event)
  values (p_company_id, p_actor_user_id, p_event)
  on conflict do nothing;

  select * into v_row from public.bulk_contact_notices n
   where n.company_id = p_company_id and n.actor_user_id = p_actor_user_id
     and n.event = p_event
     for update;

  if v_row.pending_actions = 0
     or (v_row.counting_since < now() - interval '1 day' and v_row.pending_count < p_min_count) then
    v_row.counting_since := now();
    v_row.pending_count := 0;
    v_row.pending_actions := 0;
  end if;
  v_row.pending_count := v_row.pending_count + greatest(p_count, 0);
  v_row.pending_actions := v_row.pending_actions + 1;

  v_send := v_row.pending_count >= p_min_count
    and (v_row.last_sent_at is null or v_row.last_sent_at <= now() - interval '1 hour');

  update public.bulk_contact_notices n
     set counting_since = v_row.counting_since,
         pending_count = case when v_send then 0 else v_row.pending_count end,
         pending_actions = case when v_send then 0 else v_row.pending_actions end,
         last_sent_at = case when v_send then now() else v_row.last_sent_at end
   where n.company_id = p_company_id and n.actor_user_id = p_actor_user_id
     and n.event = p_event;

  return jsonb_build_object(
    'send', v_send, 'count', v_row.pending_count, 'actions', v_row.pending_actions);
end;
$$;

revoke execute on function public.claim_bulk_contact_notice(uuid, uuid, text, bigint, bigint)
  from public, anon, authenticated;
grant execute on function public.claim_bulk_contact_notice(uuid, uuid, text, bigint, bigint)
  to service_role;
