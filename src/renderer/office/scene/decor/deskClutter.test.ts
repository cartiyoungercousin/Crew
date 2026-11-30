import { Box3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DESK_TOP_RECT } from '../deskDressing';
import { SPOT } from '../furniture';
import {
  DESK_TAKEN,
  FAN_HUB,
  KIT_COUNT,
  POWER_CABLE,
  ZONES,
  buildClutterGeometry,
  clutterFor,
  deskTones,
  fanBladesGeometry,
  hasFan,
  mergeParts,
  pieceOnDesk,
} from './deskClutter';

const boundsOf = (parts: Parameters<typeof mergeParts>[0]): Box3 => {
  const g = mergeParts(parts, false);
  g.computeBoundingBox();
  const b = g.boundingBox!.clone();
  g.dispose();
  return b;
};

const overlaps = (b: Box3, r: { x0: number; x1: number; z0: number; z1: number }): boolean =>
  b.min.x < r.x1 && b.max.x > r.x0 && b.min.z < r.z1 && b.max.z > r.z0;

describe('desk clutter', () => {
  const slots = Array.from({ length: 24 }, (_, i) => i);

  it('keeps every piece on the desk top inside its zone, under its height, and clear of what the desk already holds', () => {
    const bad: string[] = [];
    const f = (n: number): string => n.toFixed(3);
    for (const slot of slots) {
      for (const piece of clutterFor(slot)) {
        if (piece.zone === 'edge' || piece.zone === 'floor') continue;
        const { rect, maxHeight } = ZONES[piece.zone];
        const b = boundsOf(piece.parts);
        const where = `slot ${slot}: ${piece.name} in ${piece.zone}:`;
        const e = 1e-6;
        if (b.min.x < rect.x0 - e) bad.push(`${where} x ${f(b.min.x)} < ${rect.x0}`);
        if (b.max.x > rect.x1 + e) bad.push(`${where} x ${f(b.max.x)} > ${rect.x1}`);
        if (b.min.z < rect.z0 - e) bad.push(`${where} z ${f(b.min.z)} < ${rect.z0}`);
        if (b.max.z > rect.z1 + e) bad.push(`${where} z ${f(b.max.z)} > ${rect.z1}`);
        if (b.max.y > maxHeight + e) bad.push(`${where} height ${f(b.max.y)} > ${maxHeight}`);
        // it stands on the desk (nothing sinks into it, nothing floats)
        if (b.min.y < -0.0025 || b.min.y > 0.003) bad.push(`${where} foot at ${f(b.min.y)}`);
        for (const taken of DESK_TAKEN)
          if (overlaps(b, taken)) bad.push(`${where} on the ${taken.name}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('keeps the zones themselves on the desk and off what it holds', () => {
    for (const [id, zone] of Object.entries(ZONES)) {
      expect(zone.rect.x0, id).toBeGreaterThanOrEqual(DESK_TOP_RECT.x0);
      expect(zone.rect.x1, id).toBeLessThanOrEqual(DESK_TOP_RECT.x1);
      expect(zone.rect.z0, id).toBeGreaterThanOrEqual(DESK_TOP_RECT.z0);
      expect(zone.rect.z1, id).toBeLessThanOrEqual(DESK_TOP_RECT.z1);
      for (const t of DESK_TAKEN) {
        const b = new Box3().set(
          { x: zone.rect.x0, y: 0, z: zone.rect.z0 } as never,
          { x: zone.rect.x1, y: 0, z: zone.rect.z1 } as never,
        );
        expect(overlaps(b, t), `${id} vs ${t.name}`).toBe(false);
      }
    }
  });

  it('lists everything furniture.ts puts on the desk top as taken', () => {
    const inside = (p: { x: number; z: number }): boolean =>
      DESK_TAKEN.some((r) => p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1);
    for (const [name, p] of Object.entries(SPOT)) expect(inside(p), name).toBe(true);
  });

  it('keeps the low strip behind the monitor low, so the card on its back stays readable', () => {
    expect(ZONES.behind.maxHeight).toBeLessThanOrEqual(0.06);
  });

  it('sticks the edge notes to the back face of the desk and runs the power cable down it to the floor', () => {
    for (const slot of slots) {
      for (const piece of clutterFor(slot)) {
        const b = boundsOf(piece.parts);
        if (piece.zone === 'edge') {
          expect(b.max.x).toBeLessThanOrEqual(DESK_TOP_RECT.x0);
          expect(b.min.x).toBeGreaterThan(DESK_TOP_RECT.x0 - 0.01);
          expect(b.max.y).toBeLessThan(0.005);
          expect(b.min.z).toBeGreaterThan(DESK_TOP_RECT.z0);
          expect(b.max.z).toBeLessThan(DESK_TOP_RECT.z1);
        }
        if (piece.zone === 'floor') {
          // under the desk, inside its footprint (nobody trips on it): the floor is 0.6 below the
          // top
          expect(b.min.y).toBeGreaterThanOrEqual(-0.6 - 1e-6);
          expect(b.max.y).toBeLessThan(-0.5);
          expect(b.min.x).toBeGreaterThanOrEqual(DESK_TOP_RECT.x0);
          expect(b.max.z).toBeLessThanOrEqual(DESK_TOP_RECT.z1);
        }
      }
    }
    for (const [x, y, z] of POWER_CABLE) {
      expect(x).toBeGreaterThan(DESK_TOP_RECT.x0 - 0.01);
      expect(y).toBeGreaterThanOrEqual(-0.6);
      expect(z).toBeGreaterThan(DESK_TOP_RECT.z0);
      expect(z).toBeLessThan(DESK_TOP_RECT.z1);
    }
  });

  it('gives every one of the kits its own set of things, and the same slot the same desk', () => {
    const signature = (slot: number): string =>
      clutterFor(slot)
        .map((p) => `${p.name}@${p.zone}`)
        .sort()
        .join(',');
    const kits = new Set(Array.from({ length: KIT_COUNT }, (_, i) => signature(i)));
    expect(kits.size).toBe(KIT_COUNT);
    expect(JSON.stringify(clutterFor(5))).toBe(JSON.stringify(clutterFor(5)));
    // past the eighth desk the kit repeats but its colours and turns do not
    expect(JSON.stringify(clutterFor(9))).not.toBe(JSON.stringify(clutterFor(1)));
    // and neighbouring desks never share a pen cup colour
    for (let s = 0; s < 12; s++) expect(deskTones(s).penCup).not.toBe(deskTones(s + 1).penCup);
  });

  it('builds one small geometry per desk with vertex colours, darker at the foot of each piece', () => {
    for (const slot of [0, 3, 4, 7]) {
      const g = buildClutterGeometry(slot, 0.6);
      const pos = g.getAttribute('position');
      const col = g.getAttribute('color');
      expect(col.count).toBe(pos.count);
      expect(g.index).toBeNull();
      // a budget: a desk's clutter is a few thousand triangles at most
      expect(pos.count / 3).toBeLessThan(5000);
      g.dispose();
    }
    const g = mergeParts([
      { shape: 'box', dims: [0.1, 0.1, 0.1], at: [0, 0.05, 0], colour: '#FFFFFF' },
    ]);
    const pos = g.getAttribute('position');
    const col = g.getAttribute('color');
    let low = 1;
    let high = 0;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < 0.001) low = Math.min(low, col.getX(i));
      else high = Math.max(high, col.getX(i));
    }
    expect(low).toBeLessThan(high);
    g.dispose();
  });

  it("puts a desk's own things away when one of the owner's pieces stands on it, whatever way the desk is turned", () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.3]) {
      const desk = { x: 4, z: 2, yaw };
      // a point on this desk top (desk frame 0.2, 3.0: the far corner) in world space
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const on = { x: desk.x + c * 0.2 + s * 3.0, y: 0.6, z: desk.z - s * 0.2 + c * 3.0 };
      expect(pieceOnDesk(desk, [on], 0.6)).toBe(true);
      // the same spot on a shelf (another height), or a metre off the desk, is not on it
      expect(pieceOnDesk(desk, [{ ...on, y: 0.8 }], 0.6)).toBe(false);
      const off = { x: desk.x + c * 0.2 + s * 4.2, y: 0.6, z: desk.z - s * 0.2 + c * 4.2 };
      expect(pieceOnDesk(desk, [off], 0.6)).toBe(false);
    }
    expect(pieceOnDesk({ x: 0, z: 0, yaw: 0 }, [], 0.6)).toBe(false);
  });

  it('puts the fan only where its kit has one, its blades inside the near corner', () => {
    expect(Array.from({ length: KIT_COUNT }, (_, i) => hasFan(i)).filter(Boolean).length).toBe(1);
    const g = fanBladesGeometry();
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(FAN_HUB.z + b.min.z).toBeGreaterThanOrEqual(ZONES.near.rect.z0);
    expect(FAN_HUB.z + b.max.z).toBeLessThanOrEqual(ZONES.near.rect.z1);
    expect(FAN_HUB.y + b.max.y).toBeLessThanOrEqual(ZONES.near.maxHeight);
    g.dispose();
  });
});
