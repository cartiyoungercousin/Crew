// A trip through its parts, with the real motion on the villa's street and stand-ins for the scene

import { describe, expect, it } from 'vitest';
import { Group, PerspectiveCamera } from 'three';
import type { HouseActor } from '../agents/HouseActor';
import type { Rider } from '../agents/rider';
import { AgentDrives, type DrivesHost } from './AgentDrives';
import type { AgentCar, Driving } from './Driving';
import { planBack, planTrip, type Free } from './agentRoute';
import { carAt, carPasses, driveCar, type CarInput, type Disc } from './carMotion';
import { drivingWorld, spec } from './drivingFixture.testutil';

const f = drivingWorld('villa', { garagesOpen: true });

function body(): HouseActor {
  const group = new Group();
  new Group().add(group);
  return {
    group,
    body: new Group(),
    metrics: { seatY: 0.3 },
    isAnimal: false,
    stance: 'stand',
    yaw: 0,
    armLength: () => 0.5,
    armJoint: () => null,
    hasLibraryClip: () => false,
    place(x: number, y: number, z: number) {
      group.position.set(x, y, z);
    },
    setStance(s: string) {
      (this as { stance: string }).stance = s;
    },
    playRef() {},
    playCustom() {},
    setFade() {},
    releaseHands() {},
    plantFeet() {},
    reach() {},
  } as unknown as HouseActor;
}

function setUp() {
  const car = spec('carSports');
  const spot = f.spots.find((p) => p.outdoors)!;
  const home = { x: f.frame.x + spot.x, y: -0.3, z: f.frame.z + spot.z, yaw: 0 };
  const me = {
    uid: 'red',
    itemId: 'carSports',
    spec: car,
    home,
    state: carAt(home.x, home.z, home.y, home.yaw),
    shownY: home.y,
    pitch: 0,
    roll: 0,
    leanPitch: 0,
    leanRoll: 0,
    away: false,
  };
  const s = {
    car: me,
    agent: false,
    current: null as string | null,
    owner: null as { x: number; y: number; z: number; driving: boolean } | null,
    seen: true,
    spotTaken: false,
    said: [] as string[],
    idle: [
      { id: 'mika', hands: true, small: false, level: 0, x: 20, z: 5 },
      { id: 'pip', hands: true, small: true, level: 0, x: 21, z: 5 },
    ],
    sent: [] as Rider[],
    asked: 0,
  };
  const free: Free = (x, z, yaw, m) =>
    carPasses(f.world, { ...car, hx: car.hx + m, hz: car.hz + m }, { x, z, yaw }, -0.3, -0.3);
  const settle = (): void => {
    me.state = carAt(home.x, home.z, home.y, home.yaw);
    me.away = false;
  };
  const driving = {
    onAsk: null as Driving['onAsk'],
    agentCar: (uid: string) => (uid === 'red' ? (me as AgentCar) : null),
    agentHas: () => s.agent,
    drivenBy: () => s.current === 'red',
    agentChoices: () => (me.away || s.agent || s.current ? [] : [me]),
    agentTrip: () => planTrip(home, car, free),
    agentWayBack: () => planBack(me.state, home, car, free),
    agentDoor: (_: string, other: boolean) => ({
      x: me.state.x + (other ? 1.4 : -1.4),
      y: -0.3,
      z: me.state.z,
    }),
    agentTake: () => (s.agent || s.current ? false : (s.agent = true)),
    agentIdle: () => undefined,
    agentDrop: (_: string, back = false) => {
      s.agent = false;
      me.state.v = 0;
      if (back && !s.spotTaken) settle();
      return !me.away;
    },
    agentDrive: (_: string, input: CarInput, people: readonly Disc[], dt: number) => {
      f.world.people = people;
      const r = driveCar(me.state, input, car, f.world, dt);
      if (Math.abs(me.state.v) > 0.02) me.away = true;
      return r;
    },
    agentNudge: (_: string, from: { x: number; z: number }, k: number) => {
      me.state.x = from.x + (home.x - from.x) * k;
      me.state.z = from.z + (home.z - from.z) * k;
    },
    movingThings: () => [],
    people: () => [],
    updateDoors: () => false,
  };
  const camera = new PerspectiveCamera(60, 1, 0.1, 500);
  const host: DrivesHost = {
    driving: () => driving as unknown as Driving,
    idleAgents: () => s.idle,
    sendRider: (r) => {
      s.sent.push(r);
      return true;
    },
    nameOf: () => 'Mika',
    tier: () => 'villa',
    hour: () => 14,
    night: () => 0,
    reduced: () => false,
    toLot: (x, z) => ({ x: x - f.frame.x, z: z - f.frame.z }),
    lotYaw: () => 0,
    owner: () => s.owner,
    camera: () => camera,
    sees: () => s.seen,
    map: () => false,
    say: (_, text) => s.said.push(text),
    wake: () => undefined,
  };
  const drives = new AgentDrives(host, () => 0.5);
  const actors = new Map<Rider, HouseActor>();
  const run = (seconds: number, until: () => boolean = () => false, on = true): boolean => {
    for (let t = 0; t < seconds; t += 1 / 30) {
      if (until()) return true;
      drives.update(1 / 30, on);
      for (const r of actors.keys()) if (r.aboard) r.update(1 / 30);
    }
    return until();
  };
  const arrive = (): void => {
    for (const r of s.sent) {
      const a = body();
      if (r.arrive(a)) actors.set(r, a);
    }
  };
  const part = (): string | undefined => (drives.describe().trips as { part: string }[])[0]?.part;
  const isHome = (): boolean =>
    !me.away && !s.agent && me.state.x === home.x && me.state.z === home.z;
  return { s, drives, driving, run, arrive, part, isHome, me, camera, actors };
}

describe('a trip', () => {
  it('goes round the street and ends with the car in its spot and the riders beside it', () => {
    const t = setUp();
    expect(t.drives.devStart({ uid: 'red', driver: 'mika', passenger: 'pip' })).toBe(true);
    expect(t.s.sent.map((r) => [r.id, r.passenger])).toEqual([
      ['mika', false],
      ['pip', true],
    ]);
    t.run(2);
    expect(t.part()).toBe('walk');
    expect(t.s.agent).toBe(false);
    t.arrive();
    expect(t.run(5, () => t.part() === 'drive')).toBe(true);
    expect(t.run(20, () => t.me.state.x > 60)).toBe(true);
    // they sit where the car is
    for (const a of t.actors.values())
      expect(
        Math.hypot(a.group.position.x - t.me.state.x, a.group.position.z + 6 - t.me.state.z),
      ).toBeLessThan(1);
    expect(t.run(100, () => t.part() === undefined)).toBe(true);
    expect(t.isHome()).toBe(true);
    expect(t.s.sent.every((r) => r.over && !r.outside)).toBe(true);
  });

  it('starts by itself, once, and only with somebody free', () => {
    const t = setUp();
    t.s.idle = [];
    t.run(200);
    expect(t.s.sent).toHaveLength(0);
    t.s.idle = [{ id: 'mika', hands: true, small: false, level: 0, x: 20, z: 5 }];
    expect(t.run(200, () => t.part() !== undefined)).toBe(true);
    t.run(40);
    expect((t.drives.describe().trips as unknown[]).length).toBe(1);
  });
});

describe('real work and the owner', () => {
  it('called back at every part, the car is home and the agent out of it', () => {
    for (const [name, ready] of [
      ['getting in', (t: ReturnType<typeof setUp>) => t.part() === 'board'],
      ['seated', (t) => t.part() === 'drive'],
      ['pulling out', (t) => t.me.state.z < 13],
      ['on the street', (t) => t.me.state.x > 50],
      ['round the island', (t) => t.me.state.x > 150],
    ] as [string, (t: ReturnType<typeof setUp>) => boolean][]) {
      const t = setUp();
      t.s.owner = { x: 25, y: -0.3, z: -5, driving: false };
      t.drives.devStart({ uid: 'red', driver: 'mika' });
      t.run(0.2);
      t.arrive();
      expect(
        t.run(60, () => ready(t)),
        name,
      ).toBe(true);
      t.s.sent[0]!.callHome();
      expect(
        t.run(70, () => t.part() === undefined),
        name,
      ).toBe(true);
      expect(t.isHome(), name).toBe(true);
      expect(t.s.sent[0]!.over, name).toBe(true);
    }
  });

  it('is simply home when the owner can see neither the car nor its spot', () => {
    const t = setUp();
    t.drives.devStart({ uid: 'red', driver: 'mika' });
    t.run(0.2);
    t.arrive();
    t.run(60, () => t.me.state.x > 70);
    t.s.owner = { x: 25, y: 0, z: 40, driving: false };
    t.s.seen = false;
    t.s.sent[0]!.callHome();
    expect(t.run(2, () => t.part() === undefined)).toBe(true);
    expect(t.isHome()).toBe(true);
    // with the user watching it drives
    const u = setUp();
    u.drives.devStart({ uid: 'red', driver: 'mika' });
    u.run(0.2);
    u.arrive();
    u.run(60, () => u.me.state.x > 70);
    u.s.owner = { x: 72, y: -0.3, z: 5, driving: false };
    u.s.sent[0]!.callHome();
    u.run(2);
    expect(u.me.away).toBe(true);
  });

  it('the owner takes the car first, or asks for it back', () => {
    // beside it before the agent is there
    const near = setUp();
    near.drives.devStart({ uid: 'red', driver: 'mika' });
    near.s.owner = { x: near.me.home.x + 1.5, y: -0.3, z: near.me.home.z, driving: false };
    near.run(0.2);
    expect(near.part()).toBeUndefined();
    expect(near.s.sent[0]!.over).toBe(true);
    // while the agent sits in it: theirs at once
    const t = setUp();
    t.drives.devStart({ uid: 'red', driver: 'mika' });
    t.run(0.2);
    t.arrive();
    t.run(0.5);
    expect(t.driving.onAsk!('red')).toBe(true);
    expect(t.part()).toBeUndefined();
    expect(t.s.sent[0]!.over).toBe(true);
    expect(t.isHome()).toBe(true);
    // out on the street: the agent brings it back
    const u = setUp();
    u.drives.devStart({ uid: 'red', driver: 'mika' });
    u.run(0.2);
    u.arrive();
    u.run(60, () => u.me.state.x > 45);
    expect(u.driving.onAsk!('red')).toBe(false);
    expect(u.s.said).toHaveLength(1);
    expect(u.run(70, () => u.part() === undefined)).toBe(true);
    expect(u.isHome()).toBe(true);
    // and nobody borrows one for a while
    u.run(200);
    expect(u.s.sent).toHaveLength(1);
  });

  it('build mode and leaving the house end it with the car in its spot', () => {
    const t = setUp();
    t.drives.devStart({ uid: 'red', driver: 'mika' });
    t.run(0.2);
    t.arrive();
    t.run(60, () => t.me.state.x > 45);
    t.run(0.05, undefined, false);
    expect(t.part()).toBeUndefined();
    expect(t.isHome()).toBe(true);
    expect(t.s.sent[0]!.over).toBe(true);
  });

  it('the driver is gone and something stands in its spot: the car is put back when the spot is free', () => {
    const t = setUp();
    t.drives.devStart({ uid: 'red', driver: 'mika' });
    t.run(0.2);
    t.arrive();
    t.run(60, () => t.me.state.x > 60);
    t.s.spotTaken = true;
    t.s.sent[0]!.stop();
    t.run(1);
    expect(t.part()).toBeUndefined();
    expect(t.me.away).toBe(true);
    t.s.spotTaken = false;
    t.s.owner = { x: 25, y: 0, z: 40, driving: false };
    t.s.seen = false;
    expect(t.run(5, () => t.isHome())).toBe(true);
  });

  it('blocked for long they get out and walk home, and the car is put back when nobody looks', () => {
    const t = setUp();
    t.drives.devStart({ uid: 'red', driver: 'mika' });
    t.run(0.2);
    t.arrive();
    t.run(60, () => t.me.state.x > 60);
    t.s.owner = { x: t.me.state.x + 12, y: -0.3, z: 2, driving: false };
    expect(t.run(10, () => t.me.state.v === 0)).toBe(true);
    expect(t.run(30, () => t.part() === undefined)).toBe(true);
    expect(t.s.sent[0]!.outside).toBe(true);
    expect(t.me.away).toBe(true);
    t.run(5);
    expect(t.me.away).toBe(true);
    t.s.owner = { x: 25, y: 0, z: 40, driving: false };
    t.s.seen = false;
    expect(t.run(5, () => t.isHome())).toBe(true);
  });
});
