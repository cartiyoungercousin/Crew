// Agents at the wheel, on the shipped houses

import { describe, expect, it } from 'vitest';
import type { TierId } from '@shared/home/blueprint';
import type { ParkingSpot } from '@shared/home/parking';
import { isBike } from '@shared/home/catalogExtras';
import { TIERS, catalogItems } from '../player/collisionFixture.testutil';
import { AgentDriver, soonAt, type InTheRoad } from './agentDriver';
import { LANE, planBack, planTrip, type Free, type Route } from './agentRoute';
import { boxContact, carAt, carPasses, discContact, driveCar } from './carMotion';
import type { Box, CarState, Disc } from './carMotion';
import { carSpecOf, type CarSpec } from './carSpecs';
import { drivingWorld, spec, type DrivingFixture } from './drivingFixture.testutil';

const worlds = new Map<TierId, DrivingFixture>();
const at = (tier: TierId): DrivingFixture => {
  let f = worlds.get(tier);
  if (!f) worlds.set(tier, (f = drivingWorld(tier, { garagesOpen: true })));
  return f;
};
const shutIn = (f: DrivingFixture, p: ParkingSpot): boolean =>
  !p.outdoors && !f.plan.garages?.some((g) => g.roomId === p.roomId && g.toStreet);
const homeOf = (f: DrivingFixture, p: ParkingSpot): CarState =>
  carAt(f.frame.x + p.x, f.frame.z + p.z, p.outdoors ? -0.3 : 0, (p.rot * Math.PI) / 180);
const freeIn =
  (f: DrivingFixture, car: CarSpec, home: CarState): Free =>
  (x, z, yaw, m) =>
    carPasses(f.world, { ...car, hx: car.hx + m, hz: car.hz + m }, { x, z, yaw }, -0.3, home.y);
const NOBODY: InTheRoad = { people: [], moving: () => [] };
const vehicles = catalogItems.filter((c) => c.category === 'car');

interface Drive {
  s: CarState;
  driver: AgentDriver;
  t: number;
  blocked: number;
}

// Drive until `until` says so (or it is home, or it takes far too long).
function drive(
  f: DrivingFixture,
  car: CarSpec,
  d: Drive,
  road: InTheRoad,
  fps: number,
  until: (d: Drive) => boolean = () => false,
  most = 240,
  bodies = road.people,
): Drive {
  const end = d.t + most;
  f.world.people = bodies;
  while (!d.driver.done && d.t < end && !until(d)) {
    const r = driveCar(d.s, d.driver.step(d.s, road, 1 / fps), car, f.world, 1 / fps);
    if (r.blocked) d.blocked++;
    d.t += 1 / fps;
  }
  f.world.people = [];
  return d;
}

const begin = (
  route: Route,
  car: CarSpec,
  home: CarState,
  back?: (s: CarState) => Route | null,
): Drive => ({
  s: { ...home, wheels: [...home.wheels] },
  driver: new AgentDriver(route, car, back),
  t: 0,
  blocked: 0,
});

const off = (s: CarState, home: CarState): number => Math.hypot(s.x - home.x, s.z - home.z);
const turned = (s: CarState, home: CarState): number =>
  Math.abs(Math.atan2(Math.sin(s.yaw - home.yaw), Math.cos(s.yaw - home.yaw)));

describe.each(TIERS)('%s', (tier) => {
  it('every vehicle leaves every spot, goes round the street and is back in it, touching nothing', () => {
    const f = at(tier);
    let open = 0;
    for (const p of f.spots) {
      if (shutIn(f, p)) continue;
      open++;
      const home = homeOf(f, p);
      for (const c of vehicles) {
        if (isBike(c.tags) !== (p.size === 'bike')) continue;
        const car = carSpecOf(c)!;
        const what = `${tier} ${p.id} ${c.id}`;
        const route = planTrip(home, car, freeIn(f, car, home));
        expect(route, what).not.toBeNull();
        const d = begin(route!, car, home);
        let fastest = 0;
        let wrong = 0;
        const hits: unknown[] = [];
        let was = 0;
        drive(f, car, d, NOBODY, 30, ({ s, driver }) => {
          fastest = Math.max(fastest, Math.abs(s.v));
          if (d.blocked > was) hits.push([s.x, s.z, s.yaw, s.v, driver.leg]);
          was = d.blocked;
          // keeps to the right along the street
          if (driver.onStreet && s.x > 50 && s.x < 105 && Math.sin(s.yaw) * s.z < 1) wrong++;
          return false;
        });
        expect(d.driver.done, `${what} ${d.t} at ${d.s.x}, ${d.s.z}`).toBe(true);
        expect(d.blocked, `${what} ${JSON.stringify(hits)}`).toBe(0);
        expect(off(d.s, home), what).toBeLessThan(0.09);
        expect(turned(d.s, home), what).toBeLessThan(0.02);
        expect(fastest, what).toBeLessThan(7.2);
        expect(wrong, what).toBe(0);
        expect(d.t, what).toBeLessThan(120);
      }
    }
    expect(open).toBeGreaterThan(0);
  }, 120_000);

  it('called back at any moment it comes straight home, sooner than by the ring when it can turn', () => {
    const f = at(tier);
    for (const p of f.spots) {
      if (shutIn(f, p)) continue;
      const home = homeOf(f, p);
      for (const id of p.size === 'bike' ? ['bicycle', 'moped'] : ['carElectricSuv', 'carSports']) {
        const car = spec(id);
        const free = freeIn(f, car, home);
        const route = planTrip(home, car, free)!;
        for (const when of [0.3, 1.5, 3, 5, 9, 30]) {
          const what = `${tier} ${p.id} ${id} called after ${when} s`;
          const d = begin(route, car, home, (s) => planBack(s, home, car, free));
          drive(f, car, d, NOBODY, 30, (now) => now.t >= when);
          d.driver.callHome();
          drive(f, car, d, NOBODY, 30);
          expect(d.driver.done, `${what}: at ${d.s.x}, ${d.s.z}`).toBe(true);
          expect(d.blocked, what).toBe(0);
          expect(off(d.s, home), what).toBeLessThan(0.09);
          expect(turned(d.s, home), what).toBeLessThan(0.07);
          expect(d.t - when, what).toBeLessThan(when <= 3 ? 14 : 55);
          if (when === 9) expect(d.t - when, what).toBeLessThan(42);
        }
      }
    }
  }, 120_000);
});

function underWay(
  road: InTheRoad,
  seconds = 14,
  fps = 60,
): Drive & { f: DrivingFixture; home: CarState; car: CarSpec } {
  const f = at('villa');
  const home = homeOf(
    f,
    f.spots.find((p) => p.outdoors)!,
  );
  const car = spec('carSports');
  const d = begin(planTrip(home, car, freeIn(f, car, home))!, car, home);
  drive(f, car, d, road, fps, (now) => now.t >= seconds);
  return Object.assign(d, { f, home, car });
}
const person = (x: number, z: number): Disc => ({ x, z, r: 0.3, y0: -0.3, y1: 1.4 });

describe('who is in the road', () => {
  it('stops well short of somebody standing in the lane and goes on when they step aside', () => {
    for (const fps of [20, 60, 144]) {
      const d = underWay(NOBODY, 14, fps);
      expect(d.s.v).toBeGreaterThan(5);
      const who = person(d.s.x + 14, LANE + 0.6);
      const people = [who];
      const road = { people, moving: () => [] };
      drive(d.f, d.car, d, road, fps, () => false, 9);
      expect(d.s.v).toBe(0);
      expect(who.x - (d.s.x + d.car.hz)).toBeGreaterThan(0.8);
      expect(who.x - (d.s.x + d.car.hz)).toBeLessThan(3);
      expect(d.driver.held).toBe('person');
      expect(d.driver.waited).toBeGreaterThan(3);
      expect(d.blocked).toBe(0);
      people.length = 0;
      drive(d.f, d.car, d, road, fps);
      expect(d.driver.done).toBe(true);
      expect(off(d.s, d.home)).toBeLessThan(0.09);
    }
  });

  it('never touches somebody who jogs across right in front of it', () => {
    for (let k = 0; k < 14; k++) {
      const d = underWay(NOBODY);
      const who = person(d.s.x + 4 + k * 0.5, 7);
      const soon: [Disc, Disc] = [{ ...who }, { ...who }];
      const road = { people: [who, ...soon], moving: () => [] };
      let touched = 0;
      drive(
        d.f,
        d.car,
        d,
        road,
        60,
        ({ s }) => {
          // (who runs into its side, or into it while it brakes to a walk, is stopped by it)
          const z = who.z;
          who.z -= 3.4 / 60;
          if (discContact(s, d.car, who)) {
            if (Math.abs(s.v) > 1 && who.x > s.x + d.car.hz) touched++;
            who.z = z;
          }
          soonAt(who, 0, -3.4, soon);
          return false;
        },
        6,
        [who],
      );
      expect(touched, `${k}`).toBe(0);
    }
  });

  it('stops for somebody behind it while it backs out', () => {
    const f = at('villa');
    const home = homeOf(
      f,
      f.spots.find((p) => p.outdoors)!,
    );
    const car = spec('carSports');
    const who = person(home.x, home.z - car.hz - 2.2);
    const d = begin(planTrip(home, car, freeIn(f, car, home))!, car, home);
    drive(f, car, d, { people: [who], moving: () => [] }, 60, () => false, 8);
    expect(d.s.v).toBe(0);
    expect(discContact(d.s, car, who)).toBeNull();
    expect(off(d.s, home)).toBeLessThan(2);
  });

  it('stops behind another car, and for a garage door until it is up', () => {
    const d = underWay(NOBODY);
    const other: Box = {
      x: d.s.x + 16,
      z: LANE,
      hx: 1,
      hz: 2,
      yaw: Math.PI / 2,
      y0: -0.3,
      y1: 1.2,
    };
    const things = [other];
    const road = { people: [], moving: () => things };
    drive(d.f, d.car, d, road, 60, () => false, 9);
    expect(d.s.v).toBe(0);
    expect(boxContact(d.s, d.car, other)).toBeNull();
    expect(d.driver.held).toBe('thing');
    // the oncoming lane is none of its business
    other.z = -LANE;
    drive(d.f, d.car, d, road, 60, () => false, 4);
    expect(d.s.v).toBeGreaterThan(3);
  });

  it('has no way at all when a car stands across the drive', () => {
    const f = at('villa');
    const home = homeOf(
      f,
      f.spots.find((p) => p.outdoors)!,
    );
    const car = spec('carSports');
    f.collision.addGate(
      'car:other',
      {
        x: home.x,
        z: home.z - 5,
        hx: 1,
        hz: 2,
        yaw: Math.PI / 2,
        y0: -0.3,
        y1: 1.2,
        tag: 'furniture',
      },
      true,
    );
    expect(planTrip(home, car, freeIn(f, car, home))).toBeNull();
    f.collision.gates.delete('car:other');
    expect(planTrip(home, car, freeIn(f, car, home))).not.toBeNull();
    // nor from a bike leant across its pad
    expect(planTrip({ ...home, yaw: 1 }, car, () => true)).toBeNull();
  });
});
