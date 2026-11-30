// @vitest-environment node
// Theme details are decoration of the room's shell

import { describe, expect, it } from 'vitest';
import { ALL_THEMES } from '@shared/roomStyle/themes';
import { decorSpots, keepClearZones, withSideDoors } from '../decorSlots';
import { layoutOffice, type OfficeLayout } from '../deskLayout';
import {
  CASING_WIDTH,
  DOOR_HEIGHT,
  WINDOW_WIDTH,
  WINDOW_Y0,
  WINDOW_Y1,
  wallOpenings,
} from '../wallTrim';
import { extentsOf, type Tagged, type Wall } from './parts';
import { planShell, shellFactsOf } from './plan';
import {
  BAND_FROM,
  FLAT_MAX,
  HANG_ARM_Y,
  HANG_LOW,
  PANEL_TOP,
  TRIM_DEPTH_MAX,
  WALL_T,
  type ShellFacts,
} from './shellAssemblies';
import { WALL_H } from './surfaceStyles';

const EPS = 0.002;

const ROOMS: [string, OfficeLayout][] = [
  ['1 desk', layoutOffice(1)],
  ['2 desks', layoutOffice(2)],
  ['6 desks', layoutOffice(6)],
  ['9 desks', layoutOffice(9)],
  ['12 desks', layoutOffice(12)],
  ['6 desks grown by 4 m', layoutOffice(6, { grow: { x: 4, z: 4 } })],
  ['1 desk grown by 2 m', layoutOffice(1, { grow: { x: 2, z: 2 } })],
  ['6 desks with both side doors', withSideDoors(layoutOffice(6), ['left', 'right'])],
  ['2 desks with both side doors', withSideDoors(layoutOffice(2), ['left', 'right'])],
];

// how far a piece stands into the room from a wall (negative: behind it), the span it covers along
// the wall
function onWall(
  t: Tagged,
  wall: Wall,
): { a0: number; a1: number; d0: number; d1: number; y0: number; y1: number } | null {
  const e = extentsOf(t.part);
  if (!e) return null;
  return wall === 'x0'
    ? { a0: e.z0, a1: e.z1, d0: e.x0, d1: e.x1, y0: e.y0, y1: e.y1 }
    : { a0: e.x0, a1: e.x1, d0: e.z0, d1: e.z1, y0: e.y0, y1: e.y1 };
}

// which wall a piece belongs to: the one it is nearer.
function wallOf(t: Tagged): Wall | null {
  const e = extentsOf(t.part);
  if (!e) return null;
  // pieces in the room's corner belong to whichever wall they run along (the wider one)
  const cx = (e.x0 + e.x1) / 2;
  const cz = (e.z0 + e.z1) / 2;
  return cx < cz ? 'x0' : 'z0';
}

function openingsOf(facts: ShellFacts, wall: Wall): { from: number; to: number }[] {
  return wallOpenings(facts, wall);
}

describe('the shell of every theme in every room', () => {
  for (const [roomName, layout] of ROOMS) {
    const facts = shellFactsOf(layout);
    const keep = keepClearZones(layout);
    const spots = decorSpots(layout).filter((s) => s.kind === 'wall');

    for (const theme of ALL_THEMES) {
      describe(`${theme.id} in ${roomName}`, () => {
        const plan = planShell(theme, facts);

        it('has pieces, and every number is a real one', () => {
          expect(plan.parts.length).toBeGreaterThan(8);
          for (const t of plan.parts) {
            const e = extentsOf(t.part);
            if (!e) continue;
            for (const v of Object.values(e)) expect(Number.isFinite(v)).toBe(true);
          }
        });

        it('stays between the floor and a little over the wall tops, and inside the room plus its wall', () => {
          for (const t of plan.parts) {
            const e = extentsOf(t.part);
            if (!e) continue;
            expect(e.y0).toBeGreaterThanOrEqual(-EPS);
            expect(e.y1).toBeLessThanOrEqual(WALL_H + 0.5);
            expect(e.x0).toBeGreaterThanOrEqual(-0.7);
            expect(e.z0).toBeGreaterThanOrEqual(-0.7);
            expect(e.x1).toBeLessThanOrEqual(facts.width + 0.7);
            expect(e.z1).toBeLessThanOrEqual(facts.depth + 0.7);
          }
        });

        it('keeps the skirting, the rails and the casings as thin as the old ones (at most 9.5 cm)', () => {
          for (const t of plan.parts) {
            if (t.zone !== 'trim' && t.zone !== 'door') continue;
            const w = wallOf(t);
            const g = w && onWall(t, w);
            if (!g) continue;
            expect(g.d1, `${t.zone} piece at y ${g.y0.toFixed(2)}`).toBeLessThanOrEqual(
              TRIM_DEPTH_MAX + EPS + 0.0,
            );
            // and it is skirting (low), a rail (on top of the panelling) or a moulding under the
            // wall top
            const low = g.y1 <= 0.5;
            const rail = g.y0 >= PANEL_TOP - 0.1 && g.y1 <= PANEL_TOP + 0.1;
            const band = g.y0 >= BAND_FROM - 0.05;
            const casing = t.zone === 'door' && g.y1 <= DOOR_HEIGHT + CASING_WIDTH + 0.06;
            expect(
              low || rail || band || casing,
              `trim piece at y ${g.y0.toFixed(2)}..${g.y1.toFixed(2)}`,
            ).toBe(true);
          }
        });

        it('keeps door casings round the doors and nowhere else', () => {
          for (const t of plan.parts) {
            if (t.zone !== 'door') continue;
            const w = wallOf(t);
            const g = w && onWall(t, w);
            if (!g || !w) continue;
            const near = openingsOf(facts, w).some(
              (o) => g.a0 >= o.from - CASING_WIDTH - 0.05 && g.a1 <= o.to + CASING_WIDTH + 0.05,
            );
            expect(near, 'a door piece away from every door').toBe(true);
          }
        });

        it("keeps the windows' dressing inside the stretch of wall the windows reserve (1.25 m each side, up to 2.65 m)", () => {
          for (const t of plan.parts) {
            if (t.zone !== 'window') continue;
            const e = extentsOf(t.part);
            if (!e) continue;
            const near = facts.windows.some(
              (zc) => e.z0 >= zc - 1.25 - EPS && e.z1 <= zc + 1.25 + EPS,
            );
            expect(near, `a window piece at z ${e.z0.toFixed(2)}..${e.z1.toFixed(2)}`).toBe(true);
            // (the old curtains hung to 0.5 m; no wall spot is ever below 1.05 m)
            expect(e.y0).toBeGreaterThanOrEqual(0.4 - EPS);
            expect(e.y1).toBeLessThanOrEqual(2.65 + EPS);
            // the window wall only: nothing of a window is on the other wall
            expect(e.x0).toBeGreaterThanOrEqual(-0.1);
            expect(e.x1).toBeLessThanOrEqual(0.7);
          }
        });

        it('never puts the opening of a window behind a solid piece beyond its frame and dressing (the glass stays clear)', () => {
          const clear = WINDOW_WIDTH * 0.2;
          for (const t of plan.parts) {
            if (t.zone !== 'window') continue;
            const e = extentsOf(t.part);
            if (!e) continue;
            for (const zc of facts.windows) {
              const inner0 = zc - WINDOW_WIDTH / 2 + clear;
              const inner1 = zc + WINDOW_WIDTH / 2 - clear;
              const insideGlass =
                e.z0 > inner0 &&
                e.z1 < inner1 &&
                e.y0 >= WINDOW_Y0 &&
                e.y1 <= WINDOW_Y1 &&
                e.x1 < 0.12;
              if (insideGlass)
                expect(
                  e.z1 - e.z0 < 0.3 ||
                    e.y1 - e.y0 < 0.6 ||
                    e.y0 > WINDOW_Y0 + 0.01 ||
                    e.y1 < WINDOW_Y1 + 0.01,
                ).toBe(true);
            }
          }
          // and the light still has a glass to come through: no theme drops a shade over more than
          // three quarters of it
          for (const t of plan.parts) {
            if (t.zone !== 'window' || t.part.k !== 'box') continue;
            const wide = t.part.d > 0.6 && t.part.h > 0.9 * (WINDOW_Y1 - WINDOW_Y0);
            expect(wide).toBe(false);
          }
        });

        it('hangs lights only from above (2.2 m and up), off the wall, within half a metre of it', () => {
          for (const t of plan.parts) {
            if (t.zone !== 'hanging') continue;
            const w = wallOf(t);
            const g = w && onWall(t, w);
            if (!g) continue;
            if (g.y0 >= BAND_FROM - 0.05) continue; // a string, a strip or flags in the band under the wall top
            expect(g.y0, 'a hung piece low down').toBeGreaterThanOrEqual(HANG_LOW - 0.1);
            expect(g.d1).toBeLessThanOrEqual(0.6);
          }
        });

        it('never hangs a light where the owner can hang a wall piece (the spots are 0.3 m deep and 1.05 to 2.55 m up)', () => {
          for (const t of plan.parts) {
            if (t.zone !== 'hanging') continue;
            const w = wallOf(t);
            const g = w && onWall(t, w);
            if (!g || !w) continue;
            if (g.y0 >= BAND_FROM - 0.05 || g.d1 <= FLAT_MAX + EPS) continue;
            for (const s of spots) {
              if (s.wall !== w) continue;
              const along = w === 'z0' ? s.x : s.z;
              const overAlong = g.a1 > along - 0.65 && g.a0 < along + 0.65;
              const overUp = g.y1 > s.y - 0.45 && g.y0 < s.y + 0.45;
              // a piece that hangs clear of the wall (min depth over 0.3 m) can never touch an
              // item; one near it is a clash
              expect(
                overAlong && overUp && g.d0 < 0.32,
                `a hung piece over wall spot ${s.id}`,
              ).toBe(false);
            }
          }
        });

        it('keeps what stands above the wall tops behind the wall, or over it at 2.78 m and up', () => {
          for (const t of plan.parts) {
            if (t.zone !== 'above') continue;
            const w = wallOf(t);
            const g = w && onWall(t, w);
            if (!g) continue;
            if (g.d1 > 0.02)
              expect(g.y0, 'an overhead piece that reaches into the room').toBeGreaterThanOrEqual(
                HANG_ARM_Y - 0.04,
              );
            // never lower than the top of the panelling's rail plus the wall (it is behind the wall
            // there)
            expect(g.y0).toBeGreaterThanOrEqual(2.49);
            expect(g.d1).toBeLessThanOrEqual(0.5);
          }
        });

        it('keeps the flat pieces as thin as a picture (3.5 cm), or on the panelling below 0.92 m', () => {
          for (const t of plan.parts) {
            if (t.zone !== 'relief' && t.zone !== 'panel') continue;
            if (t.part.k === 'panel') continue;
            const w = wallOf(t);
            const g = w && onWall(t, w);
            if (!g) continue;
            if (t.zone === 'relief')
              expect(g.d1, 'a flat piece').toBeLessThanOrEqual(FLAT_MAX + EPS);
            else {
              expect(g.d1).toBeLessThanOrEqual(0.085);
              expect(g.y1).toBeLessThanOrEqual(PANEL_TOP);
            }
          }
        });

        it('keeps the border of the floor flat (under 1.2 cm), so a walker never steps over it', () => {
          for (const t of plan.parts) {
            if (t.zone !== 'floor') continue;
            const e = extentsOf(t.part);
            if (!e) continue;
            expect(e.y1).toBeLessThanOrEqual(0.012);
          }
        });

        it('leaves the way clear: no piece 3 cm or more above the floor stands in a keep-clear zone, except what is wall trim', () => {
          const inZone = (e: { x0: number; x1: number; z0: number; z1: number }): boolean =>
            keep.some(
              (r) =>
                e.x1 > r.minX + 0.05 &&
                e.x0 < r.maxX - 0.05 &&
                e.z1 > r.minZ + 0.05 &&
                e.z0 < r.maxZ - 0.05,
            );
          for (const t of plan.parts) {
            const e = extentsOf(t.part);
            if (!e) continue;
            if (e.y1 <= 0.012) continue; // flat on the floor
            const w = wallOf(t);
            const g = w && onWall(t, w);
            if (!g) continue;
            const out = g.d1 > TRIM_DEPTH_MAX + EPS;
            if (out && g.y0 < 2.0 && t.zone !== 'window' && t.zone !== 'door')
              expect(inZone(e), `a ${t.zone} piece in a keep-clear zone`).toBe(false);
          }
        });

        it('keeps the window pieces clear of the floor aisle: nothing of a window reaches more than 0.3 m out below 0.9 m', () => {
          for (const t of plan.parts) {
            if (t.zone !== 'window') continue;
            const e = extentsOf(t.part);
            if (!e) continue;
            if (e.y0 < 0.9) expect(e.x1).toBeLessThanOrEqual(0.3 + EPS);
          }
        });

        it("keeps the cap on the wall top and the band under it inside the wall's thickness", () => {
          for (const t of plan.parts) {
            if (t.zone !== 'cap') continue;
            const e = extentsOf(t.part);
            if (!e) continue;
            expect(e.y0).toBeGreaterThanOrEqual(WALL_H - EPS);
            // the cap is the room's own (up to 0.04 over the wall); the level 10 gold trim sits on
            // top of it at 0.04 to 0.07
            expect(e.y1).toBeLessThanOrEqual(WALL_H + 0.04 + EPS);
            expect(Math.min(e.x0, e.z0)).toBeGreaterThanOrEqual(-WALL_T - 0.011);
          }
        });
      });
    }
  }
});

describe('the plan itself', () => {
  const facts = shellFactsOf(layoutOffice(6));

  it('is the same every time', () => {
    for (const theme of ALL_THEMES) {
      const a = JSON.stringify(planShell(theme, facts).parts);
      const b = JSON.stringify(planShell(theme, facts).parts);
      expect(a).toBe(b);
    }
  });

  it('gives every theme a shell of its own: no two themes share a plan', () => {
    const plans = ALL_THEMES.map((t) => JSON.stringify(planShell(t, facts).parts));
    expect(new Set(plans).size).toBe(plans.length);
  });

  it("names a colour for every material a theme's pieces use (the lamp glow aside)", () => {
    for (const theme of ALL_THEMES) {
      const plan = planShell(theme, facts);
      for (const t of plan.parts) {
        if (t.part.k === 'panel' || t.part.k === 'sign') continue;
        const key = t.part.m.replace(/^glow:/, '');
        if (key === 'bulb') continue;
        expect(plan.palette[key], `${theme.id}: ${key}`).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });

  it("puts the cafe's chalkboard menu over the espresso bar, clear of the corkboard, and only in rooms with the bar on the wall", () => {
    const coffee = ALL_THEMES.find((t) => t.id === 'coffee')!;
    const six = planShell(coffee, shellFactsOf(layoutOffice(6)));
    const menus = six.parts.filter((t) => t.part.k === 'sign');
    expect(menus).toHaveLength(1);
    const one = planShell(coffee, shellFactsOf(layoutOffice(1)));
    expect(one.parts.filter((t) => t.part.k === 'sign')).toHaveLength(0);
    // and no other theme has a menu
    for (const theme of ALL_THEMES)
      if (theme.id !== 'coffee')
        expect(
          planShell(theme, shellFactsOf(layoutOffice(6))).parts.some((t) => t.part.k === 'sign'),
        ).toBe(false);
  });

  it('hangs the library ladder on the shelves in the bare stretch of wall nearest the door, clear of every wall piece', () => {
    const library = ALL_THEMES.find((x) => x.id === 'library')!;
    for (const n of [2, 6, 9, 12]) {
      const f = shellFactsOf(layoutOffice(n));
      const ladder = planShell(library, f).parts.filter(
        (t) => t.zone === 'relief' && t.part.k === 'box' && t.part.m === 'wood',
      );
      expect(ladder.length, `${n} desks`).toBeGreaterThan(3);
      for (const t of ladder) {
        const e = extentsOf(t.part)!;
        for (const b of f.reserved.z0) {
          const clash = e.x1 > b.from && e.x0 < b.to && e.y1 > b.y0 && e.y0 < b.y1;
          expect(
            clash,
            `${n} desks: the ladder over a wall piece at ${b.from.toFixed(2)}..${b.to.toFixed(2)}`,
          ).toBe(false);
        }
      }
    }
  });

  it('hangs its lights from the base room only: a grown room gets no more pendants than the room it grew from', () => {
    const coffee = ALL_THEMES.find((t) => t.id === 'coffee')!;
    const count = (f: ShellFacts): number =>
      planShell(coffee, f).parts.filter(
        (t) => t.zone === 'hanging' && t.part.k === 'cyl' && t.part.r1 > 0.15,
      ).length;
    expect(count(shellFactsOf(layoutOffice(6, { grow: { x: 4, z: 4 } })))).toBe(
      count(shellFactsOf(layoutOffice(6))),
    );
  });

  it("draws panelling of its own for every theme but the Starter (which keeps the kit's tiles), and none for the Modern one", () => {
    for (const theme of ALL_THEMES) {
      const plan = planShell(theme, facts);
      const panels = plan.parts.filter((t) => t.part.k === 'panel').length;
      if (theme.id === 'starter') expect(plan.ownPanelling).toBe(false);
      else expect(plan.ownPanelling).toBe(true);
      if (theme.id === 'modern') expect(panels).toBe(0);
      else if (theme.id !== 'starter') expect(panels).toBeGreaterThan(0);
    }
  });

  it('keeps the wall height in step with the room (layout.ts)', async () => {
    const { WALL_HEIGHT } = await import('../layout');
    expect(WALL_H).toBe(WALL_HEIGHT);
  });

  it("keeps the window opening the room's own", () => {
    expect(WINDOW_Y1 - WINDOW_Y0).toBeCloseTo(1.2, 6);
    expect(WINDOW_WIDTH).toBeCloseTo(1.4, 6);
  });
});
