// Two small reads for Crew Wrapped from the economy's tables (migrations 12 to 14)

import type { Db } from './types';

export function readBeansByDay(db: Db): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of db.all<{ day: string; earned: number }>(
    'SELECT day, earned FROM home_daily WHERE earned > 0',
  )) {
    out[row.day] = row.earned;
  }
  return out;
}

// When each achievement was earned (ms).
export function readAchievementTimes(db: Db): number[] {
  return db
    .all<{ earned_at: number }>('SELECT earned_at FROM home_achievements')
    .map((r) => r.earned_at);
}
