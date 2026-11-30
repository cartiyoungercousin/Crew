import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openBetterSqlite } from './betterSqliteDriver';
import { runMigrations } from './migrations';
import {
  countUserMessages,
  getSessionId,
  getSetting,
  getVrmPath,
  insertAgent,
  listAgents,
  loadRecentMessages,
  saveMessage,
  seedDefaultAgent,
  setSessionId,
  setSetting,
  setVrmPath,
  updateAgentConfig,
} from './agents';
import type { Db } from './types';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
});
afterEach(() => db.close());

describe('first launch', () => {
  it('a brand-new database has no agents (the welcome creates the first one)', () => {
    expect(listAgents(db, '/ws')).toEqual([]);
  });
});

describe('seedDefaultAgent', () => {
  it('creates Scout in an empty database and nothing afterwards', () => {
    const seeded = seedDefaultAgent(db, '/ws', () => 'abcdef123456');
    expect(seeded).toMatchObject({
      id: 'abcdef123456',
      name: 'Scout',
      role: 'Researcher',
      color: '#74b9e8',
      adapter: 'mock',
      permissionProfile: 'ask',
      workspacePath: '/ws/scout-abcdef12',
    });
    expect(seedDefaultAgent(db, '/ws')).toBeNull();
    expect(listAgents(db, '/ws')).toHaveLength(1);
    expect(listAgents(db, '/ws')[0]).toEqual(seeded);
  });
});

describe('messages', () => {
  it('stores and loads the most recent messages in order', () => {
    const agent = seedDefaultAgent(db, '/ws')!;
    for (let i = 1; i <= 5; i++) {
      saveMessage(db, agent.id, {
        id: `m${i}`,
        role: i % 2 ? 'user' : 'assistant',
        text: `t${i}`,
        ts: 100,
      });
    }
    const recent = loadRecentMessages(db, agent.id, 3);
    expect(recent.map((m) => m.id)).toEqual(['m3', 'm4', 'm5']); // same ts: insertion order wins
    expect(countUserMessages(db, agent.id)).toBe(3);
  });

  it('is scoped per agent and replaces on duplicate id', () => {
    const agent = seedDefaultAgent(db, '/ws')!;
    saveMessage(db, agent.id, { id: 'x', role: 'assistant', text: 'one', ts: 1 });
    saveMessage(db, agent.id, { id: 'x', role: 'assistant', text: 'two', ts: 1 });
    expect(loadRecentMessages(db, agent.id, 10)).toEqual([
      { id: 'x', role: 'assistant', text: 'two', ts: 1 },
    ]);
    expect(loadRecentMessages(db, 'other', 10)).toEqual([]);
  });
});

describe('vrm path', () => {
  it('round-trips and clears', () => {
    const agent = seedDefaultAgent(db, '/ws')!;
    expect(getVrmPath(db, agent.id)).toBeNull();
    setVrmPath(db, agent.id, '/models/me.vrm');
    expect(getVrmPath(db, agent.id)).toBe('/models/me.vrm');
    setVrmPath(db, agent.id, null);
    expect(getVrmPath(db, agent.id)).toBeNull();
    expect(getVrmPath(db, 'nope')).toBeNull();
  });
});

describe('agent settings', () => {
  it('updateAgentConfig changes only the given fields and listAgents reads them back', () => {
    const agent = seedDefaultAgent(db, '/ws')!;
    updateAgentConfig(db, agent.id, {
      adapter: 'claude-cli',
      model: 'haiku',
      permissionProfile: 'ask',
      workspacePath: '/elsewhere',
    });
    expect(listAgents(db, '/ws')[0]).toMatchObject({
      name: 'Scout',
      adapter: 'claude-cli',
      model: 'haiku',
      permissionProfile: 'ask',
      workspacePath: '/elsewhere',
    });
    updateAgentConfig(db, agent.id, { model: null });
    expect(listAgents(db, '/ws')[0]).toMatchObject({ model: null, adapter: 'claude-cli' });
    updateAgentConfig(db, agent.id, {});
    expect(listAgents(db, '/ws')[0]?.workspacePath).toBe('/elsewhere');
  });

  it('a new agent asks before acting by default, and an unknown stored profile falls back to read-only', () => {
    const agent = seedDefaultAgent(db, '/ws')!;
    expect(agent.permissionProfile).toBe('ask');
    db.run("UPDATE agents SET permission_profile = 'bypass_everything' WHERE id = ?", [agent.id]);
    expect(listAgents(db, '/ws')[0]?.permissionProfile).toBe('read_only');
  });
});

describe('voice settings (migration 6)', () => {
  it('a new agent is not muted, and voice / voiceMuted round-trip through update and list', () => {
    const agent = seedDefaultAgent(db, '/ws')!;
    expect(agent.voiceMuted).toBe(false);
    expect(listAgents(db, '/ws')[0]).toMatchObject({ voice: null, voiceMuted: false });
    updateAgentConfig(db, agent.id, { voice: 'Microsoft Zira', voiceMuted: true });
    expect(listAgents(db, '/ws')[0]).toMatchObject({ voice: 'Microsoft Zira', voiceMuted: true });
    updateAgentConfig(db, agent.id, { voiceMuted: false });
    expect(listAgents(db, '/ws')[0]).toMatchObject({ voice: 'Microsoft Zira', voiceMuted: false });
    updateAgentConfig(db, agent.id, { voice: null });
    expect(listAgents(db, '/ws')[0]).toMatchObject({ voice: null, voiceMuted: false });
  });

  it('insertAgent stores the mute flag', () => {
    const agent = seedDefaultAgent(db, '/ws')!;
    insertAgent(db, { ...agent, id: 'second', name: 'Second', voiceMuted: true });
    expect(listAgents(db, '/ws').map((a) => [a.name, a.voiceMuted])).toEqual([
      ['Scout', false],
      ['Second', true],
    ]);
  });
});

describe('session id', () => {
  it('round-trips and clears', () => {
    const agent = seedDefaultAgent(db, '/ws')!;
    expect(getSessionId(db, agent.id)).toBeNull();
    setSessionId(db, agent.id, 'sess-1');
    expect(getSessionId(db, agent.id)).toBe('sess-1');
    setSessionId(db, agent.id, null);
    expect(getSessionId(db, agent.id)).toBeNull();
    expect(getSessionId(db, 'nope')).toBeNull();
  });
});

describe('settings', () => {
  it('reads null for missing or empty values and round-trips others', () => {
    expect(getSetting(db, 'claude_cli_path')).toBeNull();
    expect(getSetting(db, 'nothing')).toBeNull();
    setSetting(db, 'claude_cli_path', 'C:/tools/claude.exe');
    expect(getSetting(db, 'claude_cli_path')).toBe('C:/tools/claude.exe');
    setSetting(db, 'claude_cli_path', null);
    expect(getSetting(db, 'claude_cli_path')).toBeNull();
  });
});
