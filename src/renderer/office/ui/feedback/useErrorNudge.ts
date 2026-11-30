import { useEffect, useRef } from 'react';
import { usePlayUi } from '../audio/AudioUiContext';
import { msSinceGesture } from './gesture';

export const NUDGE_AFTER_GESTURE_MS = 2000;
export const NUDGE_GAP_MS = 1200;

let lastNudge = Number.NEGATIVE_INFINITY;

export function takeNudge(nowMs: number, sinceGestureMs: number): boolean {
  if (sinceGestureMs > NUDGE_AFTER_GESTURE_MS) return false;
  if (nowMs - lastNudge < NUDGE_GAP_MS) return false;
  lastNudge = nowMs;
  return true;
}

/** Tests only */
export function resetNudge(): void {
  lastNudge = Number.NEGATIVE_INFINITY;
}

export function useErrorNudge(message: string | null | undefined): void {
  const playUi = usePlayUi();
  const play = useRef(playUi);
  useEffect(() => {
    play.current = playUi;
  }, [playUi]);
  useEffect(() => {
    if (!message) return;
    const now = performance.now();
    if (takeNudge(now, msSinceGesture(now))) play.current('uiNudge');
  }, [message]);
}
