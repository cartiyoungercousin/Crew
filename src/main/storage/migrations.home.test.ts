// Migrations 11-14: the art-chars column mirror, the home core, the economy (H1) and house_v2.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LEDGER_REASONS } from '@shared/home/economy';
import { openBetterSqlite } from './betterSqliteDriver';
import { migrations, runMigrations } from './migrations';
import type { Db } from './types';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
});
afterEach(() => db.close());

const columns = (table: string) =>
  db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name);
const tables = () =>
  db
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    .map((r) => r.name);

describe('migrations 11 to 14', () => {
  it('are numbered 11 (main: character id), 12 (home core), 13 (economy) and 14 (house_v2)', () => {
    expect(migrations.slice(10, 14).map((m) => [m.version, m.name])).toEqual([
      [11, 'agents: roster character id (the anime character this agent is)'],
      [12, 'home core'],
      [13, 'economy (wallet, ledger, counters)'],
      [14, 'house_v2'],
    ]);
    // 15 closes the old reserved slot (no schema change)
    expect(migrations.length).toBeGreaterThanOrEqual(19);
    expect(migrations.map((m) => m.version)).toEqual(migrations.map((_, i) => i + 1));
  });

  it('migration 11 is exactly the statement main ships (art-chars)', () => {
    expect(migrations[10]?.sql.trim()).toBe('ALTER TABLE agents ADD COLUMN character_id TEXT;');
  });

  it('upgrade a database at version 6 (what main shipped), keeping every row', () => {
    runMigrations(db, migrations.slice(0, 6));
    expect(db.getUserVersion()).toBe(6);
    db.run("INSERT INTO agents (id, name, created_at) VALUES ('a', 'Scout', 1)");
    db.run("INSERT INTO messages VALUES ('m1', 'a', 'user', 'hi', 1)");

    expect(runMigrations(db)).toBe(migrations.length);
    expect(db.getUserVersion()).toBe(migrations.length);
    expect(db.all('SELECT id, character_id FROM agents')).toEqual([
      { id: 'a', character_id: null },
    ]);
    expect(db.all('SELECT id FROM messages')).toEqual([{ id: 'm1' }]);
    expect(tables()).toEqual(
      expect.arrayContaining([
        'home_state',
        'home_rooms',
        'home_items',
        'home_pins',
        'home_wallet',
        'home_ledger',
        'home_daily',
        'home_kv',
        'home_achievements',
      ]),
    );
  });

  it('upgrade a database at version 10 (this branch before Home), keeping every row', () => {
    runMigrations(db, migrations.slice(0, 10));
    expect(db.getUserVersion()).toBe(10);
    db.run("INSERT INTO agents (id, name, created_at, worktree_of) VALUES ('a', 'A', 1, 'C:/r')");
    db.run("INSERT INTO tasks (id, title, created_at) VALUES ('t', 'Do it', 1)");

    expect(runMigrations(db)).toBe(migrations.length);
    expect(db.all('SELECT worktree_of, character_id FROM agents')).toEqual([
      { worktree_of: 'C:/r', character_id: null },
    ]);
    expect(db.all('SELECT id FROM tasks')).toEqual([{ id: 't' }]);
    expect(db.all('SELECT currency, balance FROM home_wallet ORDER BY currency')).toEqual([
      { currency: 'beans', balance: 0 },
      { currency: 'stars', balance: 0 },
    ]);
  });

  it('are idempotent', () => {
    runMigrations(db);
    db.run("UPDATE home_wallet SET balance = 5 WHERE currency = 'beans'");
    expect(runMigrations(db)).toBe(migrations.length);
    expect(db.all("SELECT balance FROM home_wallet WHERE currency = 'beans'")).toEqual([
      { balance: 5 },
    ]);
  });

  it('home_state holds exactly one row', () => {
    runMigrations(db);
    const insert = (id: number) =>
      db.run('INSERT INTO home_state (id, created_at, updated_at) VALUES (?, 1, 1)', [id]);
    insert(1);
    expect(() => insert(2)).toThrow();
    expect(db.all('SELECT tier, expansions, revision FROM home_state')).toEqual([
      { tier: 'desk', expansions: '[]', revision: 0 },
    ]);
  });

  it('home_items: rotation must be a multiple of 15, source must be known, pins cascade (several agents may pin one table)', () => {
    runMigrations(db);
    const item = (uid: string, rot: number | null, source = 'starter') =>
      db.run(
        'INSERT INTO home_items (uid, item_id, source, acquired_at, rot) VALUES (?, ?, ?, 1, ?)',
        [uid, 'desk', source, rot],
      );
    item('i1', 90);
    item('i2', null);
    expect(() => item('i3', 10)).toThrow();
    expect(() => item('i4', 360)).toThrow();
    expect(() => item('i5', 0, 'gift')).toThrow();

    db.run("INSERT INTO agents (id, name, created_at) VALUES ('a', 'A', 1)");
    db.run("INSERT INTO agents (id, name, created_at) VALUES ('b', 'B', 2)");
    db.run("INSERT INTO home_pins (agent_id, item_uid) VALUES ('a', 'i1')");
    db.run("INSERT INTO home_pins (agent_id, item_uid) VALUES ('b', 'i1')"); // no UNIQUE on the item
    expect(() => db.run("INSERT INTO home_pins (agent_id, item_uid) VALUES ('a', 'i1')")).toThrow(); // one pin per agent
    expect(() => db.run("INSERT INTO home_pins (agent_id, item_uid) VALUES ('c', 'i1')")).toThrow(); // agents must exist
    db.run("DELETE FROM agents WHERE id = 'a'");
    expect(db.all('SELECT agent_id FROM home_pins')).toEqual([{ agent_id: 'b' }]);
    db.run("DELETE FROM home_items WHERE uid = 'i1'");
    expect(db.all('SELECT agent_id FROM home_pins')).toEqual([]);
  });

  it('home_ledger: source_key is unique, amounts are non-zero, reasons are the known ones', () => {
    runMigrations(db);
    const row = (id: string, key: string, amount = 10, reason = 'turn_done') =>
      db.run(
        'INSERT INTO home_ledger (id, ts, day, currency, amount, reason, source_key) VALUES (?, 1, ?, ?, ?, ?, ?)',
        [id, '2026-11-18', 'beans', amount, reason, key],
      );
    row('l1', 'turn_done:a:t1');
    expect(() => row('l2', 'turn_done:a:t1')).toThrow();
    expect(() => row('l3', 'k3', 0)).toThrow();
    expect(() => row('l4', 'k4', 5, 'tokens_spent')).toThrow();
    // every reason the shared rules know is accepted by the table
    LEDGER_REASONS.forEach((reason, i) => row(`r${i}`, `${reason}:x`, 1, reason));
    expect(db.all<{ n: number }>('SELECT COUNT(*) AS n FROM home_ledger')[0]?.n).toBe(
      1 + LEDGER_REASONS.length,
    );
  });

  it('the wallet cannot go below zero and only knows beans and stars', () => {
    runMigrations(db);
    expect(() => db.run("UPDATE home_wallet SET balance = -1 WHERE currency = 'beans'")).toThrow();
    expect(() =>
      db.run("INSERT INTO home_wallet (currency, balance) VALUES ('gold', 1)"),
    ).toThrow();
  });

  it('ledger history survives removing the agent (no foreign key)', () => {
    runMigrations(db);
    db.run("INSERT INTO agents (id, name, created_at) VALUES ('a', 'A', 1)");
    db.run(
      "INSERT INTO home_ledger (id, ts, day, agent_id, currency, amount, reason, source_key) VALUES ('l', 1, '2026-11-18', 'a', 'beans', 10, 'turn_done', 'turn_done:a:t')",
    );
    db.run("DELETE FROM agents WHERE id = 'a'");
    expect(db.all('SELECT agent_id FROM home_ledger')).toEqual([{ agent_id: 'a' }]);
  });

  it('columns of the economy tables', () => {
    runMigrations(db);
    expect(columns('home_ledger')).toEqual([
      'id',
      'ts',
      'day',
      'agent_id',
      'currency',
      'amount',
      'reason',
      'source_key',
      'source_ids',
      'breakdown',
    ]);
    expect(columns('home_daily')).toEqual(['day', 'done_turns', 'approval_beans', 'earned']);
  });
});

describe('migration 14 (house_v2)', () => {
  function h1Home(): void {
    runMigrations(db, migrations.slice(0, 13));
    expect(db.getUserVersion()).toBe(13);
    db.run("INSERT INTO agents (id, name, created_at) VALUES ('a1', 'Mika', 1), ('a2', 'Ren', 2)");
    db.run(
      `INSERT INTO home_state (id, tier, expansions, revision, avatar_character_id, comfort, created_at, updated_at) VALUES (1, 'office', '["nook"]', 9, 'mika', 40, 1, 1)`,
    );
    db.run(
      "INSERT INTO home_rooms (room_id, floor_mat, wall_mat) VALUES ('work', 'floorBirch', NULL), ('lounge', NULL, 'wallMint')",
    );
    const item = (uid: string, itemId: string, room: string | null, on: string | null = null) =>
      db.run(
        "INSERT INTO home_items (uid, item_id, source, acquired_at, room_id, x, z, rot, mount_y, on_uid) VALUES (?, ?, 'starter', 5, ?, ?, ?, ?, NULL, ?)",
        room ? [uid, itemId, room, 2, 3, 90, on] : [uid, itemId, null, null, null, null, on],
      );
    item('d1', 'desk', 'work');
    item('d2', 'desk', 'work');
    item('books1', 'books', 'work', 'd1'); // a surface item on d1
    item('sofa1', 'loungeSofa', 'lounge');
    item('plant1', 'pottedPlant', null); // already in the inventory
    for (const id of [
      'whiteboard',
      'inbox',
      'reviewDesk',
      'filingCabinet',
      'coffeeCounter',
      'globe',
      'guardPost',
    ])
      item(`u-${id}`, id, 'work');
    db.run("INSERT INTO home_desks (agent_id, item_uid) VALUES ('a1', 'd1'), ('a2', 'd2')");
    const row = (id: string, amount: number, reason: string, key: string, label = 'x') =>
      db.run(
        "INSERT INTO home_ledger (id, ts, day, currency, amount, reason, source_key, breakdown) VALUES (?, 10, '2026-11-18', 'beans', ?, ?, ?, ?)",
        [id, amount, reason, key, JSON.stringify([{ label, amount }])],
      );
    row('l1', 3000, 'achievement', 'achievement:first');
    row('l2', -1500, 'tier_upgrade', 'tier_upgrade:studio', 'Upgrade to Studio');
    row('l3', -800, 'room_expansion', 'room_expansion:nook', 'Add the Nook');
    row('l4', -150, 'purchase', 'purchase:u1');
    db.run("UPDATE home_wallet SET balance = 550 WHERE currency = 'beans'");
    db.run(
      "INSERT INTO home_achievements (id, earned_at, ledger_id) VALUES ('first-hire', 4, 'l1')",
    );
    db.run(`INSERT INTO home_kv (key, value) VALUES ('streak', '{"days":3}')`);
  }

  it('resets the home to the Cottage with no expansions and no old room paint, keeping avatar, comfort and revision', () => {
    h1Home();
    expect(runMigrations(db)).toBe(migrations.length);
    expect(
      db.all('SELECT tier, expansions, revision, avatar_character_id, comfort FROM home_state'),
    ).toEqual([
      { tier: 'cottage', expansions: '[]', revision: 9, avatar_character_id: 'mika', comfort: 40 },
    ]);
    expect(db.all('SELECT room_id FROM home_rooms')).toEqual([]);
  });

  it('deletes the seven utility items and moves every other item to the inventory (never deleted)', () => {
    h1Home();
    runMigrations(db);
    const rows = db.all<Record<string, unknown>>(
      'SELECT uid, item_id, room_id, x, z, rot, mount_y, on_uid, source FROM home_items ORDER BY uid',
    );
    expect(rows.map((r) => r.uid)).toEqual(['books1', 'd1', 'd2', 'plant1', 'sofa1']);
    for (const r of rows) {
      expect(r).toMatchObject({
        room_id: null,
        x: null,
        z: null,
        rot: null,
        mount_y: null,
        on_uid: null,
      });
    }
    expect(rows.find((r) => r.uid === 'd1')?.source).toBe('starter');
  });

  it('replaces home_desks by home_pins (empty: the old assignments mean nothing now)', () => {
    h1Home();
    runMigrations(db);
    expect(tables()).toContain('home_pins');
    expect(tables()).not.toContain('home_desks');
    expect(columns('home_pins')).toEqual(['agent_id', 'item_uid']);
    expect(db.all('SELECT * FROM home_pins')).toEqual([]);
  });

  it('rebuilds home_ledger with refund in the reason CHECK, copying every row; the wallet and other tables are untouched', () => {
    h1Home();
    runMigrations(db);
    expect(db.all('SELECT id, amount, reason, source_key FROM home_ledger ORDER BY id')).toEqual([
      { id: 'l1', amount: 3000, reason: 'achievement', source_key: 'achievement:first' },
      { id: 'l2', amount: -1500, reason: 'tier_upgrade', source_key: 'tier_upgrade:studio' },
      { id: 'l3', amount: -800, reason: 'room_expansion', source_key: 'room_expansion:nook' },
      { id: 'l4', amount: -150, reason: 'purchase', source_key: 'purchase:u1' },
    ]);
    expect(db.all("SELECT balance FROM home_wallet WHERE currency = 'beans'")).toEqual([
      { balance: 550 },
    ]);
    expect(db.all('SELECT id FROM home_achievements')).toEqual([{ id: 'first-hire' }]);
    expect(db.all('SELECT key FROM home_kv')).toEqual([{ key: 'streak' }]);
    const refund = (id: string, key: string) =>
      db.run(
        "INSERT INTO home_ledger (id, ts, day, currency, amount, reason, source_key) VALUES (?, 1, '2026-11-19', 'beans', 1500, 'refund', ?)",
        [id, key],
      );
    refund('r1', 'refund:house-v2:l2');
    // the unique source key: a refund can only happen once
    expect(() => refund('r2', 'refund:house-v2:l2')).toThrow();
    expect(() =>
      db.run(
        "INSERT INTO home_ledger (id, ts, day, currency, amount, reason, source_key) VALUES ('x', 1, 'd', 'beans', 1, 'gift', 'gift:1')",
      ),
    ).toThrow();
    expect(columns('home_ledger')).toEqual([
      'id',
      'ts',
      'day',
      'agent_id',
      'currency',
      'amount',
      'reason',
      'source_key',
      'source_ids',
      'breakdown',
    ]);
    const indexes = db
      .all<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'home_ledger'",
      )
      .map((i) => i.name);
    expect(indexes).toEqual(
      expect.arrayContaining(['idx_home_ledger_day', 'idx_home_ledger_agent']),
    );
  });

  it('upgrades a database that was still at version 11 (before any home table), keeping every row', () => {
    runMigrations(db, migrations.slice(0, 11));
    expect(db.getUserVersion()).toBe(11);
    db.run(
      "INSERT INTO agents (id, name, created_at, character_id) VALUES ('a', 'Scout', 1, 'mika')",
    );
    db.run("INSERT INTO messages VALUES ('m1', 'a', 'user', 'hi', 1)");
    expect(runMigrations(db)).toBe(migrations.length);
    expect(db.all('SELECT id, character_id FROM agents')).toEqual([
      { id: 'a', character_id: 'mika' },
    ]);
    expect(db.all('SELECT id FROM messages')).toEqual([{ id: 'm1' }]);
    expect(db.all('SELECT * FROM home_state')).toEqual([]); // HomeService seeds the Cottage on first start
    expect(tables()).toEqual(
      expect.arrayContaining(['home_pins', 'home_ledger', 'home_wallet', 'home_kv']),
    );
    expect(tables()).not.toContain('home_desks');
    expect(db.all('SELECT currency, balance FROM home_wallet ORDER BY currency')).toEqual([
      { currency: 'beans', balance: 0 },
      { currency: 'stars', balance: 0 },
    ]);
  });

  it('is idempotent and passes the foreign key check', () => {
    h1Home();
    runMigrations(db);
    expect(runMigrations(db)).toBe(migrations.length);
    expect(db.all('SELECT COUNT(*) AS n FROM home_items')).toEqual([{ n: 5 }]);
    expect(db.all('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('a home that never had utility items or desks migrates cleanly', () => {
    runMigrations(db, migrations.slice(0, 13));
    db.run("INSERT INTO home_state (id, tier, created_at, updated_at) VALUES (1, 'desk', 1, 1)");
    expect(runMigrations(db)).toBe(migrations.length);
    expect(db.all('SELECT tier FROM home_state')).toEqual([{ tier: 'cottage' }]);
  });
});
