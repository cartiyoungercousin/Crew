export type FeedbackKind =
  | 'purchase'
  | 'levelUp'
  // A new rank reached (RankMoments plays its own chime; this only draws).
  | 'rankUp'
  | 'roomSwitch';

type Listener = (kind: FeedbackKind) => void;

const listeners = new Set<Listener>();

// Say a feedback moment happened. Safe to call with nobody listening (Professional mode, tests).
export function emitFeedback(kind: FeedbackKind): void {
  for (const l of [...listeners]) {
    try {
      l(kind);
    } catch (error) {
      console.warn('[crew] feedback listener failed', error);
    }
  }
}

export function onFeedback(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
