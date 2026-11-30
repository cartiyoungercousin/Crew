// SQL for the home tables (migrations 12, 13 and 14)

import {
  CURRENCIES,
  EARN_REASONS,
  EMPTY_WALLET,
  type Currency,
  type LedgerEntry,
  type Wallet,
} from '@shared/home/economy';
import type { TierId } from '@shared/home/blueprint';
import type { Db } from './types';

export interface HomeStateRow {
  tier: TierId;
  expansions: string[];
  revision: number;
  avatarCharacterId: string | null;
  comfort: number;
  createdAt: number;
  updatedAt: number;
}

interface StateRaw {
  tier: TierId;
  expansions: string;
  revision: number;
  avatar_character_id: string | null;
  comfort: number;
  created_at: number;
  updated_at: number;
}

function parseStringList(text: string): string[] {
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function getHomeState(db: Db): HomeStateRow | null {
  const r = db.all<StateRaw>(
    'SELECT tier, expansions, revision, avatar_character_id, comfort, created_at, updated_at FROM home_state WHERE id = 1',
  )[0];
  return r
    ? {
        tier: r.tier,
        expansions: parseStringList(r.expansions),
        revision: r.revision,
        avatarCharacterId: r.avatar_character_id,
        comfort: r.comfort,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }
    : null;
}

export function insertHomeState(db: Db, tier: TierId, now: number): void {
  db.run('INSERT INTO home_state (id, tier, created_at, updated_at) VALUES (1, ?, ?, ?)', [
    tier,
    now,
    now,
  ]);
}

export function updateHomeState(
  db: Db,
  patch: Partial<
    Pick<HomeStateRow, 'tier' | 'expansions' | 'revision' | 'avatarCharacterId' | 'comfort'>
  >,
  now: number,
): void {
  const sets: string[] = ['updated_at = ?'];
  const params: (string | number | null)[] = [now];
  const set = (column: string, value: string | number | null): void => {
    sets.push(`${column} = ?`);
    params.push(value);
  };
  if (patch.tier !== undefined) set('tier', patch.tier);
  if (patch.expansions !== undefined) set('expansions', JSON.stringify(patch.expansions));
  if (patch.revision !== undefined) set('revision', patch.revision);
  if (patch.avatarCharacterId !== undefined) set('avatar_character_id', patch.avatarCharacterId);
  if (patch.comfort !== undefined) set('comfort', patch.comfort);
  db.run(`UPDATE home_state SET ${sets.join(', ')} WHERE id = 1`, params);
}

export interface RoomRow {
  roomId: string;
  floorMat: string | null;
  wallMat: string | null;
}

export function listRoomRows(db: Db): RoomRow[] {
  return db
    .all<{ room_id: string; floor_mat: string | null; wall_mat: string | null }>(
      'SELECT room_id, floor_mat, wall_mat FROM home_rooms ORDER BY room_id',
    )
    .map((r) => ({ roomId: r.room_id, floorMat: r.floor_mat, wallMat: r.wall_mat }));
}

export function upsertRoomRow(db: Db, row: RoomRow): void {
  db.run(
    'INSERT INTO home_rooms (room_id, floor_mat, wall_mat) VALUES (?, ?, ?) ON CONFLICT(room_id) DO UPDATE SET floor_mat = excluded.floor_mat, wall_mat = excluded.wall_mat',
    [row.roomId, row.floorMat, row.wallMat],
  );
}

export function deleteRoomRow(db: Db, roomId: string): void {
  db.run('DELETE FROM home_rooms WHERE room_id = ?', [roomId]);
}

export type ItemSource = 'starter' | 'purchase' | 'achievement' | 'tier';

export interface ItemRow {
  uid: string;
  itemId: string;
  variant: string | null;
  source: ItemSource;
  acquiredAt: number;
  roomId: string | null;
  x: number | null;
  z: number | null;
  rot: number | null;
  mountY: number | null;
  onUid: string | null;
}

interface ItemRaw {
  uid: string;
  item_id: string;
  variant: string | null;
  source: ItemSource;
  acquired_at: number;
  room_id: string | null;
  x: number | null;
  z: number | null;
  rot: number | null;
  mount_y: number | null;
  on_uid: string | null;
}

const ITEM_COLUMNS =
  'uid, item_id, variant, source, acquired_at, room_id, x, z, rot, mount_y, on_uid';

const toItem = (r: ItemRaw): ItemRow => ({
  uid: r.uid,
  itemId: r.item_id,
  variant: r.variant,
  source: r.source,
  acquiredAt: r.acquired_at,
  roomId: r.room_id,
  x: r.x,
  z: r.z,
  rot: r.rot,
  mountY: r.mount_y,
  onUid: r.on_uid,
});

export function listItemRows(db: Db): ItemRow[] {
  return db.all<ItemRaw>(`SELECT ${ITEM_COLUMNS} FROM home_items ORDER BY rowid`).map(toItem);
}

export function insertItemRow(db: Db, row: ItemRow): void {
  db.run(`INSERT INTO home_items (${ITEM_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
    row.uid,
    row.itemId,
    row.variant,
    row.source,
    row.acquiredAt,
    row.roomId,
    row.x,
    row.z,
    row.rot,
    row.mountY,
    row.onUid,
  ]);
}

export interface Placement {
  roomId: string;
  x: number;
  z: number;
  rot: number;
  mountY: number | null;
  onUid: string | null;
}

/** Place an item (or, with null, put it back in the inventory) */
export function setItemPlacement(
  db: Db,
  uid: string,
  p: Placement | null,
  variant?: string | null,
): void {
  const variantSql = variant !== undefined ? ', variant = ?' : '';
  const tail: (string | number | null)[] = variant !== undefined ? [variant, uid] : [uid];
  if (p) {
    db.run(
      `UPDATE home_items SET room_id = ?, x = ?, z = ?, rot = ?, mount_y = ?, on_uid = ?${variantSql} WHERE uid = ?`,
      [p.roomId, p.x, p.z, p.rot, p.mountY, p.onUid, ...tail],
    );
  } else {
    db.run(
      `UPDATE home_items SET room_id = NULL, x = NULL, z = NULL, rot = NULL, mount_y = NULL, on_uid = NULL${variantSql} WHERE uid = ?`,
      tail,
    );
  }
}

// User pins: agent id -> the work-spot item the agent prefers. Several agents may pin one table.
export function listPinRows(db: Db): { agentId: string; itemUid: string }[] {
  return db
    .all<{ agent_id: string; item_uid: string }>(
      'SELECT agent_id, item_uid FROM home_pins ORDER BY rowid',
    )
    .map((r) => ({ agentId: r.agent_id, itemUid: r.item_uid }));
}

export function setPinRow(db: Db, agentId: string, itemUid: string): void {
  db.run(
    'INSERT INTO home_pins (agent_id, item_uid) VALUES (?, ?) ON CONFLICT(agent_id) DO UPDATE SET item_uid = excluded.item_uid',
    [agentId, itemUid],
  );
}

export function clearPinRow(db: Db, agentId: string): void {
  db.run('DELETE FROM home_pins WHERE agent_id = ?', [agentId]);
}

export function clearPinRowsOfItem(db: Db, itemUid: string): void {
  db.run('DELETE FROM home_pins WHERE item_uid = ?', [itemUid]);
}

export function listAgentIds(db: Db): string[] {
  return db
    .all<{ id: string }>('SELECT id FROM agents ORDER BY created_at, rowid')
    .map((r) => r.id);
}

export function readWallet(db: Db): Wallet {
  const wallet: Wallet = { ...EMPTY_WALLET };
  for (const r of db.all<{ currency: Currency; balance: number }>(
    'SELECT currency, balance FROM home_wallet',
  )) {
    if (CURRENCIES.includes(r.currency)) wallet[r.currency] = r.balance;
  }
  return wallet;
}

export function adjustWallet(db: Db, currency: Currency, delta: number): void {
  db.run('UPDATE home_wallet SET balance = balance + ? WHERE currency = ?', [delta, currency]);
}

interface LedgerRaw {
  id: string;
  ts: number;
  day: string;
  agent_id: string | null;
  currency: Currency;
  amount: number;
  reason: LedgerEntry['reason'];
  source_key: string;
  source_ids: string;
  breakdown: string;
}

const LEDGER_COLUMNS =
  'id, ts, day, agent_id, currency, amount, reason, source_key, source_ids, breakdown';

function parseJson<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

const toEntry = (r: LedgerRaw): LedgerEntry => ({
  id: r.id,
  ts: r.ts,
  day: r.day,
  agentId: r.agent_id,
  currency: r.currency,
  amount: r.amount,
  reason: r.reason,
  sourceKey: r.source_key,
  sourceIds: parseJson<string[]>(r.source_ids, []),
  breakdown: parseJson<LedgerEntry['breakdown']>(r.breakdown, []),
});

export function ledgerHasKey(db: Db, sourceKey: string): boolean {
  return db.all('SELECT 1 AS x FROM home_ledger WHERE source_key = ?', [sourceKey]).length > 0;
}

export function insertLedgerRow(db: Db, e: LedgerEntry): void {
  db.run(`INSERT INTO home_ledger (${LEDGER_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
    e.id,
    e.ts,
    e.day,
    e.agentId,
    e.currency,
    e.amount,
    e.reason,
    e.sourceKey,
    JSON.stringify(e.sourceIds),
    JSON.stringify(e.breakdown),
  ]);
}

export function listLedger(
  db: Db,
  q: { before?: number; limit: number; agentId?: string },
): LedgerEntry[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (q.before !== undefined) {
    where.push('ts < ?');
    params.push(q.before);
  }
  if (q.agentId !== undefined) {
    where.push('agent_id = ?');
    params.push(q.agentId);
  }
  const sql = `SELECT ${LEDGER_COLUMNS} FROM home_ledger ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ts DESC, rowid DESC LIMIT ?`;
  return db.all<LedgerRaw>(sql, [...params, q.limit]).map(toEntry);
}

// The rows of the given reasons, oldest first (migration 14's refund walks the old tier and
// expansion spends)
export function ledgerRowsOfReasons(db: Db, reasons: readonly string[]): LedgerEntry[] {
  if (reasons.length === 0) return [];
  const marks = reasons.map(() => '?').join(', ');
  return db
    .all<LedgerRaw>(
      `SELECT ${LEDGER_COLUMNS} FROM home_ledger WHERE reason IN (${marks}) ORDER BY ts, rowid`,
      [...reasons],
    )
    .map(toEntry);
}

export function allLedger(db: Db): LedgerEntry[] {
  return db
    .all<LedgerRaw>(`SELECT ${LEDGER_COLUMNS} FROM home_ledger ORDER BY ts, rowid`)
    .map(toEntry);
}

export function lifetimeBeansEarned(db: Db): number {
  const marks = EARN_REASONS.map(() => '?').join(', ');
  const row = db.all<{ total: number | null }>(
    `SELECT SUM(amount) AS total FROM home_ledger WHERE currency = 'beans' AND amount > 0 AND reason IN (${marks})`,
    [...EARN_REASONS],
  )[0];
  return row?.total ?? 0;
}

export interface DailyRow {
  day: string;
  doneTurns: number;
  approvalBeans: number;
  earned: number;
}

export function getDaily(db: Db, day: string): DailyRow {
  const r = db.all<{ done_turns: number; approval_beans: number; earned: number }>(
    'SELECT done_turns, approval_beans, earned FROM home_daily WHERE day = ?',
    [day],
  )[0];
  return {
    day,
    doneTurns: r?.done_turns ?? 0,
    approvalBeans: r?.approval_beans ?? 0,
    earned: r?.earned ?? 0,
  };
}

export function bumpDaily(
  db: Db,
  day: string,
  delta: { doneTurns?: number; approvalBeans?: number; earned?: number },
): void {
  db.run(
    `INSERT INTO home_daily (day, done_turns, approval_beans, earned) VALUES (?, ?, ?, ?)
     ON CONFLICT(day) DO UPDATE SET done_turns = done_turns + excluded.done_turns,
       approval_beans = approval_beans + excluded.approval_beans, earned = earned + excluded.earned`,
    [day, delta.doneTurns ?? 0, delta.approvalBeans ?? 0, delta.earned ?? 0],
  );
}

export function getKv(db: Db, key: string): string | null {
  return (
    db.all<{ value: string }>('SELECT value FROM home_kv WHERE key = ?', [key])[0]?.value ?? null
  );
}

export function listKvByPrefix(db: Db, prefix: string): { key: string; value: string }[] {
  const start = prefix;
  // the first key past the prefix range: the prefix with its last character raised by one
  const end = prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
  return db.all<{ key: string; value: string }>(
    'SELECT key, value FROM home_kv WHERE key >= ? AND key < ? ORDER BY key',
    [start, end],
  );
}

export function setKv(db: Db, key: string, value: string): void {
  db.run(
    'INSERT INTO home_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}

export function getKvJson<T>(db: Db, key: string, fallback: T): T {
  const text = getKv(db, key);
  return text === null ? fallback : parseJson<T>(text, fallback);
}

export function setKvJson(db: Db, key: string, value: unknown): void {
  setKv(db, key, JSON.stringify(value));
}

export function listAchievementRows(db: Db): { id: string; earnedAt: number }[] {
  return db
    .all<{ id: string; earned_at: number }>(
      'SELECT id, earned_at FROM home_achievements ORDER BY earned_at, rowid',
    )
    .map((r) => ({ id: r.id, earnedAt: r.earned_at }));
}

export function insertAchievementRow(
  db: Db,
  id: string,
  earnedAt: number,
  ledgerId: string | null,
): void {
  db.run('INSERT OR IGNORE INTO home_achievements (id, earned_at, ledger_id) VALUES (?, ?, ?)', [
    id,
    earnedAt,
    ledgerId,
  ]);
}
