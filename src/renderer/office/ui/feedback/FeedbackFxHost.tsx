import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { agentStore } from '../../../shared/agentStore';
import { prefersReducedMotion } from '../../../shared/theme/theme';
import { usePlayUi } from '../audio/AudioUiContext';
import { emitFeedback, onFeedback, type FeedbackKind } from './feedbackBus';
import { FxWatcher, arriveElement, pulseElement } from './fx';
import './feedback-fx.css';

const BURST_MS = 1300;
// The motes that rise from a level or rank glow, at these angles (degrees from straight up) and
// distances (px).
const MOTES: readonly { angle: number; distance: number; delay: number }[] = [
  { angle: -62, distance: 34, delay: 0 },
  { angle: -30, distance: 42, delay: 40 },
  { angle: -8, distance: 48, delay: 10 },
  { angle: 14, distance: 44, delay: 60 },
  { angle: 38, distance: 40, delay: 20 },
  { angle: 64, distance: 32, delay: 70 },
];

declare global {
  interface Window {
    __crewFeedback?: { emit: (kind: FeedbackKind) => void };
  }
}

function devTools(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return localStorage.getItem('crew.dev') === '1';
  } catch {
    return false;
  }
}

interface Burst {
  id: number;
  x: number;
  y: number;
}

function burstOrigin(): { x: number; y: number } {
  const chip = document.querySelector('.wallet-chip[data-variant="toolbar"]');
  const r = chip?.getBoundingClientRect();
  if (r && r.width > 0 && r.height > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  return { x: window.innerWidth / 2, y: 64 };
}

export function FeedbackFxHost() {
  const playUi = usePlayUi();
  const play = useRef(playUi);
  useEffect(() => {
    play.current = playUi;
  }, [playUi]);
  const [bursts, setBursts] = useState<readonly Burst[]>([]);
  const nextId = useRef(1);

  // dev builds (or localStorage crew.dev = 1): a handle to play a moment by hand, for checking the
  // effects
  useEffect(() => {
    if (!devTools()) return;
    window.__crewFeedback = { emit: emitFeedback };
    return () => {
      delete window.__crewFeedback;
    };
  }, []);

  // the moments from the bus
  useEffect(() => {
    const timers = new Set<number>();
    const glow = () => {
      if (prefersReducedMotion()) return;
      const id = nextId.current++;
      setBursts((list) => [...list.slice(-2), { id, ...burstOrigin() }]);
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        setBursts((list) => list.filter((b) => b.id !== id));
      }, BURST_MS);
      timers.add(timer);
    };
    const off = onFeedback((kind: FeedbackKind) => {
      if (kind === 'purchase') play.current('purchase');
      else if (kind === 'roomSwitch') play.current('roomSwitch');
      else if (kind === 'levelUp') {
        play.current('levelUp');
        glow();
      } else if (kind === 'rankUp') glow(); // its chime is RankMoments' own
    });
    return () => {
      off();
      for (const t of timers) window.clearTimeout(t);
    };
  }, []);

  // count pulses and arrival glows, for the whole window
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return;
    let lastApprovalAt = Number.NEGATIVE_INFINITY;
    const offAgents = agentStore.subscribeEvents((_agent, event) => {
      if (event?.type === 'tool_request') lastApprovalAt = performance.now();
    });
    const watcher = new FxWatcher({
      sink: { pulse: pulseElement, arrive: arriveElement },
      reducedMotion: prefersReducedMotion,
      lastApprovalAt: () => lastApprovalAt,
      now: () => performance.now(),
    });
    const observer = new MutationObserver((records) => watcher.handle(records));
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      characterDataOldValue: true,
    });
    return () => {
      observer.disconnect();
      offAgents();
    };
  }, []);

  if (bursts.length === 0) return null;
  return (
    <div className="fx-layer" aria-hidden="true">
      {bursts.map((b) => (
        <div key={b.id} className="fx-burst" style={{ left: b.x, top: b.y }}>
          <span className="fx-burst-glow" />
          <span className="fx-burst-ring" />
          {MOTES.map((m, i) => (
            <span
              key={i}
              className="fx-burst-mote"
              style={
                {
                  '--fx-dx': `${Math.sin((m.angle * Math.PI) / 180) * m.distance}px`,
                  '--fx-dy': `${-Math.cos((m.angle * Math.PI) / 180) * m.distance}px`,
                  animationDelay: `${m.delay}ms`,
                } as CSSProperties
              }
            />
          ))}
        </div>
      ))}
    </div>
  );
}
