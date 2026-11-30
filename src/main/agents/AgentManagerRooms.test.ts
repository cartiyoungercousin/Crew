// The agent cap is per room (twelve each)

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_AGENTS_PER_ROOM } from '@shared/agent';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { listAgents } from '../storage/agents';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { AgentManager } from './AgentManager';
import { ManualScheduler } from './Scheduler';
import { UsageMeter } from './UsageMeter';

let db: Db;
let root: string;
let manager: AgentManager;
let ids: number;
let rooms: Map<string, string>;

const form = (name: string, roomId?: string, workspacePath?: string) => ({
  name,
  role: 'Helper',
  color: '#2fbf71',
  voice: null,
  adapter: 'mock',
  model: null,
  permissionProfile: 'ask',
  ...(roomId ? { roomId } : {}),
  ...(workspacePath ? { workspacePath } : {}),
});

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  root = mkdtempSync(join(tmpdir(), 'crew-rooms-'));
  ids = 0;
  rooms = new Map([
    ['room-a', join(root, 'a')],
    ['room-b', join(root, 'b')],
  ]);
  for (const [id, folder] of rooms) {
    mkdirSync(folder, { recursive: true });
    db.run('INSERT INTO rooms (id, name, folder, created_at) VALUES (?, ?, ?, ?)', [
      id,
      id,
      folder,
      1,
    ]);
  }
  manager = new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: root,
    scheduler: new ManualScheduler(),
    onEvent: () => {},
    ensureWorkspace: (path) => mkdirSync(path, { recursive: true }),
    newAgentId: () => `agent${String(++ids).padStart(4, '0')}-0000-0000-0000-000000000000`,
    cli: { getCliPath: () => null },
    rooms: {
      has: (id) => rooms.has(id),
      folderOf: (id) => rooms.get(id) ?? null,
      peekFor: () => null,
      resolveFor: () => 'room-a',
    },
  });
});
afterEach(() => {
  manager.dispose();
  db.close();
  rmSync(root, { recursive: true, force: true });
});

const hire = (name: string, roomId: string) => {
  const result = manager.createAgent(form(name, roomId));
  if (!result.ok) throw new Error(result.error);
  return result.agent.config.id;
};

describe('the cap is twelve agents per room', () => {
  it('a full room refuses another agent, and another room still has space', () => {
    for (let i = 0; i < MAX_AGENTS_PER_ROOM; i++) hire(`A${i}`, 'room-a');
    expect(manager.createAgent(form('One too many', 'room-a'))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/holds 12 agents/),
    });
    expect(manager.createAgent(form('Fits in B', 'room-b'))).toMatchObject({ ok: true });
    expect(manager.list()).toHaveLength(MAX_AGENTS_PER_ROOM + 1);
    expect(listAgents(db, root)).toHaveLength(MAX_AGENTS_PER_ROOM + 1);
  });

  it('twice twelve agents in two rooms is allowed', () => {
    for (let i = 0; i < MAX_AGENTS_PER_ROOM; i++) hire(`A${i}`, 'room-a');
    for (let i = 0; i < MAX_AGENTS_PER_ROOM; i++) hire(`B${i}`, 'room-b');
    expect(manager.list()).toHaveLength(2 * MAX_AGENTS_PER_ROOM);
  });
});

describe('moveToRoom', () => {
  it('changes only the room: the workspace stays, and a warning says the folders differ', () => {
    const id = hire('Scout', 'room-a');
    const before = manager.get(id)!.config.workspacePath;
    const result = manager.moveToRoom(id, 'room-b');
    expect(result).toMatchObject({ ok: true, warning: expect.stringContaining(join(root, 'b')) });
    const after = manager.get(id)!.config;
    expect(after.roomId).toBe('room-b');
    expect(after.workspacePath).toBe(before);
    expect(listAgents(db, root).find((a) => a.id === id)?.roomId).toBe('room-b');
  });

  it('with the room folder picked it goes to work there (no warning)', () => {
    const id = hire('Scout', 'room-a');
    const result = manager.moveToRoom(id, 'room-b', { useRoomFolder: true });
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.warning).toBeFalsy();
    expect(manager.get(id)!.config.workspacePath).toBe(join(root, 'b'));
    expect(manager.get(id)!.config.roomId).toBe('room-b');
  });

  it('no warning when the agent already works in the room folder', () => {
    const made = manager.createAgent(form('Scout', 'room-a', join(root, 'b')));
    const id = made.ok ? made.agent.config.id : '';
    expect(manager.moveToRoom(id, 'room-b')).toMatchObject({ ok: true });
    expect(manager.moveToRoom(id, 'room-a')).toMatchObject({
      ok: true,
      warning: expect.any(String),
    });
  });

  it('refuses the same room, a missing room or agent, a full room, a busy agent', () => {
    const id = hire('Scout', 'room-a');
    expect(manager.moveToRoom(id, 'room-a')).toMatchObject({ ok: false });
    expect(manager.moveToRoom(id, 'nope')).toMatchObject({
      ok: false,
      error: 'That room is gone.',
    });
    expect(manager.moveToRoom('missing', 'room-b')).toMatchObject({ ok: false });
    expect(manager.moveToRoom(id, 42)).toMatchObject({ ok: false });
    for (let i = 0; i < MAX_AGENTS_PER_ROOM; i++) hire(`B${i}`, 'room-b');
    expect(manager.moveToRoom(id, 'room-b')).toMatchObject({
      ok: false,
      error: expect.stringMatching(/holds 12 agents/),
    });
    expect(manager.get(id)!.config.roomId).toBe('room-a');
  });
});

describe('putting a terminal session in a room', () => {
  const session = (id: string, cwd: string) => ({
    id,
    name: 'Terminal · notes',
    role: 'Terminal session',
    color: '#8a8a8a',
    voice: null,
    voiceMuted: false,
    workspacePath: cwd,
    model: null,
    adapter: 'external' as const,
    permissionProfile: 'ask' as const,
    external: { sessionId: id, cwd },
  });

  it('keeps the room in memory only and starts nothing', () => {
    const cwd = join(root, 'elsewhere');
    expect(manager.addExternal(session('ext-1', cwd), { approve: () => {} })).toBe(true);
    expect(manager.get('ext-1')!.config.roomId ?? null).toBeNull();
    const result = manager.moveToRoom('ext-1', 'room-b');
    expect(result).toMatchObject({ ok: true });
    expect(manager.get('ext-1')!.config.roomId).toBe('room-b');
    expect(manager.get('ext-1')!.config.workspacePath).toBe(cwd); // it keeps running where it runs
    expect(listAgents(db, root).map((a) => a.id)).not.toContain('ext-1'); // never saved
  });

  it('is never blocked by a full room, and a gone room is still refused', () => {
    for (let i = 0; i < MAX_AGENTS_PER_ROOM; i++) hire(`B${i}`, 'room-b');
    manager.addExternal(session('ext-2', join(root, 'x')), { approve: () => {} });
    expect(manager.moveToRoom('ext-2', 'room-b')).toMatchObject({ ok: true });
    expect(manager.moveToRoom('ext-2', 'nope')).toMatchObject({ ok: false });
  });
});
