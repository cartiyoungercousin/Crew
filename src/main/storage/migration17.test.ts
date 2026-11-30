import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openBetterSqlite } from './betterSqliteDriver';
import { listAgents } from './agents';
import { latestVersion, migrations, runMigrations } from './migrations';
import { listRooms } from './rooms';
import type { Db } from './types';
// Real git and child processes are slow on Windows under a busy full-suite run; give these tests
// room.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
});
afterEach(() => db.close());

const upTo16 = () => migrations.filter((m) => m.version <= 16);
const columns = (table: string) =>
  db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name);

function agent(
  id: string,
  adapter: string,
  workspace: string | null,
  created: number,
  worktreeOf: string | null = null,
): void {
  db.run(
    'INSERT INTO agents (id, name, adapter, workspace_path, worktree_of, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, id, adapter, workspace, worktreeOf, created],
  );
}

describe('migration 17: rooms, agent templates and pinned notes', () => {
  it('is the newest version and creates the three tables and the agents link', () => {
    expect(runMigrations(db)).toBe(latestVersion());
    expect(latestVersion()).toBeGreaterThanOrEqual(17);
    expect(columns('rooms')).toEqual([
      'id',
      'name',
      'folder',
      'created_at',
      'git',
      'template',
      'sort',
    ]);
    expect(columns('room_notes')).toEqual([
      'id',
      'room_id',
      'text',
      'pinned',
      'sort',
      'created_at',
      'updated_at',
    ]);
    expect(columns('agent_templates')).toEqual([
      'id',
      'name',
      'role',
      'permission_profile',
      'model',
      'instructions',
      'character',
      'created_at',
    ]);
    expect(columns('agents')).toContain('room_id');
    expect(listRooms(db)).toEqual([]);
  });

  it('upgrades a database at 16: one agent folder is one room, every agent kept', () => {
    runMigrations(db, upTo16());
    agent('a', 'claude-cli', 'C:\\code\\shop', 1);
    agent('b', 'claude-cli', 'C:/code/shop', 2);
    agent('c', 'claude-cli', 'C:\\code\\api', 3);
    db.run("INSERT INTO messages VALUES ('m1', 'a', 'user', 'hi', 1)");

    expect(runMigrations(db)).toBe(latestVersion());
    const rooms = listRooms(db);
    expect(rooms.map((r) => r.name)).toEqual(['shop', 'api']);
    expect(rooms.map((r) => r.sort)).toEqual([0, 1]);
    const roomOf = (id: string) => listAgents(db, '/ws').find((a) => a.id === id)?.roomId;
    expect(roomOf('a')).toBe(rooms[0]!.id);
    expect(roomOf('b')).toBe(rooms[0]!.id);
    expect(roomOf('c')).toBe(rooms[1]!.id);
    expect(db.all('SELECT id FROM messages')).toEqual([{ id: 'm1' }]);
    expect(db.all('SELECT id FROM agents ORDER BY id')).toEqual([
      { id: 'a' },
      { id: 'b' },
      { id: 'c' },
    ]);
  });

  it('a single-folder setup stays one room', () => {
    runMigrations(db, upTo16());
    for (let i = 0; i < 4; i++) agent(`a${i}`, 'claude-cli', '/p/only', i);
    runMigrations(db);
    expect(listRooms(db)).toHaveLength(1);
  });

  it('practice agents in their private folders share one Practice room; a worktree belongs to its project', () => {
    runMigrations(db, upTo16());
    agent('s', 'mock', '/data/workspaces/scout-1a2b3c4d', 1);
    agent('p', 'mock', '/data/workspaces/pixel-5e6f7a8b', 2);
    agent('w', 'claude-cli', '/p/app.crew/w', 3, '/p/app');
    runMigrations(db);
    const rooms = listRooms(db);
    expect(rooms.map((r) => [r.name, r.folder, r.git])).toEqual([
      ['Practice room', '/data/workspaces', false],
      ['app', '/p/app', true],
    ]);
  });

  it('leaves an agent with no folder without a room (the app puts it in one at start)', () => {
    runMigrations(db, upTo16());
    agent('x', 'mock', null, 1);
    runMigrations(db);
    expect(listRooms(db)).toEqual([]);
    expect(db.all('SELECT room_id FROM agents')).toEqual([{ room_id: null }]);
  });

  it('deleting a room clears its agents’ link and removes its notes, never an agent', () => {
    runMigrations(db, upTo16());
    agent('a', 'claude-cli', '/p/x', 1);
    runMigrations(db);
    const [room] = listRooms(db);
    db.run("INSERT INTO room_notes VALUES ('n1', ?, 'note', 1, 0, 1, 1)", [room!.id]);
    db.run('DELETE FROM rooms WHERE id = ?', [room!.id]);
    expect(db.all('SELECT room_id FROM agents')).toEqual([{ room_id: null }]);
    expect(db.all('SELECT id FROM room_notes')).toEqual([]);
  });
});
