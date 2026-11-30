// The neighborhood (Crew House A6)

import { LOT, type TierId } from '../home/blueprint';
import { isRecord, rotateY, type Vec2 } from '../home/geometry';
import type { HouseSnapshotV2 } from '../home/snapshot';

export const NEIGHBORHOOD_SCHEMA = 1;

export interface Street {
  kind: 'culdesac';
  width: number;
  length: number;
  sidewalk: number;
}

export type LotId = 'lot-0' | 'lot-1' | 'lot-2' | 'lot-3' | 'lot-4' | 'lot-5';
export const LOT_IDS: readonly LotId[] = ['lot-0', 'lot-1', 'lot-2', 'lot-3', 'lot-4', 'lot-5'];

export interface BotOccupant {
  kind: 'bot';
  botId: string;
  tier: TierId;
  gateX: number;
  driveway?: { x0: number; x1: number };
}

export interface FriendOccupant {
  kind: 'friend';
  userId: string;
  login: string;
  tier: TierId;
  gateX: number;
}

export type LotOccupant =
  | { kind: 'owner' }
  | { kind: 'empty' }
  | BotOccupant
  | FriendOccupant
  | { kind: 'snapshot'; source: 'file'; snapshot: HouseSnapshotV2 };

export interface Lot {
  id: LotId;
  origin: Vec2;
  yaw: 0 | 180;
  size: { w: number; d: number };
  side: 'right' | 'left';
  occupant: LotOccupant;
  // small deterministic variation for the renderer (tree, flowers, sign), from the seed.
  decor: { seed: number };
}

export interface StreetLamp {
  at: Vec2;
}

export interface Neighborhood {
  schema: typeof NEIGHBORHOOD_SCHEMA;
  seed: string;
  street: Street;
  lots: Lot[];
  turnaround: { center: Vec2; islandRadius: number; roadRadius: number };
  lamps: StreetLamp[];
}

export const STREET: Street = { kind: 'culdesac', width: 8, length: LOT.w * 3, sidewalk: 2 };
export const ISLAND_RADIUS = 14;

export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function lotSetback(street: Street = STREET): number {
  return street.width / 2 + street.sidewalk;
}

export function generateCulDeSac(seed: string): Neighborhood {
  const rand = seeded(seed);
  const street = STREET;
  const setback = lotSetback(street);
  const lots: Lot[] = [];
  for (let i = 0; i < 6; i++) {
    const right = i < 3;
    const slot = i % 3;
    const x0 = slot * LOT.w;
    lots.push({
      id: LOT_IDS[i] as LotId,
      // Right side: origin at the lot's near-street corner with the smaller x
      origin: right ? { x: x0, z: setback } : { x: x0 + LOT.w, z: -setback },
      yaw: right ? 0 : 180,
      size: { w: LOT.w, d: LOT.d },
      side: right ? 'right' : 'left',
      occupant: i === 0 ? { kind: 'owner' } : { kind: 'empty' },
      decor: { seed: Math.floor(rand() * 1_000_000) },
    });
  }
  const lamps: StreetLamp[] = [];
  for (let k = 0; k < 6; k++) {
    const x = 10 + k * 20 + Math.round(rand() * 2) * 0.25;
    lamps.push({ at: { x, z: street.width / 2 + 0.5 } });
    lamps.push({ at: { x, z: -(street.width / 2 + 0.5) } });
  }
  return {
    schema: NEIGHBORHOOD_SCHEMA,
    seed,
    street,
    lots,
    turnaround: {
      center: { x: street.length + street.width / 2 + ISLAND_RADIUS, z: 0 },
      islandRadius: ISLAND_RADIUS,
      roadRadius: ISLAND_RADIUS + street.width,
    },
    lamps,
  };
}

// Lot-local point to world.
export function lotToWorld(lot: Pick<Lot, 'origin' | 'yaw'>, p: Vec2): Vec2 {
  const r = rotateY(p.x, p.z, (lot.yaw * Math.PI) / 180);
  return { x: lot.origin.x + r.x, z: lot.origin.z + r.z };
}

export function worldToLot(lot: Pick<Lot, 'origin' | 'yaw'>, p: Vec2): Vec2 {
  const r = rotateY(p.x - lot.origin.x, p.z - lot.origin.z, (-lot.yaw * Math.PI) / 180);
  return { x: r.x, z: r.z };
}

export function lotWorldRect(lot: Lot): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const a = lotToWorld(lot, { x: 0, z: 0 });
  const b = lotToWorld(lot, { x: lot.size.w, z: lot.size.d });
  return {
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minZ: Math.min(a.z, b.z),
    maxZ: Math.max(a.z, b.z),
  };
}

export function gateWorld(lot: Lot, gate: Vec2): Vec2 {
  return lotToWorld(lot, gate);
}

export function lotById(n: Neighborhood, id: string): Lot | undefined {
  return n.lots.find((l) => l.id === id);
}

export function withOccupant(n: Neighborhood, id: LotId, occupant: LotOccupant): Neighborhood {
  const lot = lotById(n, id);
  if (!lot || lot.occupant.kind === 'owner' || occupant.kind === 'owner') return n;
  return { ...n, lots: n.lots.map((l) => (l.id === id ? { ...l, occupant } : l)) };
}

export function validateNeighborhood(n: unknown): string[] {
  const out: string[] = [];
  if (!isRecord(n) || n.schema !== NEIGHBORHOOD_SCHEMA) return ['schema'];
  const nh = n as unknown as Neighborhood;
  if (!Array.isArray(nh.lots) || nh.lots.length !== 6) return ['needs 6 lots'];
  if (nh.lots.filter((l) => l.occupant.kind === 'owner').length !== 1)
    out.push('needs one owner lot');
  if (nh.lots[0]?.occupant.kind !== 'owner') out.push('lot-0 is the owner');
  const setback = lotSetback(nh.street);
  const rects = nh.lots.map(lotWorldRect);
  nh.lots.forEach((lot, i) => {
    const r = rects[i];
    if (!r) return;
    if (Math.abs(lot.size.w - LOT.w) > 1e-9 || Math.abs(lot.size.d - LOT.d) > 1e-9)
      out.push(`${lot.id} size`);
    const nearest = Math.min(Math.abs(r.minZ), Math.abs(r.maxZ));
    if (Math.abs(nearest - setback) > 1e-9) out.push(`${lot.id} is not on the street`);
    rects.forEach((o, j) => {
      if (
        j > i &&
        r.minX < o.maxX - 1e-9 &&
        r.maxX > o.minX + 1e-9 &&
        r.minZ < o.maxZ - 1e-9 &&
        r.maxZ > o.minZ + 1e-9
      )
        out.push(`${lot.id} overlaps ${nh.lots[j]?.id ?? '?'}`);
    });
  });
  return out;
}
