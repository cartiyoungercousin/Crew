// Remembers which agent wrote which file lately

import { posix, win32 } from 'node:path';

export const FILE_MEMORY_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 2000;

type Platform = NodeJS.Platform;

export function resolveAgentPath(
  workspace: string,
  path: string,
  platform: Platform = process.platform,
): string {
  const p = platform === 'win32' ? win32 : posix;
  return p.resolve(workspace, path);
}

export function pathKey(absPath: string, platform: Platform = process.platform): string {
  if (platform === 'win32') return win32.normalize(absPath).replace(/\\/g, '/').toLowerCase();
  return posix.normalize(absPath).replace(/\/+$/, '');
}

interface WriteRecord {
  writer: string;
  // The path as the writer's tool reported it (resolved), for the label.
  path: string;
  ts: number;
  delivered: Set<string>;
}

export interface FileDelivery {
  writer: string;
  path: string;
}

export class FileTracker {
  private readonly writes = new Map<string, WriteRecord>();

  constructor(
    private readonly now: () => number,
    private readonly platform: Platform = process.platform,
    private readonly retentionMs = FILE_MEMORY_MS,
  ) {}

  recordWrite(agentId: string, absPath: string): void {
    this.prune();
    const key = pathKey(absPath, this.platform);
    // A new write is a new version: everybody may be shown a delivery of it again
    this.writes.delete(key); // re-insert so the map stays ordered oldest -> newest
    this.writes.set(key, { writer: agentId, path: absPath, ts: this.now(), delivered: new Set() });
  }

  recordRead(readerId: string, absPath: string): FileDelivery | null {
    this.prune();
    const record = this.writes.get(pathKey(absPath, this.platform));
    if (!record || record.writer === readerId) return null;
    if (record.delivered.has(readerId)) return null;
    record.delivered.add(readerId);
    return { writer: record.writer, path: record.path };
  }

  forgetAgent(agentId: string): void {
    for (const [key, record] of this.writes) if (record.writer === agentId) this.writes.delete(key);
  }

  get size(): number {
    return this.writes.size;
  }

  private prune(): void {
    const cutoff = this.now() - this.retentionMs;
    for (const [key, record] of this.writes) {
      if (record.ts < cutoff) this.writes.delete(key);
    }
    // Hard cap (a runaway build writing thousands of files): drop the oldest
    while (this.writes.size > MAX_ENTRIES) {
      const oldest = this.writes.keys().next().value;
      if (oldest === undefined) break;
      this.writes.delete(oldest);
    }
  }
}
