import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import {
  clientIp,
  hashIp,
  newSessionId,
  readCookie,
  sessionCookieName,
  sessionCookieOptions,
  signSessionId,
  verifySessionCookie,
} from '@/lib/vote-session.mjs';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const RATE_LIMIT_MAX_VOTES = 10;

export async function POST(request: Request) {
  let sessionId: string | null = null;
  let issueCookie = false;

  try {
    const body = await request.json().catch(() => null);
    const moveId = String(body?.move_id ?? '').toLowerCase();

    if (!uuidPattern.test(moveId)) {
      return NextResponse.json({ error: 'Invalid move.' }, { status: 400 });
    }

    sessionId = verifySessionCookie(
      readCookie(request.headers.get('cookie'), sessionCookieName),
    );
    if (!sessionId) {
      sessionId = newSessionId();
      issueCookie = true;
    }

    const ipHash = hashIp(clientIp(request));
    const supabase = createServerSupabaseClient();

    const { data: move, error: moveError } = await supabase
      .schema('cruxenio')
      .from('moves')
      .select('id')
      .eq('id', moveId)
      .eq('status', 'published')
      .maybeSingle();

    if (moveError) {
      console.error(moveError);
      return NextResponse.json({ error: 'Voting is unavailable.' }, { status: 500 });
    }
    if (!move) {
      return NextResponse.json({ error: 'Move not found.' }, { status: 404 });
    }

    if (ipHash) {
      const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();
      const { count, error: countError } = await supabase
        .schema('cruxenio')
        .from('move_votes')
        .select('id', { count: 'exact', head: true })
        .eq('ip_hash', ipHash)
        .gte('created_at', since);

      if (!countError && (count ?? 0) >= RATE_LIMIT_MAX_VOTES) {
        return NextResponse.json(
          { error: 'Too many votes from this network. Try again later.' },
          { status: 429, headers: { 'Retry-After': '3600' } },
        );
      }
    }

    const { error: insertError } = await supabase
      .schema('cruxenio')
      .from('move_votes')
      .insert({ move_id: moveId, session_id: sessionId, value: 1, ip_hash: ipHash });

    if (insertError && insertError.code !== '23505') {
      console.error(insertError);
      return NextResponse.json({ error: 'Vote could not be saved.' }, { status: 500 });
    }

    const { count: total, error: totalError } = await supabase
      .schema('cruxenio')
      .from('move_votes')
      .select('id', { count: 'exact', head: true })
      .eq('move_id', moveId);

    if (totalError) console.error(totalError);

    const response = NextResponse.json({
      ok: true,
      duplicate: insertError?.code === '23505',
      votes: total ?? 0,
    });
    if (issueCookie && sessionId) {
      response.cookies.set(sessionCookieName, signSessionId(sessionId), sessionCookieOptions);
    }
    return response;
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Voting is unavailable.' }, { status: 500 });
  }
}
