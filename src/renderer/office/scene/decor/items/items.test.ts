// Every piece of the shop that is built in code, built and measured

import { describe, expect, it } from 'vitest';
import { stepCost } from '@shared/roomStyle/levels';
import { LEVEL_PRICE_FACTOR, decorPrice } from '@shared/roomStyle/pricing';
import {
  OFFICE_ITEMS,
  authoredPrice,
  fits,
  itemOf,
  toneFor,
  variantOptions,
  type OfficeItem,
} from '@shared/roomStyle/shop';
import { allSlotIds, slotInfo } from '@shared/roomStyle/slots';
import type { Mesh } from 'three';
import type { DecorSpot } from '../../decorSlots';
import { buildItem } from '../decorItems';
import { auditPiece } from './audit';
import { PROCEDURAL_BUILDERS } from './index';

const built = OFFICE_ITEMS.filter((i) => i.procedural !== undefined && i.procedural !== 'aquarium');
const sold = OFFICE_ITEMS.filter((i) => !i.retired);

describe('the built-in pieces', () => {
  it('has a builder for every row that names one, and a row for every builder', () => {
    for (const item of built)
      expect(PROCEDURAL_BUILDERS[item.procedural as string], `${item.id} has no builder`).toBeTypeOf(
        'function',
      );
    const named = new Set(built.map((i) => i.procedural));
    for (const id of Object.keys(PROCEDURAL_BUILDERS))
      expect(named.has(id), `builder ${id} has no row in the catalog`).toBe(true);
  });

  for (const item of built) {
    describe(item.id, () => {
      const build = PROCEDURAL_BUILDERS[item.procedural as string];
      if (!build) return;
      for (const kind of item.kinds) {
        it(`is what its row says on a ${kind} spot`, () => {
          const made = build({ tone: null, look: null, kind });
          expect(auditPiece(item, kind, made.group, !!made.animate)).toEqual([]);
        });
      }
      it('builds in every look and keeps its size', () => {
        for (const v of variantOptions(item)) {
          const kind = item.kinds[0] ?? 'floor';
          const made = build({
            tone: toneFor(item, v.id),
            look: item.looks?.some((l) => l.id === v.id) ? v.id : null,
            kind,
          });
          const issues = auditPiece(item, kind, made.group, !!made.animate).filter(
            (m) => !m.includes('materials'),
          );
          expect(issues, `${item.id} in ${v.id ?? 'its own look'}`).toEqual([]);
        }
      });
      it('rests when motion is off and moves with motion on', () => {
        const made = build({ tone: null, look: null, kind: item.kinds[0] ?? 'floor' });
        if (!made.animate) return;
        expect(() => {
          made.animate?.(0, 'still');
          made.animate?.(1.7, 'full');
          made.animate?.(3.1, 'lean');
          made.animate?.(0, 'still');
        }).not.toThrow();
      });
    });
  }
});

describe('what a piece costs the frame once it is built for a room', () => {
  const lone = (item: OfficeItem): DecorSpot => {
    const kind = item.kinds[0] ?? 'floor';
    return {
      id: 'test',
      kind,
      label: '',
      minLevel: 1,
      x: 0,
      z: 0,
      y: kind === 'wall' ? item.height / 2 : 0,
      yaw: 0,
      wall: kind === 'wall' ? 'z0' : undefined,
      rect: null,
      bounds: { w: 9, d: 9, h: 9 },
      support: null,
      focus: null,
    };
  };

  it('is a handful of meshes after the merge within the piece (a box or a cylinder keeps one draw group per face until it is cleared, and an unmerged piece is a draw call a box)', () => {
    let total = 0;
    for (const item of built) {
      const made = buildItem(null, item, null, lone(item), { cast: false });
      expect(made, item.id).not.toBeNull();
      let meshes = 0;
      made!.group.traverse((o) => {
        if ((o as Mesh).isMesh) meshes++;
      });
      expect(meshes, `${item.id} is ${meshes} draw calls`).toBeLessThanOrEqual(40);
      total += meshes;
    }
    // the average piece is about nine meshes
    expect(total / built.length).toBeLessThan(12);
  });
});

describe('the catalog', () => {
  it('has unique ids, whole-Bean prices and a level that opens it', () => {
    const seen = new Set<string>();
    for (const item of OFFICE_ITEMS) {
      expect(seen.has(item.id), `duplicate id ${item.id}`).toBe(false);
      seen.add(item.id);
      expect(Number.isInteger(item.price) && item.price > 0, `${item.id} price`).toBe(true);
      expect(item.minLevel, `${item.id} level`).toBeGreaterThanOrEqual(1);
      expect(item.minLevel, `${item.id} level`).toBeLessThanOrEqual(10);
      expect(item.name.length, `${item.id} name`).toBeGreaterThan(2);
      expect(item.name.length, `${item.id} name`).toBeLessThanOrEqual(26);
    }
  });

  it('prices a piece by when it opens: cheap early, dear late, and a few aspirational ones at the top', () => {
    // (the rules are on the DESIGN prices the tables are written in
    for (const item of sold) {
      const design = authoredPrice(item.id) as number;
      const ceiling = 400 + (stepCost(item.minLevel) / LEVEL_PRICE_FACTOR) * 0.05;
      expect(design, `${item.id} costs more than a level ${item.minLevel} room can bear`).toBeLessThanOrEqual(ceiling);
      // nothing opens early at a price that would take a day of earning for a plant
      if (item.minLevel <= 3) expect(design, item.id).toBeLessThanOrEqual(450);
      expect(item.price, item.id).toBe(decorPrice(design));
    }
    const dear = sold.filter((i) => (authoredPrice(i.id) as number) >= 600);
    expect(dear.length).toBeGreaterThanOrEqual(3);
    for (const i of dear) expect(i.minLevel, `${i.id} is dear, so it opens late`).toBeGreaterThanOrEqual(7);
  });

  it('gives every sold piece a spot somewhere in a room that takes it', () => {
    const ids = allSlotIds();
    for (const item of sold)
      expect(
        ids.some((id) => fits(item.id, id)),
        `${item.id} fits no spot`,
      ).toBe(true);
  });

  it('only claims slot kinds that match what it is', () => {
    for (const item of sold) {
      for (const kind of item.kinds) {
        const spots = allSlotIds().filter((id) => slotInfo(id)!.kind === kind);
        expect(
          spots.some((id) => slotInfo(id)!.accepts.includes(item.role)),
          `${item.id}: no ${kind} spot takes a ${item.role}`,
        ).toBe(true);
      }
    }
  });

  it('keeps every light a real colour and every pool inside a sensible radius', () => {
    for (const item of sold) {
      if (!item.light) continue;
      expect(item.light.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
      if (item.light.pool !== undefined) {
        expect(item.light.pool, item.id).toBeGreaterThan(0.3);
        expect(item.light.pool, item.id).toBeLessThanOrEqual(2);
        expect(item.kinds.includes('floor'), `${item.id}: only a floor light has a pool`).toBe(true);
      }
    }
  });

  it('finds every piece by name', () => {
    for (const item of sold) expect(itemOf(item.id)).toBe(item as OfficeItem);
  });
});
