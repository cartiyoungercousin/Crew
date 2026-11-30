// The timeline as a renderer store

import { useEffect, useSyncExternalStore } from 'react';
import { TimelineLog, type TimelineEntry } from '@shared/timeline';
import { agentStore } from './agentStore';

class TimelineStore {
  private log = new TimelineLog();
  private snapshot: readonly TimelineEntry[] = [];
  private readonly listeners = new Set<() => void>();
  private started = false;
  private frame = 0;

  start(): void {
    if (this.started) return;
    this.started = true;
    agentStore.start();
    agentStore.subscribeEvents((_agent, event) => {
      if (event && this.log.push(event)) this.schedule();
    });
    agentStore.subscribeRemovals((id) => {
      this.log.forgetAgent(id);
      this.schedule();
    });
    void window.crew
      .listTimeline()
      .then((history) => {
        this.log.load(history);
        this.schedule();
      })
      .catch(() => undefined); // no history is not an error: the list just starts from now
  }

  private schedule(): void {
    if (this.frame !== 0) return;
    this.frame = window.setTimeout(() => {
      this.frame = 0;
      this.snapshot = this.log.entries();
      for (const l of this.listeners) l();
    }, 120);
  }

  getSnapshot = (): readonly TimelineEntry[] => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

export const timelineStore = new TimelineStore();

// the recent timeline, newest first (all agents). Starts the store on first use.
export function useTimeline(): readonly TimelineEntry[] {
  useEffect(() => {
    timelineStore.start();
  }, []);
  return useSyncExternalStore(timelineStore.subscribe, timelineStore.getSnapshot);
}
