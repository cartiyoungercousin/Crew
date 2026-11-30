// No bookcase in any house stands empty

import { describe, expect, it } from 'vitest';
import type { RoomKind } from '@shared/home/blueprint';
import { dressInputs } from './dressInputs.testutil';
import { dressRooms } from './dressPlan';
import { Parts } from './pieces';
import { SHELF_THEMES, SHELVES, fillShelf, planShelf, shelfTheme } from './shelfFill';

const TIERS = [
  'cabin',
  'cottage',
  'house',
  'villa',
  'tower',
  'skyscraper',
  'estate',
  'castle',
] as const;

describe('what stands on the shelves', () => {
  for (const theme of SHELF_THEMES)
    it(`${theme}: every board of every case holds something, inside its bay`, () => {
      for (const [id, boards] of Object.entries(SHELVES)) {
        // (the boards of a TV cabinet are too low for anything but its own things)
        if ((id === 'cabinetTelevision') !== (theme === 'media')) continue;
        for (let seed = 0; seed < 40; seed++) {
          const plan = planShelf(id, theme, seed);
          const what = `${id} ${theme} ${seed}`;
          for (const b of boards) {
            const on = plan.filter((q) => q.board === b).sort((p, q) => p.x - q.x);
            if (!b.top) expect(on.length, `${what} at ${b.y}`).toBeGreaterThan(0);
            on.forEach((q, i) => {
              expect(q.x, what).toBeGreaterThanOrEqual(b.x0 - 1e-9);
              expect(q.x + q.w, what).toBeLessThanOrEqual(b.x1 + 1e-9);
              const next = on[i + 1];
              if (next) expect(q.x + q.w, what).toBeLessThanOrEqual(next.x + 1e-9);
            });
          }
          // what is drawn: nothing through the back, past the sides, into the board above or out
          // over the front
          const p = new Parts();
          fillShelf(p, id, theme, seed);
          for (const part of p.list) {
            part.geo.computeBoundingBox();
            const g = part.geo.boundingBox!;
            const mid = (g.min.x + g.max.x) / 2;
            const b = [...boards]
              .reverse()
              .find((q) => g.min.y > q.y - 0.02 && mid > q.x0 && mid < q.x1);
            expect(b, what).toBeTruthy();
            if (!b) continue;
            expect(g.min.x, what).toBeGreaterThan(b.x0 - 0.015);
            expect(g.max.x, what).toBeLessThan(b.x1 + 0.015);
            expect(g.max.y, what).toBeLessThan(b.y + b.clear + 0.02);
            expect(g.min.z, what).toBeGreaterThan(b.z0 - 0.02);
            expect(g.max.z, what).toBeLessThan(b.z1 + 0.02);
          }
        }
      }
    });

  it('no open case of any house is left bare, and no two in a room are the same', () => {
    let cases = 0;
    for (const tier of TIERS) {
      const { rooms, items, openings, blocks } = dressInputs(tier);
      const pieces = dressRooms(rooms, items, openings, blocks);
      const looks = new Set<string>();
      const open = items.filter((i) => SHELVES[i.itemId]);
      for (const it of open) {
        const mine = pieces.filter((p) => p.host === it.uid && p.kind === 'shelfFill');
        expect(mine, `${tier} ${it.uid}`).toHaveLength(1);
        const p = mine[0]!;
        const plan = planShelf(it.itemId, p.theme!, p.variant);
        looks.add(`${it.roomId} ${plan.map((q) => `${q.group}${q.x.toFixed(2)}`).join()}`);
      }
      expect(looks.size, tier).toBe(open.length);
      cases += open.length;
    }
    expect(cases).toBeGreaterThan(100);
  });

  it('the room decides what it is', () => {
    const of = (id: string, name: string, kind: RoomKind, tier = 'house') =>
      shelfTheme({ id, name, kind, seed: `${tier}:0:${id}` });
    expect(of('office', 'Home office', 'office')).toBe('office');
    expect(of('workshop', 'Workshop', 'work')).toBe('workshop');
    expect(of('garage', 'Garage', 'garage')).toBe('workshop');
    expect(of('wine', 'Wine cellar', 'basement')).toBe('cellar');
    expect(of('musicroom', "Minstrels' cellar", 'lounge', 'castle')).toBe('music');
    expect(of('workroom', 'Work room', 'basement')).toBe('office');
    expect(of('workroom', 'Scriptorium', 'office', 'castle')).toBe('scholar');
    expect(of('gym', 'Gym', 'gym')).toBe('sport');
    expect(of('bedroom3', 'Kids room', 'bedroom')).toBe('kids');
    expect(of('living', 'Living room', 'living')).toBe('reading');
    expect(shelfTheme({ id: 'x', name: 'x', kind: 'living' }, 'cabinetTelevision')).toBe('media');
  });
});
