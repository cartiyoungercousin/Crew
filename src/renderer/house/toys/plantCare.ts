// Plant care in Crew House (pure, tested)

export const MAX_STAGE = 4;
export const DAMP_MS = 20 * 60 * 1000;
// A plant grows at most one stage per this long (a little under a day, so a daily habit always
// counts)
export const GROW_EVERY_MS = 20 * 60 * 60 * 1000;
export const THIRSTY_AFTER_MS = 4 * 24 * 60 * 60 * 1000;
export const MAX_PLANTS = 240;
export const PLANT_CARE_KEY = 'crew.' + 'housePlants';

export interface PlantCare {
  waters: number;
  stage: number;
  lastWatered: number;
  /** epoch ms of the last growth step (0 = never) */
  lastGrowth: number;
}

export type CareBook = Record<string, PlantCare>;

export const NEW_PLANT: PlantCare = { waters: 0, stage: 0, lastWatered: 0, lastGrowth: 0 };

export type WaterResult =
  { kind: 'damp'; care: PlantCare } | { kind: 'watered'; care: PlantCare; grew: boolean };

export function water(care: PlantCare | undefined, now: number): WaterResult {
  const c = care ?? NEW_PLANT;
  if (c.lastWatered > 0 && now - c.lastWatered < DAMP_MS) return { kind: 'damp', care: c };
  const canGrow =
    c.stage < MAX_STAGE && (c.lastGrowth === 0 || now - c.lastGrowth >= GROW_EVERY_MS);
  const next: PlantCare = {
    waters: c.waters + 1,
    stage: canGrow ? c.stage + 1 : c.stage,
    lastWatered: now,
    lastGrowth: canGrow ? now : c.lastGrowth,
  };
  return { kind: 'watered', care: next, grew: canGrow };
}

/** 0 (just watered, or never cared for: a new plant is fine) .. 1 (dry for THIRSTY_AFTER_MS or more) */
export function thirst(care: PlantCare | undefined, now: number): number {
  if (!care || care.lastWatered === 0) return 0;
  return Math.max(0, Math.min(1, (now - care.lastWatered - DAMP_MS) / THIRSTY_AFTER_MS));
}

export function plantLook(
  care: PlantCare | undefined,
  now: number,
): { grow: number; droop: number; pale: number } {
  const t = thirst(care, now);
  return { grow: 1 + 0.07 * (care?.stage ?? 0), droop: 1 - 0.07 * t, pale: 0.35 * t };
}

// The few words the crosshair shows on a plant.
export function plantStatus(care: PlantCare | undefined, now: number): string {
  if (!care || care.waters === 0) return 'Never watered';
  if (now - care.lastWatered < DAMP_MS) return 'Just watered';
  const t = thirst(care, now);
  if (t > 0.6) return 'Thirsty';
  if (care.stage >= MAX_STAGE) return 'Thriving';
  return 'Growing';
}

export function parseCareBook(raw: string | null): CareBook {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const ok: [string, PlantCare][] = [];
  for (const [uid, v] of Object.entries(data as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9:_-]{1,80}$/.test(uid) || !v || typeof v !== 'object') continue;
    const c = v as Record<string, unknown>;
    const nums = [c.waters, c.stage, c.lastWatered, c.lastGrowth];
    if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) continue;
    ok.push([
      uid,
      {
        waters: Math.floor(c.waters as number),
        stage: Math.min(MAX_STAGE, Math.floor(c.stage as number)),
        lastWatered: c.lastWatered as number,
        lastGrowth: c.lastGrowth as number,
      },
    ]);
  }
  ok.sort((a, b) => b[1].lastWatered - a[1].lastWatered);
  return Object.fromEntries(ok.slice(0, MAX_PLANTS));
}
