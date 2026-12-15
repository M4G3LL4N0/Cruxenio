import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * Server-managed anonymous voting session.
 *
 * The browser never chooses its own voting identifier: the server issues a
 * random UUID inside an HttpOnly cookie signed with an HMAC. A client cannot
 * forge or edit the identifier without the server secret, and clearing the
 * cookie is additionally covered by the per-IP rate limit.
 */

export const sessionCookieName = 'cruxenio_vote_session';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** @type {import('next/dist/compiled/@edge-runtime/cookies').ResponseCookie | {}} */
export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: 60 * 60 * 24 * 365,
};

function getSecret() {
  const explicit = process.env.VOTE_SESSION_SECRET;
  if (explicit) return explicit;
  const fallback = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!fallback) {
    throw new Error(
      'Missing VOTE_SESSION_SECRET (or SUPABASE_SERVICE_ROLE_KEY as fallback)',
    );
  }
  return `cruxenio-vote-session:${fallback}`;
}

/** @param {string} value @param {string} scope */
function hmac(value, scope) {
  return createHmac('sha256', getSecret()).update(`${scope}:${value}`).digest();
}

/** @returns {string} */
export function newSessionId() {
  return randomUUID();
}

/** @param {string} sessionId @returns {string} */
export function signSessionId(sessionId) {
  return `${sessionId}.${hmac(sessionId, 'session').toString('base64url')}`;
}

/** @param {string | null | undefined} cookieValue @returns {string | null} */
export function verifySessionCookie(cookieValue) {
  if (!cookieValue) return null;
  const separator = cookieValue.lastIndexOf('.');
  if (separator <= 0) return null;
  const sessionId = cookieValue.slice(0, separator);
  const provided = cookieValue.slice(separator + 1);
  if (!uuidPattern.test(sessionId) || !provided) return null;

  let providedBytes;
  try {
    providedBytes = Buffer.from(provided, 'base64url');
  } catch {
    return null;
  }
  const expected = hmac(sessionId, 'session');
  if (
    providedBytes.length !== expected.length ||
    !timingSafeEqual(providedBytes, expected)
  ) {
    return null;
  }
  return sessionId;
}

/** Keyed hash so raw client addresses are never stored. @param {string | null} ip @returns {string | null} */
export function hashIp(ip) {
  if (!ip) return null;
  return hmac(ip, 'ip').toString('hex');
}

/** @param {Request} request @returns {string | null} */
export function clientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0].trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip') || null;
}

/** @param {string | null} cookieHeader @param {string} name @returns {string | null} */
export function readCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return null;
}
