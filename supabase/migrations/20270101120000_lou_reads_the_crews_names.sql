-- Lou knows the crew by name (D267).
--
-- Tasks, conversations and the planner name people by id, and the name behind
-- an id is in public.profiles, which belongs to no workspace: one person can be
-- on two crews. So this one table cannot be fenced by company_id like the rest
-- of what lou_reader reads (20261231100000).
--
-- It is fenced through the crew instead. A profile is shown only when its
-- person is on the crew list Lou can see, and that list is already held to the
-- one workspace on the pass. Two columns: who, and what they are called. With
-- no good pass the crew list is empty, so no name is shown either.
set lock_timeout = '5s';

grant select (user_id, display_name) on public.profiles to lou_reader;

create policy lou_reads_its_crew on public.profiles
  for select to lou_reader
  using (
    exists (
      select 1 from public.company_members crew where crew.user_id = profiles.user_id
    )
  );

reset lock_timeout;
