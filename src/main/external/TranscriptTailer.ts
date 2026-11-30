import { watch as fsWatch, type FSWatcher } from 'node:fs';
import { open } from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';
import { basename, dirname } from 'node:path';
import type { Scheduler } from '../agents/Scheduler';
import { realScheduler } from '../agents/Scheduler';
import { checkTranscriptPath, type TranscriptPathCheck } from './transcriptPath';
import { TranscriptParser, type TranscriptEvent } from './transcriptParser';

export const DEFAULT_DEBOUNCE_MS = 150;
export const DEFAULT_MAX_WAIT_MS = 1000;
export const DEFAULT_INACTIVITY_MS = 30 * 60 * 1000;
/** How many of the newest lines are read once when watching starts */
export const SEED_LINES = 50;
export const SEED_BYTES = 1024 * 1024;
// The most bytes read in one cycle; more than this is read in the next cycle.
export const MAX_READ_BYTES = 8 * 1024 * 1024;
// The most chat messages delivered from one read.
export const MAX_MESSAGES_PER_BATCH = 50;

const CHUNK_BYTES = 256 * 1024;

const LATEST_ONLY: ReadonlySet<string> = new Set([
  'todos_update',
  'tool_output',
  'model_info',
  'context_usage',
  'compaction',
  'usage_limit',
  'test_result',
]);

export function coalesce(events: readonly TranscriptEvent[]): TranscriptEvent[] {
  const lastIndex = new Map<string, number>();
  events.forEach((event, i) => {
    if (LATEST_ONLY.has(event.type)) lastIndex.set(event.type, i);
  });
  const kept = events.filter((event, i) =>
    LATEST_ONLY.has(event.type) ? lastIndex.get(event.type) === i : true,
  );
  // A message is a delta + done pair; keep the newest pairs
  const messageEvents = kept.filter((e) => e.type === 'message_delta' || e.type === 'message_done');
  const drop = Math.max(0, messageEvents.length - MAX_MESSAGES_PER_BATCH * 2);
  if (drop === 0) return kept;
  const dropped = new Set<TranscriptEvent>(messageEvents.slice(0, drop));
  return kept.filter((e) => !dropped.has(e));
}

export type TranscriptWatchResult =
  { ok: true } | { ok: false; reason: Extract<TranscriptPathCheck, { ok: false }>['reason'] };

export interface TranscriptSource {
  watch(
    key: string,
    path: string,
    onEvents: (events: TranscriptEvent[], kind: 'seed' | 'live') => void,
  ): Promise<TranscriptWatchResult>;
  stop(key: string): void;
  isWatching?(key: string): boolean;
}

export interface TranscriptTailerOptions {
  // `<config>/projects`: the only folder transcripts may be in.
  root: string;
  scheduler?: Scheduler;
  now?: () => number;
  debounceMs?: number;
  maxWaitMs?: number;
  inactivityMs?: number;
  maxReadBytes?: number;
  seedLines?: number;
}

interface Watch {
  key: string;
  requested: string;
  realPath: string;
  parser: TranscriptParser;
  decoder: StringDecoder;
  onEvents: (events: TranscriptEvent[], kind: 'seed' | 'live') => void;
  offset: number;
  identity: string;
  fileWatcher: FSWatcher | null;
  dirWatcher: FSWatcher | null;
  timer: unknown;
  firstPendingAt: number;
  inactivityTimer: unknown;
  reading: boolean;
  again: boolean;
  stopped: boolean;
  reattach: boolean;
}

// Who this file is: a replaced file has a new id and/or creation time, an appended one keeps both.
function identityOf(stats: { ino: number; dev: number; birthtimeMs: number }): string {
  return `${stats.dev}:${stats.ino}:${stats.birthtimeMs}`;
}

export class TranscriptTailer implements TranscriptSource {
  private readonly watches = new Map<string, Watch>();
  private readonly starting = new Map<string, Promise<TranscriptWatchResult>>();
  /** Bumped by stop(): a start that was still in flight sees it changed and gives up */
  private readonly epochs = new Map<string, number>();
  private readonly scheduler: Scheduler;
  private readonly now: () => number;
  private disposed = false;

  constructor(private readonly options: TranscriptTailerOptions) {
    this.scheduler = options.scheduler ?? realScheduler;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.watches.size;
  }

  isWatching(key: string): boolean {
    return this.watches.has(key);
  }

  watch(
    key: string,
    path: string,
    onEvents: (events: TranscriptEvent[], kind: 'seed' | 'live') => void,
  ): Promise<TranscriptWatchResult> {
    if (this.disposed) return Promise.resolve({ ok: false, reason: 'invalid' });
    const existing = this.watches.get(key);
    if (existing && existing.requested === path) {
      this.schedule(existing); // a hook just arrived: make sure nothing is missed
      return Promise.resolve({ ok: true });
    }
    if (existing) this.stop(key); // the session now writes elsewhere
    const inFlight = this.starting.get(key);
    if (inFlight) return inFlight;
    const promise = this.begin(key, path, onEvents).finally(() => this.starting.delete(key));
    this.starting.set(key, promise);
    return promise;
  }

  /** Ask for a read soon (debounced). A no-op for an unknown key. */
  poke(key: string): void {
    const w = this.watches.get(key);
    if (w) this.schedule(w);
  }

  stop(key: string): void {
    this.epochs.set(key, (this.epochs.get(key) ?? 0) + 1);
    const w = this.watches.get(key);
    if (!w) return;
    this.watches.delete(key);
    this.teardown(w);
  }

  dispose(): void {
    this.disposed = true;
    for (const key of [...this.watches.keys()]) this.stop(key);
  }

  private async begin(
    key: string,
    path: string,
    onEvents: (events: TranscriptEvent[], kind: 'seed' | 'live') => void,
  ): Promise<TranscriptWatchResult> {
    const epoch = this.epochs.get(key) ?? 0;
    const cancelled = () => this.disposed || (this.epochs.get(key) ?? 0) !== epoch;
    const check = await checkTranscriptPath(path, this.options.root);
    if (!check.ok) return { ok: false, reason: check.reason };
    if (cancelled()) return { ok: false, reason: 'invalid' };

    const w: Watch = {
      key,
      requested: path,
      realPath: check.realPath,
      parser: new TranscriptParser(),
      decoder: new StringDecoder('utf8'),
      onEvents,
      offset: 0,
      identity: '',
      fileWatcher: null,
      dirWatcher: null,
      timer: null,
      firstPendingAt: 0,
      inactivityTimer: null,
      reading: false,
      again: false,
      stopped: false,
      reattach: false,
    };

    let seeded: TranscriptEvent[];
    try {
      seeded = await this.seed(w);
    } catch {
      return { ok: false, reason: 'missing' };
    }
    if (cancelled()) return { ok: false, reason: 'invalid' };
    this.watches.set(key, w);
    if (seeded.length > 0) this.deliver(w, seeded, 'seed');
    this.attach(w);
    this.armInactivity(w);
    // Anything appended between the seed and the watcher starting is read on this first pass
    this.schedule(w);
    return { ok: true };
  }

  private async seed(w: Watch): Promise<TranscriptEvent[]> {
    const handle = await open(w.realPath, 'r');
    try {
      const stats = await handle.stat();
      const size = stats.size;
      w.identity = identityOf(stats);
      const length = Math.min(size, SEED_BYTES);
      const start = size - length;
      const buffer = Buffer.alloc(length);
      let read = 0;
      while (read < length) {
        const { bytesRead } = await handle.read(buffer, read, length - read, start + read);
        if (bytesRead === 0) break;
        read += bytesRead;
      }
      const bytes = buffer.subarray(0, read);
      const lastNewline = bytes.lastIndexOf(0x0a);
      // The end of the file may be a line that is still being written: it is read later, whole.
      const completeEnd = lastNewline + 1;
      w.offset = start + completeEnd;
      let firstLine = 0;
      if (start > 0) {
        const firstNewline = bytes.indexOf(0x0a);
        firstLine = firstNewline < 0 ? completeEnd : firstNewline + 1; // the first line may be cut
      }
      const text = bytes.subarray(firstLine, completeEnd).toString('utf8');
      const lines = text.split('\n').filter((l) => l !== '');
      return w.parser.seed(lines.slice(-(this.options.seedLines ?? SEED_LINES)));
    } finally {
      await handle.close();
    }
  }

  private attach(w: Watch): void {
    this.closeWatchers(w);
    try {
      const watcher = fsWatch(w.realPath, { persistent: false }, (type) => {
        if (w.stopped) return;
        if (type === 'rename') w.reattach = true; // deleted, renamed or replaced
        this.armInactivity(w);
        this.schedule(w);
      });
      watcher.on('error', () => {
        w.reattach = true;
        this.schedule(w);
      });
      w.fileWatcher = watcher;
    } catch {
      this.attachDirectory(w);
    }
  }

  private attachDirectory(w: Watch): void {
    if (w.dirWatcher) return;
    const name = basename(w.realPath);
    try {
      const watcher = fsWatch(dirname(w.realPath), { persistent: false }, (_type, filename) => {
        if (w.stopped) return;
        if (filename === null || filename === undefined || String(filename) === name) {
          w.reattach = true;
          this.armInactivity(w);
          this.schedule(w);
        }
      });
      watcher.on('error', () => undefined);
      w.dirWatcher = watcher;
    } catch {
      // the folder is gone too: nothing to wait on; the inactivity timer ends this watch
    }
  }

  private closeWatchers(w: Watch): void {
    for (const watcher of [w.fileWatcher, w.dirWatcher]) {
      try {
        watcher?.close();
      } catch {
        // already closed
      }
    }
    w.fileWatcher = null;
    w.dirWatcher = null;
  }

  private armInactivity(w: Watch): void {
    if (w.inactivityTimer !== null) this.scheduler.clearTimeout(w.inactivityTimer);
    w.inactivityTimer = this.scheduler.setTimeout(
      () => this.stop(w.key),
      this.options.inactivityMs ?? DEFAULT_INACTIVITY_MS,
    );
  }

  private teardown(w: Watch): void {
    w.stopped = true;
    if (w.timer !== null) this.scheduler.clearTimeout(w.timer);
    if (w.inactivityTimer !== null) this.scheduler.clearTimeout(w.inactivityTimer);
    w.timer = null;
    w.inactivityTimer = null;
    this.closeWatchers(w);
  }

  private schedule(w: Watch): void {
    if (w.stopped) return;
    const now = this.now();
    if (w.timer === null) {
      w.firstPendingAt = now;
    } else {
      this.scheduler.clearTimeout(w.timer);
    }
    const debounce = this.options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    const maxWait = this.options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
    const delay = Math.max(0, Math.min(debounce, w.firstPendingAt + maxWait - now));
    w.timer = this.scheduler.setTimeout(() => {
      w.timer = null;
      void this.read(w);
    }, delay);
  }

  private async read(w: Watch): Promise<void> {
    if (w.stopped) return;
    if (w.reading) {
      w.again = true;
      return;
    }
    w.reading = true;
    try {
      await this.readNewBytes(w);
    } catch {
      // A read failed (file busy, deleted mid-read): the next change or hook tries again
    } finally {
      w.reading = false;
      if (w.again && !w.stopped) {
        w.again = false;
        this.schedule(w);
      }
    }
  }

  private async readNewBytes(w: Watch): Promise<void> {
    // Re-check the path every time: a link swapped in after the start must not be followed
    const check = await checkTranscriptPath(w.requested, this.options.root);
    if (!check.ok) {
      if (check.reason === 'missing')
        this.attachDirectory(w);
      else this.stop(w.key); // moved outside the allowed folder: stop for good
      return;
    }
    const replacedPath = check.realPath !== w.realPath;
    w.realPath = check.realPath;

    const handle = await open(w.realPath, 'r');
    let events: TranscriptEvent[] = [];
    try {
      const stats = await handle.stat();
      if (!stats.isFile()) {
        this.stop(w.key);
        return;
      }
      const identity = identityOf(stats);
      if (replacedPath || identity !== w.identity || stats.size < w.offset) {
        // A different file, or the same file cut short: start over from its beginning
        w.identity = identity;
        w.offset = 0;
        w.parser.resetBuffer();
        w.decoder = new StringDecoder('utf8');
      }
      const end = Math.min(stats.size, w.offset + (this.options.maxReadBytes ?? MAX_READ_BYTES));
      const buffer = Buffer.alloc(Math.min(CHUNK_BYTES, Math.max(1, end - w.offset)));
      while (w.offset < end && !w.stopped) {
        const want = Math.min(buffer.length, end - w.offset);
        const { bytesRead } = await handle.read(buffer, 0, want, w.offset);
        if (bytesRead === 0) break;
        w.offset += bytesRead;
        const text = w.decoder.write(buffer.subarray(0, bytesRead));
        if (text !== '') for (const event of w.parser.push(text)) events.push(event);
      }
      if (w.offset < stats.size) w.again = true; // more than one cycle's worth: continue next cycle
    } finally {
      await handle.close();
    }

    if (w.reattach && !w.stopped) {
      w.reattach = false;
      w.dirWatcher?.close();
      w.dirWatcher = null;
      this.attach(w);
    }
    if (events.length > 0 && !w.stopped) {
      this.armInactivity(w);
      events = coalesce(events);
      this.deliver(w, events, 'live');
    }
  }

  private deliver(w: Watch, events: TranscriptEvent[], kind: 'seed' | 'live'): void {
    try {
      w.onEvents(events, kind);
    } catch {
      // a listener's error must not stop the tail
    }
  }
}
