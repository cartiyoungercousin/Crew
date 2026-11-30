// the numbers for the Crew Wrapped window

import { useEffect, useState } from 'react';
import type { WrappedBundle } from '@shared/wrapped/types';
import { readWrapped } from './wrappedActions';

const ALL_ROOMS = '*';
const kept = new Map<string, WrappedBundle>();

const keyOf = (roomId: string | null): string => roomId ?? ALL_ROOMS;

export function sameNumbers(a: WrappedBundle | null, b: WrappedBundle): boolean {
  if (!a) return false;
  return (
    JSON.stringify([a.week, a.month, a.all, a.allTokens, a.feats]) ===
    JSON.stringify([b.week, b.month, b.all, b.allTokens, b.feats])
  );
}

export interface WrappedData {
  bundle: WrappedBundle | null;
  // The first answer has not come yet and nothing is kept.
  loading: boolean;
  failed: boolean;
}

export function useWrappedBundle(roomId: string | null, openCount: number): WrappedData {
  const key = keyOf(roomId);
  const [fetched, setFetched] = useState<{ key: string; bundle: WrappedBundle } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    readWrapped(roomId).then(
      (fresh) => {
        if (!live) return;
        if (!fresh) {
          setFailedKey(key);
          return;
        }
        kept.set(key, fresh);
        setFailedKey(null);
        setFetched((old) =>
          old && old.key === key && sameNumbers(old.bundle, fresh) ? old : { key, bundle: fresh },
        );
      },
      () => {
        if (live) setFailedKey(key);
      },
    );
    return () => {
      live = false;
    };
    // a fresh read each time the window opens or the room changes
  }, [key, openCount, roomId]);

  // what is shown: this room's fresh answer, else the last one kept for it (the window opens on
  // that at once)
  const bundle = fetched?.key === key ? fetched.bundle : (kept.get(key) ?? null);
  const failed = failedKey === key && bundle === null;
  return { bundle, loading: bundle === null && !failed, failed };
}
