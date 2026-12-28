-- Calls can't tell a voicemail nobody has heard from one the crew has dealt with,
-- so an owner opens the same ones again. The API sets this once, the first time
-- somebody plays the recording or opens the call and its words are on the screen.

-- Nobody noted this before, so the calls already here count as heard rather than
-- every old voicemail turning new at once. A default does that without touching the rows.
alter table public.calls add column voicemail_heard_at timestamptz default now();
alter table public.calls alter column voicemail_heard_at drop default;

comment on column public.calls.voicemail_heard_at is
  'When somebody on the crew first played this voicemail, or read its words on the call''s page. Null means nobody has.';

do $migration$
declare v_body text := pg_get_functiondef(
  'public.api_list_calls(uuid,int,text,timestamptz,uuid,uuid[],uuid,text,uuid,boolean)'::regprocedure);
begin
  if position($$'started_at', c.started_at,$$ in v_body) = 0 then
    raise exception 'api_list_calls is not the one this changes';
  end if;
  execute replace(v_body, $$'started_at', c.started_at,$$,
    $$'started_at', c.started_at,
    'voicemail_heard', c.voicemail_heard_at is not null,$$);
end $migration$;
