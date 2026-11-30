// SQL for the home tables (migrations 12, 13 and 14)

import {
  CURRENCIES,
  EARN_REASONS,
  EMPTY_WALLET,
  type Currency,
  type LedgerEntry,
  type Wallet,
} from '@shared/home/economy';
import type { Db } from './types';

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

// Newest first. `before` is exclusive (paging by ts).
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
