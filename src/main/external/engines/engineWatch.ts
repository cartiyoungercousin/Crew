import { join } from 'node:path';
import type { Scheduler } from '../../agents/Scheduler';
import { TranscriptWatcher, type WatchFn } from '../TranscriptWatcher';

const segments = (path: string): string[] => path.split('/').filter((s) => s !== '');

export function acceptCodexPath(relativePath: string): boolean {
  const parts = segments(relativePath);
  const last = parts.at(-1) ?? '';
  if (/^rollout-.*\.jsonl$/.test(last)) return true;
  // the year / month / day folders (all digits); a new day's folder appears just before its first
  // rollout
  return parts.length <= 3 && parts.every((p) => /^\d+$/.test(p));
}

// A created or removed path under `~/.gemini/tmp` that may mean a new session.
export function acceptGeminiPath(relativePath: string): boolean {
  const parts = segments(relativePath);
  if (parts.length === 1) return true; // a project folder
  if (parts.length === 2) return parts[1] === 'chats';
  return parts.length === 3 && parts[1] === 'chats' && /^session-.*\.jsonl?$/.test(parts[2] ?? '');
}

export interface EngineWatchersOptions {
  codexHome: string;
  geminiHome: string;
  scheduler: Scheduler;
  onChange: () => void;
  watchFn?: WatchFn;
  debounceMs?: number;
  retryMs?: number;
}

export class EngineWatchers {
  readonly codex: TranscriptWatcher;
  readonly gemini: TranscriptWatcher;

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
    this.gemini = new TranscriptWatcher({
      ...shared,
      dir: join(options.geminiHome, '.gemini', 'tmp'),
      accept: acceptGeminiPath,
    });
  }

  start(): void {
    this.codex.start();
    this.gemini.start();
  }

  dispose(): void {
    this.codex.dispose();
    this.gemini.dispose();
  }
}
