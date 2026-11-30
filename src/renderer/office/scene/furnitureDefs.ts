// furniture definitions

import themeJson from '../../../../assets/environment/theme.json';
import { rectAround, rotateY } from './footprint';
import type { Rect, Vec2 } from './navGrid';

export interface AnchorBox {
  x?: number;
  y?: number;
  z?: number;
  w?: number;
  h?: number;
  yaw?: number;
}
export interface InteractAnchor {
  x: number;
  z: number;
  yaw: number;
}
export interface SeatAnchor {
  node: string;
  nominalSeatY: number;
}
export interface PaintSpec {
  // Manifest id of the texture, e.g. "textures/wood_table_001".
  texture: string;
  tint: string;
  metersPerRepeat: number;
  materials?: string[];
  saturation?: number;
  contrast?: number;
  luminance?: number;
}
export interface FootprintSpec {
  w: number;
  d: number;
  dx?: number;
  dz?: number;
}
export interface FurnitureDef {
  id: string;
  model: string | null;
  scale: number | [number, number, number];
  offset: { x: number; y: number; z: number };
  yaw: number;
  footprint: FootprintSpec | null;
  anchors: {
    interact?: InteractAnchor;
    seat?: SeatAnchor;
    screen?: AnchorBox | string;
    board?: AnchorBox | string;
    [name: string]: unknown;
  };
  castShadow: boolean;
  outline: boolean;
  materials?: Record<string, string>;
  paint?: PaintSpec;
  emissive?: string[];
  note?: string;
}

export interface Theme {
  version: 1;
  furniture: Record<string, string>;
  desk: {
    desk: string;
    chair: string;
    monitor: string;
    keyboard: string;
    mouse: string;
    lamp: string;
    touches: string[];
  };
  decor: Record<string, string>;
  // The floor's painted texture.
  floor: PaintSpec;
}

const files = import.meta.glob<Omit<FurnitureDef, 'id'>>(
  '../../../../assets/environment/*/*.def.json',
  { eager: true, import: 'default' },
);

export function snapAngle(a: number): number {
  const quarter = Math.PI / 2;
  const k = Math.round(a / quarter);
  return Math.abs(a - k * quarter) < 1e-3 ? k * quarter : a;
}

export const FURNITURE_DEFS: Readonly<Record<string, FurnitureDef>> = (() => {
  const out: Record<string, FurnitureDef> = {};
  for (const [path, json] of Object.entries(files)) {
    const id = /([^/]+)\.def\.json$/.exec(path)?.[1];
    if (!id) continue;
    const def: FurnitureDef = { ...json, id, yaw: snapAngle(json.yaw) };
    const interact = json.anchors.interact;
    if (interact) {
      def.anchors = { ...json.anchors, interact: { ...interact, yaw: snapAngle(interact.yaw) } };
    }
    out[id] = def;
  }
  return out;
})();

export const THEME = themeJson as unknown as Theme;

// A def by role (theme.furniture / theme.decor) or by id, or null if there is none.
export function resolveDef(roleOrId: string): FurnitureDef | null {
  const id = THEME.furniture[roleOrId] ?? THEME.decor[roleOrId] ?? roleOrId;
  return FURNITURE_DEFS[id] ?? null;
}

export function furnitureDef(role: string): FurnitureDef {
  const id = THEME.furniture[role] ?? THEME.decor[role] ?? role;
  const def = FURNITURE_DEFS[id];
  if (!def) throw new Error(`no furniture def "${id}" for "${role}"`);
  return def;
}

export function deskDef(part: keyof Omit<Theme['desk'], 'touches'>): FurnitureDef {
  const def = FURNITURE_DEFS[THEME.desk[part]];
  if (!def) throw new Error(`no furniture def "${THEME.desk[part]}" for desk.${part}`);
  return def;
}

export function defScale(def: FurnitureDef): [number, number, number] {
  return typeof def.scale === 'number' ? [def.scale, def.scale, def.scale] : def.scale;
}

export function footprintRect(
  def: FurnitureDef,
  x: number,
  z: number,
  yaw = 0,
  scale = 1,
): Rect | null {
  const f = def.footprint;
  if (!f) return null;
  // The footprint is measured in the model's own frame, so it turns with the def's yaw and the
  // item's.
  const total = def.yaw + yaw;
  const o = rotateY((f.dx ?? 0) * scale, (f.dz ?? 0) * scale, total);
  return rectAround(x + o.x, z + o.z, f.w * scale, f.d * scale, total);
}

// where a character stands to use an item at (x, z) with heading `yaw`, or null if it has no such
// spot
export function interactSpot(
  def: FurnitureDef,
  x: number,
  z: number,
  yaw = 0,
): { x: number; z: number; yaw: number } | null {
  const a = def.anchors.interact;
  if (!a) return null;
  const o: Vec2 = rotateY(a.x, a.z, yaw);
  return { x: x + o.x, z: z + o.z, yaw: a.yaw + yaw };
}
