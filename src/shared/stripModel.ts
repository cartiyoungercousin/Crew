// What the Professional mode's status strip lists

import { isExternalAgent, type AgentState } from './agent';
import { DASH_STATUS_TEXT, dashStatusOf, type DashStatus } from './dashboard';
import { STRIP_MAX_ROWS } from './uiMode';
import type { OffTrackAlert } from './offTrack';
import { anyAlertOf } from './offTrackView';

export interface StripRow {
  agentId: string;
  name: string;
  monogram: string;
  color: string;
  status: DashStatus;
  // "Waiting for you", "Working"... the status as words; a colour alone never carries it.
  text: string;
  needsYou: boolean;
  waiting: number;
  /** ms the oldest waiting request has waited, or null */
  waitedMs: number | null;
  terminal: boolean;
  offTrack: string | null;
}

export interface StripModel {
  rows: StripRow[];
  more: number;
  needsYou: number;
  errors: number;
  total: number;
}

const RANK: Record<DashStatus, number> = {
  waiting: 0,
  error: 1,
  blocked: 2,
  working: 3,
  thinking: 3,
  done: 4,
  idle: 5,
};

export function monogramOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  const letters = words
    .slice(0, 2)
    .map((w) => [...w].find((ch) => /[\p{L}\p{N}]/u.test(ch)) ?? '?');
  return letters.length === 0 ? '?' : letters.join('').toUpperCase();
}

/** "2 min", "45 s": how long something has waited, in the shortest honest words */
export function waitText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function buildStrip(
  agents: readonly AgentState[],
  now: number,
  maxRows = STRIP_MAX_ROWS,
  offTrack: readonly OffTrackAlert[] = [],
): StripModel {
  const rows: StripRow[] = agents.map((agent) => {
    const status = dashStatusOf(agent);
    const oldest = agent.pendingApprovals.reduce<number | null>(
      (min, a) => (min === null || a.ts < min ? a.ts : min),
      null,
    );
    return {
      agentId: agent.config.id,
      name: agent.config.name,
      monogram: monogramOf(agent.config.name),
      color: agent.config.color,
      status,
      text: DASH_STATUS_TEXT[status],
      needsYou: status === 'waiting',
      waiting: agent.pendingApprovals.length,
      waitedMs: oldest === null ? null : Math.max(0, now - oldest),
      terminal: isExternalAgent(agent),
      offTrack: anyAlertOf(offTrack, agent.config.id)?.reason ?? null,
    };
  });
  // longest wait first among those that need the user; everything else keeps the agents' own order
  // (a stable sort)
  const order = rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const byRank = RANK[a.row.status] - RANK[b.row.status];
      if (byRank !== 0) return byRank;
      if (a.row.needsYou && b.row.needsYou) return (b.row.waitedMs ?? 0) - (a.row.waitedMs ?? 0);
      // one that looks off track comes ahead of the others of its kind
      const byOff = Number(b.row.offTrack !== null) - Number(a.row.offTrack !== null);
      if (byOff !== 0) return byOff;
      return a.index - b.index;
    })
    .map((x) => x.row);
  return {
    rows: order.slice(0, maxRows),
    more: Math.max(0, order.length - maxRows),
    needsYou: order.filter((r) => r.needsYou).length,
    errors: order.filter((r) => r.status === 'error').length,
    total: order.length,
  };
}
