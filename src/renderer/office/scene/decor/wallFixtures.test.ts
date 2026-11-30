import { describe, expect, it } from 'vitest';
import { withSideDoors, wallReservations } from '../decorSlots';
import { MAX_TESTED_AGENTS, layoutOffice, type OfficeLayout } from '../deskLayout';
import { CASING_WIDTH, WINDOW_WIDTH, wallOpenings } from '../wallTrim';
import {
  FIXTURE_SIZE,
  OUTLET_Y,
  buildWallFixtures,
  fixtureParts,
  planWallFixtures,
  switchBoxes,
  wallFixturesGeometry,
  type WallFixture,
} from './wallFixtures';

const ROOMS: [string, OfficeLayout][] = [];
for (let n = 0; n <= MAX_TESTED_AGENTS; n += 2) {
  ROOMS.push([`${n} agents`, layoutOffice(n)]);
  ROOMS.push([
    `${n} agents, door bay, side doors`,
    withSideDoors(layoutOffice(n, { doorBay: true }), ['left', 'right']),
  ]);
}
ROOMS.push(['6 agents, grown', layoutOffice(6, { grow: { x: 3, z: 2 } })]);

const span = (f: WallFixture): { from: number; to: number; y0: number; y1: number } => {
  const { w, h } = FIXTURE_SIZE[f.kind];
  return { from: f.along - w / 2, to: f.along + w / 2, y0: f.y - h / 2, y1: f.y + h / 2 };
};

describe.each(ROOMS)('the wall fixtures of a room (%s)', (_name, layout) => {
  const plan = planWallFixtures(layout);

  it('is the same plan every time', () => {
    expect(planWallFixtures(layout)).toEqual(plan);
  });

  it('has a switch and a thermostat by the front door, and outlets along the walls', () => {
    const sw = plan.find((f) => f.kind === 'switch');
    const th = plan.find((f) => f.kind === 'thermostat');
    expect(sw).toBeTruthy();
    expect(th).toBeTruthy();
    if (!sw || !th) return;
    expect(sw.wall).toBe('z0');
    expect(th.wall).toBe('z0');
    expect(Math.abs(sw.along - layout.door.x)).toBeLessThan(layout.door.w / 2 + 0.4);
    expect(Math.abs(th.along - layout.door.x)).toBeLessThan(layout.width);
    expect(th.y).toBeGreaterThan(sw.y);
    expect(
      plan.filter((f) => f.kind === 'outlet' || f.kind === 'outletData').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('keeps out of every doorway and window, and off everything already on the walls', () => {
    const res = wallReservations(layout);
    // the switch belongs in the bare stretch kept round the front door, under a picture's frame if
    // one hangs near
    const nearDoor = switchBoxes(layout, res.z0);
    for (const f of plan) {
      const s = span(f);
      const length = f.wall === 'z0' ? layout.width : layout.depth;
      expect(s.from).toBeGreaterThan(0);
      expect(s.to).toBeLessThan(length);
      for (const o of wallOpenings(layout, f.wall))
        expect(
          s.to <= o.from - CASING_WIDTH || s.from >= o.to + CASING_WIDTH,
          `${f.kind} in an opening`,
        ).toBe(true);
      if (f.wall === 'x0')
        for (const zc of layout.windows)
          expect(
            s.to < zc - WINDOW_WIDTH / 2 || s.from > zc + WINDOW_WIDTH / 2,
            `${f.kind} in a window`,
          ).toBe(true);
      for (const b of f.kind === 'switch' ? nearDoor : res[f.wall]) {
        const hit =
          Math.min(b.to, s.to) > Math.max(b.from, s.from) &&
          Math.min(b.y1, s.y1) > Math.max(b.y0, s.y0);
        expect(hit, `${f.kind} at ${f.along.toFixed(2)} on ${f.wall} overlaps a wall piece`).toBe(
          false,
        );
      }
    }
  });

  it('spreads the outlets out along each wall, at desk height over the panelling', () => {
    for (const wall of ['z0', 'x0'] as const) {
      const outlets = plan
        .filter((f) => f.wall === wall && (f.kind === 'outlet' || f.kind === 'outletData'))
        .map((f) => f.along)
        .sort((a, b) => a - b);
      for (let i = 1; i < outlets.length; i++)
        expect((outlets[i] as number) - (outlets[i - 1] as number)).toBeGreaterThanOrEqual(
          1.6 - 1e-9,
        );
    }
    for (const f of plan) if (f.kind.startsWith('outlet')) expect(f.y).toBe(OUTLET_Y);
  });
});

describe('the fixtures as geometry', () => {
  it('each kind is a flat plate a few millimetres off the wall, within its size', () => {
    for (const kind of Object.keys(FIXTURE_SIZE) as (keyof typeof FIXTURE_SIZE)[]) {
      const { w, h } = FIXTURE_SIZE[kind];
      for (const p of fixtureParts(kind)) {
        expect(Math.abs(p.at[0])).toBeLessThanOrEqual(w / 2);
        expect(Math.abs(p.at[1])).toBeLessThanOrEqual(h / 2);
        expect(p.at[2]).toBeGreaterThan(0);
        expect(p.at[2]).toBeLessThan(0.03);
      }
    }
  });

  it('every fixture of the room is one vertex-coloured mesh on the wall faces, freed with the room', () => {
    const layout = layoutOffice(6);
    const plan = planWallFixtures(layout);
    const g = wallFixturesGeometry(plan);
    expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count);
    g.computeBoundingBox();
    const box = g.boundingBox;
    if (!box) throw new Error('no box');
    // nothing behind the walls, nothing more than a few centimetres into the room off both walls
    expect(box.min.x).toBeGreaterThanOrEqual(-1e-6);
    expect(box.min.z).toBeGreaterThanOrEqual(-1e-6);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++)
      expect(Math.min(pos.getX(i), pos.getZ(i))).toBeLessThan(0.035);
    g.dispose();

    const mesh = buildWallFixtures(layout);
    expect(mesh).not.toBeNull();
    if (!mesh) return;
    expect(mesh.userData.keep).toBe(true);
    let disposed = false;
    mesh.geometry.addEventListener('dispose', () => {
      disposed = true;
    });
    mesh.geometry.dispose();
    expect(disposed).toBe(true);
  });
});
