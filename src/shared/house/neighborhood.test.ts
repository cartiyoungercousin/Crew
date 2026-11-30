import { describe, expect, it } from 'vitest';
import { LOT } from '../home/blueprint';
import { buildHouseSnapshot } from '../home/snapshot';
import { starterLayout } from '../home/fixtures';
import {
  LOT_IDS,
  STREET,
  generateCulDeSac,
  gateWorld,
  lotById,
  lotSetback,
  lotToWorld,
  lotWorldRect,
  validateNeighborhood,
  withOccupant,
  worldToLot,
} from './neighborhood';

describe('cul-de-sac generator', () => {
  const n = generateCulDeSac('crew');

  it('is deterministic for a seed and differs between seeds', () => {
    expect(generateCulDeSac('crew')).toEqual(n);
    expect(generateCulDeSac('other').lots.map((l) => l.decor.seed)).not.toEqual(
      n.lots.map((l) => l.decor.seed),
    );
    // the layout itself never depends on the seed
    expect(generateCulDeSac('other').lots.map((l) => [l.origin, l.yaw])).toEqual(
      n.lots.map((l) => [l.origin, l.yaw]),
    );
  });

  it('has the owner lot and five empty neighbour lots, three per side', () => {
    expect(n.lots.map((l) => l.id)).toEqual([...LOT_IDS]);
    expect(n.lots[0]!.occupant).toEqual({ kind: 'owner' });
    expect(n.lots.slice(1).every((l) => l.occupant.kind === 'empty')).toBe(true);
    expect(n.lots.filter((l) => l.side === 'right')).toHaveLength(3);
    expect(n.lots.filter((l) => l.side === 'left')).toHaveLength(3);
    expect(n.lots[0]!.side).toBe('right'); // the first lot on the right
    expect(n.lots.every((l) => l.size.w === LOT.w && l.size.d === LOT.d)).toBe(true);
    expect(validateNeighborhood(n)).toEqual([]);
  });

  it('is an 8 m street with 2 m sidewalks and a 14 m turnaround island', () => {
    expect(n.street).toEqual(STREET);
    expect(STREET.width).toBe(8);
    expect(STREET.sidewalk).toBe(2);
    expect(STREET.length).toBe(120);
    expect(n.turnaround.islandRadius).toBe(14);
    expect(n.turnaround.center.x).toBeGreaterThan(STREET.length);
  });

  it('every lot front faces the street, 6 m from its centreline, and lots never overlap', () => {
    const setback = lotSetback();
    expect(setback).toBe(6);
    for (const lot of n.lots) {
      const r = lotWorldRect(lot);
      expect(Math.min(Math.abs(r.minZ), Math.abs(r.maxZ))).toBeCloseTo(setback, 9);
      // lot-local z = 0 is the front edge: it lands on the street side
      const front = lotToWorld(lot, { x: LOT.w / 2, z: 0 });
      expect(Math.abs(front.z)).toBeCloseTo(setback, 9);
      const back = lotToWorld(lot, { x: LOT.w / 2, z: LOT.d });
      expect(Math.abs(back.z)).toBeCloseTo(setback + LOT.d, 9);
      // ...and the street is on the +z side of a left lot's front, the -z side of a right lot's
      expect(Math.sign(front.z)).toBe(lot.side === 'right' ? 1 : -1);
    }
    expect(validateNeighborhood(n)).toEqual([]);
  });

  it('converts between lot-local and world coordinates both ways', () => {
    for (const lot of n.lots) {
      for (const p of [
        { x: 0, z: 0 },
        { x: 12.5, z: 7.25 },
        { x: 40, z: 48 },
      ]) {
        const back = worldToLot(lot, lotToWorld(lot, p));
        expect(back.x).toBeCloseTo(p.x, 9);
        expect(back.z).toBeCloseTo(p.z, 9);
      }
    }
    // the same lot-local gate lands on the lot's own frontage in the world
    const lot = lotById(n, 'lot-3')!;
    const gate = gateWorld(lot, { x: 14, z: 0 });
    expect(Math.abs(gate.z)).toBeCloseTo(6, 9);
  });

  it('street lamps stand on the sidewalks on both sides', () => {
    expect(n.lamps.length).toBe(12);
    expect(n.lamps.some((l) => l.at.z > 0)).toBe(true);
    expect(n.lamps.some((l) => l.at.z < 0)).toBe(true);
  });

  it('a snapshot can be placed on a neighbour lot but never on the owner lot', () => {
    const snap = buildHouseSnapshot(
      {
        day: '2026-11-18',
        revision: 1,
        layout: starterLayout(),
        avatarCharacterId: null,
        agents: [],
        tasksDoneToday: 0,
        comfort: 0,
      },
      { includeNames: false, rosterIds: new Set() },
    );
    const placed = withOccupant(n, 'lot-3', { kind: 'snapshot', source: 'file', snapshot: snap });
    expect(lotById(placed, 'lot-3')!.occupant.kind).toBe('snapshot');
    expect(lotById(n, 'lot-3')!.occupant.kind).toBe('empty'); // the original is untouched
    expect(withOccupant(n, 'lot-0', { kind: 'empty' })).toBe(n);
    expect(withOccupant(placed, 'lot-1', { kind: 'owner' })).toBe(placed);
    expect(validateNeighborhood(placed)).toEqual([]);
  });

  it('the validator names broken neighborhoods', () => {
    expect(validateNeighborhood(null)).toEqual(['schema']);
    expect(validateNeighborhood({ ...n, lots: n.lots.slice(1) })).toEqual(['needs 6 lots']);
    const overlap = {
      ...n,
      lots: n.lots.map((l) =>
        l.id === 'lot-1' ? { ...l, origin: l.origin ? { ...l.origin, x: 10 } : l.origin } : l,
      ),
    };
    expect(validateNeighborhood(overlap).some((m) => m.includes('overlaps'))).toBe(true);
    const twoOwners = {
      ...n,
      lots: n.lots.map((l) => ({ ...l, occupant: { kind: 'owner' as const } })),
    };
    expect(validateNeighborhood(twoOwners)).toContain('needs one owner lot');
  });
});
