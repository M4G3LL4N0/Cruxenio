import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const root = new URL('../', import.meta.url);
const db = new PGlite();

await db.exec('create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;');
const baseSql = await readFile(new URL('sql/0001_cruxenio_schema.sql', root), 'utf8');
// PGlite includes gen_random_uuid() in its PostgreSQL core, but not pgcrypto's extension control file.
await db.exec(baseSql.replace(/create extension if not exists pgcrypto;\s*/i, ''));
await db.exec(await readFile(new URL('supabase/migrations/20260408_fix_cruxenio_schema_permissions.sql', root), 'utf8'));
await db.exec(await readFile(new URL('supabase/migrations/20261215010000_restrict_cruxenio_client_data.sql', root), 'utf8'));
await db.exec(`
  insert into cruxenio.moves (slug,title,summary,situation,status)
    values ('published-synthetic','Synthetic published','Summary','Situation','published');
  insert into cruxenio.moves (slug,title,summary,situation,status)
    values ('draft-synthetic','Synthetic draft','Summary','Situation','draft');
`);
const publishedId = (await db.query("select id from cruxenio.moves where slug='published-synthetic'")).rows[0].id;
const draftId = (await db.query("select id from cruxenio.moves where slug='draft-synthetic'")).rows[0].id;

async function asRole(role, callback) {
  await db.exec(`set role ${role}`);
  try { return await callback(); } finally { await db.exec('reset role'); }
}

async function denied(role, sql, expectedCode = '42501', params = []) {
  await asRole(role, async () => {
    await assert.rejects(db.query(sql, params), (error) => error.code === expectedCode);
  });
}

test('published moves remain visible while draft rows and votes stay private', async () => {
  for (const role of ['anon', 'authenticated']) {
    await asRole(role, async () => {
      const rows = await db.query('select slug from cruxenio.moves order by slug');
      assert.deepEqual(rows.rows.map((row) => row.slug), ['enter-room-scan-smile','name-question-loop','pause-before-answering','published-synthetic']);
    });
    await denied(role, 'select * from cruxenio.move_votes');
    await denied(role, 'select * from cruxenio.waitlist_signups');
  }
});

test('anonymous and authenticated users can submit one constrained positive vote', async () => {
  const sessions = [
    '4e29842c-1a8d-4c61-8e15-06cfe8f8e7bd',
    '631c2d3a-e5f3-4d0c-9fe2-8c07e8d98cb0',
  ];
  for (const [index, role] of ['anon', 'authenticated'].entries()) {
    await asRole(role, () => db.query(
      'insert into cruxenio.move_votes (move_id,session_id,value) values ($1,$2,1)',
      [publishedId, sessions[index]],
    ));
    await asRole(role, async () => assert.rejects(
      db.query('insert into cruxenio.move_votes (move_id,session_id,value) values ($1,$2,1)', [publishedId, sessions[index]]),
      (error) => error.code === '23505',
    ));
    await asRole(role, async () => assert.rejects(
      db.query('insert into cruxenio.move_votes (move_id,session_id,value) values ($1,$2,2)', [publishedId, '9b93457a-2c98-4cb3-86e0-8dd6a997616f']),
      (error) => error.code === '42501',
    ));
    await asRole(role, async () => assert.rejects(
      db.query('insert into cruxenio.move_votes (move_id,session_id,value) values ($1,$2,1)', [draftId, 'f35f635f-8f72-4b18-b3ee-d93c1ee78b1a']),
      (error) => error.code === '42501',
    ));
    await denied(role, 'update cruxenio.move_votes set value=0 where false');
    await denied(role, 'delete from cruxenio.move_votes where false');
  }
  await denied('anon', 'insert into cruxenio.move_votes (id,move_id,session_id,value) values ($1,$2,$3,1)', '42501', ['d831f1d0-1c64-41d1-a9e3-953c659a85d6', publishedId, 'a11e9b30-64d5-4ea8-921b-25c4aa57691b']);
});

test('client roles cannot write moves or waitlist while service_role paths still work', async () => {
  for (const role of ['anon', 'authenticated']) {
    await denied(role, "insert into cruxenio.waitlist_signups(email) values ('blocked@invalid.example')");
    await denied(role, "insert into cruxenio.moves(slug,title,summary,situation) values ('blocked','Blocked','summary','situation')");
    await denied(role, "update cruxenio.moves set status='draft' where false");
    await denied(role, 'delete from cruxenio.moves where false');
  }
  await asRole('service_role', async () => {
    await db.query("insert into cruxenio.waitlist_signups (email) values ('server@invalid.example')");
    await db.query("insert into cruxenio.moves (slug,title,summary,situation,status) values ('server-draft','Server draft','Summary','Situation','draft')");
    const votes = await db.query('select count(*)::int as total from cruxenio.move_votes');
    assert.equal(votes.rows[0].total, 2);
  });
});

test.after(async () => { await db.close(); });
