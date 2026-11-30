import { useSyncExternalStore } from 'react';
import { getCurrentRoomId, setCurrentRoomId } from '../../../shared/roomStores';
import type { OfficeController } from '../../OfficeController';
import { emitFeedback } from '../feedback/feedbackBus';

export type TransitionPhase = 'idle' | 'moving';

let phase: TransitionPhase = 'idle';
const listeners = new Set<() => void>();

function setPhase(next: TransitionPhase): void {
  if (next === phase) return;
  phase = next;
  for (const l of listeners) l();
}

export function useTransitionPhase(): TransitionPhase {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => phase,
  );
}

export async function transitionToRoom(
  office: OfficeController | null,
  roomId: string,
  afterSwap?: () => void,
): Promise<void> {
  if (office === null) {
    setCurrentRoomId(roomId);
    afterSwap?.();
    return;
  }
  if (!office.tripping && getCurrentRoomId() === roomId) {
    // already here: nothing to walk through (the intro of a new project still starts)
    afterSwap?.();
    return;
  }
  if (phase === 'idle') emitFeedback('roomSwitch');
  setPhase('moving');
  try {
    await office.goToRoom(roomId, afterSwap);
  } finally {
    if (!office.tripping) setPhase('idle');
  }
}
