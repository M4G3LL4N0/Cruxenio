import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const root = new URL('../', import.meta.url);
const db = new PGlite();

await db.exec(
  'create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;',
);
const baseSql = await readFile(new URL('sql/0001_cruxenio_schema.sql', root), 'utf8');
await db.exec(baseSql.replace(/create extension if not exists pgcrypto;\s*/i, ''));
await db.exec(
  await readFile(
    new URL('supabase/migrations/20260408_fix_cruxenio_schema_permissions.sql', root),
    'utf8',
  ),
);
await db.exec(
  await readFile(
    new URL('supabase/migrations/20261215010000_restrict_cruxenio_client_data.sql', root),
    'utf8',
  ),
);
await db.exec(
  await readFile(
    new URL('supabase/migrations/20261215020000_server_managed_votes.sql', root),
    'utf8',
  ),
);

const publishedId = (
  await db.query(
    "insert into cruxenio.moves (slug,title,summary,situation,status) values ('server-vote','Server vote','Summary','Situation','published') returning id",
  )
).rows[0].id;

async function asRole(role, callback) {
  await db.exec(`set role ${role}`);
  try {
    return await callback();
  } finally {
    await db.exec('reset role');
  }
}

test('clients can no longer write vote rows directly', async () => {
  for (const role of ['anon', 'authenticated']) {
    await asRole(role, async () => {
      await assert.rejects(
        db.query(
          'insert into cruxenio.move_votes (move_id,session_id,value) values ($1,$2,1)',
          [publishedId, '4e29842c-1a8d-4c61-8e15-06cfe8f8e7bd'],
        ),
        (error) => error.code === '42501',
      );
      await assert.rejects(
        db.query('select * from cruxenio.move_votes'),
        (error) => error.code === '42501',
      );
    });
  }
});

test('the server role can record one vote per session and move', async () => {
  const sessionId = '4e29842c-1a8d-4c61-8e15-06cfe8f8e7bd';
  await asRole('service_role', () =>
    db.query(
      'insert into cruxenio.move_votes (move_id,session_id,value,ip_hash) values ($1,$2,1,$3)',
      [publishedId, sessionId, 'a'.repeat(64)],
    ),
  );
  await asRole('service_role', async () => {
    await assert.rejects(
      db.query(
        'insert into cruxenio.move_votes (move_id,session_id,value,ip_hash) values ($1,$2,1,$3)',
        [publishedId, sessionId, 'a'.repeat(64)],
      ),
      (error) => error.code === '23505',
    );
  });
});

test('the rate-limit lookup is indexed on the hashed address', async () => {
  const indexes = await db.query(
    "select indexname from pg_indexes where schemaname = 'cruxenio' and tablename = 'move_votes'",
  );
  const names = indexes.rows.map((row) => row.indexname);
  assert.ok(names.includes('idx_cruxenio_move_votes_ip_hash_created_at'));
  assert.ok(names.includes('move_votes_one_per_session_per_move'));
});
