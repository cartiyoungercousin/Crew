// The shadow repository keeps an index as a "stat cache" between captures.

import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDefaultAgent } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { SnapshotService } from './snapshots';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

let base: string;
let db: Db;
let agentId: string;
let workspace: string;
let service: SnapshotService;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'crew gc cache '));
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agentId = seedDefaultAgent(db, base)!.id;
  workspace = join(base, 'project');
  mkdirSync(workspace, { recursive: true });
  service = new SnapshotService({
    db,
    shadowRoot: join(base, 'userData', 'snapshots'),
    getAgent: (id) => (id === agentId ? { workspacePath: workspace, busy: false } : undefined),
    isWorkspaceBusy: () => false,
    limits: { keep: 2 },
    gcDelayMs: 60 * 60 * 1000,
  });
});
afterEach(() => {
  db.close();
  rmSync(base, { recursive: true, force: true });
});

describe('cleaning up the snapshot store does not break the next snapshot', () => {
  it('a file seen only by a preview is still there after the cleanup, so the next snapshot works and rewinds', async () => {
    writeFileSync(join(workspace, 'a.txt'), 'one');
    expect((await service.snapshot(agentId, 't0', workspace, {})).ok).toBe(true);
    writeFileSync(join(workspace, 'a.txt'), 'two - changed after the snapshot');
    const longAgo = new Date(Date.now() - 3_600_000); // an old time, so git trusts its cache for this file
    utimesSync(join(workspace, 'a.txt'), longAgo, longAgo);
    // a preview captures the folder as it is now: the cache index now points at a blob no commit
    // holds
    expect((await service.previewRewind(agentId, 't0')).ok).toBe(true);

    expect(await service.collectGarbage(workspace, { force: true })).toBe('done');

    const next = await service.snapshot(agentId, 't1', workspace, {});
    expect(next.ok).toBe(true);
    if (next.ok) expect(next.snapshot.restorable).toBe(true);
    const rewound = await service.previewRewind(agentId, 't1');
    expect(rewound.ok).toBe(true);
    const old = await service.previewRewind(agentId, 't0');
    expect(old.ok).toBe(true);
  });
});
