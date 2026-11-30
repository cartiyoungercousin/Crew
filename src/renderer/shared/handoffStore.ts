import type { Handoff } from '@shared/handoff';

export class HandoffStore {
  private list: readonly Handoff[] = [];
  private readonly immediate = new Set<(list: readonly Handoff[]) => void>();
  private readonly reactListeners = new Set<() => void>();
  private started = false;
  private gotBroadcast = false;
  private frame = 0;

  start(): void {
    if (this.started) return;
    this.started = true;
    window.crew.onHandoffsChanged((list) => {
      this.gotBroadcast = true;
      this.set(list);
    });
    void window.crew
      .listHandoffs()
      .then((list) => {
        if (!this.gotBroadcast) this.set(list); // a broadcast is always newer than the snapshot
      })
      .catch((error) => console.error('[crew] listHandoffs failed', error));
  }

  private set(list: readonly Handoff[]): void {
    this.list = list;
    for (const listener of this.immediate) listener(list);
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      for (const listener of this.reactListeners) listener();
    });
    // requestAnimationFrame is paused while the window is hidden: notify on a timer too.
    window.setTimeout(() => {
      if (this.frame === 0) return;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      for (const listener of this.reactListeners) listener();
    }, 250);
  }

  getAll(): readonly Handoff[] {
    return this.list;
  }

  getSnapshot = (): readonly Handoff[] => this.list;

  subscribe = (listener: () => void): (() => void) => {
    this.reactListeners.add(listener);
    return () => this.reactListeners.delete(listener);
  };

  subscribeChanges(listener: (list: readonly Handoff[]) => void): () => void {
    this.immediate.add(listener);
    return () => this.immediate.delete(listener);
  }
}

export const handoffStore = new HandoffStore();
