import { useEffect, useRef } from 'react';
import { listenForPanelEscape } from './modalStack';

export function usePanelEscape(onEscape: () => void): void {
  const latest = useRef(onEscape);
  useEffect(() => {
    latest.current = onEscape;
  });
  useEffect(() => listenForPanelEscape(() => latest.current()), []);
}
