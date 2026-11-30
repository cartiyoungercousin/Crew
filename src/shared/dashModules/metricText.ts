// Words for the metric panels: a pace, a clock time, an agent time, a count of agents

import { ENGINE_INFO, isEngine } from '../engines';
import { compactTokens } from '../monitor';

// An engine id as the user reads it
export function engineIdText(id: string | undefined): string {
  if (id === undefined) return '';
  if (isEngine(id)) return ENGINE_INFO[id].label;
  return id === 'mock' ? 'Practice' : '';
}

const two = (n: number): string => String(n).padStart(2, '0');

// "14:05" in the window's local time.
export function clockText(ts: number): string {
  const d = new Date(ts);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function paceText(tokensPerHour: number | null): string {
  return tokensPerHour === null ? '—' : `${compactTokens(tokensPerHour)}/h`;
}

export function agentHoursText(ms: number): string {
  if (ms <= 0) return '0 h';
  const hours = ms / 3_600_000;
  if (hours < 0.1) return `${Math.max(1, Math.round(ms / 60_000))} min`;
  if (hours < 10) return `${hours.toFixed(1).replace(/\.0$/, '')} h`;
  return `${Math.round(hours)} h`;
}

export const agentsText = (n: number): string => `${n} ${n === 1 ? 'agent' : 'agents'}`;

export const averageAgentsText = (n: number | null): string =>
  n === null ? '—' : `${n.toFixed(1)} agents`;

export const cardsText = (n: number): string => `${n} ${n === 1 ? 'card' : 'cards'}`;

/** A length for a wait axis whose unit follows the data: seconds below two minutes, minutes above */
export function waitUnit(maxMs: number): { div: number; suffix: string } {
  return maxMs >= 120_000 ? { div: 60_000, suffix: 'm' } : { div: 1000, suffix: 's' };
}
