import { describe, expect, it } from 'vitest';
import { loftRect } from './decorSlots';
import {
  DESK_ROTATION,
  DESK_ROTATION_SIDE,
  DESK_TEMPLATE_CENTER,
  MAX_GROW,
  POD_SIZE,
  chairLane,
  findOverlaps,
  LOUNGE_FROM_DESKS,
  MAX_TESTED_AGENTS,
  layoutOffice,
  rotateY,
  type OfficeLayout,
} from './deskLayout';
import { NavGrid, rectsOverlap, type Rect, type Vec2 } from './navGrid';
import { Pathfinder } from './pathfinding';

function gridFor(layout: OfficeLayout): NavGrid {
  return new NavGrid({
    width: layout.width,
    depth: layout.depth,
    cellSize: 0.25,
    agentRadius: 0.2,
    obstacles: layout.obstacles,
  });
}

const inside = (r: Rect, w: number, d: number): boolean =>
  r.minX >= 0 && r.minZ >= 0 && r.maxX <= w && r.maxZ <= d;

const at = (g: number): { grow: { x: number; z: number } } => ({ grow: { x: g, z: g } });

describe('layoutOffice', () => {
  it('keeps the empty room as it always was', () => {
    const l = layoutOffice(0);
    expect(l.slots).toHaveLength(0);
    expect(l.width).toBe(8);
    expect(l.depth).toBe(8);
    expect(l.waypoints.globe).toEqual({ x: 3.7, z: 2.6, yaw: 0 });
    expect(l.waypoints.whiteboard).toEqual({ x: 4.5, z: 1.0, yaw: Math.PI });
    expect(l.waypoints.filingCabinet).toEqual({ x: 7.0, z: 1.2, yaw: Math.PI });
    expect(l.waypoints.inbox).toEqual({ x: 6.2, z: 4.6, yaw: 0 });
    expect(l.workSpots.map((p) => [p.x, p.z])).toEqual([
      [2.6, 0.9],
      [3.4, 1.35],
      [2.2, 3.9],
    ]);
  });

  it('keeps the one-agent room as it always was: the desk by the window wall, facing +x, the lane to the wall behind its chair', () => {
    const l = layoutOffice(1);
    const s = l.slots[0];
    expect(s.rotation).toBeCloseTo(DESK_ROTATION);
    expect(s.transform.yaw).toBeCloseTo(Math.PI);
    expect(s.seat.x).toBeCloseTo(1.7);
    expect(s.seat.z).toBeCloseTo(2.2);
    expect(l.width).toBe(8);
    expect(l.depth).toBe(8);
    expect(l.waypoints.globe).toEqual(layoutOffice(0).waypoints.globe);
    expect(s.seat.yaw).toBeCloseTo(Math.PI / 2);
    expect(s.footprint.minX).toBeCloseTo(1.9);
    expect(s.footprint.maxX).toBeCloseTo(2.8);
    expect(s.footprint.maxZ - s.footprint.minZ).toBeCloseTo(1.8);
    expect(chairLane(s).minX).toBe(0);
  });

  it('turns the north arm of a pod a quarter: chair on the north side, the agent facing +z', () => {
    const s = layoutOffice(2).slots[1];
    expect(s.rotation).toBeCloseTo(DESK_ROTATION_SIDE);
    expect(s.seat.yaw).toBeCloseTo(0);
    expect(s.footprint.maxX - s.footprint.minX).toBeCloseTo(1.8);
    expect(s.footprint.maxZ - s.footprint.minZ).toBeCloseTo(0.9);
    expect(s.center.z - s.seat.z).toBeCloseTo(0.65);
    expect(s.approach.z).toBeLessThan(s.seat.z);
    // the corridor along the door wall behind it is wide enough to pass
    expect(s.seat.z - 0.3).toBeGreaterThan(1.8);
  });

  it('faces every seated agent toward the camera (the camera looks in from +x, +z), at every room level', () => {
    // The camera sits toward (1, 1) in (x, z). A character at yaw faces (sin yaw, cos yaw).
    for (let g = 0; g <= MAX_GROW; g++) {
      for (let n = 1; n <= MAX_TESTED_AGENTS; n++) {
        for (const slot of layoutOffice(n, at(g)).slots) {
          const fx = Math.sin(slot.seat.yaw);
          const fz = Math.cos(slot.seat.yaw);
          expect(fx + fz, `slot ${slot.index} of ${n}, grown ${g}`).toBeGreaterThan(0.5);
          // never the back to the camera on either axis
          expect(fx).toBeGreaterThan(-0.01);
          expect(fz).toBeGreaterThan(-0.01);
          // ...and the desk is in front of the chair: the chair between its lane and the desk
          if (fx > 0.5) expect(slot.footprint.minX).toBeGreaterThan(slot.seat.x);
          else expect(slot.footprint.minZ).toBeGreaterThan(slot.seat.z);
        }
      }
    }
  });

  it('builds pods of up to four desks: two along the west arm, two along the north arm', () => {
    const l = layoutOffice(12);
    expect(l.slots).toHaveLength(12);
    expect(Math.max(...l.slots.map((s) => s.column))).toBe(2);
    for (let p = 0; p < 3; p++) {
      const pod = l.slots.filter((s) => s.column === p);
      expect(pod).toHaveLength(POD_SIZE);
      expect(pod.filter((s) => s.rotation === DESK_ROTATION)).toHaveLength(2);
      expect(pod.filter((s) => s.rotation === DESK_ROTATION_SIDE)).toHaveLength(2);
    }
    // a 13th desk is never laid out
    expect(layoutOffice(13).slots).toHaveLength(12);
  });

  it("lays each pod on an area rug: under its commons and the fronts of its desks, clear of the chairs, the room's edge and the other pods", () => {
    for (let g = 0; g <= MAX_GROW; g++) {
      for (let n = 2; n <= MAX_TESTED_AGENTS; n++) {
        const l = layoutOffice(n, at(g));
        const pods = Math.max(...l.slots.map((s) => s.column)) + 1;
        const rugs = l.furniture.filter((f) => f.kind === 'rug' && f.extent);
        expect(rugs, `${n} desks, grown ${g}`).toHaveLength(pods);
        const rects = rugs.map((f) => ({
          minX: f.position.x - f.extent!.w / 2,
          maxX: f.position.x + f.extent!.w / 2,
          minZ: f.position.z - f.extent!.d / 2,
          maxZ: f.position.z + f.extent!.d / 2,
        }));
        rects.forEach((r, i) => {
          expect(inside(r, l.width, l.depth), `rug ${i}, ${n} desks, grown ${g}`).toBe(true);
          rects.forEach((o, j) => {
            if (j > i) expect(rectsOverlap(r, o), `rugs ${i} and ${j}`).toBe(false);
          });
        });
        for (const s of l.slots) {
          // every desk of a pod stands partly on its rug
          const mine = rects.filter((r) => rectsOverlap(r, s.footprint));
          expect(mine, `desk ${s.index}, ${n} desks, grown ${g}`).toHaveLength(1);
          for (const r of rects) {
            const onIt = s.seat.x > r.minX && s.seat.x < r.maxX && s.seat.z > r.minZ && s.seat.z < r.maxZ;
            expect(onIt, `seat ${s.index}, ${n} desks, grown ${g}`).toBe(false);
          }
        }
      }
    }
  });

  it('never moves a desk when another is added (at a grown room, only when a new pod starts)', () => {
    for (let g = 0; g <= MAX_GROW; g++) {
      for (let n = 1; n < MAX_TESTED_AGENTS; n++) {
        const before = layoutOffice(n, at(g)).slots;
        const after = layoutOffice(n + 1, at(g)).slots;
        if (g > 0 && n % POD_SIZE === 0) continue;
        // (the one-desk room is the old snug office: its desk moves into the first pod when the
        // second agent comes)
        if (n === 1) continue;
        for (let i = 0; i < n; i++) {
          expect(after[i]?.center, `desk ${i} from ${n} to ${n + 1}, grown ${g}`).toEqual(before[i]?.center);
          expect(after[i]?.rotation).toBe(before[i]?.rotation);
        }
      }
    }
  });

  it('grows gracefully from 1 to 12 desks', () => {
    let prevArea = 0;
    for (let n = 1; n <= MAX_TESTED_AGENTS; n++) {
      const l = layoutOffice(n);
      expect(l.slots).toHaveLength(n);
      const area = l.width * l.depth;
      expect(area).toBeGreaterThanOrEqual(prevArea);
      prevArea = area;
      expect(l.width).toBeLessThanOrEqual(14);
      expect(l.depth).toBeLessThanOrEqual(15.5);
    }
  });

  it('leaves no walkable gap between the desks of an arm', () => {
    for (const g of [0, MAX_GROW]) {
      const layout = layoutOffice(12, at(g));
      const grid = gridFor(layout);
      for (const a of layout.slots) {
        for (const b of layout.slots) {
          if (a === b || a.column !== b.column || a.rotation !== b.rotation) continue;
          if (a.rotation === DESK_ROTATION && b.footprint.minZ > a.footprint.maxZ) {
            const z = (a.footprint.maxZ + b.footprint.minZ) / 2;
            for (let x = a.footprint.minX; x <= a.footprint.maxX; x += 0.05)
              expect(grid.isWalkable({ x, z })).toBe(false);
          }
          if (a.rotation === DESK_ROTATION_SIDE && b.footprint.minX > a.footprint.maxX) {
            const x = (a.footprint.maxX + b.footprint.minX) / 2;
            for (let z = a.footprint.minZ; z <= a.footprint.maxZ; z += 0.05)
              expect(grid.isWalkable({ x, z })).toBe(false);
          }
        }
      }
    }
  });

  it('keeps every desk out of the loft of a room that has one (Level 9 and up)', () => {
    for (const g of [4, 5]) {
      for (let n = 1; n <= MAX_TESTED_AGENTS; n++) {
        const l = layoutOffice(n, at(g));
        const loft = loftRect(l);
        const zone = { minX: loft.minX - 0.1, maxX: loft.maxX + 0.1, minZ: loft.minZ - 1.0, maxZ: loft.maxZ + 0.1 };
        for (const s of l.slots) expect(rectsOverlap(s.footprint, zone), `desk ${s.index} of ${n}`).toBe(false);
        for (const f of l.furniture)
          if (f.footprint) expect(rectsOverlap(f.footprint, zone), `${f.id} of ${n}`).toBe(false);
      }
    }
  });

  it('spreads the pods over the floor a room grows', () => {
    const small = layoutOffice(12);
    const big = layoutOffice(12, at(MAX_GROW));
    const reach = (l: OfficeLayout): number => Math.max(...l.slots.map((s) => s.footprint.maxX + s.footprint.maxZ));
    expect(reach(big)).toBeGreaterThan(reach(small) + 3);
    // the desks stand on the grown floor too, not only in the old room
    expect(big.slots.some((s) => s.footprint.maxZ > big.baseDepth || s.footprint.maxX > big.baseWidth)).toBe(true);
  });

  it('has a lounge of four places from nine desks (and none below, where nobody needs one)', () => {
    for (let n = 0; n < LOUNGE_FROM_DESKS; n++) expect(layoutOffice(n).lounge, `${n}`).toEqual([]);
    for (let n = LOUNGE_FROM_DESKS; n <= MAX_TESTED_AGENTS; n++) {
      const l = layoutOffice(n);
      expect(l.lounge.map((s) => s.kind)).toEqual(['sofa', 'beanbag', 'coffee', 'window']);
      expect(l.lounge.map((s) => s.index)).toEqual([0, 1, 2, 3]);
    }
  });

  it('transforms a template desk onto its slot', () => {
    for (const slot of layoutOffice(6).slots) {
      const o = rotateY(DESK_TEMPLATE_CENTER.x, DESK_TEMPLATE_CENTER.z, slot.transform.yaw);
      expect(slot.transform.x + o.x).toBeCloseTo(slot.center.x);
      expect(slot.transform.z + o.z).toBeCloseTo(slot.center.z);
    }
  });

  it('rotates slots consistently', () => {
    // A turned desk keeps the seat 0.65 from its centre, facing the desk.
    for (const s of layoutOffice(4).slots) {
      expect(Math.hypot(s.center.x - s.seat.x, s.center.z - s.seat.z)).toBeCloseTo(0.65);
      expect(s.center.x - s.seat.x).toBeCloseTo(Math.sin(s.seat.yaw) * 0.65);
      expect(s.center.z - s.seat.z).toBeCloseTo(Math.cos(s.seat.yaw) * 0.65);
    }
    expect(rotateY(1, 0, Math.PI / 2).z).toBeCloseTo(-1);
    expect(rotateY(1, 0, Math.PI).x).toBeCloseTo(-1);
  });

  for (let g = 0; g <= MAX_GROW; g++) {
    for (let n = g === 0 ? 0 : 1; n <= MAX_TESTED_AGENTS; n += g === 0 || g === MAX_GROW ? 1 : 2) {
      describe(`with ${n} agent${n === 1 ? '' : 's'}, grown ${g} m`, () => {
        const layout = layoutOffice(n, at(g));
        const grid = gridFor(layout);

        it('has no overlapping footprints and stays inside the room', () => {
          expect(findOverlaps(layout)).toEqual([]);
          for (const o of layout.obstacles) expect(inside(o, layout.width, layout.depth)).toBe(true);
        });

        it('puts every standing spot on walkable floor', () => {
          const spots: Vec2[] = [
            ...layout.slots.map((s) => s.approach),
            ...layout.slots.map((s) => s.deskPop),
            ...Object.values(layout.waypoints),
            ...layout.workSpots,
          ];
          for (const p of spots) {
            expect(
              inside({ minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z }, layout.width, layout.depth),
            ).toBe(true);
            // pop spots may sit in the inflated ring; they snap to a walkable neighbour
            const near = grid.nearestWalkable(p)!;
            expect(Math.hypot(near.x - p.x, near.z - p.z)).toBeLessThan(0.5);
          }
          for (const s of layout.slots) expect(grid.isWalkable(s.approach), `approach ${s.index}`).toBe(true);
          // (a chair stands in a walkable cell too
          for (const s of layout.slots) expect(grid.isWalkable(s.seat), `seat ${s.index}`).toBe(true);
          for (const [k, p] of Object.entries(layout.waypoints)) expect(grid.isWalkable(p), k).toBe(true);
          for (const p of layout.workSpots) expect(grid.isWalkable(p), `work spot ${p.x},${p.z}`).toBe(true);
        });

        it('keeps a lane behind every chair (two people can pass to it)', () => {
          for (const s of layout.slots) {
            const back = { x: -Math.sin(s.seat.yaw), z: -Math.cos(s.seat.yaw) };
            for (const d of [0, 0.3]) {
              const p = { x: s.approach.x + back.x * d, z: s.approach.z + back.z * d };
              expect(grid.isWalkable(p), `behind chair ${s.index} at ${d}`).toBe(true);
            }
          }
        });

        it('keeps every seat, waypoint, work spot and lounge place reachable from the door, and the door from them', () => {
          const pf = new Pathfinder(grid);
          const door = layout.waypoints.guard;
          const stops: { name: string; p: Vec2 }[] = [
            ...layout.slots.map((s) => ({ name: `seat ${s.index}`, p: s.seat })),
            ...layout.slots.map((s) => ({ name: `approach ${s.index}`, p: s.approach })),
            ...Object.entries(layout.waypoints).map(([name, p]) => ({ name, p })),
            ...layout.workSpots.map((p, i) => ({ name: `spot ${i}`, p })),
            ...layout.lounge.map((l) => ({ name: `lounge ${l.kind}`, p: l.seat })),
            { name: 'owner', p: layout.ownerSpot.seat },
          ];
          for (const s of stops) {
            for (const [a, b] of [
              [door, s.p],
              [s.p, door],
            ] as const) {
              const r = pf.find(a, b);
              expect(r.reachedTarget, `door <-> ${s.name}`).toBe(true);
              for (const w of r.waypoints.slice(1, -1)) expect(grid.isWalkable(w)).toBe(true);
            }
          }
        });

        if (g === 0 || g === MAX_GROW)
          it('keeps every seat, the globe and the whiteboard reachable from every other', () => {
            const pf = new Pathfinder(grid);
            const stops: { name: string; p: Vec2 }[] = [
              ...layout.slots.map((s) => ({ name: `seat ${s.index}`, p: s.seat })),
              { name: 'globe', p: layout.waypoints.globe },
              { name: 'whiteboard', p: layout.waypoints.whiteboard },
              { name: 'cabinet', p: layout.waypoints.filingCabinet },
              { name: 'inbox', p: layout.waypoints.inbox },
              ...layout.workSpots.map((p, i) => ({ name: `spot ${i}`, p })),
              ...layout.lounge.map((l) => ({ name: `lounge ${l.kind}`, p: l.seat })),
            ];
            for (const a of stops) {
              for (const b of stops) {
                if (a === b) continue;
                const r = pf.find(a.p, b.p);
                expect(r.reachedTarget, `${a.name} -> ${b.name}`).toBe(true);
                // Every waypoint but a snapped seat end is on walkable floor
                for (const w of r.waypoints.slice(1, -1)) expect(grid.isWalkable(w)).toBe(true);
              }
            }
          });

        it('puts every lounge seat inside its furniture and a walkable spot beside it', () => {
          for (const l of layout.lounge) {
            const onIt = layout.obstacles.some(
              (o) => l.seat.x > o.minX && l.seat.x < o.maxX && l.seat.z > o.minZ && l.seat.z < o.maxZ,
            );
            expect(onIt, `${l.kind} seat is on its furniture`).toBe(true);
            expect(grid.isWalkable(l.approach), `${l.kind} approach`).toBe(true);
            const stand = grid.nearestWalkable(l.seat)!;
            expect(Math.hypot(stand.x - l.seat.x, stand.z - l.seat.z)).toBeLessThan(0.9);
            expect(
              inside(
                { minX: l.seat.x, maxX: l.seat.x, minZ: l.seat.z, maxZ: l.seat.z },
                layout.width,
                layout.depth,
              ),
            ).toBe(true);
          }
        });

        it('lets a character stand beside every chair', () => {
          for (const s of layout.slots) {
            const stand = grid.nearestWalkable(s.seat)!;
            expect(Math.hypot(stand.x - s.seat.x, stand.z - s.seat.z)).toBeLessThan(0.6);
            expect(grid.isWalkable(stand)).toBe(true);
          }
        });
      });
    }
  }
});
