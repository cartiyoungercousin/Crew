// The charts' numbers for the period the user picked

import { useEffect, useState } from 'react';
import { buildStats, type ModuleStats } from '@shared/dashModules/aggregates';
import type { ModulePeriod } from '@shared/dashModules/prefs';
import type { ModTurn } from '@shared/dashModules/turns';
import { usePeriod } from '../modulesPrefs';
import { useModuleTurns } from './turns';

function useHourKey(): number {
  const [key, setKey] = useState(() => Math.floor(Date.now() / 3_600_000));
  useEffect(() => {
    const ahead = 3_600_000 - (Date.now() % 3_600_000) + 500;
    const timer = window.setTimeout(() => setKey(Math.floor(Date.now() / 3_600_000)), ahead);
    return () => window.clearTimeout(timer);
  }, [key]);
  return key;
}

let memo: {
  turns: readonly ModTurn[];
  period: ModulePeriod;
  hourKey: number;
  horizon: number;
  stats: ModuleStats;
} | null = null;

function statsFor(
  turns: readonly ModTurn[],
  period: ModulePeriod,
  hourKey: number,
  horizon: number,
): ModuleStats {
  if (
    memo &&
    memo.turns === turns &&
    memo.period === period &&
    memo.hourKey === hourKey &&
    memo.horizon === horizon
  )
    return memo.stats;
  const stats = buildStats(turns, period, { now: Date.now(), horizon });
  memo = { turns, period, hourKey, horizon, stats };
  return stats;
}

export interface ModuleStatsView {
  stats: ModuleStats;
  turns: readonly ModTurn[];
  loaded: boolean;
  /** The turns reach back to here (a list cut at its newest turns says where it starts) */
  horizon: number;
  cut: boolean;
}

export function useModuleStats(): ModuleStatsView {
  const { turns, loaded, horizon, cut } = useModuleTurns();
  const period = usePeriod();
  const hourKey = useHourKey();
  const stats = statsFor(turns, period, hourKey, horizon);
  return { stats, turns, loaded, horizon, cut };
}
