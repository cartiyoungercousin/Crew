// Storage for the message queue (migration 22): the items and each agent's queue choices

import { log } from '../log';
import {
  DEFAULT_CONDITIONS,
  DEFAULT_LIMITS,
  DEFAULT_QUEUE_CONFIG,
  type QueueConfig,
  type QueueItem,
  type QueueStatus,
} from '@shared/queue/types';
import type { Db } from './types';

interface ItemRow {
  id: string;
  agent_id: string;
  pos: number;
  status: string;
  created_at: number;
  started_at: number | null;
  data: string;
}

const STATUSES: readonly QueueStatus[] = [
  'queued',
  'waiting',
  'scheduled',
  'running',
  'paused',
  'done',
  'skipped',
  'expired',
  'cancelled',
  'failed',
];

type Stored = Omit<QueueItem, 'id' | 'agentId' | 'order' | 'status' | 'createdAt' | 'startedAt'>;

function toRow(item: QueueItem): [string, string, number, string, number, number | null, string] {
  const { id, agentId, order, status, createdAt, startedAt, ...rest } = item;
  const stored: Stored = rest;
  return [id, agentId, order, status, createdAt, startedAt, JSON.stringify(stored)];
}

function fromRow(row: ItemRow): QueueItem | null {
  if (!STATUSES.includes(row.status as QueueStatus)) return null;
  try {
    const data = JSON.parse(row.data) as Partial<Stored>;
    if (typeof data.text !== 'string') return null;
    return {
      id: row.id,
      agentId: row.agent_id,
      order: row.pos,
      status: row.status as QueueStatus,
      createdAt: row.created_at,
      startedAt: row.started_at,
      text: data.text,
      reason: data.reason ?? '',
      pinned: data.pinned === true,
      conditions: { ...DEFAULT_CONDITIONS, ...data.conditions },
      limits: { ...DEFAULT_LIMITS, ...data.limits },
      onFail: data.onFail ?? null,
      immediate: false, // an authority-bearing flag: never restored
      after: { turnId: null, ended: null }, // a turn of a past run is gone: it waits for the next one
      endedAt: data.endedAt ?? null,
      turnId: data.turnId ?? null,
      ranMs: data.ranMs ?? 0,
      outcome: data.outcome ?? null,
      tests: data.tests ?? null,
    };
  } catch {
    return null;
  }
}

export function loadQueueItems(db: Db): QueueItem[] {
  const items: QueueItem[] = [];
  for (const row of db.all<ItemRow>(
    'SELECT id, agent_id, pos, status, created_at, started_at, data FROM queue_items ORDER BY agent_id, pos, created_at',
  )) {
    const item = fromRow(row);
    if (item) items.push(item);
    else log(`queue: skipped an unreadable row ${row.id}`);
  }
  return items;
}

export function saveQueueItem(db: Db, item: QueueItem): void {
  db.run(
    `INSERT INTO queue_items (id, agent_id, pos, status, created_at, started_at, data)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET agent_id = excluded.agent_id, pos = excluded.pos,
       status = excluded.status, started_at = excluded.started_at, data = excluded.data`,
    toRow(item),
  );
}

export function deleteQueueItem(db: Db, id: string): void {
  db.run('DELETE FROM queue_items WHERE id = ?', [id]);
}

export function deleteQueueAgent(db: Db, agentId: string): void {
  db.run('DELETE FROM queue_items WHERE agent_id = ?', [agentId]);
  db.run('DELETE FROM queue_agents WHERE agent_id = ?', [agentId]);
}

export function loadQueueConfigs(db: Db): Map<string, QueueConfig> {
  const out = new Map<string, QueueConfig>();
  for (const row of db.all<{ agent_id: string; config: string }>(
    'SELECT agent_id, config FROM queue_agents',
  )) {
    try {
      out.set(row.agent_id, {
        ...DEFAULT_QUEUE_CONFIG,
        ...(JSON.parse(row.config) as Partial<QueueConfig>),
      });
    } catch {
      out.set(row.agent_id, { ...DEFAULT_QUEUE_CONFIG });
    }
  }
  return out;
}

export function saveQueueConfig(db: Db, agentId: string, config: QueueConfig): void {
  db.run(
    `INSERT INTO queue_agents (agent_id, config) VALUES (?, ?)
     ON CONFLICT (agent_id) DO UPDATE SET config = excluded.config`,
    [agentId, JSON.stringify(config)],
  );
}

export function countQueueStarts(db: Db, since: number): number {
  return (
    db.all<{ n: number }>('SELECT COUNT(*) AS n FROM queue_items WHERE started_at >= ?', [since])[0]
      ?.n ?? 0
  );
}

export function queueAgentIds(db: Db): string[] {
  return db
    .all<{ agent_id: string }>(
      'SELECT agent_id FROM queue_items UNION SELECT agent_id FROM queue_agents',
    )
    .map((r) => r.agent_id);
}

export function pruneQueueStarted(db: Db, before: number): void {
  db.run(
    `DELETE FROM queue_items WHERE started_at IS NOT NULL AND started_at < ?
       AND status IN ('done','skipped','expired','cancelled','failed')`,
    [before],
  );
}
