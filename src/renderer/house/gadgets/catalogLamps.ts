export type LampKind = 'floor' | 'table' | 'wall' | 'post';

const LAMP_IDS: ReadonlySet<string> = new Set([
  'lampRoundFloor',
  'lampSquareFloor',
  'arcLamp',
  'candelabra',
  'lampRoundTable',
  'lampSquareTable',
  'lampWall',
  'lampPost',
]);

interface LampCat {
  id: string;
  category: string;
  placeOn: string;
  height: number;
}

export function lampKindOf(cat: LampCat): LampKind | null {
  if (cat.category !== 'light' || !LAMP_IDS.has(cat.id)) return null;
  if (cat.id === 'lampPost') return 'post';
  if (cat.placeOn === 'surface') return 'table';
  if (cat.placeOn === 'wall') return 'wall';
  return cat.placeOn === 'floor' ? 'floor' : null;
}

export function lampLightSide(id: string): number {
  return id === 'arcLamp' ? 0.45 : 0;
}

export const DEFAULT_MOUNT_Y = 1.5;

export function lampLightHeight(kind: LampKind, height: number): number {
  switch (kind) {
    case 'floor':
    case 'post':
      return Math.max(0.3, height - 0.3);
    case 'table':
      return Math.max(0.1, height - 0.1);
    case 'wall':
      return 0;
  }
}

export interface SpotBox {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

export function lampSpot(
  kind: LampKind,
  height: number,
  id: string,
  box: SpotBox | null,
): { x: number; z: number; light: number; halo: number } {
  if (!box) {
    const y = lampLightHeight(kind, height);
    return { x: lampLightSide(id), z: 0, light: y, halo: y + (kind === 'wall' ? 0.05 : 0.1) };
  }
  const x = (box.min.x + box.max.x) / 2;
  const z = (box.min.z + box.max.z) / 2;
  const mid = (box.min.y + box.max.y) / 2;
  const h = box.max.y - box.min.y;
  if (kind === 'wall') return { x, z, light: mid, halo: mid };
  if (h <= 0.35) return { x, z, light: box.min.y - 0.05, halo: mid };
  return {
    x,
    z,
    light: Math.max(box.min.y, box.max.y - 0.3),
    halo: Math.max(box.min.y, box.max.y - 0.15),
  };
}

// On or off: the user's switch wins; with none, a lamp follows the dark like the house's own floor
// lamps.
export function lampIsOn(manual: boolean | null | undefined, night: number): boolean {
  return manual ?? night > 0.45;
}

export interface LampLight {
  uid: string;
  x: number;
  y: number;
  z: number;
  level: number;
  on: boolean;
  outdoor: boolean;
}

export function lampLights(
  lamps: readonly LampLight[],
  opts: { level?: number; outside?: boolean } = {},
): LampLight[] {
  return lamps.filter((l) => {
    if (!l.on) return false;
    if (opts.outside !== undefined && opts.outside && !l.outdoor) return false;
    if (opts.level !== undefined && !l.outdoor && Math.abs(l.level - opts.level) > 1) return false;
    return true;
  });
}

const KEY = 'crew.' + 'houseCatalogLamps';
const switches = new Map<string, boolean>();
let loaded = false;

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (v && typeof v === 'object' && !Array.isArray(v))
      for (const [k, b] of Object.entries(v as Record<string, unknown>))
        if (typeof b === 'boolean' && k.length < 100) switches.set(k, b);
  } catch {
    // no storage: the session remembers
  }
}

/** The user's switch of a placed lamp (null: automatic) */
export function lampSwitch(uid: string): boolean | null {
  load();
  return switches.get(uid) ?? null;
}

export function setLampSwitch(uid: string, on: boolean): void {
  load();
  switches.set(uid, on);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(switches)));
  } catch {
    // private window
  }
}

// For tests: forget every switch.
export function resetLampSwitches(): void {
  switches.clear();
  loaded = true;
}
