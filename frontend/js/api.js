/**
 * Backend API client for Chess AI moves and validation.
 */
export async function fetchAiMove(fen, difficulty = 'medium', signal) {
  const response = await fetch('/api/ai/move', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fen, difficulty }),
    signal,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `AI request failed (${response.status})`);
  }

  return payload;
}
