-- Restrict the Cruxenio Data API while preserving public published-move reads
-- and one positive vote per browser-generated session key.
-- This migration does not create strong voter identity or rate limiting.
begin;

do $$
begin
  if to_regclass('cruxenio.moves') is null
     or to_regclass('cruxenio.move_votes') is null
     or to_regclass('cruxenio.waitlist_signups') is null then
    raise exception 'Expected Cruxenio tables are missing; inspect the target schema before applying';
  end if;

  if exists (
    select 1 from cruxenio.move_votes
    where session_id is not null
    group by move_id, session_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate non-null move/session vote keys exist; review records before adding uniqueness';
  end if;
end $$;

alter table cruxenio.moves enable row level security;
alter table cruxenio.move_votes enable row level security;
alter table cruxenio.waitlist_signups enable row level security;

revoke all privileges on table
  cruxenio.moves,
  cruxenio.move_votes,
  cruxenio.waitlist_signups
from anon, authenticated;

grant usage on schema cruxenio to anon, authenticated;

-- Public move content is intentionally readable, but drafts remain private.
grant select on table cruxenio.moves to anon, authenticated;
drop policy if exists "public can read published moves" on cruxenio.moves;
create policy "public can read published moves"
  on cruxenio.moves
  for select
  to anon, authenticated
  using (status = 'published');

-- The only client write is a +1 vote for a currently published move.
-- No vote-row read, update, or delete privilege is granted to clients.
grant insert (move_id, session_id, value)
  on table cruxenio.move_votes
  to anon, authenticated;
drop policy if exists "public can vote on published moves" on cruxenio.move_votes;
create policy "public can vote on published moves"
  on cruxenio.move_votes
  for insert
  to anon, authenticated
  with check (
    value = 1
    and move_id is not null
    and session_id = lower(session_id)
    and session_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and exists (
      select 1 from cruxenio.moves m
      where m.id = move_id and m.status = 'published'
    )
  );

create unique index if not exists move_votes_one_per_session_per_move
  on cruxenio.move_votes (move_id, session_id)
  where session_id is not null;

-- Waitlist intake and draft submission already go through server-side routes.
-- The backend service_role retains its existing privileges; clients do not.
drop policy if exists "public can insert waitlist" on cruxenio.waitlist_signups;

-- Prevent the old broad per-schema defaults from re-granting client table,
-- sequence, or named-role function privileges to future Cruxenio objects.
alter default privileges for role postgres in schema cruxenio
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema cruxenio
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema cruxenio
  revoke execute on functions from anon, authenticated;

commit;
