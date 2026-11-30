import type { LaneWorld, StageId } from './theme';

export const FITTED_LAT = 0.6;

export interface PlatformStyle {
  /** Half width of the deck, world units: the ribbon plus its verge */
  half: number;
  depth: number;
  /** How tall the portal is above the deck: the tallest thing that goes in is below it */
  roof: number;
  disc: number;
}

export const PLATFORM_STYLE: Readonly<Record<StageId, PlatformStyle | null>> = {
  road: { half: 0.8, depth: 1.4, roof: 0.85, disc: 0 },
  // a train 1.17 long and 0.27 tall; kids wave from the gravel
  rail: { half: 0.45, depth: 1.3, roof: 0.7, disc: 0 },
  // a dog-walker 1.17 (with the dog), a zebra 1.01, a horse 1.0; the tallest, a giraffe, 1.01; a
  // tent is 0.9 wide
  path: { half: 0.52, depth: 1.3, roof: 1.3, disc: 0 },
  // a toy plane 1.01 long, 1.0 across the wings, 0.47 tall
  runway: { half: 0.9, depth: 1.2, roof: 0.8, disc: 0 },
  // a whale 1.1 long, a sailboat 0.80 tall; the channel is as wide as the boats' lanes
  pond: { half: 0.5, depth: 1.2, roof: 0.95, disc: 0.8 },
  sky: null,
};

export const DRAWN: Readonly<Record<StageId, { half: number; reach: number } | null>> = {
  road: { half: 1.0, reach: 1.46 },
  rail: { half: 0.63, reach: 1.34 },
  path: { half: 0.67, reach: 1.37 },
  runway: { half: 1.01, reach: 1.24 },
  pond: { half: 0.66, reach: 1.42 },
  sky: null,
};

/** A portal's block is a little wider than the deck it stands at the end of */
const PORTAL_MARGIN = 0.15;

export const LANE_AIR = 0.1;

/** How far sideways of its centre line a lane's reservation reaches (world units) */
export function zoneHalf(stage: StageId): number {
  const style = PLATFORM_STYLE[stage];
  if (!style) return 0;
  return Math.max(style.half + PORTAL_MARGIN, DRAWN[stage]?.half ?? 0) + LANE_AIR;
}

export function zoneReach(stage: StageId): number {
  const style = PLATFORM_STYLE[stage];
  if (!style) return 0;
  return Math.max(style.depth, DRAWN[stage]?.reach ?? 0) + LANE_AIR;
}

export const PLATFORM_STAGES: readonly StageId[] = ['road', 'rail', 'path', 'runway', 'pond'];

export function styleOf(stage: StageId): PlatformStyle | null {
  return PLATFORM_STYLE[stage];
}

export interface Platform extends PlatformStyle {
  stage: StageId;
  length: number;
}

export function platformOf(stage: StageId, lane: Pick<LaneWorld, 'length'>): Platform | null {
  const s = PLATFORM_STYLE[stage];
  return s ? { ...s, stage, length: lane.length } : null;
}

/** A footprint in the lane's frame */
export interface Footprint {
  u: number;
  v: number;
  a: number;
  b: number;
}

export function overhang(p: Platform, f: Footprint): number {
  const along = Math.max(-p.depth - (f.u - f.a), f.u + f.a - (p.length + p.depth), 0);
  const strip = Math.max(Math.abs(f.v) + f.b - p.half, 0);
  const stripReach = Math.max(along, strip);
  if (p.disc <= 0) return stripReach;
  // the pond: on the disc (its farthest corner within the radius) or in the channel
  const du = f.u - p.length / 2;
  const far = Math.hypot(Math.abs(du) + f.a, Math.abs(f.v) + f.b);
  return Math.min(stripReach, Math.max(far - p.disc, 0));
}

// Is the footprint on the OPEN deck: between the portals' mouths (not inside one) and within the
// deck's width?
export function onOpenDeck(p: Platform, f: Footprint): boolean {
  if (f.u - f.a < 0 || f.u + f.a > p.length) return false;
  return overhang(p, f) <= 1e-6;
}

export function insidePortal(p: Platform, f: Footprint): boolean {
  return f.u + f.a <= 0 || f.u - f.a >= p.length;
}

export function hiddenIn(p: Platform, f: Footprint): boolean {
  return f.u - f.a < -p.depth || f.u + f.a > p.length + p.depth;
}

// The largest sideways offset (centre line) that keeps a footprint half `b` wide on the deck.
export function sideLimit(p: Platform, b: number): number {
  return Math.max(0, p.half - b);
}

export function turned(
  hl: number,
  hw: number,
  yawDeg: number,
  out: { a: number; b: number },
): void {
  const r = (yawDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  out.a = hl * c + hw * s;
  out.b = hw * c + hl * s;
}
