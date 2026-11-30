// A helper's own transcript, read from main (read-only) while something shows it

import { useEffect, useSyncExternalStore } from 'react';
import { helperKey, type HelperTranscript } from '@shared/helperAgents';

interface Entry {
  leadId: string;
  helperId: string;
  data: HelperTranscript | null;
  listeners: Set<() => void>;
  /** Interval each mounted user wants (ms) */
  wants: Map<symbol, number>;
  timer: number;
  busy: boolean;
}

const entries = new Map<string, Entry>();
const KEEP = 24;

function entryFor(leadId: string, helperId: string): Entry {
  const key = helperKey(leadId, helperId);
  let e = entries.get(key);
  if (!e) {
    e = {
      leadId,
      helperId,
      data: null,
      listeners: new Set(),
      wants: new Map(),
      timer: 0,
      busy: false,
    };
    entries.set(key, e);
    if (entries.size > KEEP) {
      for (const [k, other] of entries) {
        if (entries.size <= KEEP) break;
        if (other.wants.size === 0 && other.listeners.size === 0 && k !== key) entries.delete(k);
      }
    }
  }
  return e;
}

async function readNow(e: Entry): Promise<void> {
  if (e.busy) return;
  e.busy = true;
  try {
    const next = await window.crew.helperTranscript(e.leadId, e.helperId);
    if (!same(e.data, next)) {
      e.data = next;
      for (const l of e.listeners) l();
    }
  } catch {
    // main is busy or gone: keep what we had, try again on the next tick
  } finally {
    e.busy = false;
  }
}

// Cheap equality: the same file time, the same number of entries and the same last entry.
function same(a: HelperTranscript | null, b: HelperTranscript): boolean {
  if (a === null) return false;
  if (a.found !== b.found || a.updatedAt !== b.updatedAt || a.items.length !== b.items.length)
    return false;
  if (a.background.length !== b.background.length) return false;
  const x = a.items[a.items.length - 1];
  const y = b.items[b.items.length - 1];
  return JSON.stringify(x) === JSON.stringify(y);
}

function schedule(e: Entry): void {
  window.clearInterval(e.timer);
  e.timer = 0;
  if (e.wants.size === 0) return;
  const every = Math.max(1000, Math.min(...e.wants.values()));
  e.timer = window.setInterval(() => void readNow(e), every);
}

export function useHelperTranscript(
  leadId: string,
  helperId: string,
  options: { active: boolean; intervalMs: number },
): HelperTranscript | null {
  const e = entryFor(leadId, helperId);
  const data = useSyncExternalStore(
    (listener) => {
      e.listeners.add(listener);
      return () => e.listeners.delete(listener);
    },
    () => e.data,
  );
  const { active, intervalMs } = options;
  useEffect(() => {
    if (!active) return;
    const me = Symbol('helper-reader');
    e.wants.set(me, intervalMs);
    schedule(e);
    void readNow(e);
    return () => {
      e.wants.delete(me);
      schedule(e);
    };
  }, [e, active, intervalMs]);
  return data;
}
