// The living part of the Treehouse Office theme, as pure data and rules (no three.js)

import type { TimeOfDayName } from '../../../shared/theme/sceneTokens';

export const FIREFLY_COUNT = 30;

export interface Firefly {
  x: number;
  y: number;
  z: number;
  /** 0..1: blinks out of step with the others */
  phase: number;
  speed: number;
  radius: number;
  blink: number;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function layoutFireflies(width: number, depth: number, count = FIREFLY_COUNT): Firefly[] {
  const rand = mulberry(Math.round(width * 100) * 7919 + Math.round(depth * 100));
  const out: Firefly[] = [];
  for (let i = 0; i < count; i++) {
    const nearWall = rand() < 0.6;
    let x = 0.5 + rand() * Math.max(0.1, width - 1);
    let z = 0.5 + rand() * Math.max(0.1, depth - 1);
    let y = 0.55 + rand() * 1.1;
    if (nearWall) {
      // under the canopy: against the left wall (x = 0) or the back wall (z = 0)
      if (rand() < 0.5) x = 0.45 + rand() * 1.1;
      else z = 0.45 + rand() * 1.1;
      y = 1.3 + rand() * 1.15;
    }
    out.push({
      x,
      y,
      z,
      phase: rand(),
      speed: 0.7 + rand() * 0.6,
      radius: 0.22 + rand() * 0.38,
      blink: 2.6 + rand() * 3.2,
    });
  }
  return out;
}

export interface FxLook {
  day: number;
  tint: string;
  night: number;
}

export const FX_LOOKS: Readonly<Record<TimeOfDayName, FxLook>> = {
  morning: { day: 0.85, tint: '#FFEFB8', night: 0 },
  day: { day: 1, tint: '#FFF0B0', night: 0 },
  golden: { day: 0.9, tint: '#FFC474', night: 0.12 },
  night: { day: 0.05, tint: '#9FB2FF', night: 1 },
};

export function approach(value: number, target: number, rate: number, dt: number): number {
  const step = rate * Math.max(0, dt);
  if (Math.abs(target - value) <= step) return target;
  return value + Math.sign(target - value) * step;
}

export const FX_FADE_SECONDS = 4;
