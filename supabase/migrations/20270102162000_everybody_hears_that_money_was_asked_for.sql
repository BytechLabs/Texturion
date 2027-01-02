-- Money that was asked for, or called off, reaches every open page as a payment that came in does (#607), so two people
-- don't ask for the same work (D338). Replaced in place: dropping it would hold up live saves.
create or replace trigger conversation_events_payment_broadcast
  after insert on public.conversation_events
  for each row
  when (new.type in ('payment_requested', 'payment_paid', 'payment_cancelled', 'payment_refunded', 'payment_disputed'))
  execute function public.broadcast_payment_change();
