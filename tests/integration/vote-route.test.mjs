import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

/**
 * End-to-end tests for the /api/vote route against the isolated local stack.
 *
 * Requires the local Supabase stack and `next dev -p 3100` running with
 * VOTE_SESSION_SECRET set. Never point this at core-prod.
 */

const baseUrl = process.env.VOTE_BASE_URL || 'http://127.0.0.1:3100';
const url = process.env.SUPABASE_URL || process.env.API_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY;
const reachable = await fetch(`${baseUrl}/api/vote`, { method: 'POST', body: '{}' })
  .then(() => true)
  .catch(() => false);

const skip = !reachable
  ? `vote route is not running at ${baseUrl}`
  : !url || !serviceKey
    ? 'local Supabase credentials are not configured'
    : false;

if (skip) {
  test('vote route integration', { skip }, () => {});
} else {
  const service = createClient(url, serviceKey, { auth: { persistSession: false } });
  const suffix = Date.now();
  let moveId;

  test.before(async () => {
    const { data, error } = await service
      .schema('cruxenio')
      .from('moves')
      .insert({ slug: `vote-route-${suffix}`, title: 'Vote route', summary: 's', situation: 's' })
      .select('id')
      .single();
    assert.equal(error, null);
    moveId = data.id;
  });

  test.after(async () => {
    await service.schema('cruxenio').from('move_votes').delete().eq('move_id', moveId);
    await service.schema('cruxenio').from('moves').delete().eq('id', moveId);
  });

  async function vote(body, cookie, forwardedFor) {
    const headers = { 'content-type': 'application/json' };
    if (cookie) headers.cookie = cookie;
    if (forwardedFor) headers['x-forwarded-for'] = forwardedFor;
    const response = await fetch(`${baseUrl}/api/vote`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const setCookie = response.headers.getSetCookie?.()[0] || response.headers.get('set-cookie');
    return { status: response.status, body: await response.json().catch(() => null), setCookie };
  }

  test('the server issues a signed HttpOnly session and counts one vote', async () => {
    const first = await vote({ move_id: moveId });
    assert.equal(first.status, 200);
    assert.equal(first.body.ok, true);
    assert.equal(first.body.duplicate, false);
    assert.equal(first.body.votes, 1);
    assert.match(first.setCookie, /HttpOnly/i);
    assert.match(first.setCookie, /cruxenio_vote_session=[0-9a-f-]+\.[A-Za-z0-9_-]+/);

    const cookie = first.setCookie.split(';')[0];
    const second = await vote({ move_id: moveId }, cookie);
    assert.equal(second.status, 200);
    assert.equal(second.body.duplicate, true);
    assert.equal(second.body.votes, 1);
  });

  test('a forged session cookie is not trusted', async () => {
    const forged = 'cruxenio_vote_session=4e29842c-1a8d-4c61-8e15-06cfe8f8e7bd.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const result = await vote({ move_id: moveId }, forged);
    assert.equal(result.status, 200);
    // The server replaced the forged identifier with a fresh signed session.
    assert.ok(result.setCookie);
    assert.ok(!result.setCookie.includes('4e29842c-1a8d-4c61-8e15-06cfe8f8e7bd.AAAA'));
  });

  test('invalid and unknown moves are rejected', async () => {
    assert.equal((await vote({ move_id: 'not-a-uuid' })).status, 400);
    assert.equal((await vote({ move_id: '11111111-1111-4111-8111-111111111111' })).status, 404);
  });

  test('one address is rate limited after ten votes', async () => {
    const forwardedFor = `203.0.113.${suffix % 250}`;
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await vote({ move_id: moveId }, null, forwardedFor);
    }
    assert.equal(last.status, 429);
    assert.match(last.body.error, /Too many votes/);
  });
}
