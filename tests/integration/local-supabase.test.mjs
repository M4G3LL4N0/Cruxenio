import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

/**
 * Hosted-behavior integration tests against the isolated local Supabase stack.
 *
 * Run after `supabase start` and after applying the schema and migrations:
 *   eval "$(supabase status -o env | sed 's/^/export /')"
 *   node --test tests/integration/local-supabase.test.mjs
 *
 * Requires SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY for
 * the *local* stack only. Never point these at core-prod.
 */

const url = process.env.SUPABASE_URL || process.env.API_URL;
const anonKey = process.env.SUPABASE_ANON_KEY || process.env.ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY;

const configured = Boolean(url && anonKey && serviceKey);
const local = configured && /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/.test(url);
const skip = !configured
  ? 'local Supabase stack is not configured'
  : !local
    ? 'refusing to run: target is not a local Supabase URL'
    : false;

if (skip) {
  test('local Supabase integration', { skip }, () => {});
} else {
  const service = createClient(url, serviceKey, { auth: { persistSession: false } });
  const anon = createClient(url, anonKey, { auth: { persistSession: false } });

  const suffix = Date.now();
  const moveSlug = `integration-${suffix}`;
  const bucket = 'integration-private';
  let moveId;
  let userA;
  let userB;
  let clientA;
  let clientB;

  test.before(async () => {
    const { data: move, error } = await service
      .schema('cruxenio')
      .from('moves')
      .insert({ slug: moveSlug, title: 'Integration', summary: 's', situation: 's' })
      .select('id')
      .single();
    assert.equal(error, null);
    moveId = move.id;

    const createdA = await service.auth.admin.createUser({
      email: `a-${suffix}@example.invalid`,
      password: 'synthetic-password-A1!',
      email_confirm: true,
    });
    assert.equal(createdA.error, null);
    userA = createdA.data.user;

    const createdB = await service.auth.admin.createUser({
      email: `b-${suffix}@example.invalid`,
      password: 'synthetic-password-B1!',
      email_confirm: true,
    });
    assert.equal(createdB.error, null);
    userB = createdB.data.user;

    clientA = createClient(url, anonKey, { auth: { persistSession: false } });
    clientB = createClient(url, anonKey, { auth: { persistSession: false } });
    const signA = await clientA.auth.signInWithPassword({
      email: `a-${suffix}@example.invalid`,
      password: 'synthetic-password-A1!',
    });
    assert.equal(signA.error, null);
    const signB = await clientB.auth.signInWithPassword({
      email: `b-${suffix}@example.invalid`,
      password: 'synthetic-password-B1!',
    });
    assert.equal(signB.error, null);
  });

  test.after(async () => {
    await service.schema('cruxenio').from('move_votes').delete().eq('move_id', moveId);
    await service.schema('cruxenio').from('moves').delete().eq('id', moveId);
    if (userA) await service.auth.admin.deleteUser(userA.id);
    if (userB) await service.auth.admin.deleteUser(userB.id);
  });

  test('anonymous visitors can read published moves but not vote rows', async () => {
    const moves = await anon.schema('cruxenio').from('moves').select('slug').eq('slug', moveSlug);
    assert.equal(moves.error, null);
    assert.equal(moves.data.length, 1);

    const votes = await anon.schema('cruxenio').from('move_votes').select('id');
    assert.ok(votes.error, 'anon must not read vote rows');
  });

  test('clients cannot insert votes directly; the server role can', async () => {
    const forged = await anon
      .schema('cruxenio')
      .from('move_votes')
      .insert({ move_id: moveId, session_id: crypto.randomUUID(), value: 1 });
    assert.ok(forged.error, 'anon vote insert must be denied');

    const asUser = await clientA
      .schema('cruxenio')
      .from('move_votes')
      .insert({ move_id: moveId, session_id: crypto.randomUUID(), value: 1 });
    assert.ok(asUser.error, 'authenticated vote insert must be denied');

    const server = await service
      .schema('cruxenio')
      .from('move_votes')
      .insert({ move_id: moveId, session_id: crypto.randomUUID(), value: 1 });
    assert.equal(server.error, null);
  });

  test('private storage objects are readable only by their owner', async () => {
    const pathA = `${userA.id}/statement.txt`;
    const uploaded = await clientA.storage
      .from(bucket)
      .upload(pathA, new Blob(['synthetic']), { contentType: 'text/plain' });
    assert.equal(uploaded.error, null);

    const ownRead = await clientA.storage.from(bucket).download(pathA);
    assert.equal(ownRead.error, null);

    const crossRead = await clientB.storage.from(bucket).download(pathA);
    assert.ok(crossRead.error, 'a second user must not read another user object');

    const anonRead = await anon.storage.from(bucket).download(pathA);
    assert.ok(anonRead.error, 'anonymous visitors must not read private objects');
  });

  test('waitlist records stay invisible to clients', async () => {
    const inserted = await service
      .schema('cruxenio')
      .from('waitlist_signups')
      .insert({ email: `waitlist-${suffix}@example.invalid` });
    assert.equal(inserted.error, null);

    const read = await clientA.schema('cruxenio').from('waitlist_signups').select('email');
    assert.ok(read.error || read.data.length === 0);

    await service.schema('cruxenio').from('waitlist_signups').delete().eq('email', `waitlist-${suffix}@example.invalid`);
  });
}
