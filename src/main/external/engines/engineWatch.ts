import { join } from 'node:path';
import type { Scheduler } from '../../agents/Scheduler';
import { TranscriptWatcher, type WatchFn } from '../TranscriptWatcher';

const segments = (path: string): string[] => path.split('/').filter((s) => s !== '');

/** A created or removed path under `<codex home>/sessions` that may mean a new session */
export function acceptCodexPath(relativePath: string): boolean {
  const parts = segments(relativePath);
  const last = parts.at(-1) ?? '';
  if (/^rollout-.*\.jsonl$/.test(last)) return true;
  // the year / month / day folders (all digits); a new day's folder appears just before its first
  // rollout
  return parts.length <= 3 && parts.every((p) => /^\d+$/.test(p));
}

export interface EngineWatchersOptions {
  // `$CODEX_HOME` or ~/.codex.
  codexHome: string;
  scheduler: Scheduler;
  onChange: () => void;
  watchFn?: WatchFn;
  debounceMs?: number;
  retryMs?: number;
}

export class EngineWatchers {
  readonly codex: TranscriptWatcher;

  constructor(options: EngineWatchersOptions) {
    const shared = {
      scheduler: options.scheduler,
      onChange: options.onChange,
      ...(options.watchFn ? { watchFn: options.watchFn } : {}),
      ...(options.debounceMs !== undefined ? { debounceMs: options.debounceMs } : {}),
      ...(options.retryMs !== undefined ? { retryMs: options.retryMs } : {}),
    };
    this.codex = new TranscriptWatcher({
      ...shared,
      dir: join(options.codexHome, 'sessions'),
      accept: acceptCodexPath,
    });
  }

  start(): void {
    this.codex.start();
  }

  dispose(): void {
    this.codex.dispose();
  }
}
