'use client';

import { useState } from 'react';

export function Vote({ moveId, initialVotes }: { moveId: string; initialVotes: number }) {
  const [votes, setVotes] = useState(initialVotes);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function vote() {
    if (loading) return;

    setLoading(true);
    setFeedback('');
    setVotes((current) => current + 1);

    try {
      const response = await fetch('/api/vote', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ move_id: moveId }),
      });
      const result = await response.json().catch(() => null);

      if (!response.ok) {
        setVotes((current) => Math.max(0, current - 1));
        setFeedback(
          response.status === 429
            ? 'Too many votes from this network. Try again later.'
            : 'Your vote could not be saved. Please try again.',
        );
        return;
      }

      if (typeof result?.votes === 'number') setVotes(result.votes);
      else setVotes((current) => current);

      setFeedback(
        result?.duplicate
          ? 'Your vote was already counted from this browser.'
          : 'Vote counted.',
      );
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
