// Gemini CLI was removed as an engine.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openBetterSqlite } from './betterSqliteDriver';
import { runMigrations } from './migrations';
import {
  GEMINI_REMOVED_NOTE,
  getSessionId,
  getSetting,
  listAgents,
  loadRecentMessages,
  migrateRetiredEngines,
} from './agents';
import type { Db } from './types';
import { AgentManager } from '../agents/AgentManager';
import { UsageMeter } from '../agents/UsageMeter';
import { createFakeSpawn } from '../agents/cli/fakeCli';

interface Fixture {
  rooms: Record<string, string | number>[];
  agents: Record<string, string | number | null>[];
  messages: Record<string, string | number>[];
  settings: { key: string; value: string }[];
}

const fixture = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'profile-0.1.12-gemini.json'), 'utf8'),
) as Fixture;

function insertRows(db: Db, table: string, rows: readonly Record<string, unknown>[]): void {
  for (const row of rows) {
    const cols = Object.keys(row);
    db.run(
      `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      cols.map((c) => row[c] as string | number | null),
    );
  }
}

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  insertRows(db, 'rooms', fixture.rooms);
  insertRows(db, 'agents', fixture.agents);
  insertRows(db, 'messages', fixture.messages);
  insertRows(db, 'settings', fixture.settings);
});
afterEach(() => db.close());

const NOW = 1_800_000_000_000;

describe('migrateRetiredEngines: Gemini agents move to Claude Code', () => {
  it('keeps who they are and where they work, and clears what only made sense on Gemini', () => {
    expect(migrateRetiredEngines(db, NOW)).toEqual(['gem-agent-0001', 'gem-agent-0002']);
    const agents = listAgents(db, '/ws');
    expect(agents.map((a) => a.id)).toEqual([
      'gem-agent-0001',
      'gem-agent-0002',
      'codex-agent-0001',
      'claude-agent-0001',
    ]);
    expect(agents[0]).toMatchObject({
      name: 'Juno',
      role: 'Reviewer',
      color: '#e8a874',
      voice: 'af_bella',
      voiceMuted: true,
      workspacePath: '/projects/shop',
      roomId: 'room-shop',
      characterId: 'otter-01',
      characterSource: 'owner',
      adapter: 'claude-cli',
      model: null,
      permissionProfile: 'ask',
    });
    expect(agents[1]).toMatchObject({
      name: 'Moss',
      adapter: 'claude-cli',
      permissionProfile: 'read_only',
    });
    // a Gemini session can't continue in Claude: the next turn starts a fresh one
    expect(getSessionId(db, 'gem-agent-0001')).toBeNull();
  });

  it('adds one note to their chat and keeps the earlier messages', () => {
    migrateRetiredEngines(db, NOW);
    const juno = loadRecentMessages(db, 'gem-agent-0001', 50);
    expect(juno.map((m) => [m.role, m.text])).toEqual([
      ['user', 'Review the checkout flow'],
      ['assistant', 'The retry loop never backs off.'],
      ['system', GEMINI_REMOVED_NOTE],
    ]);
    expect(loadRecentMessages(db, 'gem-agent-0002', 50).map((m) => m.text)).toEqual([
      GEMINI_REMOVED_NOTE,
    ]);
  });

  it('runs once: a second load changes nothing and adds no second note', () => {
    migrateRetiredEngines(db, NOW);
    expect(migrateRetiredEngines(db, NOW + 1000)).toEqual([]);
    expect(
      loadRecentMessages(db, 'gem-agent-0001', 50).filter((m) => m.text === GEMINI_REMOVED_NOTE),
    ).toHaveLength(1);
  });

  it('leaves Codex and Claude Code agents, their sessions and the old settings alone', () => {
    migrateRetiredEngines(db, NOW);
    const agents = listAgents(db, '/ws');
    expect(agents[2]).toMatchObject({
      adapter: 'codex-cli',
      model: 'gpt-5.4',
      effort: 'high',
      permissionProfile: 'ask',
    });
    expect(agents[3]).toMatchObject({
      adapter: 'claude-cli',
      model: 'opus',
      effort: 'max',
      permissionProfile: 'plan',
    });
    expect(getSessionId(db, 'codex-agent-0001')).toBe('0199a213-81c0-7800-8aa1-bbab2a035a53');
    expect(getSessionId(db, 'claude-agent-0001')).toBe('c1a2b3c4-d5e6-4f70-8a9b-0c1d2e3f4a5b');
    expect(loadRecentMessages(db, 'codex-agent-0001', 50).map((m) => m.text)).toEqual([
      'fix the test',
    ]);
    // the old Gemini program setting stays readable in the table; nothing reads or writes it any
    // more
    expect(getSetting(db, 'gemini_cli_path')).toBe('C:\\npm\\gemini.cmd');
  });

  it('happens when the agents load, shows the note in the chat and starts no process', () => {
    const fake = createFakeSpawn();
    const meter = new UsageMeter();
    const manager = new AgentManager({
      db,
      meter,
      workspaceRoot: '/ws',
      onEvent: () => {},
      cli: { getCliPath: () => null, spawn: fake.spawn, killTree: () => {} },
      engines: { getLaunch: () => null },
    });
    try {
      const juno = manager.get('gem-agent-0001');
      expect(juno?.config).toMatchObject({ name: 'Juno', adapter: 'claude-cli', model: null });
      expect(juno?.messages.at(-1)).toMatchObject({ role: 'system', text: GEMINI_REMOVED_NOTE });
      expect(manager.get('codex-agent-0001')?.config.adapter).toBe('codex-cli');
      expect(fake.calls).toEqual([]);
      expect(meter.snapshot()).toEqual({ userTurns: 0, appInitiatedCalls: 0 });
    } finally {
      manager.dispose();
    }
  });
});
