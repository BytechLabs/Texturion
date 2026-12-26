-- Photos added to a task without a conversation arrive on a comment, so a comment
-- can say before or after the way a note does. No value means neither.
alter table public.task_comments
  add column work_phase text check (work_phase in ('before', 'after'));
