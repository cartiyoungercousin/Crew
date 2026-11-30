// The dressing never gets in the way and never floats (Crew House interior pass)

import { describe, expect, it } from 'vitest';
import type { Rect } from '@shared/home/geometry';
import { dressInputs } from './dressInputs.testutil';
import {
  BED_SHAPES,
  SEAT_SHAPES,
  SINK_TAP,
  TOP_BOARD,
  doorClear,
  dressRooms,
  floorBox,
  itemBox,
  openClearance,
  overlaps,
  type DressItem,
  type DressPiece,
} from './dressPlan';
import { OPENABLES, openLabel } from './openables';
import { buildPiece } from './pieces';

const TIERS = [
  'cabin',
  'cottage',
  'house',
  'villa',
  'skyscraper',
  'tower',
  'estate',
  'castle',
] as const;

const grow = (r: Rect, pad: number): Rect => ({
  minX: r.minX - pad,
  maxX: r.maxX + pad,
  minZ: r.minZ - pad,
  maxZ: r.maxZ + pad,
});

// where on its host a piece is expected to stand (the top, or a seat's / bed's / tap's own height).
function hostHeight(p: DressPiece, host: DressItem): number[] {
  const seat = SEAT_SHAPES[host.itemId];
  const bed = BED_SHAPES[host.itemId];
  if (p.kind === 'cushion' && seat) return [seat.seat];
  if (p.kind === 'throw' && seat) return [seat.armTop];
  if (p.kind === 'blanket' && bed) return [bed.top];
  if (p.kind === 'tap') return [SINK_TAP.y];
  if (p.kind === 'magnets') return [1.05];
  if (p.mounted) return [p.y];
  if (p.kind === 'opening' || p.kind === 'shelfFill') return [0];
  return [TOP_BOARD[host.itemId] ?? host.height];
}

describe('the dressing keeps out of the way', () => {
  for (const tier of TIERS) {
    const { rooms, items, openings, blocks } = dressInputs(tier);
    const pieces = dressRooms(rooms, items, openings, blocks);

    it(`${tier}: floor pieces stand clear of doors, stairs, lifts, furniture and each other, inside their room`, () => {
      const floor = pieces.filter((p) => floorBox(p));
      for (const p of floor) {
        const box = grow(floorBox(p) as Rect, -0.01);
        const room = rooms.find((r) => r.id === p.roomId && r.level === p.level);
        expect(room, p.id).toBeTruthy();
        const r = (room as (typeof rooms)[number]).rect;
        expect(
          box.minX >= r.minX && box.maxX <= r.maxX && box.minZ >= r.minZ && box.maxZ <= r.maxZ,
          `${p.id} pokes out of its room`,
        ).toBe(true);
        for (const it of items.filter((i) => i.level === p.level && i.placeOn === 'floor')) {
          if (it.category === 'rug') continue;
          expect(overlaps(box, itemBox(it)), `${p.id} stands on ${it.itemId}`).toBe(false);
        }
        for (const d of doorClear(openings, p.level))
          expect(overlaps(box, d), `${p.id} stands in a doorway`).toBe(false);
        for (const b of blocks.filter((q) => q.level === p.level))
          expect(overlaps(box, b.rect), `${p.id} stands on a stair or a lift landing`).toBe(false);
        for (const q of floor) {
          if (q === p || q.level !== p.level) continue;
          expect(overlaps(box, floorBox(q) as Rect), `${p.id} overlaps ${q.id}`).toBe(false);
        }
      }
    });

    it(`${tier}: a hall's runner keeps off the stairs and the lift`, () => {
      for (const p of pieces.filter((q) => q.kind === 'runner')) {
        const w = p.width ?? 0.8;
        const l = p.length ?? 2;
        const along = Math.abs(Math.sin(p.yaw)) > 0.5;
        const box = along
          ? { minX: p.x - l / 2, maxX: p.x + l / 2, minZ: p.z - w / 2, maxZ: p.z + w / 2 }
          : { minX: p.x - w / 2, maxX: p.x + w / 2, minZ: p.z - l / 2, maxZ: p.z + l / 2 };
        for (const b of blocks.filter((q) => q.level === p.level))
          expect(overlaps(grow(box, -0.02), b.rect), `${p.id} runs under a stair`).toBe(false);
        expect(l).toBeGreaterThanOrEqual(2);
      }
    });

    it(`${tier}: nothing floats: what stands on furniture stands on it`, () => {
      for (const p of pieces.filter((q) => q.host)) {
        const host = items.find((i) => i.uid === p.host);
        expect(host, `${p.id} has a host`).toBeTruthy();
        const h = host as DressItem;
        expect(
          hostHeight(p, h).some((y) => Math.abs(y - p.y) < 1e-6),
          `${p.id} at ${p.y} on ${h.itemId}`,
        ).toBe(true);
        const pad = p.mounted ? 0.3 : p.kind === 'throw' || p.kind === 'magnets' ? 0.08 : 0.01;
        const b = itemBox(h, pad);
        expect(
          p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ,
          `${p.id} off ${h.itemId}`,
        ).toBe(true);
      }
    });

    it(`${tier}: every drawer and door that opens has room to open, and its prompt says what it does`, () => {
      for (const p of pieces.filter((q) => q.kind === 'opening')) {
        const host = items.find((i) => i.uid === p.host) as DressItem;
        const spec = OPENABLES[host.itemId]?.[p.width ?? 0];
        expect(spec, p.id).toBeTruthy();
        if (!spec) continue;
        const swing = grow(openClearance(host, spec), -0.01);
        for (const it of items.filter(
          (i) => i.level === p.level && i.placeOn === 'floor' && i.uid !== host.uid,
        )) {
          if (it.category === 'rug' || it.height <= spec.y0) continue;
          expect(overlaps(swing, itemBox(it)), `${p.id} opens into ${it.itemId}`).toBe(false);
        }
        for (const b of blocks.filter((q) => q.level === p.level))
          expect(overlaps(swing, b.rect), `${p.id} opens onto a stair`).toBe(false);
        expect(openLabel(spec, false)).toMatch(/^Open the /);
        expect(openLabel(spec, true)).toMatch(/^Close the /);
      }
    });

    it(`${tier}: every TV cabinet has a TV, a sofa has cushions, a bed its blanket`, () => {
      const outdoors = new Set(
        rooms
          .filter((r) => ['yard', 'pool', 'terrace'].includes(r.kind))
          .map((r) => `${r.level}:${r.id}`),
      );
      for (const it of items) {
        if (outdoors.has(`${it.level}:${it.roomId}`)) continue;
        const on = pieces.filter((p) => p.host === it.uid).map((p) => p.kind);
        if (it.itemId === 'cabinetTelevision') expect(on, it.uid).toContain('tv');
        if (SEAT_SHAPES[it.itemId]) expect(on, it.uid).toContain('cushion');
        if (BED_SHAPES[it.itemId]) expect(on, it.uid).toContain('blanket');
      }
      expect(pieces.filter((p) => p.kind === 'record').length).toBeLessThanOrEqual(1);
      expect(pieces.filter((p) => p.kind === 'album').length).toBeLessThanOrEqual(1);
      const ids = pieces.map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
  }

  it('every piece of every tier has a real colour on every part (a negative look index once drew baskets and pots white)', () => {
    for (const tier of TIERS) {
      const { rooms, items, openings, blocks } = dressInputs(tier);
      for (const p of dressRooms(rooms, items, openings, blocks)) {
        expect(p.variant, p.id).toBeGreaterThanOrEqual(0);
        for (const part of buildPiece(p))
          expect(part.color, `${tier} ${p.id} ${part.role}`).toMatch(/^#[0-9A-Fa-f]{3,6}$/);
      }
    }
  });

  it('a lived-in room without a rug of its own gets an area rug inside it, off the stairs and the lift landings', () => {
    let rugs = 0;
    for (const tier of TIERS) {
      const { rooms, items, openings, blocks } = dressInputs(tier);
      for (const p of dressRooms(rooms, items, openings, blocks).filter(
        (q) => q.kind === 'areaRug',
      )) {
        rugs++;
        const w = p.width ?? 0;
        const l = p.length ?? 0;
        const box = { minX: p.x - w / 2, maxX: p.x + w / 2, minZ: p.z - l / 2, maxZ: p.z + l / 2 };
        const room = rooms.find((r) => r.id === p.roomId && r.level === p.level)!;
        expect(box.minX >= room.rect.minX + 0.5 && box.maxX <= room.rect.maxX - 0.5, p.id).toBe(
          true,
        );
        expect(box.minZ >= room.rect.minZ + 0.5 && box.maxZ <= room.rect.maxZ - 0.5, p.id).toBe(
          true,
        );
        for (const b of blocks.filter((q) => q.level === p.level))
          expect(overlaps(box, b.rect), `${tier} ${p.id} under a stair`).toBe(false);
        expect(
          items.some(
            (it) =>
              it.roomId === p.roomId &&
              it.level === p.level &&
              it.category === 'rug' &&
              it.itemId !== 'rugDoormat',
          ),
          `${tier} ${p.id} on top of the owner's rug`,
        ).toBe(false);
      }
    }
    // (most rooms of the bigger houses have rugs of their own now)
    expect(rugs).toBeGreaterThan(0);
  });

  it('the openings sit on the front of their furniture, inside its footprint', () => {
    for (const [id, specs] of Object.entries(OPENABLES))
      for (const s of specs) {
        expect(s.x1, id).toBeGreaterThan(s.x0);
        expect(s.y1, id).toBeGreaterThan(s.y0);
        expect(s.face, id).toBeGreaterThan(0);
        expect(s.face, id).toBeLessThan(0.4);
        if (s.kind === 'door') expect(s.hinge, id).toBeTruthy();
      }
  });

  it('two tiers dress the same room differently (the look is seeded by the tier), but each the same every time', () => {
    const a = dressInputs('house');
    const b = dressInputs('villa');
    const pa = dressRooms(a.rooms, a.items, a.openings, a.blocks);
    const pb = dressRooms(b.rooms, b.items, b.openings, b.blocks);
    expect(dressRooms(a.rooms, a.items, a.openings, a.blocks)).toEqual(pa);
    const look = (ps: DressPiece[]) =>
      ps
        .filter((p) => p.roomId === 'living')
        .map((p) => `${p.kind}:${p.variant}`)
        .sort()
        .join(',');
    expect(look(pa)).not.toEqual(look(pb));
  });
});
