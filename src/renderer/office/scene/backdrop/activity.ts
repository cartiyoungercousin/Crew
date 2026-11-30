// How busy the background is, measured

import type { TimeOfDayName } from '../../../shared/theme/sceneTokens';
import type { Season } from './motion';
import { STAGES, type StageId } from './theme';
import { TUNING, type BackdropTuning } from './tuning';
import { VignetteScheduler } from './vignettes/scheduler';
import type { VignetteDef } from './vignettes/types';

export interface ActivityOptions {
  catalog: readonly VignetteDef[];
  preset: TimeOfDayName;
  season: Season;
  tuning?: BackdropTuning;
  /** simulated hours of allowed time */
  hours?: number;
  seed?: number;
  /** A rain or snow day is on the whole time */
  weather?: boolean;
}

export interface Activity {
  startsPerMinute: number;
  share: { none: number; one: number; two: number; threePlus: number };
  meanActive: number;
  maxActive: number;
  quiet: { count: number; meanSeconds: number; p90Seconds: number; longestSeconds: number };
  distinctScenes: number;
  byStage: Record<StageId, number>;
}

export function simulateActivity(o: ActivityOptions): Activity {
  const hours = o.hours ?? 4;
  const tuning = o.tuning ?? TUNING;
  const scheduler = new VignetteScheduler(o.catalog, o.seed ?? 5, tuning.maxActive, () => true, tuning);
  const total = Math.round(hours * 3600);
  const hist = [0, 0, 0, 0];
  const byStage = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<StageId, number>;
  const seen = new Set<string>();
  const quiet: number[] = [];
  let run = 0;
  let starts = 0;
  let sum = 0;
  let maxActive = 0;
  for (let t = 0; t < total; t++) {
    for (const r of scheduler.tick(1, {
      allowed: true,
      preset: o.preset,
      season: o.season,
      day: 1,
      weather: o.weather ?? false,
      weatherKind: o.weather ? 'rain' : null,
    })) {
      starts++;
      seen.add(r.def.id);
    }
    const n = scheduler.active.length;
    hist[Math.min(3, n)]!++;
    sum += n;
    maxActive = Math.max(maxActive, n);
    for (const r of scheduler.active) byStage[r.def.stage]++;
    if (n === 0) run++;
    else if (run > 0) {
      quiet.push(run);
      run = 0;
    }
  }
  if (run > 0) quiet.push(run);
  const sorted = [...quiet].sort((a, b) => a - b);
  return {
    startsPerMinute: starts / (total / 60),
    share: { none: hist[0]! / total, one: hist[1]! / total, two: hist[2]! / total, threePlus: hist[3]! / total },
    meanActive: sum / total,
    maxActive,
    quiet: {
      count: quiet.length,
      meanSeconds: quiet.length ? quiet.reduce((a, b) => a + b, 0) / quiet.length : 0,
      p90Seconds: sorted.length ? sorted[Math.floor(sorted.length * 0.9)]! : 0,
      longestSeconds: sorted.length ? sorted[sorted.length - 1]! : 0,
    },
    distinctScenes: seen.size,
    byStage,
  };
}
