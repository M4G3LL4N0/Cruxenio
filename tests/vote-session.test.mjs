import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashIp,
  newSessionId,
  readCookie,
  signSessionId,
  verifySessionCookie,
} from '../src/lib/vote-session.mjs';

process.env.VOTE_SESSION_SECRET = 'test-only-secret';

test('signed vote sessions round-trip and reject tampering', () => {
  const sessionId = newSessionId();
  const signed = signSessionId(sessionId);

  assert.equal(verifySessionCookie(signed), sessionId);

  // Forged identifier with the original signature.
  const forgedId = newSessionId();
  const [, mac] = signed.split('.');
  assert.equal(verifySessionCookie(`${forgedId}.${mac}`), null);

  // Edited signature.
  assert.equal(verifySessionCookie(`${sessionId}.${mac.slice(0, -2)}AA`), null);

  // Arbitrary client-chosen values from the previous implementation.
  assert.equal(verifySessionCookie(sessionId), null);
  assert.equal(verifySessionCookie('not-a-uuid.deadbeef'), null);
  assert.equal(verifySessionCookie(''), null);
  assert.equal(verifySessionCookie(undefined), null);
});

test('vote session signatures depend on the server secret', () => {
  const sessionId = newSessionId();
  const signed = signSessionId(sessionId);
  process.env.VOTE_SESSION_SECRET = 'a-different-secret';
  try {
    assert.equal(verifySessionCookie(signed), null);
  } finally {
    process.env.VOTE_SESSION_SECRET = 'test-only-secret';
  }
});

test('client addresses are keyed-hashed rather than stored', () => {
  const first = hashIp('203.0.113.7');
  assert.equal(first, hashIp('203.0.113.7'));
  assert.notEqual(first, hashIp('203.0.113.8'));
  assert.ok(first && !first.includes('203.0.113.7'));
  assert.equal(hashIp(null), null);
});

test('cookie header parsing tolerates unrelated cookies', () => {
  const header = 'theme=dark; cruxenio_vote_session=abc.def; other=1';
  assert.equal(readCookie(header, 'cruxenio_vote_session'), 'abc.def');
  assert.equal(readCookie(header, 'missing'), null);
  assert.equal(readCookie(null, 'cruxenio_vote_session'), null);
});
