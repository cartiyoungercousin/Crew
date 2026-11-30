import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_GUARD_RULES } from '@shared/guard';
import { openBetterSqlite } from './betterSqliteDriver';
import {
  RESERVED_VERSIONS,
  latestVersion,
  migrations,
  runMigrations,
  type Migration,
} from './migrations';
import type { Db } from './types';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
});
afterEach(() => db.close());

const tableNames = () =>
  db
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    .map((row) => row.name);

describe('runMigrations', () => {
  it('creates every table on a fresh database and records the version', () => {
    const version = runMigrations(db);

    expect(version).toBe(latestVersion());
    expect(db.getUserVersion()).toBe(latestVersion());
    expect(tableNames()).toEqual(
      expect.arrayContaining(['agents', 'workspaces', 'messages', 'settings', 'tool_permissions']),
    );
  });

  it('creates the expected columns', () => {
    runMigrations(db);
    const columns = (table: string) =>
      db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name);

    expect(columns('agents')).toEqual([
      'id',
      'name',
      'role',
      'color',
      'voice',
      'workspace_path',
      'model',
      'created_at',
      'adapter',
      'vrm_path',
      'session_id',
      'permission_profile',
      'voice_muted',
      'worktree_of',
      'base_branch',
      'character_id',
      'room_id',
      'character_source',
    ]);
    expect(columns('messages')).toEqual(['id', 'agent_id', 'role', 'content', 'created_at']);
  });

  it('migration 2 keeps existing agents and defaults them to the mock adapter', () => {
    expect(latestVersion()).toBeGreaterThanOrEqual(2);
    runMigrations(db, migrations.slice(0, 1));
    db.run('INSERT INTO agents (id, name, created_at) VALUES (?, ?, ?)', ['a1', 'Old', 1]);

    expect(runMigrations(db)).toBe(latestVersion());

    const rows = db.all<{ name: string; adapter: string; vrm_path: string | null }>(
      'SELECT name, adapter, vrm_path FROM agents',
    );
    expect(rows).toEqual([{ name: 'Old', adapter: 'mock', vrm_path: null }]);
  });

  it('migration 3 keeps existing agents read-only with no session, and adds the CLI path setting', () => {
    runMigrations(db, migrations.slice(0, 2));
    db.run('INSERT INTO agents (id, name, created_at) VALUES (?, ?, ?)', ['a1', 'Old', 1]);
    expect(runMigrations(db)).toBe(latestVersion());
    expect(db.all('SELECT name, session_id, permission_profile FROM agents')).toEqual([
      { name: 'Old', session_id: null, permission_profile: 'read_only' },
    ]);
    expect(db.all("SELECT value FROM settings WHERE key = 'claude_cli_path'")).toEqual([
      { value: '' },
    ]);
  });

  describe('migration 4 (live approvals)', () => {
    const insertAgent = (id: string, profile: string | null) => {
      if (profile === null)
        db.run('INSERT INTO agents (id, name, created_at) VALUES (?, ?, ?)', [id, id, 1]);
      else
        db.run(
          'INSERT INTO agents (id, name, created_at, permission_profile) VALUES (?, ?, ?, ?)',
          [id, id, 1, profile],
        );
    };
    const profiles = () =>
      db.all<{ id: string; permission_profile: string }>(
        'SELECT id, permission_profile FROM agents ORDER BY id',
      );

    it('maps edit_workspace to ask, keeps read_only, and defaults new agents to ask', () => {
      runMigrations(db, migrations.slice(0, 3));
      insertAgent('a-edit', 'edit_workspace');
      insertAgent('b-read', 'read_only');
      insertAgent('c-default', null); // the old default: read_only

      expect(runMigrations(db)).toBe(latestVersion());
      expect(profiles()).toEqual([
        { id: 'a-edit', permission_profile: 'ask' },
        { id: 'b-read', permission_profile: 'read_only' },
        { id: 'c-default', permission_profile: 'read_only' },
      ]);
      insertAgent('d-new', null);
      expect(profiles().at(-1)).toEqual({ id: 'd-new', permission_profile: 'ask' });
    });

    it('keeps every column, in order, and all other agent data', () => {
      runMigrations(db, migrations.slice(0, 3));
      db.run(
        `INSERT INTO agents (id, name, role, color, voice, workspace_path, model, created_at, adapter, vrm_path, session_id, permission_profile)
         VALUES ('x', 'Scout', 'R', '#fff', 'Zira', 'C:/w', 'haiku', 7, 'claude-cli', 'C:/v.vrm', 'sess', 'edit_workspace')`,
      );
      runMigrations(db);
      expect(db.all('SELECT * FROM agents')).toEqual([
        {
          id: 'x',
          name: 'Scout',
          role: 'R',
          color: '#fff',
          voice: 'Zira',
          workspace_path: 'C:/w',
          model: 'haiku',
          created_at: 7,
          adapter: 'claude-cli',
          vrm_path: 'C:/v.vrm',
          session_id: 'sess',
          permission_profile: 'ask',
          voice_muted: 0,
          worktree_of: null,
          base_branch: null,
          character_id: null,
          // migration 17 puts every agent in the room of its folder
          room_id: expect.any(String),
          // migration 19: how the character was chosen (never recorded yet)
          character_source: null,
        },
      ]);
    });

    it('does NOT delete chat history (the table rebuild must not cascade) and keeps the foreign key', () => {
      runMigrations(db, migrations.slice(0, 3));
      insertAgent('x', 'edit_workspace');
      db.run('INSERT INTO messages VALUES (?, ?, ?, ?, ?)', ['m1', 'x', 'user', 'hello', 1]);
      db.run('INSERT INTO messages VALUES (?, ?, ?, ?, ?)', ['m2', 'x', 'assistant', 'hi', 2]);
      db.run('INSERT INTO tool_permissions VALUES (?, ?, ?, ?)', ['p1', 'c:/w', 'Edit', 1]);

      runMigrations(db);

      expect(db.all('SELECT id FROM messages ORDER BY id')).toEqual([{ id: 'm1' }, { id: 'm2' }]);
      expect(db.all('SELECT tool_name FROM tool_permissions')).toEqual([{ tool_name: 'Edit' }]);
      // foreign keys are enforced again afterwards, and still point at agents
      expect(db.all('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
      expect(() =>
        db.run('INSERT INTO messages VALUES (?, ?, ?, ?, ?)', ['m3', 'nope', 'user', 'x', 3]),
      ).toThrow();
      db.run("DELETE FROM agents WHERE id = 'x'");
      expect(db.all('SELECT id FROM messages')).toEqual([]); // cascade still works
    });
  });

  it('is idempotent: running twice changes nothing', () => {
    runMigrations(db);
    expect(() => runMigrations(db)).not.toThrow();
    expect(db.getUserVersion()).toBe(latestVersion());
  });

  it('only applies migrations newer than the stored version', () => {
    const list: Migration[] = [
      { version: 1, name: 'one', sql: 'CREATE TABLE a (id INTEGER)' },
      { version: 2, name: 'two', sql: 'CREATE TABLE b (id INTEGER)' },
    ];
    runMigrations(db, list.slice(0, 1));
    expect(tableNames()).toEqual(['a']);

    expect(runMigrations(db, list)).toBe(2);
    expect(tableNames().sort()).toEqual(['a', 'b']);
  });

  it('rolls back a failing migration and keeps the old version', () => {
    const list: Migration[] = [
      { version: 1, name: 'ok', sql: 'CREATE TABLE a (id INTEGER)' },
      { version: 2, name: 'bad', sql: 'CREATE TABLE b (id INTEGER); CREATE TABLE b (id INTEGER)' },
    ];
    expect(() => runMigrations(db, list)).toThrow();
    expect(db.getUserVersion()).toBe(1);
    expect(tableNames()).toEqual(['a']); // b was rolled back
  });

  describe('migration 6 (per-agent narration mute)', () => {
    const muted = () =>
      db.all<{ id: string; voice_muted: number }>('SELECT id, voice_muted FROM agents ORDER BY id');

    it('adds voice_muted to existing agents, unmuted, and keeps everything else', () => {
      runMigrations(db, migrations.slice(0, 5));
      db.run(
        `INSERT INTO agents (id, name, role, color, voice, workspace_path, model, created_at, adapter, vrm_path, session_id, permission_profile)
         VALUES ('x', 'Scout', 'R', '#fff', 'Zira', 'C:/w', 'haiku', 7, 'claude-cli', NULL, NULL, 'ask')`,
      );
      db.run('INSERT INTO messages VALUES (?, ?, ?, ?, ?)', ['m1', 'x', 'user', 'hello', 1]);
      expect(runMigrations(db)).toBe(latestVersion());
      expect(latestVersion()).toBeGreaterThanOrEqual(6);
      expect(muted()).toEqual([{ id: 'x', voice_muted: 0 }]);
      expect(db.all('SELECT voice, workspace_path FROM agents')).toEqual([
        { voice: 'Zira', workspace_path: 'C:/w' },
      ]);
      expect(db.all('SELECT id FROM messages')).toEqual([{ id: 'm1' }]); // history untouched
    });

    it('new agents default to unmuted and the flag can be set', () => {
      runMigrations(db);
      db.run("INSERT INTO agents (id, name, created_at) VALUES ('a', 'A', 1)");
      db.run("INSERT INTO agents (id, name, created_at, voice_muted) VALUES ('b', 'B', 2, 1)");
      expect(muted()).toEqual([
        { id: 'a', voice_muted: 0 },
        { id: 'b', voice_muted: 1 },
      ]);
    });
  });

  describe('migration 7 (worktrees and snapshots)', () => {
    it('is the 7th migration and adds the agent columns and the snapshots table', () => {
      expect(migrations[6]?.version).toBe(7);
      runMigrations(db);
      const columns = (table: string) =>
        db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name);
      expect(columns('agents').slice(-5, -2)).toEqual([
        'worktree_of',
        'base_branch',
        'character_id',
      ]);
      expect(columns('snapshots')).toEqual([
        'id',
        'agent_id',
        'turn_id',
        'ref',
        'created_at',
        'file_count',
        'warning',
        'workspace_hash',
      ]);
    });

    it('keeps existing agents (both new columns NULL) and their chat', () => {
      runMigrations(db, migrations.slice(0, 6));
      db.run("INSERT INTO agents (id, name, created_at) VALUES ('a', 'A', 1)");
      db.run("INSERT INTO messages VALUES ('m1', 'a', 'user', 'hi', 1)");
      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.all('SELECT id, worktree_of, base_branch FROM agents')).toEqual([
        { id: 'a', worktree_of: null, base_branch: null },
      ]);
      expect(db.all('SELECT id FROM messages')).toEqual([{ id: 'm1' }]);
    });

    it('snapshots need an existing agent, default to "no ref" and go with the agent', () => {
      runMigrations(db);
      expect(() =>
        db.run(
          "INSERT INTO snapshots (id, agent_id, turn_id, created_at) VALUES ('s', 'nope', 't', 1)",
        ),
      ).toThrow();
      db.run("INSERT INTO agents (id, name, created_at) VALUES ('a', 'A', 1)");
      db.run("INSERT INTO snapshots (id, agent_id, turn_id, created_at) VALUES ('s', 'a', 't', 1)");
      expect(db.all('SELECT ref, file_count, warning, workspace_hash FROM snapshots')).toEqual([
        { ref: '', file_count: 0, warning: null, workspace_hash: '' },
      ]);
      db.run("DELETE FROM agents WHERE id = 'a'");
      expect(db.all('SELECT id FROM snapshots')).toEqual([]);
    });
  });

  describe('migrations 8, 9 and 10 (guard rules, review desk, task inbox)', () => {
    it('are the 8th, 9th and 10th migrations, after the voice-mute and worktree ones', () => {
      expect(migrations.slice(5, 10).map((m) => m.version)).toEqual([6, 7, 8, 9, 10]);
      expect(migrations.length).toBeGreaterThanOrEqual(10);
    });

    it('upgrade a database that is at the version main shipped (6), keeping every row', () => {
      // an existing user: agents, chat, an always-allow rule and a saved workflow at schema v6
      runMigrations(db, migrations.slice(0, 6));
      expect(db.getUserVersion()).toBe(6);
      db.run("INSERT INTO agents (id, name, created_at, voice_muted) VALUES ('a', 'A', 1, 1)");
      db.run("INSERT INTO messages VALUES ('m1', 'a', 'user', 'hi', 1)");
      db.run("INSERT INTO tool_permissions VALUES ('p1', 'C:/w', 'Edit', 1)");
      db.run("INSERT INTO settings VALUES ('audio.master', '0.5')");

      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.getUserVersion()).toBe(latestVersion());
      expect(db.all('SELECT id, voice_muted, worktree_of FROM agents')).toEqual([
        { id: 'a', voice_muted: 1, worktree_of: null },
      ]);
      expect(db.all('SELECT id FROM messages')).toEqual([{ id: 'm1' }]);
      expect(db.all('SELECT tool_name FROM tool_permissions')).toEqual([{ tool_name: 'Edit' }]);
      expect(db.all("SELECT value FROM settings WHERE key = 'audio.master'")).toEqual([
        { value: '0.5' },
      ]);
      // and the new tables are there, with the default guard rules
      expect(db.all<{ n: number }>('SELECT COUNT(*) AS n FROM guard_rules')[0]!.n).toBe(
        BUILTIN_GUARD_RULES.length,
      );
      expect(db.all('SELECT id FROM reviews')).toEqual([]);
      expect(db.all('SELECT id FROM tasks')).toEqual([]);
    });

    it('also upgrade from this branch’s own version 7', () => {
      runMigrations(db, migrations.slice(0, 7));
      db.run(
        "INSERT INTO agents (id, name, created_at, worktree_of) VALUES ('a', 'A', 1, 'C:/repo')",
      );
      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.all('SELECT worktree_of FROM agents')).toEqual([{ worktree_of: 'C:/repo' }]);
    });

    it('are idempotent', () => {
      runMigrations(db);
      db.run("UPDATE guard_rules SET enabled = 0 WHERE id = 'builtin:git-push'");
      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.all("SELECT enabled FROM guard_rules WHERE id = 'builtin:git-push'")).toEqual([
        { enabled: 0 },
      ]);
    });

    it('guard_rules: the default rows are exactly the built-ins in shared/guard.ts', () => {
      runMigrations(db);
      const rows = db.all<{
        id: string;
        scope: string;
        kind: string;
        pattern: string;
        action: string;
        enabled: number;
        builtin: number;
        note: string;
        created_at: number;
      }>('SELECT * FROM guard_rules ORDER BY rowid');
      expect(
        rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          pattern: r.pattern,
          action: r.action,
          enabled: r.enabled === 1,
        })),
      ).toEqual(
        BUILTIN_GUARD_RULES.map((b) => ({
          id: b.id,
          kind: b.kind,
          pattern: b.pattern,
          action: b.action,
          enabled: b.enabled,
        })),
      );
      expect(
        rows.every(
          (r) => r.scope === 'global' && r.builtin === 1 && r.note === '' && r.created_at > 0,
        ),
      ).toBe(true);
      expect(
        db.all('PRAGMA table_info(guard_rules)').map((c) => (c as { name: string }).name),
      ).toEqual([
        'id',
        'scope',
        'kind',
        'pattern',
        'action',
        'enabled',
        'builtin',
        'note',
        'created_at',
      ]);
    });

    it('guard_rules: the database itself refuses an "allow" rule and an unknown kind', () => {
      runMigrations(db);
      const insert = (kind: string, action: string) =>
        db.run(
          'INSERT INTO guard_rules (id, kind, pattern, action, created_at) VALUES (?, ?, ?, ?, 1)',
          [`x-${kind}-${action}`, kind, 'p', action],
        );
      expect(() => insert('blocked_command', 'allow')).toThrow();
      expect(() => insert('blocked_command', '')).toThrow();
      expect(() => insert('something', 'ask')).toThrow();
      expect(() => insert('blocked_command', 'ask')).not.toThrow();
      expect(() => insert('turn_budget', 'block')).not.toThrow();
    });

    it('reviews: need an existing agent, one per turn, default to pending, and go with the agent', () => {
      runMigrations(db);
      const insert = (id: string, agent: string, turn: string) =>
        db.run(
          "INSERT INTO reviews (id, agent_id, turn_id, title, created_at) VALUES (?, ?, ?, 't', 1)",
          [id, agent, turn],
        );
      expect(() => insert('r', 'nope', 't1')).toThrow();
      db.run("INSERT INTO agents (id, name, created_at) VALUES ('a', 'A', 1)");
      insert('r1', 'a', 't1');
      expect(() => insert('r2', 'a', 't1')).toThrow(); // one review per turn
      insert('r3', 'a', 't2');
      expect(
        db.all(
          'SELECT status, files, after_ref, commit_sha, merged_sha FROM reviews WHERE id = ?',
          ['r1'],
        ),
      ).toEqual([
        { status: 'pending', files: '[]', after_ref: '', commit_sha: null, merged_sha: null },
      ]);
      expect(() => db.run("UPDATE reviews SET status = 'accepted-ish' WHERE id = 'r1'")).toThrow();
      db.run("DELETE FROM agents WHERE id = 'a'");
      expect(db.all('SELECT id FROM reviews')).toEqual([]);
    });

    it('tasks: default to the inbox, refuse an unknown status and return to the inbox when the agent goes', () => {
      runMigrations(db);
      db.run("INSERT INTO agents (id, name, created_at) VALUES ('a', 'A', 1)");
      db.run("INSERT INTO tasks (id, title, created_at) VALUES ('t1', 'Do it', 1)");
      expect(db.all('SELECT status, body, agent_id, turn_id FROM tasks')).toEqual([
        { status: 'inbox', body: '', agent_id: null, turn_id: null },
      ]);
      expect(() => db.run("UPDATE tasks SET status = 'later' WHERE id = 't1'")).toThrow();
      db.run("UPDATE tasks SET status = 'assigned', agent_id = 'a', turn_id = 'x' WHERE id = 't1'");
      db.run("DELETE FROM agents WHERE id = 'a'");
      expect(db.all('SELECT id, agent_id FROM tasks')).toEqual([{ id: 't1', agent_id: null }]);
    });
  });

  describe('migration 11 (roster character id) and the whole 7 to 18 sequence', () => {
    const upTo = (version: number) => migrations.filter((m) => m.version <= version);
    const insertAgent = () =>
      db.run(
        `INSERT INTO agents (id, name, role, color, voice, voice_muted, workspace_path, model, created_at, adapter, vrm_path, session_id, permission_profile)
         VALUES ('a', 'Scout', 'R', '#fff', 'Zira', 1, 'C:/w', 'haiku', 7, 'claude-cli', NULL, 'sess', 'ask')`,
      );

    it('versions are 1 to 19 with no gap and no reserved version (12 to 14 are the house, 15 a closed slot, 16 to 18 the office, 19 the character source)', () => {
      expect(migrations.map((m) => m.version)).toEqual(
        Array.from({ length: migrations.length }, (_, i) => i + 1),
      );
      expect(latestVersion()).toBeGreaterThanOrEqual(19);
      expect(RESERVED_VERSIONS).toEqual([]);
      expect(migrations.find((m) => m.version === 12)?.name).toBe('home core');
      expect(migrations.find((m) => m.version === 13)?.name).toBe(
        'economy (wallet, ledger, counters)',
      );
      expect(migrations.find((m) => m.version === 14)?.name).toBe('house_v2');
    });

    it('a gap anywhere is refused, the reserved list being empty', () => {
      const list = migrations.filter((m) => m.version !== 9);
      expect(() => runMigrations(db, list)).toThrow(/versions must be/);
      const noHouse = migrations.filter((m) => m.version < 12 || m.version > 15);
      expect(() => runMigrations(db, noHouse)).toThrow(/versions must be/);
      const duplicated = [...migrations.slice(0, 3), ...migrations.slice(2, 4)];
      expect(() => runMigrations(db, duplicated)).toThrow(/versions must be/);
    });

    it('upgrades a version 6 database straight to the latest: every agent and message kept, new columns null', () => {
      expect(runMigrations(db, upTo(6))).toBe(6);
      insertAgent();
      db.run('INSERT INTO messages VALUES (?, ?, ?, ?, ?)', ['m1', 'a', 'user', 'hello', 1]);

      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.getUserVersion()).toBe(latestVersion());
      expect(
        db.all(
          'SELECT id, name, voice_muted, session_id, worktree_of, base_branch, character_id FROM agents',
        ),
      ).toEqual([
        {
          id: 'a',
          name: 'Scout',
          voice_muted: 1,
          session_id: 'sess',
          worktree_of: null,
          base_branch: null,
          character_id: null,
        },
      ]);
      expect(db.all('SELECT id FROM messages')).toEqual([{ id: 'm1' }]);
      expect(db.all<{ n: number }>('SELECT COUNT(*) AS n FROM guard_rules')[0]!.n).toBe(
        BUILTIN_GUARD_RULES.length,
      );
      expect(db.all('SELECT id FROM reviews')).toEqual([]);
      expect(db.all('SELECT id FROM tasks')).toEqual([]);
      db.run("UPDATE agents SET character_id = 'shino' WHERE id = 'a'");
      expect(db.all('SELECT character_id FROM agents')).toEqual([{ character_id: 'shino' }]);
    });

    it('upgrades a version 10 database to the latest: the util tables, rules and rows are untouched', () => {
      expect(runMigrations(db, upTo(10))).toBe(10);
      insertAgent();
      db.run("UPDATE agents SET worktree_of = 'C:/repo', base_branch = 'main' WHERE id = 'a'");
      db.run("UPDATE guard_rules SET enabled = 0 WHERE id = 'builtin:git-push'");
      db.run("INSERT INTO tasks (id, title, created_at) VALUES ('t1', 'Write tests', 5)");

      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.all('SELECT worktree_of, base_branch, character_id FROM agents')).toEqual([
        { worktree_of: 'C:/repo', base_branch: 'main', character_id: null },
      ]);
      expect(db.all("SELECT enabled FROM guard_rules WHERE id = 'builtin:git-push'")).toEqual([
        { enabled: 0 },
      ]);
      expect(db.all('SELECT id, status FROM tasks')).toEqual([{ id: 't1', status: 'inbox' }]);
    });

    it('repairs a development database that ran 11 before 7 to 10 existed, once', () => {
      runMigrations(db, upTo(6));
      insertAgent();
      db.exec(migrations.find((m) => m.version === 11)!.sql);
      db.setUserVersion(11);
      db.run("UPDATE agents SET character_id = 'shino' WHERE id = 'a'");

      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.all('SELECT worktree_of, base_branch, character_id FROM agents')).toEqual([
        { worktree_of: null, base_branch: null, character_id: 'shino' },
      ]);
      expect(db.all<{ n: number }>('SELECT COUNT(*) AS n FROM guard_rules')[0]!.n).toBe(
        BUILTIN_GUARD_RULES.length,
      );
      expect(db.all('SELECT id FROM snapshots')).toEqual([]);
      // a second start changes nothing (no duplicate default rules, no failed ALTER)
      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.all<{ n: number }>('SELECT COUNT(*) AS n FROM guard_rules')[0]!.n).toBe(
        BUILTIN_GUARD_RULES.length,
      );
    });

    it('repairs a development database that ran the home migrations (11 to 13) before 7 to 10 existed', () => {
      runMigrations(db, upTo(6));
      insertAgent();
      for (const v of [11, 12, 13]) db.exec(migrations.find((m) => m.version === v)!.sql);
      db.setUserVersion(13);

      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.all('SELECT worktree_of, base_branch FROM agents')).toEqual([
        { worktree_of: null, base_branch: null },
      ]);
      expect(db.all<{ n: number }>('SELECT COUNT(*) AS n FROM guard_rules')[0]!.n).toBe(
        BUILTIN_GUARD_RULES.length,
      );
      expect(db.all('SELECT agent_id FROM home_pins')).toEqual([]); // migration 14 ran too
    });

    it('migration 11 is exactly one nullable column and nothing else', () => {
      const m = migrations.find((x) => x.version === 11);
      expect(m?.sql.replace(/\s+/g, ' ').trim()).toBe(
        'ALTER TABLE agents ADD COLUMN character_id TEXT;',
      );
    });

    it('a skipped, repeated or out-of-order version is refused', () => {
      const sql = 'CREATE TABLE a (id INTEGER)';
      expect(() =>
        runMigrations(db, [
          { version: 1, name: 'a', sql },
          { version: 2, name: 'b', sql: 'CREATE TABLE b (id INTEGER)' },
          { version: 4, name: 'd', sql: 'CREATE TABLE d (id INTEGER)' },
        ]),
      ).toThrow(/1..n/);
      expect(() =>
        runMigrations(db, [
          { version: 1, name: 'a', sql },
          { version: 1, name: 'again', sql: 'CREATE TABLE z (id INTEGER)' },
        ]),
      ).toThrow(/1..n/);
      // a gap right after 6 (what the reservation used to allow) is an error now
      expect(() => runMigrations(db, [...upTo(6), { ...migrations[10]!, version: 11 }])).toThrow(
        /1..n/,
      );
    });
  });

  describe('Crew House (12 to 14) merged under the office migrations (16 to 18)', () => {
    const asMainShipped = (version: number) => {
      for (const m of migrations.filter(
        (x) => x.version <= version && !(x.version >= 12 && x.version <= 15),
      )) {
        if (m.foreignKeysOff) db.exec('PRAGMA foreign_keys = OFF');
        db.transaction(() => {
          db.exec(m.sql);
          m.after?.(db);
          db.setUserVersion(m.version);
        });
        if (m.foreignKeysOff) db.exec('PRAGMA foreign_keys = ON');
      }
    };
    const upTo = (version: number) => migrations.filter((m) => m.version <= version);
    const homeTables = [
      'home_state',
      'home_rooms',
      'home_items',
      'home_wallet',
      'home_ledger',
      'home_daily',
      'home_kv',
      'home_achievements',
      'home_pins',
    ];
    const addAgent = (id: string) =>
      db.run(
        `INSERT INTO agents (id, name, role, color, voice, voice_muted, workspace_path, model, created_at, adapter, vrm_path, session_id, permission_profile)
         VALUES (?, 'Scout', 'R', '#fff', 'Zira', 0, 'C:/w', 'haiku', 7, 'claude-cli', NULL, 'sess', 'ask')`,
        [id],
      );
    const ledgerSql = () =>
      db.all<{ sql: string }>("SELECT sql FROM sqlite_master WHERE name = 'home_ledger'")[0]!.sql;
    const schema = () =>
      JSON.stringify(db.all('SELECT name, sql FROM sqlite_master ORDER BY name'));

    it('the house tables are all there on a fresh database, and home_desks is gone', () => {
      expect(runMigrations(db)).toBe(latestVersion());
      expect(tableNames()).toEqual(expect.arrayContaining(homeTables));
      expect(tableNames()).not.toContain('home_desks');
      expect(ledgerSql()).toContain("'refund'");
      expect(db.all('SELECT currency, balance FROM home_wallet ORDER BY currency')).toEqual([
        { currency: 'beans', balance: 0 },
        { currency: 'stars', balance: 0 },
      ]);
    });

    for (const stored of [16, 17, 18]) {
      it(`a database at version ${stored} (the main line, 12 to 14 never run) gets the house once and keeps every row`, () => {
        asMainShipped(stored);
        expect(db.getUserVersion()).toBe(stored);
        expect(tableNames().filter((t) => t.startsWith('home_'))).toEqual([]);
        addAgent('a');
        db.run("INSERT INTO messages VALUES ('m1', 'a', 'user', 'hello', 1)");
        if (stored >= 17) {
          db.run(
            "INSERT INTO rooms (id, name, folder, created_at) VALUES ('r1', 'Site', 'C:/w', 1)",
          );
          db.run("UPDATE agents SET room_id = 'r1' WHERE id = 'a'");
        }
        if (stored >= 18) {
          db.run(
            "INSERT INTO timeline_events (agent_id, id, ts, kind, tone, text) VALUES ('a', 'e1', 5, 'k', 'ok', 'did a thing')",
          );
        }

        expect(runMigrations(db)).toBe(latestVersion());
        expect(db.getUserVersion()).toBe(latestVersion());
        expect(tableNames()).toEqual(expect.arrayContaining(homeTables));
        expect(tableNames()).not.toContain('home_desks');
        expect(ledgerSql()).toContain("'refund'");
        expect(db.all('SELECT id FROM agents')).toEqual([{ id: 'a' }]);
        expect(db.all('SELECT id FROM messages')).toEqual([{ id: 'm1' }]);
        if (stored >= 17) expect(db.all('SELECT room_id FROM agents')).toEqual([{ room_id: 'r1' }]);
        if (stored >= 18) expect(db.all('SELECT id FROM timeline_events')).toEqual([{ id: 'e1' }]);

        // Once: the house is now live data, and a second start must not run 12 to 14 again (they
        // would wipe it).
        db.run("UPDATE home_wallet SET balance = 42 WHERE currency = 'beans'");
        db.run("INSERT INTO home_kv (key, value) VALUES ('probe', '1')");
        expect(runMigrations(db)).toBe(latestVersion());
        expect(db.all("SELECT balance FROM home_wallet WHERE currency = 'beans'")).toEqual([
          { balance: 42 },
        ]);
        expect(db.all("SELECT value FROM home_kv WHERE key = 'probe'")).toEqual([{ value: '1' }]);
      });
    }

    it('the repaired database ends up with the same schema as a fresh one', () => {
      asMainShipped(18);
      runMigrations(db);
      const repaired = schema();
      db.close();
      db = openBetterSqlite(':memory:');
      runMigrations(db);
      expect(schema()).toBe(repaired);
    });

    it('a database at version 11 runs 12 to 18 in order, the house once', () => {
      runMigrations(db, upTo(11));
      addAgent('a');
      db.run("UPDATE agents SET character_id = 'shino' WHERE id = 'a'");

      expect(runMigrations(db)).toBe(latestVersion());
      expect(tableNames()).toEqual(
        expect.arrayContaining([...homeTables, 'rooms', 'timeline_events']),
      );
      expect(db.all('SELECT character_id FROM agents')).toEqual([{ character_id: 'shino' }]);
      expect(db.all('SELECT agent_id FROM home_pins')).toEqual([]);
    });

    it('a database at version 6 runs everything to 18 and the house comes out empty and valid', () => {
      runMigrations(db, upTo(6));
      addAgent('a');
      expect(runMigrations(db)).toBe(latestVersion());
      expect(tableNames()).toEqual(expect.arrayContaining(homeTables));
      expect(db.all('SELECT id FROM agents')).toEqual([{ id: 'a' }]);
      expect(db.all('SELECT * FROM home_items')).toEqual([]);
      // the ledger accepts a refund, and the wallet refuses to go below zero
      db.run(
        "INSERT INTO home_ledger (id, ts, day, currency, amount, reason, source_key) VALUES ('l', 1, '2026-01-01', 'beans', 5, 'refund', 'k')",
      );
      expect(() =>
        db.run("UPDATE home_wallet SET balance = -1 WHERE currency = 'beans'"),
      ).toThrow();
    });

    it('a Crew House development database at version 14 (never saw 15 to 18) runs 15 to 18 and keeps its home', () => {
      runMigrations(db, upTo(14));
      expect(db.getUserVersion()).toBe(14);
      addAgent('a');
      db.run("UPDATE home_wallet SET balance = 120 WHERE currency = 'beans'");
      db.run(
        "INSERT INTO home_items (uid, item_id, source, acquired_at) VALUES ('u1', 'plant', 'purchase', 3)",
      );
      db.run("INSERT INTO home_pins (agent_id, item_uid) VALUES ('a', 'u1')");

      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.all("SELECT balance FROM home_wallet WHERE currency = 'beans'")).toEqual([
        { balance: 120 },
      ]);
      expect(db.all('SELECT uid FROM home_items')).toEqual([{ uid: 'u1' }]);
      expect(db.all('SELECT agent_id, item_uid FROM home_pins')).toEqual([
        { agent_id: 'a', item_uid: 'u1' },
      ]);
      expect(db.all('SELECT room_id FROM agents')).toHaveLength(1);
    });

    it('a development database that has 12 to 14 and also 16 to 18 (merged by hand) is left alone', () => {
      runMigrations(db, upTo(11));
      for (const v of [12, 13, 14, 16, 17, 18]) {
        const m = migrations.find((x) => x.version === v)!;
        db.transaction(() => {
          db.exec(m.sql);
          m.after?.(db);
          db.setUserVersion(v);
        });
      }
      db.run("UPDATE home_wallet SET balance = 9 WHERE currency = 'beans'");
      expect(runMigrations(db)).toBe(latestVersion());
      expect(db.all("SELECT balance FROM home_wallet WHERE currency = 'beans'")).toEqual([
        { balance: 9 },
      ]);
    });

    it('migration 15 changes nothing in the schema', () => {
      runMigrations(db, upTo(14));
      const before = schema();
      runMigrations(db, upTo(15));
      expect(db.getUserVersion()).toBe(15);
      expect(schema()).toBe(before);
    });
  });

  it('refuses a database that is newer than the app', () => {
    db.setUserVersion(latestVersion() + 1);
    expect(() => runMigrations(db)).toThrow(/newer than this app/);
  });

  it('enforces foreign keys (messages need an existing agent)', () => {
    runMigrations(db);
    expect(() =>
      db.run('INSERT INTO messages VALUES (?, ?, ?, ?, ?)', ['m1', 'nope', 'user', 'hi', 1]),
    ).toThrow();
  });
});
