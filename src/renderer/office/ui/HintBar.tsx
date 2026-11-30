import { useEffect, useState } from 'react';
import { HINT_SESSIONS } from '@shared/settings';

let sessionDecision: Promise<boolean> | null = null;

function decideOncePerSession(): Promise<boolean> {
  sessionDecision ??= window.crew
    .getSettings()
    .then((settings) => {
      const seen = settings['ui.hintSessions'];
      void window.crew.setSetting('ui.hintSessions', Math.min(seen + 1, 1000));
      return seen < HINT_SESSIONS;
    })
    .catch(() => false);
  return sessionDecision;
}

export function useHintThisSession(): boolean {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let alive = true;
    void decideOncePerSession().then((value) => {
      if (alive) setShow(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return show;
}

export function HintBar() {
  return <p className="hint-bar">Click to chat, double-click to zoom</p>;
}
