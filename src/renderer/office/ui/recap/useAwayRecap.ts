import { useCallback, useEffect, useRef, useState } from 'react';
import { buildAwayRecap, lookStep, type AwayRecap } from '@shared/awayRecap';
import { withResumeLines, resumeLines } from '@shared/limitRecap';
import { localDayStart } from '@shared/tokenStats';
import { buildUpdateLines } from '@shared/updateBoard';
import { agentStore } from '../../../shared/agentStore';
import { limitResumesNow } from '../../../shared/queueStore';
import { roomStore } from '../../../shared/roomStores';
import { useAppState } from '../../../shared/useAppState';
import { fetchTurns } from '../dashboard/updates/updatesActions';

export const LAST_LOOKED_KEY = 'crew.recap.lastLooked';
const HEARTBEAT_MS = 30_000;
const TURN_LIMIT = 400;

function readStored(now: number): number {
  try {
    const n = Number(window.localStorage.getItem(LAST_LOOKED_KEY));
    return Number.isFinite(n) && n > 0 && n <= now ? n : now;
  } catch {
    return now;
  }
}
function writeStored(at: number): void {
  try {
    window.localStorage.setItem(LAST_LOOKED_KEY, String(at));
  } catch {
    // storage may be unavailable; the in-memory time still works
  }
}

export interface AwayRecapState {
  recap: AwayRecap | null;
  dismiss: () => void;
}

export function useAwayRecap(): AwayRecapState {
  const appState = useAppState();
  const hidden = appState?.officeHidden ?? false;
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const last = useRef<number>(readStored(Date.now()));
  const wasLooking = useRef(true);
  const [recap, setRecap] = useState<AwayRecap | null>(null);
  const pendingFrom = useRef<number | null>(null);
  const fetching = useRef(false);

  const compute = useCallback(async (from: number, to: number): Promise<void> => {
    if (fetching.current) return;
    fetching.current = true;
    try {
      const rows = await fetchTurns({ limit: TURN_LIMIT, extras: true, from: localDayStart(from) });
      const agents = agentStore
        .getSnapshot()
        .map((a) => ({ config: a.config, pendingApprovals: a.pendingApprovals }));
      const lines = buildUpdateLines({
        turns: rows,
        reviews: [],
        agents,
        rooms: roomStore.getSnapshot(),
      });
      const since = Math.min(from, pendingFrom.current ?? from);
      // a limit continue that ran while away: one more line, from the recorded item and its turn's
      // recorded tokens
      const resumed = resumeLines(
        limitResumesNow(),
        rows,
        agents.map((a) => ({ id: a.config.id, name: a.config.name, color: a.config.color })),
        since,
        to,
      );
      const built = withResumeLines(buildAwayRecap(lines, since, to), resumed, since, to);
      if (built) {
        pendingFrom.current = since;
        setRecap(built);
      }
    } catch {
      // the recorded turns could not be read: no card this time
    } finally {
      fetching.current = false;
    }
  }, []);

  useEffect(() => {
    const looking = (): boolean =>
      document.hasFocus() && document.visibilityState !== 'hidden' && !hiddenRef.current;
    const tick = (): void => {
      const now = Date.now();
      const isLooking = looking();
      if (!isLooking) {
        wasLooking.current = false;
        return;
      }
      const step = lookStep(last.current, now, true);
      const from = last.current;
      last.current = step.lastLooked;
      writeStored(step.lastLooked);
      wasLooking.current = true;
      if (step.returnedAfter !== null) void compute(from, now);
    };
    // the moment the user looks away is the last time they looked
    const leave = (): void => {
      if (wasLooking.current) {
        last.current = Math.max(last.current, Date.now());
        writeStored(last.current);
      }
      wasLooking.current = false;
    };
    const onFocus = (): void => tick();
    const onVisibility = (): void => (document.visibilityState === 'hidden' ? leave() : tick());
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', leave);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(tick, HEARTBEAT_MS);
    tick();
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', leave);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [compute]);

  // hidden to the tray or minimized counts as away; shown again counts as a return
  useEffect(() => {
    if (appState === null) return;
    if (hidden) {
      if (wasLooking.current) {
        last.current = Math.max(last.current, Date.now());
        writeStored(last.current);
      }
      wasLooking.current = false;
    } else if (document.hasFocus()) {
      const now = Date.now();
      const step = lookStep(last.current, now, true);
      const from = last.current;
      last.current = step.lastLooked;
      writeStored(step.lastLooked);
      wasLooking.current = true;
      if (step.returnedAfter !== null) void compute(from, now);
    }
  }, [hidden, appState, compute]);

  const dismiss = useCallback(() => {
    pendingFrom.current = null;
    setRecap(null);
  }, []);
  return { recap, dismiss };
}
