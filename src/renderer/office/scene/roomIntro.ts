export const DARK_LEVEL = 0.1;

const LIGHT_KEYS: readonly (readonly [number, number])[] = [
  [0, DARK_LEVEL],
  [0.7, DARK_LEVEL],
  [0.76, 0.6],
  [0.9, 0.12],
  [1.05, 0.8],
  [1.16, 0.15],
  [1.3, 1],
];

export const LIGHTS_ON_AT = 1.3;
export const DESK_FIRST_AT = 1.5;
export const DESK_STEP = 0.5;
export const DESK_SLIDE_SECONDS = 0.7;
export const DESK_SLIDE_DISTANCE = 2.4;
export const ENTRANCE_FIRST_AT = 1.8;

export function introLights(t: number): number {
  if (t <= 0) return DARK_LEVEL;
  for (let i = 1; i < LIGHT_KEYS.length; i++) {
    const [t1, v1] = LIGHT_KEYS[i]!;
    if (t <= t1) {
      const [t0, v0] = LIGHT_KEYS[i - 1]!;
      return t1 === t0 ? v1 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return 1;
}

const easeOutCubic = (u: number): number => 1 - (1 - u) ** 3;

export interface DeskState {
  visible: boolean;
  // How far still to slide (world units along +z); 0 when it is home.
  offsetZ: number;
  done: boolean;
}

// desk number `index` (0-based, in crew order) at `t` seconds.
export function deskAt(t: number, index: number): DeskState {
  const start = DESK_FIRST_AT + index * DESK_STEP;
  if (t < start) return { visible: false, offsetZ: DESK_SLIDE_DISTANCE, done: false };
  const u = Math.min(1, (t - start) / DESK_SLIDE_SECONDS);
  return { visible: true, offsetZ: (1 - easeOutCubic(u)) * DESK_SLIDE_DISTANCE, done: u >= 1 };
}

export function desksDoneAt(count: number): number {
  return DESK_FIRST_AT + Math.max(0, count - 1) * DESK_STEP + DESK_SLIDE_SECONDS;
}

/** Longest the intro waits for everyone to sit before the "What are we building?" card comes anyway */
export function introTimeoutSeconds(count: number): number {
  return ENTRANCE_FIRST_AT + Math.max(0, count - 1) * 0.9 + 18;
}
