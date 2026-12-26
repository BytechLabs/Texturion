-- A delivery keeps the receiver's status code and nothing the receiver wrote.
update public.webhook_deliveries
   set last_error = 'HTTP ' || response_status
 where last_error like 'HTTP %: %'
   and response_status is not null;
