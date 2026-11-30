// notices a NEW Claude Code transcript file within a couple of seconds

import { watch, type FSWatcher } from 'node:fs';
import type { Scheduler } from '../agents/Scheduler';

export const WATCH_DEBOUNCE_MS = 800;
export const WATCH_RETRY_MS = 30_000;

// The little part of fs.watch the watcher uses (tests pass a fake).
export interface WatchHandle {
  close(): void;
  on(event: 'error', listener: (error: Error) => void): unknown;
}
export type WatchFn = (
  dir: string,
  listener: (eventType: string, filename: string | null) => void,
) => WatchHandle;

const realWatch: WatchFn = (dir, listener) =>
  watch(dir, { recursive: true, persistent: false }, (type, name) =>
    listener(type, name === null ? null : String(name)),
  ) as FSWatcher;

export interface TranscriptWatcherOptions {
  dir: string;
  scheduler: Scheduler;
  onChange: () => void;
  accept?: (relativePath: string) => boolean;
  watchFn?: WatchFn;
  debounceMs?: number;
  retryMs?: number;
}

export function isNewFileEvent(
  eventType: string,
  filename: string | null,
  accept?: (relativePath: string) => boolean,
): boolean {
  if (eventType !== 'rename') return false;
  if (filename === null || filename === '') return true; // unknown name: look, to be safe
  const name = filename.replace(/\\/g, '/');
  if (accept) return accept(name);
  return name.endsWith('.jsonl') || !name.includes('.');
}

export class TranscriptWatcher {
  private handle: WatchHandle | null = null;
  private debounce: unknown = null;
  private retry: unknown = null;
  private disposed = false;

  constructor(private readonly options: TranscriptWatcherOptions) {}

  /** True while a watch is in place (false means the slow scan is doing all the work) */
  get watching(): boolean {
    return this.handle !== null;
  }

  start(): void {
    if (this.disposed || this.handle !== null) return;
    try {
      const handle = (this.options.watchFn ?? realWatch)(this.options.dir, (type, name) =>
        this.onEvent(type, name),
      );
      handle.on('error', () => this.drop());
      this.handle = handle;
    } catch {
      this.handle = null;
      this.armRetry();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.drop(false);
    if (this.debounce !== null) this.options.scheduler.clearTimeout(this.debounce);
    if (this.retry !== null) this.options.scheduler.clearTimeout(this.retry);
    this.debounce = null;
    this.retry = null;
  }

  private onEvent(type: string, name: string | null): void {
    if (this.disposed || !isNewFileEvent(type, name, this.options.accept)) return;
    if (this.debounce !== null) this.options.scheduler.clearTimeout(this.debounce);
    this.debounce = this.options.scheduler.setTimeout(() => {
      this.debounce = null;
      if (!this.disposed) this.options.onChange();
    }, this.options.debounceMs ?? WATCH_DEBOUNCE_MS);
  }

  /** the watcher failed: close it and try again later (the 30 s scan covers the gap) */
  private drop(retry = true): void {
    const handle = this.handle;
    this.handle = null;
    try {
      handle?.close();
    } catch {
      // already closed
    }
    if (retry && !this.disposed) this.armRetry();
  }

  private armRetry(): void {
    if (this.retry !== null || this.disposed) return;
    this.retry = this.options.scheduler.setTimeout(() => {
      this.retry = null;
      this.start();
    }, this.options.retryMs ?? WATCH_RETRY_MS);
  }
}
