-- The switch for asking Lou questions. On unless a workspace turns it off:
-- nothing is read until somebody asks, and an answer only reaches the asker.
alter table public.company_ai_settings
  add column if not exists ask_lou boolean not null default true;

comment on column public.company_ai_settings.ask_lou is
  'Whether the crew can ask Lou questions. To answer one, records the person '
  'asking can open themselves are sent for inference, crew notes included.';

-- The old signature goes first so the two can't be ambiguous, and the new
-- argument has a default so the Worker already running can still call it. Null
-- leaves the switch as it is, so an app that doesn't know it can't change it.
drop function if exists public.upsert_company_ai_settings(
  uuid, boolean, boolean, boolean, text, boolean, boolean, boolean, boolean);

create or replace function public.upsert_company_ai_settings(
  p_company_id            uuid,
  p_enrich_task_address   boolean,
  p_enrich_task_due       boolean,
  p_suggest_replies       boolean default true,
  p_business_description  text default null,
  p_transcribe_voicemail  boolean default true,
  p_voicemail_intake      boolean default null,
  p_call_wrapup           boolean default null,
  p_summarize_threads     boolean default null,
  p_ask_lou               boolean default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row         public.company_ai_settings%rowtype;
  v_description text;
begin
  -- Empty string clears; null leaves whatever is already stored.
  v_description := nullif(btrim(coalesce(p_business_description, '')), '');

  insert into public.company_ai_settings as stored
      (company_id, enrich_task_address, enrich_task_due, suggest_replies,
       business_description, transcribe_voicemail, voicemail_intake,
       call_wrapup, summarize_threads, ask_lou, updated_at)
    values (p_company_id, p_enrich_task_address, p_enrich_task_due,
            p_suggest_replies, v_description, p_transcribe_voicemail,
            coalesce(p_voicemail_intake, false),
            coalesce(p_call_wrapup, true),
            coalesce(p_summarize_threads, true),
            coalesce(p_ask_lou, true), now())
  on conflict (company_id) do update
    set enrich_task_address  = excluded.enrich_task_address,
        enrich_task_due      = excluded.enrich_task_due,
        suggest_replies      = excluded.suggest_replies,
        transcribe_voicemail = excluded.transcribe_voicemail,
        voicemail_intake     = coalesce(p_voicemail_intake, stored.voicemail_intake),
        call_wrapup          = coalesce(p_call_wrapup, stored.call_wrapup),
        summarize_threads    = coalesce(p_summarize_threads, stored.summarize_threads),
        ask_lou              = coalesce(p_ask_lou, stored.ask_lou),
        business_description = case
          when p_business_description is null then stored.business_description
          else v_description
        end,
        updated_at           = now()
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

revoke execute on function public.upsert_company_ai_settings(
  uuid, boolean, boolean, boolean, text, boolean, boolean, boolean, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.upsert_company_ai_settings(
  uuid, boolean, boolean, boolean, text, boolean, boolean, boolean, boolean, boolean)
  to service_role;
