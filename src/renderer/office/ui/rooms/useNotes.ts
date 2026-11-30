import { useEffect, useState } from 'react';
import type { PinnedNote } from '@shared/claudeMd';

const NONE: readonly PinnedNote[] = [];

export function useNotes(roomId: string | null): readonly PinnedNote[] {
  const [state, setState] = useState<{ roomId: string; notes: readonly PinnedNote[] } | null>(null);
  useEffect(() => {
    if (roomId === null) return;
    let cancelled = false;
    let gotBroadcast = false;
    const off = window.crew.onNotesChanged((change) => {
      if (change.roomId !== roomId) return;
      gotBroadcast = true;
      setState({ roomId, notes: change.notes });
    });
    window.crew
      .listNotes(roomId)
      .then((list) => {
        if (!cancelled && !gotBroadcast) setState({ roomId, notes: list });
      })
      .catch((error) => console.warn('[crew] listNotes failed', error));
    return () => {
      cancelled = true;
      off();
    };
  }, [roomId]);
  return state !== null && state.roomId === roomId ? state.notes : NONE;
}
