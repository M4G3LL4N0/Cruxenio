-- Server-managed anonymous voting.
--
-- Deployment order: deploy the /api/vote route first. That route uses the
-- server-only service role, issues signed HttpOnly vote sessions and applies
-- per-IP rate limiting. Only after it is live should client-side inserts be
-- revoked, so a client is never left without a working voting path.
--
-- The browser no longer chooses its own voting identifier and can no longer
-- write vote rows directly. Vote rows are aggregate-only: clients have no
-- read, update or delete access.

begin;

alter table cruxenio.move_votes
  add column if not exists ip_hash text;

comment on column cruxenio.move_votes.ip_hash is
  'Keyed HMAC of the voting client address. Used only for server-side rate limiting; never a raw IP address.';

create index if not exists idx_cruxenio_move_votes_ip_hash_created_at
  on cruxenio.move_votes (ip_hash, created_at desc)
  where ip_hash is not null;

revoke insert on table cruxenio.move_votes from anon, authenticated;

drop policy if exists "public can vote on published moves" on cruxenio.move_votes;

commit;
