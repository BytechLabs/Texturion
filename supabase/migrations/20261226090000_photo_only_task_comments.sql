-- A comment can be a photo with nothing written, like a note: its files upload after it.
alter table public.task_comments drop constraint task_comments_body_check;
alter table public.task_comments add constraint task_comments_body_check
  check (char_length(body) <= 4000);
