// "620k of 1M tokens": the progress line under a locked achievement

import type { AchievementProgress } from '@shared/home/economy';
import { compactTokens } from '@shared/monitor';

function amount(value: number, unit: string): string {
  return unit === 'tokens'
    ? compactTokens(value)
    : Math.max(0, Math.floor(value)).toLocaleString('en-US');
}

export function progressText(p: AchievementProgress): string {
  return `${amount(p.value, p.unit)} of ${amount(p.goal, p.unit)} ${p.unit}`;
}

/** 0..1 for the thin bar */
export function progressFraction(p: AchievementProgress): number {
  if (!(p.goal > 0)) return 0;
  return Math.min(1, Math.max(0, p.value / p.goal));
}
