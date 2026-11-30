import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlayUi } from '../audio/AudioUiContext';

export function useSentPulse(): [sent: boolean, pulse: () => void] {
  const [sent, setSent] = useState(false);
  const timer = useRef<number | null>(null);
  const playUi = usePlayUi();
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  const pulse = useCallback(() => {
    playUi('send');
    if (timer.current !== null) window.clearTimeout(timer.current);
    setSent(false);
    // one frame off, then on: a second send in a row plays it again
    window.requestAnimationFrame(() => {
      setSent(true);
      timer.current = window.setTimeout(() => setSent(false), 700);
    });
  }, [playUi]);
  return [sent, pulse];
}
