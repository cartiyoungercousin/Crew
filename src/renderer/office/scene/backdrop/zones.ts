// What each thing in the background may stand on, and how much of the window one scene takes.

import type { Flock } from './motion';
import { FITTED_LAT, PLATFORM_STYLE, zoneHalf, zoneReach } from './platform';
import type { ActorDef, Beat, VignetteDef } from './vignettes/types';
import type { LaneWorld, StageId } from './theme';
import { NO_ZONES, type Zones } from './reservations';
import { clipToRect, hull, polysOverlap, type Poly, type Rect, type Vec2 } from './zoneGeometry';

export type Surface = 'road' | 'runway' | 'rail' | 'walk' | 'water' | 'air';

export const STAGE_SURFACE: Readonly<Record<StageId, Surface>> = {
  road: 'road',
  runway: 'runway',
  rail: 'rail',
  path: 'walk',
  pond: 'water',
  sky: 'air',
};

export type ActorKind =
  | 'car'
  | 'plane'
  | 'train'
  | 'walker'
  | 'waterfowl'
  | 'boat'
  | 'tethered'
  | 'prop'
  | 'fixture'
  | 'flyer';

export const KIND_SURFACES: Readonly<Record<ActorKind, readonly Surface[]>> = {
  car: ['road'],
  plane: ['runway'],
  train: ['rail'],
  walker: ['walk', 'road', 'runway', 'rail'],
  waterfowl: ['water', 'walk'],
  boat: ['water'],
  tethered: ['walk'],
  prop: ['walk', 'rail'],
  // a light, a cone, a sign: stands at the edge of any pavement
  fixture: ['runway', 'road', 'rail', 'walk'],
  flyer: ['air'],
};

// Surfaces a walker may use only beside the pavement, not on it.
export const SHOULDER_ONLY: readonly Surface[] = ['road', 'runway', 'rail'];

export const FOOT_KINDS: readonly ActorKind[] = ['walker', 'waterfowl'];

export interface ModelExtent {
  kind: ActorKind;
  h: number;
  down: number;
  // Half its width (the widest it reaches sideways of the lane) and its length along the lane.
  r: number;
  len: number;
}

const ext = (kind: ActorKind, h: number, down: number, r: number, len: number): ModelExtent => ({
  kind,
  h,
  down,
  r,
  len,
});

const V = 'environment/vignettes/';

export const MODEL_EXTENTS: Readonly<Record<string, ModelExtent>> = {
  [`${V}cars/delivery`]: ext('car', 0.65, 0.08, 0.3, 1.25),
  [`${V}cars/firetruck`]: ext('car', 0.68, 0.08, 0.32, 1.3),
  [`${V}cars/garbage-truck`]: ext('car', 0.65, 0.08, 0.32, 1.3),
  [`${V}cars/hatchback-sports`]: ext('car', 0.5, 0.06, 0.27, 1.05),
  [`${V}cars/police`]: ext('car', 0.5, 0.06, 0.28, 1.1),
  [`${V}cars/sedan`]: ext('car', 0.52, 0.06, 0.28, 1.05),
  [`${V}cars/sedan-sports`]: ext('car', 0.42, 0.06, 0.25, 1.05),
  [`${V}cars/suv`]: ext('car', 0.55, 0.06, 0.29, 1.1),
  [`${V}cars/taxi`]: ext('car', 0.52, 0.06, 0.28, 1.05),
  [`${V}cars/tractor`]: ext('car', 0.65, 0.1, 0.28, 1.0),
  [`${V}cars/truck`]: ext('car', 0.65, 0.08, 0.32, 1.3),
  [`${V}cars/van`]: ext('car', 0.6, 0.08, 0.32, 1.2),
  [`${V}van-delivery/van-delivery`]: ext('car', 0.55, 0.06, 0.28, 1.1),
  [`${V}toy-plane/toy-plane`]: ext('plane', 0.55, 0.15, 0.55, 1.0),
  [`${V}train/train`]: ext('train', 0.4, 0.04, 0.12, 1.2),
  [`${V}bridge/bridge`]: ext('prop', 0.45, 0.02, 0.22, 1.3),
  [`${V}person/person`]: ext('walker', 0.6, 0, 0.24, 0.3),
  [`${V}jogger/jogger`]: ext('walker', 0.6, 0, 0.24, 0.3),
  [`${V}mail-carrier/mail-carrier`]: ext('walker', 0.6, 0, 0.24, 0.3),
  [`${V}marshal/marshal`]: ext('walker', 0.6, 0, 0.25, 0.55),
  [`${V}dog-walker/dog-walker`]: ext('walker', 0.6, 0, 0.3, 0.7),
  [`${V}balloon-kid/balloon-kid`]: ext('walker', 0.62, 0, 0.26, 0.3),
  [`${V}juggler/juggler`]: ext('walker', 0.65, 0, 0.25, 0.15),
  [`${V}giraffe/giraffe`]: ext('walker', 1.1, 0, 0.2, 0.7),
  [`${V}elephant/elephant`]: ext('walker', 0.6, 0, 0.3, 0.8),
  [`${V}cow/cow`]: ext('walker', 0.55, 0.05, 0.4, 0.9),
  [`${V}tent/tent`]: ext('prop', 0.95, 0, 0.45, 0.85),
  [`${V}ferris-wheel/ferris-wheel`]: ext('prop', 1.25, 0.07, 0.65, 0.3),
  'proc:snowman': ext('prop', 1.15, 0.02, 0.3, 0.55),
  'proc:cyclist': ext('walker', 0.55, 0.07, 0.12, 0.6),
  'proc:cyclist-b': ext('walker', 0.55, 0.07, 0.12, 0.6),
  'proc:cyclist-c': ext('walker', 0.55, 0.07, 0.12, 0.6),
  'proc:kite': ext('tethered', 1.0, 0, 0.2, 0.8),
  'proc:duck': ext('waterfowl', 0.4, 0.02, 0.17, 0.34),
  [`${V}sailboat/sailboat`]: ext('boat', 0.85, 0.04, 0.28, 0.65),
  [`${V}whale/whale`]: ext('boat', 0.35, 0.3, 0.3, 1.0),
  'proc:bird': ext('flyer', 0.5, 0.2, 0.32, 0.2),
  'proc:paper-plane': ext('flyer', 0.7, 0.55, 0.3, 0.9),
  'proc:drone': ext('flyer', 0.5, 0.1, 0.3, 0.55),
  [`${V}balloon/balloon`]: ext('flyer', 1.3, 0.3, 0.36, 0.65),
  [`${V}blimp/blimp`]: ext('flyer', 0.72, 0.2, 0.25, 1.1),
  [`${V}ufo/ufo`]: ext('flyer', 0.9, 0.1, 0.46, 0.9),
  // ---- the background animation pass
  [`${V}bus/bus`]: ext('car', 0.62, 0.08, 0.32, 1.5),
  [`${V}car-sedan/car-sedan`]: ext('car', 0.52, 0.06, 0.28, 1.1),
  [`${V}car-sports/car-sports`]: ext('car', 0.45, 0.06, 0.27, 1.05),
  [`${V}car-suv/car-suv`]: ext('car', 0.55, 0.06, 0.29, 1.1),
  [`${V}car-taxi/car-taxi`]: ext('car', 0.52, 0.06, 0.28, 1.05),
  [`${V}van-icecream/van-icecream`]: ext('car', 0.58, 0.06, 0.28, 1.1),
  [`${V}horse/horse`]: ext('walker', 0.75, 0, 0.25, 0.95),
  [`${V}llama/llama`]: ext('walker', 0.78, 0, 0.22, 0.65),
  [`${V}zebra/zebra`]: ext('walker', 0.65, 0, 0.22, 0.95),
  [`${V}sheep/sheep`]: ext('walker', 0.42, 0, 0.22, 0.55),
  [`${V}pig/pig`]: ext('walker', 0.36, 0, 0.2, 0.55),
  [`${V}pug/pug`]: ext('walker', 0.32, 0, 0.16, 0.42),
  [`${V}runway-light/runway-light`]: ext('fixture', 0.3, 0, 0.12, 0.16),
  [`${V}ducks/ducks`]: ext('waterfowl', 0.4, 0.02, 0.3, 0.8),
  'proc:cyclist-courier': ext('walker', 0.55, 0.07, 0.12, 0.6),
  'proc:helicopter': ext('flyer', 0.85, 0.15, 0.55, 1.1),
  'proc:goose': ext('flyer', 0.5, 0.2, 0.4, 0.3),
  'proc:bat': ext('flyer', 0.3, 0.15, 0.3, 0.2),
  'proc:butterfly': ext('flyer', 0.25, 0.1, 0.16, 0.15),
  'proc:butterfly-b': ext('flyer', 0.25, 0.1, 0.16, 0.15),
  'proc:butterfly-c': ext('flyer', 0.25, 0.1, 0.16, 0.15),
  'proc:swan': ext('waterfowl', 0.5, 0.02, 0.2, 0.45),
  'proc:paper-boat': ext('boat', 0.3, 0.02, 0.15, 0.4),
  'proc:rowboat': ext('boat', 0.55, 0.05, 0.25, 0.85),
  'proc:kayak': ext('boat', 0.4, 0.04, 0.2, 0.85),
  'proc:kayak-b': ext('boat', 0.4, 0.04, 0.2, 0.85),
  'proc:parachute': ext('flyer', 1.0, 0.2, 0.35, 0.5),
  'proc:umbrella-walker': ext('walker', 0.7, 0, 0.3, 0.3),
  'proc:umbrella-walker-b': ext('walker', 0.7, 0, 0.3, 0.3),
  'proc:umbrella-walker-c': ext('walker', 0.7, 0, 0.3, 0.3),
  'proc:campfire': ext('prop', 0.3, 0, 0.2, 0.3),
};

export function extentOf(modelId: string): ModelExtent | null {
  return MODEL_EXTENTS[modelId] ?? null;
}

// The extents of every model an actor may be (a pool): its kind is the first one's, the sizes the
// largest.
export function actorExtent(actor: ActorDef): ModelExtent | null {
  const ids = Array.isArray(actor.model) ? actor.model : [actor.model];
  let merged: ModelExtent | null = null;
  for (const id of ids) {
    const e = extentOf(id);
    if (!e) return null;
    merged = merged
      ? {
          kind: merged.kind,
          h: Math.max(merged.h, e.h),
          down: Math.max(merged.down, e.down),
          r: Math.max(merged.r, e.r),
          len: Math.max(merged.len, e.len),
        }
      : e;
  }
  return merged;
}

// One stage's share of a scene: how far sideways of the lane (world units, "outer side" positive)
// and how high
export interface ZoneBox {
  stage: StageId;
  lo: number;
  hi: number;
  bottom: number;
  top: number;
  // how far along the lane (fractions of its length, whichever way it is run) and past that in
  // world units
  xLo: number;
  xHi: number;
  pad: number;
}

const DEFAULT_BOX = { lo: -0.5, hi: 0.5, bottom: -0.2, top: 0.8, xLo: 0, xHi: 1, pad: 0 };

function propRange(
  beats: readonly Beat[],
  actor: string,
  key: 'lat' | 'y' | 'x' | 'along',
  start = 0,
): { min: number; max: number } {
  const own = beats
    .filter((b) => 'actor' in b && b.actor === actor && ('set' in b || 'to' in b))
    .sort((a, b) => a.at - b.at);
  let min = Infinity;
  let max = -Infinity;
  let first = true;
  for (const b of own) {
    const props = 'set' in b ? b.set : 'to' in b ? b.to : null;
    const v = props?.[key];
    if (v === undefined) continue;
    if (first && !('set' in b && b.at <= 0)) {
      min = Math.min(min, start);
      max = Math.max(max, start);
    }
    first = false;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return first ? { min: start, max: start } : { min, max };
}

function bobOf(beats: readonly Beat[], actor: string): number {
  let amp = 0;
  for (const b of beats) {
    if ('actor' in b && b.actor === actor && 'loop' in b && b.loop.bob) {
      amp = Math.max(amp, Math.abs(b.loop.bob[0]));
    }
  }
  return amp;
}

const AIR = 0.05;

const footprints = new WeakMap<VignetteDef, ZoneBox[]>();

export function footprintOf(def: VignetteDef): readonly ZoneBox[] {
  const hit = footprints.get(def);
  if (hit) return hit;
  const boxes = new Map<StageId, ZoneBox>();
  for (const actor of def.actors) {
    const stage = actor.stage ?? def.stage;
    const e = actorExtent(actor) ?? ext('prop', 1.2, 0.3, 0.6, 1);
    const lat = propRange(def.beats, actor.id, 'lat');
    const y = propRange(def.beats, actor.id, 'y');
    const x = propRange(def.beats, actor.id, 'x', 0.5);
    const along = propRange(def.beats, actor.id, 'along');
    const bob = bobOf(def.beats, actor.id);
    const box: ZoneBox = {
      stage,
      lo: lat.min * FITTED_LAT - e.r - AIR,
      hi: lat.max * FITTED_LAT + e.r + AIR,
      bottom: y.min - e.down,
      top: (y.max + bob + e.h) * 1.05,
      // a run may be mirrored (it then goes the other way): cover both
      xLo: Math.min(x.min, 1 - x.max),
      xHi: Math.max(x.max, 1 - x.min),
      pad: Math.max(Math.abs(along.min), Math.abs(along.max)) + e.len / 2 + AIR,
    };
    const prev = boxes.get(stage);
    boxes.set(
      stage,
      prev
        ? {
            stage,
            lo: Math.min(prev.lo, box.lo),
            hi: Math.max(prev.hi, box.hi),
            bottom: Math.min(prev.bottom, box.bottom),
            top: Math.max(prev.top, box.top),
            xLo: Math.min(prev.xLo, box.xLo),
            xHi: Math.max(prev.xHi, box.xHi),
            pad: Math.max(prev.pad, box.pad),
          }
        : box,
    );
  }
  if (!boxes.has(def.stage)) boxes.set(def.stage, { stage: def.stage, ...DEFAULT_BOX });
  const list = [...boxes.values()];
  footprints.set(def, list);
  return list;
}

// What the zones are cut from: the placed lanes, the camera that fitted them, and the window below
// the toolbar
export interface ZoneLayout {
  lanes: Readonly<Record<StageId, LaneWorld>>;
  project: (x: number, y: number, z: number) => Vec2;
  // The visible window: nothing outside it can collide with anything.
  rect: Rect;
}

// The zone of one stage box: the lane's box (platform included) projected, hulled and clipped to
// the window.
export function zonePoly(box: ZoneBox, layout: ZoneLayout): Poly | null {
  const w = layout.lanes[box.stage];
  let lo = box.lo;
  let hi = box.hi;
  // the lane's own platform (platform.ts) is part of what a scene holds, all of it, from end to end
  const style = PLATFORM_STYLE[box.stage];
  const deck = style ? zoneHalf(box.stage) : 0;
  const half = Math.max(w.width / 2, deck);
  if (half > 0) {
    lo = Math.min(lo, -half);
    hi = Math.max(hi, half);
  }
  const reach = style ? zoneReach(box.stage) : 0;
  const bottom = style ? Math.min(box.bottom, -0.05) : box.bottom;
  const top = style ? Math.max(box.top, style.roof) : box.top;
  // `lat` is "outer side positive" on a fitted lane; an unfitted one can mirror it either way
  let s0: number;
  let s1: number;
  if (w.latSign === undefined) {
    const m = Math.max(Math.abs(lo), Math.abs(hi));
    s0 = -m;
    s1 = m;
  } else if (w.latSign === 1) {
    s0 = lo;
    s1 = hi;
  } else {
    s0 = -hi;
    s1 = -lo;
  }
  const pts: Vec2[] = [];
  const along0 = Math.min(box.xLo * w.length - box.pad, -reach);
  const along1 = Math.max(box.xHi * w.length + box.pad, w.length + reach);
  for (const along of [along0, along1]) {
    const x = w.ax + w.dx * along;
    const z = w.az + w.dz * along;
    for (const side of [s0, s1]) {
      for (const y of [w.y + bottom, w.y + top]) {
        pts.push(layout.project(x - w.dz * side, y, z + w.dx * side));
      }
    }
  }
  const poly = clipToRect(hull(pts), layout.rect);
  return poly.length >= 3 ? poly : null;
}

// Clear air kept all round the room's drawn footprint, px: nothing that stands on a lane comes
// nearer than this
export const ROOM_MARGIN = 8;

export function roomZone(silhouette: readonly Vec2[], margin = ROOM_MARGIN): Poly {
  const pts: Vec2[] = [];
  for (const p of silhouette)
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      pts.push({ x: p.x + Math.cos(a) * margin, y: p.y + Math.sin(a) * margin });
    }
  return hull(pts);
}

export function zoneRectFor(width: number, height: number): Rect {
  return { x0: -3 * width, y0: -3 * height, x1: 4 * width, y1: 4 * height };
}

export function platformZone(stage: StageId, layout: ZoneLayout): Poly | null {
  if (!PLATFORM_STYLE[stage] || !layout.lanes[stage]) return null;
  return zonePoly({ stage, lo: 0, hi: 0, bottom: 0, top: 0, xLo: 0, xHi: 1, pad: 0 }, layout);
}

export function lanesOverIslet(
  platforms: readonly (readonly [StageId, Poly])[],
  islet: Poly,
  showing: ReadonlySet<StageId>,
): boolean {
  for (const [stage, zone] of platforms)
    if (showing.has(stage) && polysOverlap([zone], [islet])) return true;
  return false;
}

export const AIRBORNE_ABOVE = 1.5;

export function reachesAir(box: ZoneBox): boolean {
  return STAGE_SURFACE[box.stage] === 'air' || box.top >= AIRBORNE_ABOVE;
}

export function zonesOf(def: VignetteDef, layout: ZoneLayout): Zones {
  const ground: Poly[] = [];
  const air: Poly[] = [];
  const solid: Poly[] = [];
  for (const box of footprintOf(def)) {
    const p = zonePoly(box, layout);
    if (!p) continue;
    ground.push(p);
    if (reachesAir(box)) air.push(p);
    // (the sky is a far layer that passes behind the room: only what stands on a lane keeps off it)
    if (STAGE_SURFACE[box.stage] !== 'air') solid.push(p);
  }
  return solid.length > 0 ? { ground, air, solid } : { ground, air };
}

// What the scheduler asks: the zones a vignette would hold.
export interface ZoneGate {
  footprint(def: VignetteDef): Zones;
}

export class LayoutGate implements ZoneGate {
  private readonly cache = new Map<VignetteDef, Zones>();
  constructor(readonly layout: ZoneLayout) {}
  footprint(def: VignetteDef): Zones {
    let zones = this.cache.get(def);
    if (!zones) {
      zones = zonesOf(def, this.layout);
      this.cache.set(def, zones);
    }
    return zones;
  }
}

export function birdsZones(y: number, halfHeight: number, rect: Rect): Zones {
  const poly = clipToRect(
    [
      { x: rect.x0, y: y - halfHeight },
      { x: rect.x1, y: y - halfHeight },
      { x: rect.x1, y: y + halfHeight },
      { x: rect.x0, y: y + halfHeight },
    ],
    rect,
  );
  return poly.length >= 3 ? { ground: [], air: [poly] } : NO_ZONES;
}

export interface ZoneBook {
  holdZones(owner: string, zones: Zones, seconds: number): unknown;
}

export class FlockGate {
  private slot = -1;
  private ok = false;

  mayFly(
    f: Pick<Flock, 'slot' | 'y' | 'progress'>,
    cfg: { duration: number; size: number; spacing: number },
    height: number,
    k: number,
    rect: Rect,
    book: ZoneBook,
  ): boolean {
    if (f.slot === this.slot) return this.ok;
    this.slot = f.slot;
    // the V is a few spacings tall, and the crossing drifts up or down by a few percent of the
    // window
    const reach = 0.05 * height + (cfg.spacing * 1.4 + cfg.size) * k;
    const seconds = Math.max(1, (1 - f.progress) * cfg.duration);
    this.ok = book.holdZones('birds', birdsZones(f.y, reach, rect), seconds) !== null;
    return this.ok;
  }

  /** Forget the decision (the scheduler was cleared: its ledger no longer holds the strip) */
  reset(): void {
    this.slot = -1;
    this.ok = false;
  }
}

// the surface an actor stands on in this scene.
export function surfaceOf(def: VignetteDef, actor: ActorDef): Surface {
  return STAGE_SURFACE[actor.stage ?? def.stage];
}

export function validateSurfaces(
  def: VignetteDef,
  strip: Readonly<Record<StageId, number>>,
): string[] {
  const problems: string[] = [];
  const crossers = new Set(def.crossing?.actors ?? []);
  for (const actor of def.actors) {
    const e = actorExtent(actor);
    if (!e) {
      problems.push(`${def.id}/${actor.id}: no extent for model ${JSON.stringify(actor.model)}`);
      continue;
    }
    const ids = Array.isArray(actor.model) ? actor.model : [actor.model];
    for (const id of ids) {
      const kind = extentOf(id)?.kind;
      if (kind !== e.kind)
        problems.push(`${def.id}/${actor.id}: a pool of different kinds (${kind} and ${e.kind})`);
    }
    const stage = actor.stage ?? def.stage;
    const surface = STAGE_SURFACE[stage];
    const allowed = KIND_SURFACES[e.kind];
    const crossing = crossers.has(actor.id);
    if (!allowed.includes(surface) && !crossing) {
      problems.push(
        `${def.id}/${actor.id}: a ${e.kind} does not belong on the ${surface} (${stage})`,
      );
      continue;
    }
    if (FOOT_KINDS.includes(e.kind) && SHOULDER_ONLY.includes(surface) && !crossing) {
      // beside the pavement: its centre line (world units) is past the ribbon's edge, every moment
      // of the script
      const lat = propRange(def.beats, actor.id, 'lat');
      const nearest = Math.min(Math.abs(lat.min), Math.abs(lat.max));
      const crosses = lat.min < 0 && lat.max > 0;
      if (crosses || nearest * FITTED_LAT < strip[stage] + 0.05) {
        problems.push(
          `${def.id}/${actor.id}: stands on the ${surface} instead of beside it (lat ${lat.min}..${lat.max})`,
        );
      }
    }
  }
  return problems;
}
