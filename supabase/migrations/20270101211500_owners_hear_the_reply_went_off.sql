-- D316: an owner hears from us that the emergency reply went off, not from a
-- customer. The apps show the text that stopped, once, until somebody turns it
-- back on or leaves it off.
alter table public.companies
  add column emergency_reply_went_off boolean not null default false;

-- The reply was on in every workspace until 20270101211000, which goes live
-- with this. So where it is off and nobody ever saved it, that file turned it
-- off. Without the alert there was no reply to miss.
update public.companies c
   set emergency_reply_went_off = true
 where not c.emergency_reply_enabled
   and c.emergency_keyword_enabled
   and not exists (
     select 1 from public.audit_log a
      where a.company_id = c.id
        and a.action = 'settings.changed'
        and a.target_type = 'company'
        and a.after ?| array['emergency_reply_enabled', 'emergency_message']);
