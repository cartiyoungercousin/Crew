// The window's copy of the user's music library (the songs main found in the chosen folder)

import { EMPTY_LIBRARY, type MusicLibraryView } from '@shared/music/types';

type Listener = () => void;

class MusicLibraryStore {
  private view: MusicLibraryView = EMPTY_LIBRARY;
  private readonly listeners = new Set<Listener>();
  private started = false;
  // The last folder pick was refused: why (cleared by the next action).
  private problem: string | null = null;

  private api() {
    const crew = (typeof window !== 'undefined' ? window.crew : undefined) as
      { music?: Window['crew']['music'] } | undefined;
    return crew?.music ?? null;
  }

  start(): void {
    if (this.started) return;
    const api = this.api();
    if (!api) return;
    this.started = true;
    api.onChanged((view) => this.set(view));
    api
      .library()
      .then((view) => this.set(view))
      .catch((error: unknown) => console.warn('[crew] music library unavailable', error));
  }

  private set(view: MusicLibraryView): void {
    this.view = view;
    this.problem = view.error ?? null;
    for (const listener of this.listeners) listener();
  }

  getSnapshot = (): MusicLibraryView => this.view;
  getProblem = (): string | null => this.problem;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async pickFolder(): Promise<void> {
    const view = await this.api()?.pickFolder();
    if (view) this.set(view);
  }

  async clearFolder(): Promise<void> {
    const view = await this.api()?.clearFolder();
    if (view) this.set(view);
  }

  async rescan(): Promise<void> {
    const view = await this.api()?.rescan();
    if (view) this.set(view);
  }
}

export const musicLibraryStore = new MusicLibraryStore();
