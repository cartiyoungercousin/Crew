import { Vector3 } from 'three';
import { OUTDOOR_KINDS, roomsOf } from '@shared/home/blueprint';
import type { HomeView } from '@shared/home/ipc';
import { degToYaw } from '@shared/home/geometry';
import {
  garageGate,
  levelOfY,
  type CollisionPlan,
  type GarageDoorSpec,
  type Solid,
} from '../player/collisionPlan';
import type { CollisionWorld } from '../player/CollisionWorld';
import type { PlayerObstacle } from '../player/PlayerController';
import type { WallRay } from '../player/PlayerCamera';
import { easeToward, wrapAngle } from '../player/playerMath';
import type { GadgetPort } from '../gadgets/Gadgets';
import { TERRAIN_Y } from '../world/moduleIndex';
import type { HouseWorld } from '../world/HouseWorld';
import { VEHICLE_POINTS } from '../world/catalog/models/vehicles';
import type { CarBody } from './CarBody';
import { CarWorld, closedRooms } from './CarWorld';
import { carAt, carFree, driveCar, exitSpot, type CarState, type Disc } from './carMotion';
import { carSpecOf, type CarSpec } from './carSpecs';
import { ChaseCamera, type DriveView } from './ChaseCamera';

const SEAT_EYE = 0.64;
// Metres from its door at which a garage opens for the car being driven, and how long the door
// takes (s).
const GARAGE_REACH = 6.5;
const GARAGE_SECONDS = 1.3;
// A garage door this far up lets a car through (the tallest is 1.9 m under a head of 2.4).
const GARAGE_CLEAR = 0.92;
export const HINT_SECONDS = 9;

export interface DriveKeys {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
}

export interface Place {
  x: number;
  y: number;
  z: number;
}

export interface DrivingHost {
  gadgets(): GadgetPort | null;
  /** The people a car stops for (agents, neighbours, friends), where they stand now */
  people(): readonly Disc[];
  sound(name: 'thud' | 'liftDoor', gain: number): void;
  // The sun's shadows are out of date.
  shadowsChanged(): void;
}

interface Car {
  uid: string;
  itemId: string;
  spec: CarSpec;
  home: Place & { yaw: number };
  state: CarState;
  gate: Solid;
  /** not in its spot */
  away: boolean;
  shutIn: boolean;
  body: CarBody | null;
  moving: boolean;
  shownY: number;
  pitch: number;
  roll: number;
  leanPitch: number;
  leanRoll: number;
}

interface Garage {
  spec: GarageDoorSpec;
  open: number;
  shown: number;
}

const uidOf = (ref: string): string => ref.replace(/^gadget:/, '');

export class Driving {
  readonly chase = new ChaseCamera();
  view: DriveView = 'chase';
  // The driven car's place now, for a camera blend that travels with it.
  readonly anchor = new Vector3();
  private readonly cars = new Map<string, Car>();
  private garages: Garage[] = [];
  private doorsWere = new Map<string, number>();
  private world: HouseWorld | null = null;
  private collision: CollisionWorld | null = null;
  private carWorld: CarWorld | null = null;
  private houseKey = '';
  private current: Car | null = null;
  private leaving = false;
  private since = 0;
  private still = 0;
  private bumpRest = 0;
  private accel = 0;
  private boxedIn = 0;
  private brought = false;

  constructor(private readonly host: DrivingHost) {}

  attach(
    view: HomeView,
    world: HouseWorld,
    plan: CollisionPlan,
    collision: CollisionWorld,
  ): boolean {
    const frame = { x: world.lot.origin.x, z: world.lot.origin.z, yaw: degToYaw(world.lot.yaw) };
    const key = `${view.blueprint.tier}:${world.lot.id}`;
    const before = key === this.houseKey ? new Map(this.cars) : new Map<string, Car>();
    const driven = this.current?.uid ?? null;
    this.world = world;
    this.collision = collision;
    this.cars.clear();
    this.garages = (plan.garages ?? []).map((spec) => ({
      spec,
      open: (key === this.houseKey && this.doorsWere.get(spec.id)) || 0,
      shown: 0,
    }));
    for (const g of this.garages)
      collision.addGate(g.spec.id, garageGate(g.spec), g.open < GARAGE_CLEAR);
    this.houseKey = key;
    const cw = new CarWorld(
      plan.solids,
      collision,
      closedRooms(view.blueprint, view.layout.expansions, frame),
      world.bollards(),
    );
    this.carWorld = cw;
    const rooms = roomsOf(view.blueprint, view.layout.expansions);
    for (const p of world.plan?.items ?? []) {
      const spec = carSpecOf(p.cat);
      if (!spec) continue;
      const at = world.toWorld(p.x, p.z);
      const home = { x: at.x, y: p.y, z: at.z, yaw: p.yaw + frame.yaw };
      const room = rooms.find((r) => r.id === p.item.roomId);
      const door = this.garages.find((g) => g.spec.roomId === p.item.roomId);
      const indoors = !!room && !OUTDOOR_KINDS.includes(room.kind);
      const car: Car = {
        uid: p.item.uid,
        itemId: p.cat.id,
        spec,
        home,
        state: carAt(home.x, home.z, home.y, home.yaw),
        gate: {
          x: home.x,
          z: home.z,
          hx: (p.cat.footprint?.w ?? 2) / 2,
          hz: (p.cat.footprint?.d ?? 4) / 2,
          yaw: home.yaw,
          y0: home.y,
          y1: home.y + p.cat.height,
          tag: 'furniture',
        },
        away: false,
        shutIn: p.level !== 0 || (indoors && !door?.spec.toStreet),
        body: null,
        moving: false,
        shownY: home.y,
        pitch: 0,
        roll: 0,
        leanPitch: 0,
        leanRoll: 0,
      };
      this.cars.set(car.uid, car);
      collision.addGate(`car:${car.uid}`, car.gate, true);
    }
    // the cars that were out stay where they were left, unless something stands there now
    this.current = null;
    for (const car of this.cars.values()) {
      const old = before.get(car.uid);
      if (
        !old ||
        old.itemId !== car.itemId ||
        Math.hypot(old.home.x - car.home.x, old.home.z - car.home.z) > 0.01 ||
        Math.abs(wrapAngle(old.home.yaw - car.home.yaw)) > 0.01
      )
        continue;
      if (old.away) {
        cw.self = `car:${car.uid}`;
        const slim = { ...car.spec, hx: car.spec.hx - 0.02, hz: car.spec.hz - 0.02 };
        if (!carFree(cw, slim, old.state, old.state.y)) continue;
        car.state = { ...old.state };
        car.away = true;
        car.shownY = old.shownY;
        car.pitch = old.pitch;
        car.roll = old.roll;
        this.moveGate(car);
      }
      if (driven === car.uid) this.current = car;
    }
    cw.self = this.current ? `car:${this.current.uid}` : null;
    if (!this.current) {
      this.leaving = false;
      if (driven !== null) this.host.gadgets()?.leaveCar?.(driven);
    }
    for (const car of this.cars.values()) this.show(car);
    return driven === null || this.current !== null;
  }

  /** The world goes away (a rebuild follows, or the house closes): the poses are kept for `attach` */
  detach(): void {
    this.world = null;
    this.collision = null;
    this.carWorld = null;
    this.doorsWere = new Map(this.garages.map((g) => [g.spec.id, g.open]));
    this.garages = [];
    for (const car of this.cars.values()) {
      car.body = null;
      car.moving = false;
    }
  }

  get active(): boolean {
    return this.current !== null;
  }

  // Is this crosshair target one of the cars?
  owns(ref: string): boolean {
    return this.cars.has(uidOf(ref));
  }

  // Get in.
  start(ref: string): boolean {
    const car = this.cars.get(uidOf(ref));
    if (!car || !this.carWorld || !this.world || this.current) return false;
    this.brought = false;
    if (car.shutIn && !car.away) {
      const at = this.streetSpot(car);
      if (!at) return false;
      this.putAt(car, at);
      this.brought = true;
    }
    this.current = car;
    this.carWorld.self = `car:${car.uid}`;
    this.leaving = false;
    this.since = 0;
    this.still = 0;
    this.accel = 0;
    this.boxedIn = 0;
    this.chase.reset(car.state.yaw);
    this.show(car);
    this.host.gadgets()?.use(`gadget:${car.uid}`);
    return true;
  }

  requestExit(): void {
    this.leaving = true;
  }

  private exitPlace(car: Car): Place | null {
    const world = this.collision;
    if (!world) return null;
    const s = car.state;
    const from = new Vector3(s.x, s.y + 0.55, s.z);
    const dir = new Vector3();
    const own = `car:${car.uid}`;
    const b = world.bounds;
    const groundAt = (x: number, z: number): number | null => {
      const g = world.groundHeight(x, z, s.y);
      return g !== null && Math.abs(g - s.y) < 0.35 ? g : null;
    };
    const spot = exitSpot(s, car.spec, this.seatOf(car), (x, z) => {
      if (x < b.minX + 0.3 || x > b.maxX - 0.3 || z < b.minZ + 0.3 || z > b.maxZ - 0.3)
        return false;
      const g = groundAt(x, z);
      if (g === null || world.overlaps(x, g, z)) return false;
      // nothing between the car and the place (never through a wall or a fence)
      dir.set(x - s.x, 0, z - s.z);
      const far = dir.length();
      return world.raycast(from, dir, far, false, own) === null;
    });
    return spot && { ...spot, y: groundAt(spot.x, spot.z) ?? s.y };
  }

  stop(): { spot: Place | null; yaw: number } | null {
    const car = this.current;
    if (!car) return null;
    const spot = this.exitPlace(car);
    this.halt();
    this.current = null;
    this.host.gadgets()?.leaveCar?.(car.uid);
    if (this.carWorld) this.carWorld.self = null;
    return { spot, yaw: this.chase.yaw };
  }

  /** Stop at once, still in the car (the map opens) */
  halt(): void {
    const car = this.current;
    if (!car) return;
    car.state.v = 0;
    car.state.slip = 0;
    car.leanPitch = 0;
    car.leanRoll = 0;
    this.leaving = false;
    this.host.gadgets()?.engine?.(car.uid, null);
    this.show(car);
    this.setMoving(car, false);
  }

  // Every car back in its parking spot (the house is left, build mode, a move).
  sendHome(): void {
    for (const car of this.cars.values()) {
      if (!car.away) continue;
      car.state = carAt(car.home.x, car.home.z, car.home.y, car.home.yaw);
      car.shownY = car.home.y;
      car.pitch = car.roll = car.leanPitch = car.leanRoll = 0;
      car.moving = false;
      this.show(car);
      car.away = false;
      car.body?.rest();
      this.host.gadgets()?.moveCar?.(car.uid, null);
      this.host.shadowsChanged();
    }
  }

  private putAt(car: Car, at: CarState): void {
    car.state = at;
    car.shownY = at.y;
    car.pitch = car.roll = 0;
    car.away = true;
    this.show(car);
    this.dress(car);
    this.host.shadowsChanged();
  }

  /** A free stretch of the street near the house for a car that cannot leave its garage by itself */
  private streetSpot(car: Car): CarState | null {
    const world = this.world;
    const cw = this.carWorld;
    const bp = world?.data?.blueprint;
    if (!world || !cw || !bp) return null;
    const gate = world.toWorld(bp.gate.at.x, 0);
    cw.people = this.host.people();
    cw.self = `car:${car.uid}`;
    for (let k = 0; k < 60; k++) {
      const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.75;
      for (const z of [2, -2]) {
        const at = { x: gate.x + off, z, yaw: z > 0 ? Math.PI / 2 : -Math.PI / 2 };
        if (carFree(cw, car.spec, at, TERRAIN_Y)) return carAt(at.x, at.z, TERRAIN_Y, at.yaw);
      }
    }
    return null;
  }

  private seatOf(car: Car): Place {
    return VEHICLE_POINTS[car.itemId]?.seat ?? { x: -0.4, y: 0.5, z: 0 };
  }

  get open(): boolean {
    return !!this.current && VEHICLE_POINTS[this.current.itemId]?.open === true;
  }

  toggleView(): void {
    this.view = this.view === 'chase' ? 'seat' : 'chase';
  }

  seat(): (Place & { surface: number; yaw: number }) | null {
    const car = this.current;
    if (!car) return null;
    const p = this.seatOf(car);
    const c = Math.cos(car.state.yaw);
    const s = Math.sin(car.state.yaw);
    return {
      x: car.state.x + p.x * c + p.z * s,
      y: car.shownY,
      z: car.state.z - p.x * s + p.z * c,
      surface: p.y,
      yaw: car.state.yaw,
    };
  }

  drive(dt: number, keys: DriveKeys | null, reduced: boolean): { spot: Place; yaw: number } | null {
    const car = this.current;
    const world = this.carWorld;
    if (!car || !world) return null;
    this.since += dt;
    this.boxedIn = Math.max(0, this.boxedIn - dt);
    this.bumpRest = Math.max(0, this.bumpRest - dt);
    // (the map lets go of the seat there: the engine starts again when the drive goes on)
    const gadgets = this.host.gadgets();
    if (gadgets?.occupied && !gadgets.occupied(car.uid)) gadgets.use(`gadget:${car.uid}`);
    const s = car.state;
    const v0 = s.v;
    const yaw0 = s.yaw;
    world.people = this.host.people();
    const hold = keys === null || this.leaving;
    const throttle = keys ? (keys.forward ? 1 : 0) - (keys.back ? 1 : 0) : 0;
    const r = driveCar(
      s,
      {
        throttle,
        steer: keys ? (keys.left ? 1 : 0) - (keys.right ? 1 : 0) : 0,
        handbrake: keys?.handbrake ?? false,
        hold,
      },
      car.spec,
      world,
      dt,
    );
    if (Math.abs(s.v) > 0.02 || Math.abs(s.slip) > 0.02) {
      this.still = 0;
      car.away = true;
      this.setMoving(car, true);
    } else {
      this.still += dt;
      if (car.moving && this.still > 0.4) this.setMoving(car, false);
    }
    if (r.bump > 1.6 && this.bumpRest === 0) {
      this.host.sound('thud', Math.min(0.9, r.bump / 9));
      this.bumpRest = 0.5;
    }
    this.settlePicture(car, dt, v0, yaw0, reduced);
    this.show(car, s.v * Math.min(dt, 0.25));
    gadgets?.engine?.(car.uid, {
      speed: Math.abs(s.v) / car.spec.max,
      load: throttle !== 0 && !hold ? 1 : 0,
    });
    if (this.leaving && Math.abs(s.v) < 0.25) {
      const place = this.exitPlace(car);
      if (!place) {
        this.leaving = false;
        this.boxedIn = 2.5;
        return null;
      }
      const out = this.stop();
      return out && { spot: place, yaw: out.yaw };
    }
    return null;
  }

  private settlePicture(car: Car, dt: number, v0: number, yaw0: number, reduced: boolean): void {
    const s = car.state;
    const { bike, wheelbase, hx } = car.spec;
    const k = Math.min(dt, 0.1);
    const [fl, fr, rl, rr] = s.wheels;
    const track = Math.max(0.8, hx * 2 - 0.3);
    car.shownY = easeToward(car.shownY, s.y, 16, k);
    car.pitch = easeToward(car.pitch, Math.atan((fl + fr - rl - rr) / 2 / wheelbase), 14, k);
    car.roll = bike ? 0 : easeToward(car.roll, Math.atan((fl + rl - fr - rr) / 2 / track), 14, k);
    if (dt <= 0) return;
    const side = (s.v * wrapAngle(s.yaw - yaw0)) / dt;
    this.accel = easeToward(this.accel, Math.max(-12, Math.min(12, (s.v - v0) / dt)), 8, k);
    // a car leans out of the turn a little, a bike into it
    const roll = reduced
      ? 0
      : bike
        ? -Math.max(-0.3, Math.min(0.3, Math.atan(side / 9.8) * 0.7))
        : Math.max(-0.04, Math.min(0.04, side * 0.007));
    const pitch = reduced || bike ? 0 : Math.max(-0.03, Math.min(0.025, this.accel * 0.004));
    car.leanRoll = easeToward(car.leanRoll, roll, 6, k);
    car.leanPitch = easeToward(car.leanPitch, pitch, 7, k);
  }

  private setMoving(car: Car, on: boolean): void {
    if (car.moving === on) return;
    car.moving = on;
    this.dress(car);
    this.host.shadowsChanged();
  }

  private dress(car: Car): void {
    const l = this.world?.toLot(car.state.x, car.state.z);
    const far = !!l && (l.z < -3 || l.x < -3 || l.x > 43 || l.z > 51);
    car.body?.setMoving(car.moving, car.moving || (car.away && far));
  }

  private moveGate(car: Car): void {
    const s = car.state;
    const g = car.gate;
    g.x = s.x;
    g.z = s.z;
    g.yaw = s.yaw;
    g.y0 = s.y;
    g.y1 = s.y + car.spec.height;
  }

  private show(car: Car, metres = 0): void {
    const world = this.world;
    const s = car.state;
    this.moveGate(car);
    if (car === this.current) this.anchor.set(s.x, car.shownY, s.z);
    if (!world) return;
    const body = world.standaloneOf(car.uid)?.car ?? null;
    if (body !== car.body) {
      car.body = body;
      if (car.away) this.dress(car);
    }
    if (!car.away) return;
    const l = world.toLot(s.x, s.z);
    const pose = {
      x: l.x,
      y: car.shownY,
      z: l.z,
      yaw: s.yaw - degToYaw(world.lot.yaw),
      pitch: car.pitch,
      roll: car.roll,
    };
    body?.moveOut(world.lotRoot);
    body?.place(pose);
    body?.roll(s.steer, metres);
    body?.lean(car.leanPitch, car.leanRoll);
    // (its lamps lean with it)
    pose.pitch += car.leanPitch;
    pose.roll += car.leanRoll;
    this.host.gadgets()?.moveCar?.(car.uid, pose);
  }

  get riderLean(): number {
    return this.current?.spec.bike ? this.current.leanRoll : 0;
  }

  private eyeOf(car: Car, seat: Place & { surface: number }): Place {
    const eye = VEHICLE_POINTS[car.itemId]?.eye;
    if (!eye) return { x: seat.x, y: seat.y + seat.surface + SEAT_EYE, z: seat.z };
    const c = Math.cos(car.state.yaw);
    const s = Math.sin(car.state.yaw);
    return {
      x: car.state.x + eye[0] * c + eye[2] * s,
      y: car.shownY + eye[1],
      z: car.state.z - eye[0] * s + eye[2] * c,
    };
  }

  /** the camera of this frame. True when it jumped to another view (the caller blends). */
  aim(dt: number, ray: WallRay | null, reduced: boolean): boolean {
    const collision = this.collision;
    // the hedges, bushes and parked cars of the street too: the camera looks over them
    const own = this.current && `car:${this.current.uid}`;
    const over: WallRay | null = collision
      ? (o, d, far) => collision.raycast(o, d, far, false, own)?.distance ?? null
      : null;
    const car = this.current;
    const seat = this.seat();
    if (!car || !seat) return false;
    return this.chase.update(
      dt,
      {
        x: car.state.x,
        y: car.shownY,
        z: car.state.z,
        yaw: car.state.yaw,
        v: car.state.v,
        hz: car.spec.hz,
        height: car.spec.height,
        eye: this.eyeOf(car, seat),
      },
      this.view,
      ray,
      reduced,
      over,
    );
  }

  prompt(): { key: string; text: string } | null {
    if (!this.current) return null;
    if (this.boxedIn > 0) return { key: 'E', text: 'No room to get out here' };
    // (the controls on screen say it all)
    if (this.since <= HINT_SECONDS) return null;
    return this.host.gadgets()?.seatedPrompt() ?? { key: 'E', text: 'Get out' };
  }

  hint(): { bike: boolean; brought: boolean } | null {
    if (!this.current || this.since > HINT_SECONDS) return null;
    return { bike: this.current.spec.bike, brought: this.brought };
  }

  updateDoors(dt: number, feet: Place): boolean {
    const world = this.world;
    const collision = this.collision;
    if (!world || !collision) return false;
    let moved = false;
    for (const g of this.garages) {
      const d = g.spec;
      const near = (x: number, z: number, across: number, along: number): boolean => {
        const dx = x - d.x;
        const dz = z - d.z;
        return (
          Math.abs(dx * d.out.x + dz * d.out.z) < along &&
          Math.abs(dx * d.out.z - dz * d.out.x) < across
        );
      };
      const car = this.current;
      let want = false;
      if (car && near(car.state.x, car.state.z, d.width / 2 + 0.4, GARAGE_REACH)) {
        const s = car.state;
        const inside = (s.x - d.x) * d.out.x + (s.z - d.z) * d.out.z < 0;
        // from outside it opens for a car that comes to it, not for one that leaves the drive
        const outward = s.v * (Math.sin(s.yaw) * d.out.x + Math.cos(s.yaw) * d.out.z);
        want = inside || outward < -0.4 || (g.open > 0 && outward < 0.4);
      }
      if (!want && g.open > 0) {
        want = near(feet.x, feet.z, d.width / 2 + 0.3, 1) && levelOfY(feet.y) === 0;
        for (const c of this.cars.values())
          if (c.away && near(c.state.x, c.state.z, d.width / 2 + c.spec.hx, c.spec.hz + 0.35))
            want = true;
      }
      if (want && g.open === 0) this.host.sound('liftDoor', 0.5);
      const step = dt / GARAGE_SECONDS;
      g.open = want ? Math.min(1, g.open + step) : Math.max(0, g.open - step);
      collision.setGate(d.id, g.open < GARAGE_CLEAR);
      if (g.open !== g.shown) {
        g.shown = g.open;
        const l = world.toLot(d.x, d.z);
        world.setGarageDoor(l.x, l.z, g.open * g.open * (3 - 2 * g.open));
        moved = true;
      }
    }
    if (moved) this.host.shadowsChanged();
    return moved;
  }

  // The cars that are out, as discs the people of the house walk round.
  obstacles(): PlayerObstacle[] {
    const out: PlayerObstacle[] = [];
    for (const car of this.cars.values()) {
      if (!car.away) continue;
      const s = car.state;
      const { hx, hz } = car.spec;
      const n = Math.max(1, Math.round(hz / Math.max(0.35, hx)));
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * 2 * (hz - hx * 0.8);
        out.push({
          id: `car:${car.uid}:${i}`,
          x: s.x + Math.sin(s.yaw) * t,
          z: s.z + Math.cos(s.yaw) * t,
          level: 0,
          radius: hx + 0.1,
        });
      }
    }
    return out;
  }

  covers(x: number, z: number): boolean {
    for (const { gate: g } of this.cars.values()) {
      const c = Math.cos(g.yaw);
      const s = Math.sin(g.yaw);
      const dx = x - g.x;
      const dz = z - g.z;
      if (Math.abs(dx * c - dz * s) < g.hx + 0.5 && Math.abs(dx * s + dz * c) < g.hz + 0.5)
        return true;
    }
    return false;
  }

  onBridge(inGate: (x: number, z: number, margin: number) => boolean): boolean {
    const world = this.world;
    if (!world) return false;
    for (const car of this.cars.values()) {
      if (!car.away) continue;
      const l = world.toLot(car.state.x, car.state.z);
      if (inGate(l.x, l.z, car.spec.hz + 0.2)) return true;
    }
    return false;
  }

  describe(): Record<string, unknown> {
    const r = (v: number): number => Math.round(v * 100) / 100;
    return {
      driving: this.current?.uid ?? null,
      view: this.current ? this.chase.shown : null,
      cars: [...this.cars.values()].map((c) => ({
        uid: c.uid,
        itemId: c.itemId,
        at: [r(c.state.x), r(c.state.y), r(c.state.z)],
        yaw: r(c.state.yaw),
        v: r(c.state.v),
        away: c.away,
        shutIn: c.shutIn,
        wheels: c.body?.wheelNames ?? [],
        home: [r(c.home.x), r(c.home.z)],
      })),
      garages: this.garages.map((g) => ({ id: g.spec.id, open: r(g.open) })),
    };
  }

  // Dev: put a car somewhere on the ground outside (world), standing. False when it does not fit
  // there.
  devPlace(uid: string, x: number, z: number, yaw: number): boolean {
    const car = this.cars.get(uid);
    const cw = this.carWorld;
    if (!car || !cw) return false;
    const self = cw.self;
    cw.self = `car:${uid}`;
    const ok = carFree(cw, car.spec, { x, z, yaw }, TERRAIN_Y);
    cw.self = self;
    if (!ok) return false;
    this.putAt(car, carAt(x, z, TERRAIN_Y, yaw));
    if (this.current === car) this.chase.reset(yaw);
    return true;
  }
}
