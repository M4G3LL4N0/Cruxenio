begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

select ok(
  exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'cruxenio' and c.relname = 'move_votes' and c.relrowsecurity),
  'row level security is enabled on move_votes'
);

select ok(
  not has_table_privilege('anon', 'cruxenio.move_votes', 'insert'),
  'anon cannot insert votes directly'
);

select ok(
  not has_table_privilege('authenticated', 'cruxenio.move_votes', 'insert'),
  'authenticated cannot insert votes directly'
);

select ok(
  not has_table_privilege('anon', 'cruxenio.move_votes', 'select'),
  'anon cannot read vote rows'
);

select ok(
  has_table_privilege('anon', 'cruxenio.moves', 'select'),
  'anon can read moves (RLS still restricts rows)'
);

select ok(
  not has_table_privilege('anon', 'cruxenio.waitlist_signups', 'select'),
  'anon cannot read waitlist rows'
);

select has_column('cruxenio', 'move_votes', 'ip_hash', 'vote rows carry only a keyed address hash');

select ok(
  exists (select 1 from pg_indexes
          where schemaname = 'cruxenio' and indexname = 'move_votes_one_per_session_per_move'),
  'one vote per session and move is enforced'
);

select ok(
  exists (select 1 from pg_indexes
          where schemaname = 'cruxenio' and indexname = 'idx_cruxenio_move_votes_ip_hash_created_at'),
  'rate-limit lookup is indexed'
);

select ok(
  not exists (select 1 from pg_policies
          where schemaname = 'cruxenio' and tablename = 'move_votes'
            and 'anon' = any(roles) and cmd = 'INSERT'),
  'no anon insert policy remains on move_votes'
);

select * from finish();
rollback;
