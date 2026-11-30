// "Clean up now" removes the snapshot repository of a folder no agent uses

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  base = mkdtempSync(join(tmpdir(), 'crew recreate '));
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agentId = seedDefaultAgent(db, base)!.id;
  workspace = join(base, 'project');
  mkdirSync(workspace, { recursive: true });
  service = new SnapshotService({
    db,
    shadowRoot: join(base, 'userData', 'snapshots'),
    getAgent: (id) => (id === agentId ? { workspacePath: workspace, busy: false } : undefined),
  });
});
afterEach(() => {
  db.close();
  rmSync(base, { recursive: true, force: true });
});

describe('a snapshot repository that was removed while Crew runs', () => {
  it('is created again by the next snapshot', async () => {
    writeFileSync(join(workspace, 'a.txt'), 'one');
    expect((await service.snapshot(agentId, 't0', workspace, {})).ok).toBe(true);
    rmSync(service.shadowDirFor(workspace), { recursive: true, force: true });

    writeFileSync(join(workspace, 'a.txt'), 'two');
    const next = await service.snapshot(agentId, 't1', workspace, {});
    expect(next.ok).toBe(true);
    if (next.ok) {
      expect(next.snapshot.warning).toBeNull();
      expect(next.snapshot.restorable).toBe(true);
    }
  });
});
