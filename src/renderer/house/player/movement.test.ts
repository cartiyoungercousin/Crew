// the first-person movement core (Crew House, "I pass through objects, fall through stairs

import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CollisionPlan, LadderSpec, ModuleShape, Quad, Solid } from './collisionPlan';
import { pieceHeightAt, stairHeightAt } from './collisionPlan';
import { CollisionWorld, HEIGHT, RADIUS, STEP_HEIGHT } from './CollisionWorld';
import { TIERS, moduleDefFromDisk, worldFor } from './collisionFixture.testutil';
import { climbStep, findMount } from './ladder';
import { LocalPlayer } from './LocalPlayer';
import {
  COYOTE_TIME,
  CROUCH_SPEED,
  JUMP_BUFFER,
  SPRINT_SPEED,
  WALK_SPEED,
  fovTarget,
  jumpNow,
} from './playerMath';

const FLOOR: Quad = { minX: -40, maxX: 40, minZ: -40, maxZ: 40, y: 0, tag: 'floor' };

function worldOf(solids: Solid[] = [], extra: Partial<CollisionPlan> = {}): CollisionWorld {
  return new CollisionWorld({
    solids,
    quads: [FLOOR, ...(extra.quads ?? [])],
    stairs: [],
    shafts: [],
    doors: [],
    steps: [],
    bounds: { minX: -40, maxX: 40, minZ: -40, maxZ: 40 },
    levels: [0],
    ...extra,
    ...(extra.quads ? { quads: [FLOOR, ...extra.quads] } : {}),
  });
}

const box = (
  x: number,
  z: number,
  hx: number,
  hz: number,
  y0: number,
  y1: number,
  yaw = 0,
): Solid => ({ x, z, hx, hz, yaw, y0, y1, tag: 'furniture' });

const NONE = { forward: false, back: false, left: false, right: false };

function run(
  p: LocalPlayer,
  seconds: number,
  dt: number,
  opts: {
    yaw?: number;
    sprint?: boolean;
    crouch?: boolean;
    jumpAt?: number;
    keys?: typeof NONE;
  } = {},
): { minY: number; maxY: number; drop: number } {
  let minY = p.feet.y;
  let maxY = p.feet.y;
  let drop = 0;
  if (opts.yaw !== undefined) p.yaw = opts.yaw;
  p.keys = opts.keys ?? { ...NONE, forward: true };
  p.sprint = opts.sprint ?? false;
  p.crouch = opts.crouch ?? false;
  for (let t = 0; t < seconds; t += dt) {
    if (opts.jumpAt !== undefined && t <= opts.jumpAt && opts.jumpAt < t + dt) p.jump();
    const y0 = p.feet.y;
    p.update(dt);
    drop = Math.max(drop, y0 - p.feet.y);
    minY = Math.min(minY, p.feet.y);
    maxY = Math.max(maxY, p.feet.y);
  }
  p.keys = NONE;
  return { minY, maxY, drop };
}

function walkTo(
  p: LocalPlayer,
  to: { x: number; z: number },
  dt: number,
  sprint = false,
  maxS = 12,
  reach = 0.12,
): { drop: number; air: number; minY: number } {
  let drop = 0;
  let air = 0;
  let minY = p.feet.y;
  p.sprint = sprint;
  for (let t = 0; t < maxS; t += dt) {
    const dx = to.x - p.feet.x;
    const dz = to.z - p.feet.z;
    if (Math.hypot(dx, dz) < reach) break;
    p.yaw = Math.atan2(dx, dz);
    p.keys = { ...NONE, forward: true };
    const y0 = p.feet.y;
    p.update(dt);
    drop = Math.max(drop, y0 - p.feet.y);
    if (!p.isGrounded) air++;
    minY = Math.min(minY, p.feet.y);
  }
  p.keys = NONE;
  return { drop, air, minY };
}

describe('the capsule against boxes', () => {
  it('stops a radius short of a box, and never ends inside a turned one', () => {
    const world = worldOf([box(0, 3, 1, 0.5, 0, 1), box(4, 3, 0.6, 0.6, 0, 1, Math.PI / 4)]);
    const p = new LocalPlayer(world);
    p.teleport(0, 0, 0, 0);
    run(p, 3, 1 / 60);
    expect(p.feet.z).toBeGreaterThan(2.5 - RADIUS - 0.02);
    expect(p.feet.z).toBeLessThan(2.5 - RADIUS + 0.02);
    p.teleport(4, 0, 0, 0);
    run(p, 3, 1 / 60);
    expect(world.overlaps(p.feet.x, p.feet.y, p.feet.z)).toBe(false);
    expect(Math.hypot(p.feet.x - 4, p.feet.z - 3)).toBeGreaterThan(0.6 + RADIUS - 0.02);
  });

  it('a sprint at 10 fps (and one 3 m move in a single call) never crosses a 0.1 m rail', () => {
    const rail = box(0, 1.5, 3, 0.05, 0, 1, 0);
    const world = worldOf([rail]);
    for (const dt of [1 / 60, 1 / 10, 0.25]) {
      const p = new LocalPlayer(world);
      p.teleport(0, 0, 0, 0);
      run(p, 3, dt, { sprint: true });
      expect(p.feet.z, `dt ${dt}`).toBeLessThan(1.5 - 0.05 - RADIUS + 0.02);
    }
    const feet = new Vector3(0.3, 0, 0);
    world.move(feet, 0, 3, 0.1, { v: 0 });
    expect(feet.z).toBeLessThan(1.5);
  });
});

describe('steps', () => {
  it(`walks up a 0.2 m step (up to ${STEP_HEIGHT} m), but a 0.36 m coffee table stops it`, () => {
    const world = worldOf([box(0, 3, 1, 1.5, 0, 0.2), box(4, 3, 1, 1.5, 0, 0.36)]);
    const p = new LocalPlayer(world);
    p.teleport(0, 0, 0, 0);
    run(p, 1.2, 1 / 60);
    expect(p.feet.y).toBeCloseTo(0.2, 3);
    p.teleport(4, 0, 0, 0);
    run(p, 2, 1 / 60);
    expect(p.feet.y).toBe(0);
    expect(p.feet.z).toBeLessThan(1.5 - RADIUS + 0.12);
  });

  it('walks down a 0.3 m ledge without leaving the ground, and falls off a 1 m one onto the floor', () => {
    const world = worldOf([box(0, 0, 2, 1, 0, 0.3), box(6, 0, 2, 1, 0, 1)]);
    const p = new LocalPlayer(world);
    p.teleport(0, 0.3, 0, 0);
    let airborne = 0;
    for (let i = 0; i < 90; i++) {
      p.keys = { ...NONE, forward: true };
      p.update(1 / 60);
      if (!p.isGrounded) airborne++;
    }
    expect(p.feet.y).toBe(0);
    expect(airborne).toBe(0);
    p.teleport(6, 1, 0, 0);
    airborne = 0;
    for (let i = 0; i < 120; i++) {
      p.keys = { ...NONE, forward: true };
      p.update(1 / 60);
      if (!p.isGrounded) airborne++;
    }
    expect(airborne).toBeGreaterThan(5);
    expect(p.feet.y).toBe(0);
  });
});

describe('every stair of every tier, both ways', () => {
  for (const tier of TIERS) {
    it(
      `${tier}: up and down every flight and landing at 60 and 10 fps, walking and sprinting, on the line and off it, never dropping`,
      { timeout: 90000 },
      () => {
        const { world, plan, bp, at } = worldFor(tier);
        for (const c of bp.connectors) {
          if (c.kind !== 'stairs') continue;
          const sg = plan.stairs.find((s) => s.connectorId === c.id)!;
          const lo = c.entries.find((e) => e.level === sg.lowLevel)!;
          const hi = c.entries.find((e) => e.level === sg.highLevel)!;
          for (const dt of [1 / 60, 1 / 10])
            for (const sprint of [false, true])
              for (const off of [-0.3, 0, 0.3]) {
                const label = `${tier} ${c.id} dt ${dt.toFixed(2)} sprint ${sprint} off ${off}`;
                // the walker path, moved sideways on the straight flights (the turn points stay:
                // they are the landing)
                const route = sg.path.map((q, i) => {
                  const a = sg.path[i - 1];
                  const b = sg.path[i + 1];
                  if (!a || !b) return { x: q.x, z: q.z };
                  const ux = b.x - a.x;
                  const uz = b.z - a.z;
                  const l = Math.hypot(ux, uz);
                  const straight = Math.abs((q.x - a.x) * uz - (q.z - a.z) * ux) / (l || 1) < 1e-3;
                  return straight ? { x: q.x - (uz / l) * off, z: q.z + (ux / l) * off } : q;
                });
                const p = new LocalPlayer(world);
                const s = at(lo.at.x, lo.at.z);
                p.teleport(s.x, sg.lowY + 0.05, s.z, 0);
                const low = p.feet.y;
                // the feet never leave the stair (not one frame in the air) and never go below its
                // foot
                let air = 0;
                let minY = low;
                // the route's points are 0.25 m apart
                const reach = Math.max(0.12, ((sprint ? SPRINT_SPEED : WALK_SPEED) * dt) / 2);
                const go = (to: { x: number; z: number }): void => {
                  const w = walkTo(p, to, dt, sprint, 12, reach);
                  air += w.air;
                  minY = Math.min(minY, w.minY);
                };
                for (const r of [...route, at(hi.at.x, hi.at.z)]) go(r);
                expect(p.feet.y, `${label}: up`).toBeGreaterThan(sg.highY - 0.25);
                for (const r of [...route].reverse()) go(r);
                go(at(lo.at.x, lo.at.z));
                expect(p.feet.y, `${label}: down`).toBeCloseTo(low, 1);
                expect(air, `${label}: frames in the air`).toBe(0);
                expect(minY, `${label}: below the foot`).toBeGreaterThan(low - 0.02);
              }
        }
      },
    );
  }

  it(
    'the stair surface is continuous along every walker path (no step between a flight and its landing)',
    { timeout: 60000 },
    () => {
      for (const tier of TIERS) {
        const { plan } = worldFor(tier);
        for (const s of plan.stairs) {
          let prev: number | null = null;
          for (let i = 1; i < s.path.length; i++) {
            const a = s.path[i - 1]!;
            const b = s.path[i]!;
            const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.04);
            for (let k = 0; k <= n; k++) {
              const x = a.x + ((b.x - a.x) * k) / n;
              const z = a.z + ((b.z - a.z) * k) / n;
              const h = stairHeightAt(s, x, z, Infinity, prev ?? s.lowY);
              expect(
                h,
                `${tier} ${s.connectorId} at ${x.toFixed(2)},${z.toFixed(2)}`,
              ).not.toBeNull();
              if (prev !== null)
                expect(Math.abs(h! - prev), `${tier} ${s.connectorId}`).toBeLessThan(0.25);
              prev = h;
            }
          }
          expect(prev!).toBeCloseTo(s.highY, 2);
        }
      }
    },
  );

  it('a U stair is two flights and a landing; a flight is a ramp from its low end to its high end', () => {
    const { plan } = worldFor('tower');
    const s = plan.stairs[1]!;
    expect(s.pieces.map((p) => p.kind)).toEqual(['flight', 'landing', 'flight']);
    const f = s.pieces[0]!;
    expect(pieceHeightAt(f, f.cx - f.ux * f.hl, f.cz - f.uz * f.hl)).toBeCloseTo(f.y0, 6);
    expect(pieceHeightAt(f, f.cx + f.ux * f.hl, f.cz + f.uz * f.hl)).toBeCloseTo(f.y1, 6);
    expect(s.pieces[1]!.y0).toBeCloseTo(s.lowY + 1.6, 6);
  });
});

describe('jump', () => {
  it('Space lifts the feet about 0.85 m and they land again', () => {
    const p = new LocalPlayer(worldOf());
    p.teleport(0, 0, 0, 0);
    const r = run(p, 1.2, 1 / 60, { keys: NONE, jumpAt: 0.1 });
    expect(r.maxY).toBeGreaterThan(0.78);
    expect(r.maxY).toBeLessThan(0.95);
    expect(p.feet.y).toBe(0);
    expect(p.isGrounded).toBe(true);
  });

  it('jumps onto a 0.75 m desk and stands on it; walks off and lands', () => {
    const p = new LocalPlayer(worldOf([box(0, 2.9, 1, 1.5, 0, 0.75)]));
    p.teleport(0, 0, 0, 0);
    run(p, 1.2, 1 / 60, { jumpAt: 0.45 });
    expect(p.feet.y).toBeCloseTo(0.75, 3);
    run(p, 2, 1 / 60);
    expect(p.feet.y).toBe(0);
    expect(p.feet.z).toBeGreaterThan(4.4);
  });

  it('a ceiling stops the head: the jump goes no higher than the room under it', () => {
    const p = new LocalPlayer(worldOf([box(0, 0, 3, 3, 2.0, 2.3)]));
    p.teleport(0, 0, 0, 0);
    const r = run(p, 1, 1 / 60, { keys: NONE, jumpAt: 0 });
    expect(r.maxY + HEIGHT).toBeLessThanOrEqual(2.0 + 0.01);
    expect(p.feet.y).toBe(0);
  });

  it('remembers an early press and forgives a late one (coyote time), once per take-off', () => {
    const c = { sinceGround: 0, buffered: 0 };
    expect(jumpNow(c, false, true, 1 / 60)).toBe(true); // just left the ground
    expect(jumpNow(c, false, true, 1 / 60)).toBe(false); // in the air: no second jump
    const d = { sinceGround: 0, buffered: 0 };
    for (let t = 0; t < COYOTE_TIME + 0.05; t += 1 / 60) jumpNow(d, false, false, 1 / 60);
    expect(jumpNow(d, false, true, 1 / 60)).toBe(false);
    expect(jumpNow(d, true, false, 1 / 60)).toBe(true); // the press was remembered: jumps on landing
    const e = { sinceGround: 0, buffered: 0 };
    jumpNow(e, false, true, JUMP_BUFFER + 0.3);
    for (let t = 0; t < JUMP_BUFFER + 0.05; t += 1 / 60) jumpNow(e, false, false, 1 / 60);
    expect(jumpNow(e, true, false, 1 / 60)).toBe(false); // forgotten
  });
});

describe('crouch and sprint', () => {
  it('crouched, the player fits under a 1.2 m overhang; standing it stops them; under it they stay down', () => {
    const world = worldOf([box(0, 3, 2, 1, 1.2, 3)]);
    const p = new LocalPlayer(world);
    p.teleport(0, 0, 0, 0);
    run(p, 2, 1 / 60);
    expect(p.feet.z).toBeLessThan(2 - RADIUS + 0.03);
    p.teleport(0, 0, 0, 0);
    run(p, 0.4, 1 / 60, { keys: NONE, crouch: true });
    run(p, 1.8, 1 / 60, { crouch: true });
    expect(p.feet.z).toBeGreaterThan(2.3);
    expect(p.feet.z).toBeLessThan(3.8);
    // let go of C under it: still crouched
    run(p, 0.3, 1 / 60, { keys: NONE });
    expect(p.isCrouched).toBe(true);
    // out the far side, up again
    run(p, 3, 1 / 60, { crouch: false });
    run(p, 0.2, 1 / 60, { keys: NONE });
    expect(p.isCrouched).toBe(false);
  });

  it('Shift sprints at about 5 m/s, crouching is slow, and the view widens a little only while sprinting', () => {
    const p = new LocalPlayer(worldOf());
    p.teleport(0, 0, -30, 0);
    run(p, 1, 1 / 60, { sprint: true });
    expect(p.speed).toBeGreaterThan(SPRINT_SPEED * 0.95);
    expect(p.sprinting).toBe(true);
    p.teleport(0, 0, -30, 0);
    run(p, 1, 1 / 60);
    expect(p.speed).toBeCloseTo(WALK_SPEED, 1);
    expect(p.sprinting).toBe(false);
    p.teleport(0, 0, -30, 0);
    run(p, 1, 1 / 60, { crouch: true, sprint: true });
    expect(p.speed).toBeCloseTo(CROUCH_SPEED, 1);
    expect(fovTarget(75, true, false)).toBeGreaterThan(75);
    expect(fovTarget(75, true, false)).toBeLessThanOrEqual(81);
    expect(fovTarget(75, true, true)).toBe(75);
  });
});

describe('ladders', () => {
  // a ladder against a 3 m platform
  const ladder: LadderSpec = {
    id: 'test',
    x: 0,
    z: -0.35,
    yaw: 0,
    halfWidth: 0.25,
    bottomY: 0,
    topY: 3,
    exit: { x: 0, y: 3, z: 0.6 },
  };
  const platform = box(0, 2, 2, 2, 0, 3);

  it('the pure rules: walking at the rungs grabs it, walking past or away does not; W climbs, S comes down, off at both ends', () => {
    const toward = { x: 0, z: 1 };
    expect(findMount([ladder], { x: 0, y: 0, z: -0.7 }, toward)?.from).toBe('bottom');
    expect(findMount([ladder], { x: 0, y: 0, z: -0.7 }, { x: 0, z: -1 })).toBeNull();
    expect(findMount([ladder], { x: 0, y: 0, z: -1.5 }, toward)).toBeNull();
    expect(findMount([ladder], { x: 1, y: 0, z: -0.5 }, toward)).toBeNull();
    expect(findMount([ladder], { x: 0, y: 0, z: -0.7 }, { x: 0, z: 0 })).toBeNull();
    expect(findMount([ladder], { x: 0, y: 3, z: 0.5 }, { x: 0, z: -1 })?.from).toBe('top');
    expect(climbStep(ladder, 1, 1, 0.5)).toEqual({ y: 1.85, off: null });
    expect(climbStep(ladder, 2.9, 1, 0.5)).toEqual({ y: 3, off: 'top' });
    expect(climbStep({ ...ladder, exit: null }, 2.9, 1, 0.5)).toEqual({ y: 3, off: null });
    expect(climbStep(ladder, 0.1, -1, 0.5)).toEqual({ y: 0, off: 'bottom' });
  });

  it('walk into it, climb to the top, step off onto the platform; back over the edge, down, off at the bottom', () => {
    const p = new LocalPlayer(worldOf([platform], { ladders: [ladder] }));
    p.teleport(0, 0, -1.5, 0);
    run(p, 0.6, 1 / 60);
    expect(p.mode).toBe('climb');
    run(p, 2.1, 1 / 60);
    // up, over the top, on the platform
    run(p, 0.6, 1 / 60, { keys: NONE });
    expect(p.mode).toBe('walk');
    expect(p.feet.y).toBeCloseTo(3, 2);
    expect(p.feet.z).toBeGreaterThan(0.3);
    // back toward the edge (S, facing away from the ladder side): onto the ladder from the top
    p.yaw = 0;
    run(p, 0.8, 1 / 60, { keys: { ...NONE, back: true } });
    expect(p.mode).toBe('climb');
    run(p, 0.6, 1 / 60, { keys: NONE });
    run(p, 3, 1 / 60, { keys: { ...NONE, back: true } });
    expect(p.mode).toBe('walk');
    expect(p.feet.y).toBe(0);
  });

  it('Space lets go mid-climb: a hop back off it, down to the floor', () => {
    const p = new LocalPlayer(worldOf([platform], { ladders: [ladder] }));
    p.teleport(0, 0, -1, 0);
    run(p, 1.2, 1 / 60);
    expect(p.mode).toBe('climb');
    expect(p.feet.y).toBeGreaterThan(0.5);
    p.jump();
    run(p, 1.5, 1 / 60, { keys: NONE });
    expect(p.mode).toBe('walk');
    expect(p.feet.y).toBe(0);
    expect(p.feet.z).toBeLessThan(-0.4);
  });

  it('the rebuilt water tower (meta.ladder with a catwalk): up the ladder, onto the catwalk, round it inside its rail, and down again', () => {
    const rebuilt: ModuleShape = {
      bbox: { min: [-1.5, 0, -1.5], max: [1.5, 4.25, 1.5] },
      meta: {
        ladder: {
          bottom: { x: 1.48, y: 0, z: 0 },
          top: { x: 1.48, y: 2, z: 0 },
          standBottom: { x: 1.83, y: 0, z: 0 },
          standTop: { x: 1.22, y: 2, z: 0 },
          width: 0.4,
          platform: { kind: 'ring', r0: 0.97, r1: 1.5, y: 2, rail: 1 },
        },
      },
    };
    const { world, plan } = worldFor('tower', undefined, (key) =>
      key === 'tower/waterTower' ? rebuilt : moduleDefFromDisk(key),
    );
    const l = plan.ladders![0]!;
    expect(l.exit).not.toBeNull();
    expect(l.yaw).toBeCloseTo(-Math.PI / 2, 6); // facing -x, toward the rungs
    const stepOff = l.exit!;
    for (const o of plan.solids) {
      if (o.y1 <= stepOff.y + 0.3 || o.y0 >= stepOff.y + 1.6) continue;
      const [dx, dz] = [stepOff.x - o.x, stepOff.z - o.z];
      const [c, n] = [Math.cos(o.yaw), Math.sin(o.yaw)];
      const [u, v] = [Math.abs(dx * c - dz * n) - o.hx, Math.abs(dx * n + dz * c) - o.hz];
      expect(Math.hypot(Math.max(u, 0), Math.max(v, 0))).toBeGreaterThan(RADIUS - 0.01);
    }
    const p = new LocalPlayer(world);
    const f = { x: Math.sin(l.yaw), z: Math.cos(l.yaw) };
    p.teleport(l.x - f.x * 0.2, l.bottomY + 0.1, l.z - f.z * 0.2, l.yaw);
    run(p, 0.5, 1 / 60, { yaw: l.yaw });
    expect(p.mode).toBe('climb');
    run(p, 1.6, 1 / 60, { yaw: l.yaw });
    run(p, 0.6, 1 / 60, { keys: NONE });
    expect(p.mode).toBe('walk');
    expect(p.feet.y).toBeCloseTo(l.bottomY + 2, 2);
    // round the catwalk (a quarter turn each way): on it the whole time, never through the rail or
    // the tank
    const centre = { x: l.x + f.x * 1.83, z: l.z + f.z * 1.83 };
    let off = 0;
    for (let k = 1; k <= 8; k++) {
      const a = Math.atan2(-f.x, -f.z) + (k * Math.PI) / 8;
      const to = { x: centre.x + Math.sin(a) * 1.22, z: centre.z + Math.cos(a) * 1.22 };
      walkTo(p, to, 1 / 60, false, 3);
      const r = Math.hypot(p.feet.x - centre.x, p.feet.z - centre.z);
      if (Math.abs(p.feet.y - (l.bottomY + 2)) > 0.01 || r < 0.9 + RADIUS - 0.02 || r > 1.55) off++;
    }
    expect(off).toBe(0);
    // trying to walk off the outer edge: the rail holds
    p.yaw = Math.atan2(p.feet.x - centre.x, p.feet.z - centre.z);
    run(p, 1.5, 1 / 60, { sprint: true });
    expect(p.feet.y).toBeCloseTo(l.bottomY + 2, 2);
    // round the other half, back to the ladder's gap, and down
    for (let k = 9; k <= 16; k++) {
      const a = Math.atan2(-f.x, -f.z) + (k * Math.PI) / 8;
      walkTo(
        p,
        { x: centre.x + Math.sin(a) * 1.22, z: centre.z + Math.cos(a) * 1.22 },
        1 / 60,
        false,
        3,
      );
      expect(p.feet.y).toBeCloseTo(l.bottomY + 2, 2);
    }
    p.yaw = l.yaw + Math.PI;
    run(p, 1.4, 1 / 60, { keys: { ...NONE, forward: true } });
    expect(p.mode).toBe('climb');
    run(p, 2, 1 / 60, { keys: { ...NONE, back: true } });
    expect(p.mode).toBe('walk');
    expect(p.feet.y).toBeCloseTo(l.bottomY, 2);
  });

  it("the Tower roof's water tower has a ladder: climbable from the terrace to its top, and the tower itself is solid", () => {
    const { world, plan } = worldFor('tower');
    expect(plan.ladders?.length).toBe(1);
    const l = plan.ladders![0]!;
    // the kit's rebuilt tower publishes a catwalk to step off onto (the old one only went up to
    // look)
    const exit = l.exit;
    const p = new LocalPlayer(world);
    // in front of the ladder, facing it (the terrace's planters leave a narrow aisle behind the
    // climber)
    const back = { x: l.x - Math.sin(l.yaw) * 0.2, z: l.z - Math.cos(l.yaw) * 0.2 };
    p.teleport(back.x, l.bottomY + 0.2, back.z, l.yaw);
    expect(p.feet.y).toBeCloseTo(l.bottomY, 2);
    run(p, 0.8, 1 / 60, { yaw: l.yaw });
    expect(p.mode).toBe('climb');
    run(p, 3, 1 / 60, { yaw: l.yaw });
    if (exit) {
      expect(p.mode).toBe('walk');
      expect(p.feet.y).toBeCloseTo(exit.y, 2);
      // back over the edge onto the ladder (S toward it), then down
      p.yaw = l.yaw + Math.PI;
      run(p, 1.4, 1 / 60, { keys: { ...NONE, forward: true } });
    } else expect(p.feet.y).toBeCloseTo(l.topY, 3);
    run(p, 3, 1 / 60, { yaw: l.yaw, keys: { ...NONE, back: true } });
    expect(p.mode).toBe('walk');
    expect(p.feet.y).toBeCloseTo(l.bottomY, 2);
    // walking at the tower from its side stops at its legs
    const f = { x: Math.sin(l.yaw), z: Math.cos(l.yaw) };
    const centre = { x: l.x + f.x * 1.34, z: l.z + f.z * 1.34 };
    const q = new LocalPlayer(world);
    q.teleport(centre.x - f.z * 2.5, l.bottomY + 0.1, centre.z + f.x * 2.5, 0);
    run(q, 3, 1 / 60, { yaw: Math.atan2(f.z, -f.x) });
    expect(Math.hypot(q.feet.x - centre.x, q.feet.z - centre.z)).toBeGreaterThan(
      0.87 + RADIUS - 0.03,
    );
    expect(Math.hypot(q.feet.x - centre.x, q.feet.z - centre.z)).toBeLessThan(1.3);
  });
});
