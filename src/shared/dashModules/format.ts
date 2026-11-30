// words and numbers for the Modules view: how a rate, a change, an age and a count of tokens read

import { compactTokens } from '../monitor';
import type { Change } from './aggregates';

// "184k" / "2.3M" for a count of tokens; "-" when there is no figure (never a made-up 0).
export function tokenText(n: number | null): string {
  return n === null ? '—' : compactTokens(n);
}

// "3.2%" / "0%" / "-" for a share between 0 and 1 (null = nothing to divide).
export function percentText(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return '—';
  const pct = rate * 100;
  if (pct === 0) return '0%';
  if (pct < 10) return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
  return `${Math.round(pct)}%`;
}

export function changeText(c: Change): string | null {
  if (c.pct === null || c.dir === null) return null;
  if (c.dir === 'flat') return 'no change';
  const pct = Math.abs(c.pct) * 100;
  const shown = pct >= 10 ? Math.round(pct) : Math.round(pct * 10) / 10;
  return `${c.dir === 'up' ? '+' : '-'}${shown}%`;
}

export function ageText(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  if (total < 45) return 'just now';
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function hourSpanText(hour: number): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${two(hour)}:00 to ${two((hour + 1) % 24)}:00`;
}

export const turnsText = (n: number): string => `${n} ${n === 1 ? 'turn' : 'turns'}`;

export function reportedNote(measured: number, turns: number): string {
  if (turns === 0) return 'No turns yet';
  if (measured === 0)
    return turns === 1 ? 'The turn reported no tokens' : 'No turn reported tokens';
  if (measured === turns)
    return turns === 1 ? '1 turn reported tokens' : `All ${turns} turns reported tokens`;
  return `${measured} of ${turns} turns reported tokens`;
}
