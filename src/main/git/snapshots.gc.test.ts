// Reclaiming the space of pruned undo snapshots, against REAL git and temp folders

import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDefaultAgent } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { dirSizeBytes } from '../storage/diskUsage';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { GC_INTERVAL_MS, SnapshotService } from './snapshots';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

let base: string;
let db: Db;
let agentId: string;
let workspace: string;
let busy: boolean;
let clock: number;
let service: SnapshotService;

function makeService(): SnapshotService {
  return new SnapshotService({
    db,
    shadowRoot: join(base, 'userData', 'snapshots'),
    getAgent: (id) => (id === agentId ? { workspacePath: workspace, busy } : undefined),
    isWorkspaceBusy: () => busy,
    now: () => clock,
    limits: { keep: 2 },
    gcDelayMs: 60 * 60 * 1000,
  });
}

async function takeSnapshots(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    writeFileSync(join(workspace, 'big.bin'), randomBytes(300 * 1024));
    const result = await service.snapshot(agentId, `turn-${i}`, workspace, {});
    if (!result.ok) throw new Error(result.error);
    clock += 1;
  }
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'crew gc '));
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agentId = seedDefaultAgent(db, base)!.id;
  workspace = join(base, 'project');
  mkdirSync(workspace, { recursive: true });
  busy = false;
  clock = 10_000_000;
  service = makeService();
});
afterEach(() => {
  db.close();
  rmSync(base, { recursive: true, force: true });
});

describe('collecting garbage in a shadow repository', () => {
  it('frees the space of snapshots that were pruned and keeps the listed ones restorable', async () => {
    await takeSnapshots(8);
    const shadow = service.shadowDirFor(workspace);
    const before = await dirSizeBytes(shadow);
    expect(before).toBeGreaterThan(8 * 250 * 1024);

    expect(await service.collectGarbage(workspace)).toBe('done');
    const after = await dirSizeBytes(shadow);
    expect(after).toBeLessThan(before / 2);

    const newest = service.listSnapshots(agentId)[0]!;
    expect(newest.restorable).toBe(true);
    const preview = await service.previewRewind(agentId, newest.turnId);
    expect(preview.ok).toBe(true);
  });

  it('runs at most once per day per shadow, unless forced', async () => {
    await takeSnapshots(4);
    expect(await service.collectGarbage(workspace)).toBe('done');
    expect(await service.collectGarbage(workspace)).toBe('skipped-recent');
    clock += GC_INTERVAL_MS - 10;
    expect(await service.collectGarbage(workspace)).toBe('skipped-recent');
    expect(await service.collectGarbage(workspace, { force: true })).toBe('done');
    clock += GC_INTERVAL_MS + 10;
    expect(await service.collectGarbage(workspace)).toBe('done');
  });

  it('is skipped while an agent is running a turn in the folder', async () => {
    await takeSnapshots(4);
    busy = true;
    expect(await service.collectGarbage(workspace, { force: true })).toBe('skipped-busy');
    busy = false;
    expect(await service.collectGarbage(workspace)).toBe('done');
  });

  it('is skipped while a snapshot or rewind holds the shadow, and does not delay it', async () => {
    await takeSnapshots(4);
    writeFileSync(join(workspace, 'big.bin'), randomBytes(1024));
    const pending = service.snapshot(agentId, 'turn-busy', workspace, {});
    // the snapshot has taken the lock synchronously: maintenance must step aside
    expect(await service.collectGarbage(workspace, { force: true })).toBe('skipped-busy');
    expect((await pending).ok).toBe(true);
    await new Promise((done) => setImmediate(done)); // the lock is released a tick later
    expect(await service.collectGarbage(workspace, { force: true })).toBe('done');
  });

  it('does nothing for a folder that never had a snapshot', async () => {
    expect(await service.collectGarbage(join(base, 'never'))).toBe('missing');
  });
});
