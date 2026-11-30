// The agents borrow the user's cars and bikes (Crew House driving)

import { Euler, Frustum, Matrix4, Quaternion, Sphere, Vector3, type Camera } from 'three';
import type { TierId } from '@shared/home/blueprint';
import { Rider, type DoorPlace, type RideFrame, type RideHost } from '../agents/rider';
import { AgentDriver, soonAt, type InTheRoad } from './agentDriver';
import type { Route } from './agentRoute';
import {
  OWNERS_REACH,
  mayStart,
  mostTrips,
  nextTripIn,
  pickRiders,
  vehiclesToTry,
  type IdleAgent,
} from './agentTrips';
import type { Disc } from './carMotion';
import type { AgentCar, Driving, Place } from './Driving';
import { fitsSmall, ridePointsOf } from './ridePoints';

/** Standing for the same thing this long, the riders give up and walk home (s) */
const PATIENCE = 18;
const WALK_SECONDS = 60;
const COMPANY_SECONDS = 30;
const PARK_SECONDS = 0.7;
const OWNERS_REST = 420;
const NEAR = 12;

export interface DrivesHost {
  driving(): Driving | null;
  idleAgents(): IdleAgent[];
  sendRider(rider: Rider): boolean;
  nameOf(id: string): string;
  tier(): TierId | null;
  hour(): number;
  night(): number;
  reduced(): boolean;
  toLot(x: number, z: number): { x: number; z: number };
  lotYaw(): number;
  /** The walking user's feet (world), or null (the map). `driving`: at a wheel. */
  owner(): { x: number; y: number; z: number; driving: boolean } | null;
  camera(): Camera;
  // Is the line from the user's eyes to a point clear?
  sees(x: number, y: number, z: number): boolean;
  map(): boolean;
  say(title: string, text: string): void;
  wake(): void;
}

class Frame implements RideFrame {
  readonly matrix = new Matrix4();
  yaw = 0;
  pitch = 0;
  roll = 0;
  steer = 0;
  rolled = 0;
  roof = 0;
  constructor(readonly itemId: string) {}
}

interface Trip extends RideHost {
  uid: string;
  frame: Frame;
  driver: Rider;
  passenger: Rider | null;
  hands: AgentDriver | null;
  part: 'walk' | 'board' | 'drive' | 'park' | 'out';
  t: number;
  called: boolean;
  stuck: number;
  from: { x: number; z: number; yaw: number };
  route: Route;
  road: InTheRoad;
  doors: { driver: Place; passenger: Place | null };
}

const _q = new Quaternion();
const _tilt = new Quaternion();
const _e = new Euler(0, 0, 0, 'YXZ');
const _v = new Vector3();
const _one = new Vector3(1, 1, 1);

export class AgentDrives {
  private readonly trips: Trip[] = [];
  private readonly strays = new Set<string>();
  private wait: number;
  private strayClock = 0;
  private last: string | null = null;
  private peopleClock = 0;
  private people: Disc[] = [];
  // The people, and where the user will be in a moment: what a driver looks out for.
  private expected: Disc[] = [];
  private readonly ownerDisc: Disc = { x: 0, z: 0, r: 0.3, y0: 0, y1: 0 };
  private readonly ownerSoon: [Disc, Disc] = [{ ...this.ownerDisc }, { ...this.ownerDisc }];
  private wired: Driving | null = null;
  private readonly frustum = new Frustum();
  private readonly view = new Matrix4();
  private readonly ball = new Sphere(new Vector3(), 2.6);

  constructor(
    private readonly host: DrivesHost,
    private readonly random: () => number = Math.random,
  ) {
    this.wait = nextTripIn(true, random);
  }

  update(dt: number, on: boolean): void {
    const driving = this.host.driving();
    if (!driving) return;
    if (this.wired !== driving) {
      this.wired = driving;
      driving.onAsk = (uid) => this.ownerAsks(uid);
    }
    if (!on) {
      this.stopAll();
      return;
    }
    if (this.strays.size > 0) this.tendStrays(dt, driving);
    if (this.trips.length > 0) {
      this.lookRound(dt, driving);
      for (let i = this.trips.length - 1; i >= 0; i--) {
        const trip = this.trips[i] as Trip;
        if (this.step(trip, dt, driving)) continue;
        this.trips.splice(i, 1);
        this.wait = Math.max(this.wait, nextTripIn(false, this.random));
      }
      if (this.host.map() && this.trips.length > 0) driving.updateDoors(dt, null);
      this.host.wake();
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    const tier = this.host.tier();
    const ok =
      tier !== null &&
      mayStart({
        hour: this.host.hour(),
        reducedMotion: this.host.reduced(),
        out: this.trips.length + this.strays.size,
        most: mostTrips(tier),
      });
    // (nobody free, or no way out: look again in a while)
    this.wait = ok && this.begin(driving) ? nextTripIn(false, this.random) : 12;
  }

  private begin(
    driving: Driving,
    want: { uid?: string; driver?: string; passenger?: string } = {},
  ): boolean {
    const idle = this.host.idleAgents();
    if (idle.length === 0) return false;
    const taken = new Set(this.trips.map((t) => t.uid));
    const cars = vehiclesToTry(
      driving
        .agentChoices()
        .filter((c) => !taken.has(c.uid) && (want.uid === undefined || c.uid === want.uid)),
      want.uid === undefined ? this.host.owner() : null,
      this.last,
      this.random,
    );
    for (const car of cars) {
      const at = this.host.toLot(car.home.x, car.home.z);
      const seats = ridePointsOf(car.itemId).passenger ? 2 : 1;
      const riders = want.driver
        ? { driver: want.driver, passenger: want.passenger ?? null }
        : pickRiders(idle, at, seats, this.random, fitsSmall(car.itemId));
      if (!riders) continue;
      const door = driving.agentDoor(car.uid, false);
      const route = door && driving.agentTrip(car.uid);
      if (!door || !route) continue;
      const other = riders.passenger && seats > 1 ? driving.agentDoor(car.uid, true) : null;
      const trip = this.newTrip(driving, car, route, riders.driver, riders.passenger, door, other);
      if (!this.host.sendRider(trip.driver)) continue;
      if (trip.passenger && !this.host.sendRider(trip.passenger)) trip.passenger = null;
      this.trips.push(trip);
      this.last = car.uid;
      return true;
    }
    return false;
  }

  private newTrip(
    driving: Driving,
    car: AgentCar,
    route: Route,
    driver: string,
    passenger: string | null,
    door: Place,
    other: Place | null,
  ): Trip {
    const uid = car.uid;
    const trip = {
      uid,
      frame: new Frame(car.itemId),
      passenger: null,
      hands: null,
      part: 'walk',
      t: 0,
      called: false,
      stuck: 0,
      from: { x: 0, z: 0, yaw: 0 },
      route,
      doors: { driver: door, passenger: other },
      boards: (rider: Rider) => this.boards(trip, rider),
      callHome: () => this.call(trip),
    } as unknown as Trip;
    trip.driver = new Rider(driver, false, trip, this.lotPlace(door));
    if (passenger && other) trip.passenger = new Rider(passenger, true, trip, this.lotPlace(other));
    trip.road = { people: this.expected, moving: () => driving.movingThings(uid) };
    return trip;
  }

  private lotPlace(p: Place): DoorPlace {
    return { ...this.host.toLot(p.x, p.z), y: p.y };
  }

  // An agent stands at its door: may it get in?
  private boards(trip: Trip, rider: Rider): boolean {
    if (!this.trips.includes(trip)) return false;
    if (rider === trip.driver) {
      if (trip.part !== 'walk' || !this.wired?.agentTake(trip.uid)) return false;
      trip.part = 'board';
      trip.t = 0;
      this.wired.agentIdle(trip.uid, this.lights);
      this.place(trip, 0);
      return true;
    }
    // (the one who comes along may be there first)
    return trip.part === 'walk' || trip.part === 'board';
  }

  private get lights(): boolean {
    return this.host.night() > 0.3;
  }

  /** One frame of a trip; false when it is over */
  private step(trip: Trip, dt: number, driving: Driving): boolean {
    const car = driving.agentCar(trip.uid);
    const { driver, passenger } = trip;
    trip.t += dt;
    if (trip.part === 'walk') {
      const owner = this.host.owner();
      const wanted =
        !car ||
        car.away ||
        driving.agentHas(trip.uid) ||
        driving.drivenBy(trip.uid) ||
        (owner !== null &&
          Math.hypot(owner.x - car.home.x, owner.z - car.home.z) < OWNERS_REACH * 0.7);
      if (!wanted && !driver.over && !trip.called && trip.t < WALK_SECONDS) {
        this.place(trip, 0);
        return true;
      }
      this.end(trip);
      return false;
    }
    if (trip.part === 'out') return !(driver.over && (!passenger || passenger.over));
    // (sent home with the other cars, sold, or its spot moved: the riders are simply beside it)
    if (!car || !driving.agentHas(trip.uid) || driver.over) {
      // (its spot is taken: it is put back when that is free)
      if (!driving.agentDrop(trip.uid, true)) this.strays.add(trip.uid);
      this.end(trip);
      return false;
    }
    if (trip.part === 'board') {
      this.place(trip, 0);
      if (passenger && passenger.phase === 'walk' && trip.t > COMPANY_SECONDS) {
        passenger.giveUp();
        trip.passenger = null;
      }
      if (trip.called) {
        this.leaveCar(trip, driving);
        return true;
      }
      const ready = driver.phase === 'seated' && (!trip.passenger || trip.passenger.phase !== 'in');
      if (!ready || trip.passenger?.phase === 'walk') return true;
      // (something may have been parked in the way meanwhile)
      const route = driving.agentTrip(trip.uid);
      if (!route) {
        this.leaveCar(trip, driving);
        return true;
      }
      trip.hands = new AgentDriver(route, car.spec, () => driving.agentWayBack(trip.uid));
      trip.part = 'drive';
      return true;
    }
    if (trip.part === 'drive') return this.drive(trip, car, dt, driving);
    // park
    const k = Math.min(1, trip.t / PARK_SECONDS);
    driving.agentNudge(trip.uid, trip.from, k * k * (3 - 2 * k));
    this.place(trip, 0);
    if (k >= 1) this.leaveCar(trip, driving);
    return true;
  }

  private drive(trip: Trip, car: AgentCar, dt: number, driving: Driving): boolean {
    const hands = trip.hands as AgentDriver;
    if (trip.called && !hands.calledHome) hands.callHome();
    trip.road.people = this.expected;
    const input = hands.step(car.state, trip.road, dt);
    const r = driving.agentDrive(
      trip.uid,
      input,
      this.people,
      dt,
      this.lights,
      this.host.reduced(),
    );
    this.place(trip, car.state.v * Math.min(dt, 0.25));
    const still = Math.abs(car.state.v) < 0.05;
    trip.stuck = r?.blocked && still ? trip.stuck + dt : still ? trip.stuck : 0;
    if (hands.done) {
      const { x, z, yaw } = car.state;
      trip.from = { x, z, yaw };
      trip.part = 'park';
      trip.t = 0;
      return true;
    }
    const wait = Math.max(hands.waited, trip.stuck);
    if (((trip.called && trip.t > 1) || wait > PATIENCE) && this.unseen(car)) {
      driving.agentDrop(trip.uid, true);
      if (!car.away) {
        this.end(trip);
        return false;
      }
    }
    if (wait > PATIENCE) return this.abandon(trip, car, driving);
    return true;
  }

  private abandon(trip: Trip, car: AgentCar, driving: Driving): boolean {
    const door = driving.agentDoor(trip.uid, false);
    if (!door) return true;
    const other = trip.passenger ? (driving.agentDoor(trip.uid, true) ?? door) : null;
    driving.agentDrop(trip.uid);
    this.strays.add(car.uid);
    trip.doors = { driver: door, passenger: other };
    this.getOut(trip);
    return true;
  }

  // In its spot: the vehicle is the layout's again, and they step out.
  private leaveCar(trip: Trip, driving: Driving): void {
    this.place(trip, 0);
    if (!driving.agentDrop(trip.uid, true)) this.strays.add(trip.uid);
    const doors = {
      driver: driving.agentDoor(trip.uid, false),
      passenger: driving.agentDoor(trip.uid, true),
    };
    if (doors.driver) trip.doors = { driver: doors.driver, passenger: doors.passenger };
    this.getOut(trip);
  }

  private getOut(trip: Trip): void {
    trip.part = 'out';
    trip.t = 0;
    const out = (rider: Rider, p: Place): void => {
      const at = this.lotPlace(p);
      rider.alight(at, at.z < -0.2);
    };
    out(trip.driver, trip.doors.driver);
    if (trip.passenger) out(trip.passenger, trip.doors.passenger ?? trip.doors.driver);
  }

  private end(trip: Trip): void {
    const { driver, passenger } = trip.doors;
    trip.driver.drop(this.lotPlace(driver));
    trip.passenger?.drop(this.lotPlace(passenger ?? driver));
  }

  stopAll(): void {
    if (this.trips.length === 0 && this.strays.size === 0) return;
    for (const trip of this.trips.splice(0)) {
      this.wired?.agentDrop(trip.uid, true);
      this.end(trip);
    }
    this.strays.clear();
  }

  private call(trip: Trip): void {
    if (trip.called) return;
    trip.called = true;
    if (trip.part === 'drive') trip.t = 0;
  }

  private ownerAsks(uid: string): boolean {
    const trip = this.trips.find((t) => t.uid === uid);
    this.wait = Math.max(this.wait, OWNERS_REST);
    if (!trip) return true;
    if (trip.part === 'board' || (trip.part === 'drive' && !this.wired?.agentCar(uid)?.away)) {
      this.wired?.agentDrop(uid, true);
      this.end(trip);
      this.trips.splice(this.trips.indexOf(trip), 1);
      return true;
    }
    if (!trip.called) this.host.say(this.host.nameOf(trip.driver.id), 'Bringing it straight back.');
    this.call(trip);
    return false;
  }

  private place(trip: Trip, metres: number): void {
    const car = this.wired?.agentCar(trip.uid);
    if (!car) return;
    const f = trip.frame;
    const s = car.state;
    const l = this.host.toLot(s.x, s.z);
    f.yaw = s.yaw - this.host.lotYaw();
    f.pitch = car.pitch + car.leanPitch;
    f.roll = car.roll + car.leanRoll;
    f.steer = s.steer;
    f.rolled += metres;
    f.roof = car.shownY + car.spec.height;
    // (as CarBody hangs it: the slope, then the lean on the springs)
    _q.setFromEuler(_e.set(-car.pitch, f.yaw, car.roll, 'YXZ'));
    _tilt.setFromEuler(_e.set(-car.leanPitch, 0, car.leanRoll, 'YXZ'));
    f.matrix.compose(_v.set(l.x, car.shownY, l.z), _q.multiply(_tilt), _one);
  }

  // Who is in the road: the agents, the neighbours and the friends ten times a second, the user
  // every frame.
  private lookRound(dt: number, driving: Driving): void {
    const owner = this.host.owner();
    this.peopleClock -= dt;
    if (this.peopleClock <= 0) {
      this.peopleClock = 0.1;
      this.people = [...driving.people()];
      this.expected = this.people;
      if (owner && !owner.driving) {
        this.people.push(this.ownerDisc);
        this.expected = [...this.people, ...this.ownerSoon];
      }
    }
    if (!owner) return;
    const d = this.ownerDisc;
    const pace = dt > 0 ? 1 / dt : 0;
    let vx = (owner.x - d.x) * pace;
    let vz = (owner.z - d.z) * pace;
    // (a teleport is no walk)
    if (Math.hypot(vx, vz) > 8) vx = vz = 0;
    d.x = owner.x;
    d.z = owner.z;
    d.y0 = owner.y;
    d.y1 = owner.y + 1.7;
    soonAt(d, vx, vz, this.ownerSoon);
  }

  // Can the user see neither the vehicle nor its spot?
  private unseen(car: AgentCar): boolean {
    return (
      this.outOfSight(car.state.x, car.shownY + 0.8, car.state.z) &&
      this.outOfSight(car.home.x, car.home.y + 0.8, car.home.z)
    );
  }

  private outOfSight(x: number, y: number, z: number): boolean {
    const owner = this.host.owner();
    if (owner && Math.hypot(owner.x - x, owner.z - z) < NEAR) return false;
    const cam = this.host.camera();
    this.frustum.setFromProjectionMatrix(
      this.view.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    this.ball.center.set(x, y, z);
    if (!this.frustum.intersectsSphere(this.ball)) return true;
    return owner !== null && !this.host.sees(x, y, z);
  }

  private tendStrays(dt: number, driving: Driving): void {
    this.strayClock -= dt;
    if (this.strayClock > 0) return;
    this.strayClock = 1.5;
    for (const uid of this.strays) {
      const car = driving.agentCar(uid);
      if (!car || !car.away || driving.drivenBy(uid)) this.strays.delete(uid);
      else if (this.unseen(car) && driving.agentDrop(uid, true)) this.strays.delete(uid);
    }
  }

  devStart(want: { uid?: string; driver?: string; passenger?: string } = {}): boolean {
    const driving = this.host.driving();
    return !!driving && this.begin(driving, want);
  }

  // Dev: the real state wants the driver back.
  devCall(): void {
    for (const t of this.trips) this.call(t);
  }

  describe(): Record<string, unknown> {
    return {
      wait: Math.round(this.wait),
      strays: [...this.strays],
      trips: this.trips.map((t) => ({
        uid: t.uid,
        part: t.part,
        called: t.called,
        driver: { id: t.driver.id, phase: t.driver.phase },
        passenger: t.passenger && { id: t.passenger.id, phase: t.passenger.phase },
        leg: t.hands?.leg ?? null,
        held: t.hands?.held ?? null,
        waited: t.hands?.waited ?? 0,
      })),
    };
  }
}
