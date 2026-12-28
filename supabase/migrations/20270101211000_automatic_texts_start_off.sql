-- D316: a text the product sends by itself starts off. The reply to an
-- emergency and the question after a task were on in every workspace, and
-- nobody had chosen them. A workspace that saved one of them keeps it as saved.
alter table public.companies
  alter column emergency_reply_enabled set default false,
  alter column rating_ask_enabled set default false;

-- Somebody chose the reply when they saved its switch or wrote its words.
update public.companies c
   set emergency_reply_enabled = false
 where c.emergency_reply_enabled
   and c.emergency_message is null
   and not exists (
     select 1 from public.audit_log a
      where a.company_id = c.id
        and a.action = 'settings.changed'
        and a.target_type = 'company'
        and a.after ?| array['emergency_reply_enabled', 'emergency_message']);

update public.companies c
   set rating_ask_enabled = false
 where c.rating_ask_enabled
   and not exists (
     select 1 from public.audit_log a
      where a.company_id = c.id
        and a.action = 'settings.changed'
        and a.target_type = 'company'
        and a.after ?| array['rating_ask_enabled', 'rating_ask_delay_hours',
                             'rating_ask_expiry_hours', 'rating_ask_cooldown_days']);

-- A question already waiting to go out where nobody chose it doesn't go either.
update public.scheduled_messages s
   set status = 'canceled', canceled_at = now()
  from public.companies c
 where c.id = s.company_id
   and s.origin = 'rating'
   and s.status in ('pending', 'held')
   and not c.rating_ask_enabled;
