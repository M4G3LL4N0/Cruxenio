'use client';

import { useState } from 'react';
import { createBrowserSupabaseClient } from '@/lib/supabase/browser';

const voteSessionKey = 'cruxenio.vote-session.v1';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function getVoteSessionId(): string | null {
  try {
    const saved = window.localStorage.getItem(voteSessionKey);
    if (saved && uuidPattern.test(saved)) return saved;

    const sessionId = window.crypto.randomUUID();
    window.localStorage.setItem(voteSessionKey, sessionId);
    return sessionId;
  } catch {
    return null;
  }
}

export function Vote({ moveId, initialVotes }: { moveId: string; initialVotes: number }) {
  const [votes, setVotes] = useState(initialVotes);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function vote() {
    if (loading) return;

    const sessionId = getVoteSessionId();
    if (!sessionId) {
      setFeedback('This browser could not save a vote session. Check storage settings and try again.');
      return;
    }

    setLoading(true);
    setFeedback('');
    setVotes((current) => current + 1);

    try {
      const supabase = createBrowserSupabaseClient();
      const { error } = await supabase
        .schema('cruxenio')
        .from('move_votes')
        .insert([{ move_id: moveId, session_id: sessionId, value: 1 }]);

      if (error) {
        setVotes((current) => Math.max(0, current - 1));
        setFeedback(
          error.code === '23505'
            ? 'Your vote was already counted from this browser.'
            : 'Your vote could not be saved. Please try again.',
        );
        return;
      }

      setFeedback('Vote counted.');
    } catch {
      setVotes((current) => Math.max(0, current - 1));
      setFeedback('Your vote could not be saved. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={vote}
        disabled={loading}
        aria-label={loading ? 'Saving vote' : `Vote for this move. ${votes} votes`}
        className="text-sm text-white/60 hover:text-white flex items-center gap-1"
      >
        <span aria-hidden="true">▲</span>
        <span>{votes}</span>
      </button>
      <span className="sr-only" role="status" aria-live="polite">{feedback}</span>
    </>
  );
}
