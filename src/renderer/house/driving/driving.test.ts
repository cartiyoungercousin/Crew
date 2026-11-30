// Driving, on the shipped houses

import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { TierId } from '@shared/home/blueprint';
import type { ParkingSpot } from '@shared/home/parking';
import { TIERS, catalogItems } from '../player/collisionFixture.testutil';
import { VEHICLE_POINTS } from '../world/catalog/models/vehicles';
import {
  CLEARANCE,
  boxContact,
  carAt,
  carFree,
  discContact,
  driveCar,
  exitSpot,
  steerLimit,
  wheelGround,
  type Box,
  type CarInput,
  type CarState,
  type DriveWorld,
} from './carMotion';
import { carSpecOf, type CarSpec } from './carSpecs';
import { drivingWorld, spec, type DrivingFixture } from './drivingFixture.testutil';

const GO: CarInput = { throttle: 1, steer: 0, handbrake: false };
const rng = (seed: number) => (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};

function plain(boxes: Box[] = [], ground: DriveWorld['ground'] = () => 0): DriveWorld {
  return {
    boxes: () => boxes,
    discs: () => [],
    ground,
    bounds: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 },
  };
}

function run(
  s: CarState,
  input: CarInput,
  car: CarSpec,
  world: DriveWorld,
  seconds: number,
  fps = 60,
): CarState {
  for (let i = 0; i < Math.round(seconds * fps); i++) driveCar(s, input, car, world, 1 / fps);
  return s;
}

function depth(f: DrivingFixture, car: CarSpec, s: CarState): number {
  let worst = 0;
  for (const b of f.world.boxes(s.x, s.z, 6)) {
    if (b.y1 <= s.y + CLEARANCE || b.y0 >= s.y + car.height) continue;
    worst = Math.max(worst, boxContact(s, car, b)?.depth ?? 0);
  }
  return worst;
}

const cars = catalogItems.filter((c) => c.category === 'car');

describe('the vehicles', () => {
  it('drives every vehicle of the catalog, each with a seat, lamps and a footprint', () => {
    expect(cars.length).toBeGreaterThanOrEqual(13);
    for (const c of cars) {
      const s = carSpecOf(c);
      expect(s, c.id).not.toBeNull();
      expect(VEHICLE_POINTS[c.id], c.id).toBeDefined();
      expect(s!.wheelbase, c.id).toBeLessThan(s!.hz * 2);
      expect(s!.max, c.id).toBeLessThanOrEqual(15);
    }
  });
});

describe('how a car moves', () => {
  const car = spec('carSedan');

  it('pulls away, tops out, coasts to a stop and brakes much harder than it coasts', () => {
    const world = plain();
    const s = run(carAt(0, 0, 0, 0), GO, car, world, 1);
    expect(s.v).toBeGreaterThan(3);
    expect(s.v).toBeLessThan(5);
    run(s, GO, car, world, 20);
    expect(s.v).toBeGreaterThan(car.max * 0.97);
    expect(s.v).toBeLessThanOrEqual(car.max);
    expect(s.x).toBeCloseTo(0, 6);
    const coast = { ...s };
    const brake = { ...s };
    const z = s.z;
    run(coast, { ...GO, throttle: 0 }, car, world, 1);
    run(brake, { ...GO, throttle: -1 }, car, world, 1);
    expect(coast.v).toBeGreaterThan(car.max * 0.6);
    expect(brake.v).toBeLessThan(car.max - 8);
    run(brake, { ...GO, throttle: 0, hold: true }, car, world, 1);
    expect(brake.v).toBe(0);
    expect(brake.z - z).toBeLessThan(9);
    run(coast, { ...GO, throttle: 0 }, car, world, 8);
    expect(coast.v).toBe(0);
  });

  it('brakes to a stop before it goes into reverse, and reverses slowly', () => {
    const world = plain();
    const s = run(carAt(0, 0, 0, 0), GO, car, world, 2);
    let stopped = false;
    for (let i = 0; i < 300; i++) {
      driveCar(s, { ...GO, throttle: -1 }, car, world, 1 / 60);
      if (Math.abs(s.v) < 0.2) stopped = true;
      if (s.v < -0.2) expect(stopped).toBe(true);
    }
    expect(s.v).toBeLessThan(-2);
    expect(s.v).toBeGreaterThanOrEqual(-car.reverse);
  });

  it('turns left with A and right with D, less the faster it goes', () => {
    const world = plain();
    const left = run(carAt(0, 0, 0, 0), { ...GO, steer: 1 }, car, world, 1.5);
    const right = run(carAt(0, 0, 0, 0), { ...GO, steer: -1 }, car, world, 1.5);
    // yaw 0 looks along +z, the driver's left is +x
    expect(left.yaw).toBeGreaterThan(0.2);
    expect(left.x).toBeGreaterThan(0.2);
    expect(right.x).toBeCloseTo(-left.x, 6);
    expect(steerLimit(0, car.wheelbase)).toBeGreaterThan(steerLimit(8, car.wheelbase) * 2.5);
    for (const v of [3, 6, 9, 12]) {
      // the sideways push in the tightest turn stays about half a g
      const side = ((v * v) / car.wheelbase) * Math.tan(steerLimit(v, car.wheelbase));
      expect(side).toBeLessThanOrEqual(5.6);
    }
    // standing still, the wheels turn and the car does not
    const still = run(
      carAt(0, 0, 0, 0.4),
      { throttle: 0, steer: 1, handbrake: false },
      car,
      world,
      1,
    );
    expect(still.yaw).toBe(0.4);
    expect(still.steer).toBeGreaterThan(0.4);
  });

  it('turns the other way in reverse, like a car', () => {
    const s = run(carAt(0, 0, 0, 0), { throttle: -1, steer: 1, handbrake: false }, car, plain(), 2);
    expect(s.z).toBeLessThan(0);
    expect(s.yaw).toBeLessThan(-0.1);
  });

  it('slides with the handbrake and stops with it', () => {
    const world = plain();
    const drift = run(carAt(0, 0, 0, 0), GO, car, world, 4);
    const grip = { ...drift };
    let slid = 0;
    for (let i = 0; i < 30; i++) {
      driveCar(drift, { ...GO, throttle: 0, steer: 1, handbrake: true }, car, world, 1 / 60);
      slid = Math.max(slid, Math.abs(drift.slip));
    }
    let held = 0;
    for (let i = 0; i < 30; i++) {
      driveCar(grip, { ...GO, throttle: 0, steer: 1 }, car, world, 1 / 60);
      held = Math.max(held, Math.abs(grip.slip));
    }
    expect(slid).toBeGreaterThan(held * 1.8);
    run(drift, { throttle: 0, steer: 0, handbrake: true }, car, world, 3);
    expect(drift.v).toBe(0);
    expect(drift.slip).toBe(0);
  });

  it('drives the same at 20, 60 and 144 frames a second', () => {
    const world = plain();
    const ends = [20, 60, 144].map((fps) => {
      const s = carAt(0, 0, 0, 0.3);
      run(s, GO, car, world, 3, fps);
      run(s, { ...GO, steer: 1 }, car, world, 2, fps);
      run(s, { throttle: -1, steer: -1, handbrake: false }, car, world, 1, fps);
      return s;
    });
    for (const s of ends) {
      expect(Math.hypot(s.x - ends[1]!.x, s.z - ends[1]!.z)).toBeLessThan(0.15);
      expect(Math.abs(s.yaw - ends[1]!.yaw)).toBeLessThan(0.02);
      expect(Math.abs(s.v - ends[1]!.v)).toBeLessThan(0.1);
    }
  });

  it('never leaps after the window was hidden', () => {
    const s = run(carAt(0, 0, 0, 0), GO, car, plain(), 5);
    const z = s.z;
    driveCar(s, GO, car, plain(), 30);
    expect(s.z - z).toBeLessThan(4);
  });
});

describe('what a car runs into', () => {
  const wall = (over: Partial<Box> = {}): Box => ({
    x: 0,
    z: 30,
    hx: 20,
    hz: 0.075,
    yaw: 0,
    y0: 0,
    y1: 3,
    ...over,
  });

  it('knows how deep two boxes, and a box and a person, are in each other', () => {
    const car = { hx: 1, hz: 2 };
    expect(boxContact({ x: 0, z: 0, yaw: 0 }, car, wall({ z: 2.05 }))).toMatchObject({ nz: -1 });
    expect(boxContact({ x: 0, z: 0, yaw: 0 }, car, wall({ z: 2.05 }))!.depth).toBeCloseTo(0.025, 6);
    expect(boxContact({ x: 0, z: 0, yaw: 0 }, car, wall({ z: 2.1 }))).toBeNull();
    // turned 45 degrees its corner reaches further
    expect(boxContact({ x: 0, z: 0, yaw: Math.PI / 4 }, car, wall({ z: 2.1 }))).not.toBeNull();
    expect(discContact({ x: 0, z: 0, yaw: 0 }, car, { x: 1.2, z: 0, r: 0.3 })!.depth).toBeCloseTo(
      0.1,
      6,
    );
    expect(discContact({ x: 0, z: 0, yaw: 0 }, car, { x: 1.25, z: 2.25, r: 0.3 })).toBeNull();
    expect(discContact({ x: 0, z: 0, yaw: 0 }, car, { x: 0.8, z: 0, r: 0.3 })!.depth).toBeCloseTo(
      0.5,
      6,
    );
  });

  it('stops at a thin wall at full speed whatever the frame rate, with every vehicle', () => {
    for (const c of cars)
      for (const fps of [4, 10, 60, 144]) {
        const car = carSpecOf(c)!;
        const w = wall();
        const world = plain([w]);
        const s = carAt(0, 0, 0, 0);
        for (let i = 0; i < fps * 12; i++) {
          driveCar(s, GO, car, world, 1 / fps);
          expect(s.z + car.hz, `${c.id} at ${fps}`).toBeLessThanOrEqual(w.z - w.hz + 0.002);
        }
        expect(s.z + car.hz, c.id).toBeGreaterThan(w.z - w.hz - 0.06);
      }
  });

  it('scrapes along a wall it meets at a slant and does not stick to it', () => {
    const car = spec('carSedan');
    const world = plain([wall()]);
    const s = run(carAt(-15, 24, 0, 1.1), GO, car, world, 4.5);
    // it turned along the wall and kept going
    expect(s.yaw).toBeCloseTo(Math.PI / 2, 1);
    expect(s.x).toBeGreaterThan(4);
    expect(s.v).toBeGreaterThan(4);
    expect(depthOf(s, car, wall())).toBeLessThan(0.002);
    // met steeply it stops the car
    const hard = run(carAt(-15, 20, 0, 0.3), GO, car, world, 5);
    expect(Math.abs(hard.v)).toBeLessThan(1);
    // and steers away from it again, forward or back
    for (const throttle of [1, -1]) {
      const away = run({ ...s }, { throttle: 0, steer: 0, handbrake: true }, car, world, 3);
      const z = away.z;
      run(away, { throttle, steer: 1, handbrake: false }, car, world, 3);
      expect(away.z).toBeLessThan(z - 1);
    }
  });

  it('stops at an edge: a pit, a pool, a deck higher than a wheel climbs', () => {
    const car = spec('carSedan');
    for (const far of [null, -2, 0.3]) {
      const world = plain([], (_x, z) => (z > 10 ? far : 0));
      const s = run(carAt(0, 0, 0, 0), GO, car, world, 5);
      expect(s.z, String(far)).toBeLessThan(10);
      expect(wheelGround(world, car, s, s.wheels)).not.toBeNull();
      run(s, { throttle: -1, steer: 0, handbrake: false }, car, world, 2);
      expect(s.z).toBeLessThan(7);
    }
  });

  it('may only leave what it already touches', () => {
    const car = spec('carSedan');
    const inside = wall({ z: car.hz - 0.1 });
    const world = plain([inside]);
    const s = run(carAt(0, 0, 0, 0), GO, car, world, 1);
    expect(s.z).toBeLessThanOrEqual(1e-6);
    run(s, { throttle: -1, steer: 0, handbrake: false }, car, world, 1.5);
    expect(s.z).toBeLessThan(-1);
  });

  it('stops for somebody standing in the road', () => {
    const car = spec('carSports');
    const world: DriveWorld = {
      ...plain(),
      discs: () => [{ x: 0.3, z: 25, r: 0.3, y0: 0, y1: 1.7 }],
    };
    const s = run(carAt(0, 0, 0, 0), GO, car, world, 4);
    expect(discContact(s, car, { x: 0.3, z: 25, r: 0.299 })).toBeNull();
  });
});

function depthOf(s: CarState, car: CarSpec, b: Box): number {
  return boxContact(s, car, b)?.depth ?? 0;
}

const worlds = new Map<TierId, DrivingFixture>();
const at = (tier: TierId): DrivingFixture => {
  let f = worlds.get(tier);
  if (!f) worlds.set(tier, (f = drivingWorld(tier, { garagesOpen: true })));
  return f;
};

/** A spot's car as it stands parked */
function parked(f: DrivingFixture, p: ParkingSpot): CarState {
  return carAt(f.frame.x + p.x, f.frame.z + p.z, p.outdoors ? -0.3 : 0, (p.rot * Math.PI) / 180);
}

/** The garages nobody can drive out of */
const shutIn = (f: DrivingFixture, p: ParkingSpot): boolean =>
  !p.outdoors && !f.plan.garages?.some((g) => g.roomId === p.roomId && g.toStreet);

const biggest = (p: ParkingSpot): CarSpec => spec(p.size === 'car' ? 'carElectricSuv' : 'moped');

function follow(
  f: DrivingFixture,
  car: CarSpec,
  s: CarState,
  points: { x: number; z: number }[],
  back: boolean,
  within = 0.6,
): boolean {
  for (const p of points) {
    let near = false;
    for (let i = 0; i < 60 * 25 && !near; i++) {
      const dx = p.x - s.x;
      const dz = p.z - s.z;
      if (Math.hypot(dx, dz) < within) near = true;
      let d = Math.atan2(dx, dz) + (back ? Math.PI : 0) - s.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const pace = Math.abs(s.v) < 2 ? 1 : 0;
      driveCar(
        s,
        {
          throttle: back ? -pace : pace,
          steer: Math.max(-1, Math.min(1, d * 3)) * (back ? -1 : 1),
          handbrake: false,
        },
        car,
        f.world,
        1 / 60,
      );
      expect(depth(f, car, s)).toBeLessThan(0.003);
    }
    if (!near) return false;
  }
  return true;
}

describe.each(TIERS)('%s', (tier) => {
  it('every parked vehicle stands free, with ground under its wheels', () => {
    const f = at(tier);
    expect(f.spots.length).toBeGreaterThan(0);
    for (const p of f.spots) {
      if (shutIn(f, p)) continue;
      const s = parked(f, p);
      expect(carFree(f.world, biggest(p), s, s.y), p.id).toBe(true);
    }
  });

  it('drives out of every spot to the street and back into it', () => {
    const f = at(tier);
    for (const p of f.spots) {
      if (shutIn(f, p)) continue;
      const car = biggest(p);
      const s = parked(f, p);
      const start = { x: s.x, z: s.z };
      // straight out the way that leads to the street, straight in again
      const back = Math.cos(s.yaw) > 0;
      expect(follow(f, car, s, [{ x: start.x, z: 0 }], back), `${p.id} out`).toBe(true);
      expect(follow(f, car, s, [start], !back, 0.35), `${p.id} back`).toBe(true);
      expect(s.y, p.id).toBeCloseTo(p.outdoors ? -0.3 : 0, 6);
    }
  }, 30_000);

  it('a car driven anyhow never ends inside anything, off the street or over a hole', () => {
    const f = at(tier);
    const r = rng(17 + TIERS.indexOf(tier));
    const starts: { s: CarState; car: CarSpec }[] = [];
    const pick = ['carElectricSuv', 'carSports', 'golfCart', 'bicycle', 'moped', 'carRaceFuture'];
    for (const p of f.spots) if (!shutIn(f, p)) starts.push({ s: parked(f, p), car: biggest(p) });
    // and from anywhere a car fits on the lot, the street and the turnaround
    while (starts.length < 22) {
      const car = spec(pick[Math.floor(r() * pick.length)]!);
      const lot = r() < 0.6;
      const s = carAt(
        lot ? r() * 40 : -20 + r() * 180,
        lot ? 5 + r() * 50 : -10 + r() * 20,
        -0.3,
        r() * Math.PI * 2,
      );
      if (carFree(f.world, car, s, s.y)) starts.push({ s, car });
    }
    let far = 0;
    for (const { s, car } of starts) {
      const from = { x: s.x, z: s.z };
      let input: CarInput = { ...GO };
      const fps = [8, 30, 60, 144][Math.floor(r() * 4)]!;
      for (let t = 0; t < 14; t += 1 / fps) {
        if (r() < 1.4 / fps)
          input = {
            throttle: r() < 0.72 ? 1 : -1,
            steer: r() < 0.4 ? 0 : r() < 0.5 ? 1 : -1,
            handbrake: r() < 0.12,
          };
        driveCar(s, input, car, f.world, 1 / fps);
        if (depth(f, car, s) > 0.003 || s.y < -0.31 || s.y > 0.2)
          throw new Error(
            `${tier}: ${car.id} in something at ${(s.x - f.frame.x).toFixed(2)}, ${(s.z - f.frame.z).toFixed(2)} (y ${s.y.toFixed(2)}, ${depth(f, car, s).toFixed(3)} deep)`,
          );
        const b = f.world.bounds;
        expect(s.x > b.minX && s.x < b.maxX && s.z > b.minZ && s.z < b.maxZ).toBe(true);
      }
      far = Math.max(far, Math.hypot(s.x - from.x, s.z - from.z));
    }
    expect(far).toBeGreaterThan(20);
  }, 40_000);

  it('whoever gets out stands on free ground beside the car, never behind a wall', () => {
    const f = at(tier);
    const r = rng(99 + TIERS.indexOf(tier));
    const world = f.collision;
    let boxedIn = 0;
    let tried = 0;
    const poses: { s: CarState; car: CarSpec }[] = f.spots
      .filter((p) => !shutIn(f, p))
      .map((p) => ({ s: parked(f, p), car: biggest(p) }));
    for (let i = 0; i < 400 && poses.length < 60; i++) {
      const car = spec(r() < 0.7 ? 'carSedan' : 'moped');
      const s = carAt(r() * 50 - 5, r() * 60 - 5, -0.3, r() * Math.PI * 2);
      if (carFree(f.world, car, s, s.y)) poses.push({ s, car });
    }
    for (const { s, car } of poses) {
      tried++;
      const from = new Vector3(s.x, s.y + 0.55, s.z);
      const spot = exitSpot(s, car, { x: -0.4, z: 0 }, (x, z) => {
        const g = world.groundHeight(x, z, s.y);
        if (g === null || Math.abs(g - s.y) >= 0.35 || world.overlaps(x, g, z)) return false;
        const dir = new Vector3(x - s.x, 0, z - s.z);
        return world.raycast(from, dir, dir.length()) === null;
      });
      if (!spot) {
        boxedIn++;
        continue;
      }
      const g = world.groundHeight(spot.x, spot.z, s.y)!;
      expect(world.overlaps(spot.x, g, spot.z)).toBe(false);
      // clear of the car itself, and close to it
      expect(discContact(s, car, { ...spot, r: 0.25 })).toBeNull();
      expect(Math.hypot(spot.x - s.x, spot.z - s.z)).toBeLessThan(6);
    }
    expect(tried).toBeGreaterThan(20);
    expect(boxedIn).toBe(0);
  }, 30_000);
});

describe('the garden gate', () => {
  it('a bike caught on the porch steps turns away from them', () => {
    const f = at('cabin');
    const car = spec('bicycle');
    // (where a ride really got stuck)
    for (const z of [2.6, 2.7, 2.77, 2.85]) {
      const s = carAt(f.frame.x + 21, f.frame.z + z, -0.3, 4.73);
      run(s, GO, car, f.world, 2);
      expect(Math.abs(s.v), `${z}`).toBeLessThan(0.1);
      for (let i = 0; i < 150; i++) {
        driveCar(s, { ...GO, steer: -1 }, car, f.world, 1 / 60);
        expect(depth(f, car, s)).toBeLessThan(0.003);
      }
      expect(s.yaw, `${z}`).toBeLessThan(4.2);
    }
  });

  it('lets a bike through that is not aimed at its middle', () => {
    for (const tier of ['cabin', 'cottage'] as const)
      for (const id of ['bicycle', 'moped'])
        for (const off of [-0.12, 0, 0.12])
          for (const turn of [-0.03, 0, 0.03]) {
            const f = at(tier);
            const car = spec(id);
            const s = carAt(f.frame.x + f.gateX + off, f.frame.z + 1.9, -0.3, Math.PI + turn);
            run(s, GO, car, f.world, 3);
            expect(s.z - f.frame.z, `${tier} ${id} ${off} ${turn}`).toBeLessThan(-2);
          }
  });
});

describe('a rider who corrects ten times a second', () => {
  it.each(['cabin', 'cottage'] as const)('gets a bike from its pad to the street (%s)', (tier) => {
    const f = at(tier);
    const pad = parked(
      f,
      f.spots.find((p) => p.size === 'bike')!,
    );
    // (the pad has its own way out through the fence)
    const way = [
      { x: pad.x, z: f.frame.z - 1.5 },
      { x: pad.x - 2, z: f.frame.z - 7 },
    ];
    for (const id of ['bicycle', 'moped'])
      for (const fps of [15, 30, 60, 144])
        for (const hold of [0.045, 0.09, 0.2]) {
          const car = spec(id);
          const s = parked(
            f,
            f.spots.find((p) => p.size === 'bike')!,
          );
          let k = 0;
          let input: CarInput = { throttle: 0, steer: 0, handbrake: false };
          let wait = 0;
          let stood = 0;
          for (let t = 0; t < 40 && s.z > f.frame.z - 2.5; t += 1 / fps) {
            wait -= 1 / fps;
            if (wait <= 0) {
              wait = hold;
              const dx = way[k]!.x - s.x;
              const dz = way[k]!.z - s.z;
              if (Math.hypot(dx, dz) < 0.55 && k < way.length - 1) k++;
              const d = Math.atan2(dx, dz) - s.yaw;
              const turn = Math.atan2(Math.sin(d), Math.cos(d));
              input = {
                throttle: Math.abs(s.v) < 3 ? 1 : 0,
                steer: Math.abs(turn) > 0.06 ? Math.sign(turn) : 0,
                handbrake: false,
              };
              stood = Math.abs(s.v) < 0.15 ? stood + hold : 0;
              if (stood > 0.8) {
                stood = 0;
                wait = 0.9;
                input = { throttle: -1, steer: -input.steer, handbrake: false };
              }
            }
            driveCar(s, input, car, f.world, 1 / fps);
            expect(depth(f, car, s)).toBeLessThan(0.003);
          }
          expect(s.z - f.frame.z, `${id} at ${fps} fps, keys every ${hold} s`).toBeLessThan(-2.4);
        }
  });
});

describe('garage doors and the drawbridge', () => {
  it('a garage door that is down holds the car in and out', () => {
    const f = drivingWorld('villa');
    const car = spec('carSedan');
    const bay = f.spots.find((p) => !p.outdoors)!;
    const s = parked(f, bay);
    run(s, GO, car, f.world, 4);
    expect(s.z - car.hz).toBeGreaterThan(f.frame.z + 6);
    const out = carAt(s.x, f.frame.z + 3, -0.3, 0);
    run(out, GO, car, f.world, 4);
    expect(out.z + car.hz).toBeLessThan(f.frame.z + 6);
    for (const g of f.plan.garages!) f.collision.setGate(g.id, false);
    run(s, GO, car, f.world, 3);
    expect(s.z).toBeLessThan(f.frame.z);
  });

  it('the villa and the estate open onto the street, the castle onto its inner ward', () => {
    const open = (tier: TierId): boolean[] => at(tier).plan.garages!.map((g) => g.toStreet);
    expect(open('villa')).toEqual([true, true]);
    expect(open('estate')).toEqual([true, true, true, true]);
    expect(open('castle')).toEqual([false, false, false, false]);
    expect(open('cottage')).toEqual([]);
  });

  it('nobody drives into the castle, bridge up or down', () => {
    for (const gateOpen of [false, true]) {
      const f = drivingWorld('castle', { gateOpen });
      for (const id of ['carSedan', 'moped']) {
        const car = spec(id);
        const s = carAt(f.frame.x + f.gateX, f.frame.z + 1.9, -0.3, 0);
        if (!carFree(f.world, car, s, s.y)) s.z = 0;
        for (let i = 0; i < 60 * 8; i++) {
          driveCar(s, GO, car, f.world, 1 / 60);
          expect(depth(f, car, s)).toBeLessThan(0.003);
          expect(s.z + car.hz).toBeLessThan(f.frame.z + 9.6);
          expect(s.y).toBeGreaterThan(-0.31);
        }
        // and it can back away again
        const z = s.z;
        run(s, { throttle: -1, steer: 0, handbrake: false }, car, f.world, 3);
        expect(s.z).toBeLessThan(z - 1);
      }
    }
  });
});
