-- None of these read a table by a bare name, so an empty path changes no result.
alter function public.tasks_rearm_due_notice() set search_path = '';
alter function public.appointment_reminder_rules_cap() set search_path = '';
alter function public.ownership_claim_window() set search_path = '';
alter function public.ownership_offer_window() set search_path = '';
alter function public.api_bulk_conversation_cap() set search_path = '';
alter function public.saved_views_per_surface_cap() set search_path = '';
alter function public.api_bulk_task_cap() set search_path = '';
alter function public.company_send_block(public.companies) set search_path = '';
alter function public.scheduled_messages_per_company_cap() set search_path = '';
alter function public.scheduled_messages_per_thread_cap() set search_path = '';
alter function public.scheduled_messages_horizon_days() set search_path = '';
alter function public.job_rating_cooldown_days() set search_path = '';
