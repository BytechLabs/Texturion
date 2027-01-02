-- "No longer owed" was the one press about money that couldn't be taken back (D338).
create or replace function public.payment_requests_transition_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and not (
       (old.status = 'requested' and new.status in ('paid', 'cancelled', 'expired'))
    or (old.status = 'paid' and new.status in ('requested'))
    or (old.status = 'cancelled' and new.status in ('requested', 'paid'))
    or (old.status = 'expired' and new.status in ('requested', 'paid', 'cancelled'))
  ) then
    raise exception 'payment request % cannot go from % to %', old.id, old.status, new.status
      using errcode = 'check_violation';
  end if;
  if old.status = 'paid' and new.status = 'requested' and coalesce(old.paid_by, 'card') = 'card' then
    raise exception 'payment request % was paid by card and cannot be reopened', old.id
      using errcode = 'check_violation';
  end if;
  -- A request whose text never went out was nobody's press, and there is nothing to put back.
  if old.status = 'cancelled' and new.status = 'requested' and old.cancelled_by is null then
    raise exception 'payment request % never went out and cannot be reopened', old.id
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

alter function public.state_transition_expected(text, text, text) rename to state_transition_expected_before_owed_again;

create function public.state_transition_expected(p_machine text, p_from text, p_to text)
returns boolean
language sql immutable set search_path = '' as $$
  select public.state_transition_expected_before_owed_again(p_machine, p_from, p_to) or exists (
    select 1 from (values
      ('payment_request', 'cancelled', 'requested')
    ) e(machine, from_state, to_state)
    where e.machine = p_machine and e.from_state is not distinct from p_from and e.to_state = p_to
  );
$$;

revoke execute on function public.state_transition_expected(text, text, text) from public, anon, authenticated;
