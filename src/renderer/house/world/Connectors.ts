// stairs and the elevator (Crew House C5).

import {
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Plane,
  Quaternion,
  Vector3,
  type Material,
  type Mesh,
  type Object3D,
} from 'three';
import type { Connector } from '@shared/home/blueprint';
import { rotateY, degToYaw, type Vec2 } from '@shared/home/geometry';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';
import {
  buildStandalone,
  type LoadedModule,
  type ModuleLibrary,
  type ModulePart,
} from './ModuleLibrary';
import { CEILING_PART, type LevelMaterials } from './LevelBuilder';
import { levelY, type PlacedModule, type PlanConnector, type WellPlug } from './plan';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface StairPath {
  connectorId: string;
  points: Vec3[];
}

export class StairSet {
  readonly group = new Group();
  readonly paths = new Map<string, StairPath>();
  private readonly planes = new Map<number, Plane>();

  constructor(
    stairs: readonly PlanConnector[],
    lib: ModuleLibrary,
    materialsOf: (level: number) => LevelMaterials | null,
  ) {
    this.group.name = 'Stairs';
    for (const s of stairs) {
      if (s.connector.kind !== 'stairs') continue;
      const loaded = s.key ? lib.get(s.key) : null;
      const level = Math.min(...s.connector.levels);
      const holder = new Group();
      holder.name = `Stair:${s.connector.id}`;
      holder.position.set(s.x, s.y, s.z);
      holder.rotation.y = degToYaw(s.connector.yaw);
      holder.userData.level = level;
      if (loaded) {
        const mats = materialsOf(level);
        const group = buildStandalone(loaded.lods[0] ?? []);
        group.traverse((o) => {
          const mesh = o as Mesh;
          if (mesh.isMesh && mats) mesh.material = mats.for(mesh.material as Material);
        });
        holder.add(group);
        this.paths.set(s.connector.id, {
          connectorId: s.connector.id,
          points: this.pathOf(loaded, s),
        });
      }
      this.group.add(holder);
    }
  }

  private pathOf(loaded: LoadedModule, s: PlanConnector): Vec3[] {
    const local = loaded.def?.lists?.path;
    if (!local || local.length < 2) return [];
    const yaw = degToYaw(s.connector.yaw);
    return local.map((p) => {
      const o = rotateY(p.x, p.z, yaw);
      return { x: s.x + o.x, y: s.y + p.y, z: s.z + o.z };
    });
  }

  /** Clip the stairs of a level at its wall top (`on`) or draw them whole */
  setClipped(level: number, on: boolean, materials: LevelMaterials | null): void {
    if (!materials) return;
    let plane = this.planes.get(level);
    if (!plane) {
      plane = new Plane(new Vector3(0, -1, 0), levelY(level) + 3.0);
      this.planes.set(level, plane);
    }
    this.group.traverse((o) => {
      const holder = o as Object3D;
      if (holder.userData.level !== level) return;
      holder.traverse((m) => {
        const mesh = m as Mesh;
        if (!mesh.isMesh) return;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of list) {
          const next = on ? [plane] : null;
          if ((mat.clippingPlanes?.length ?? 0) !== (next?.length ?? 0)) mat.needsUpdate = true;
          mat.clippingPlanes = next;
        }
      });
    });
  }

  // A stair stands (or not) with its lower level: the flights above the focus floor are culled with
  // their floors
  setLevelVisible(level: number, visible: boolean): void {
    for (const holder of this.group.children) {
      if (holder.userData.level === level) holder.visible = visible;
    }
  }

  dispose(): void {
    this.group.clear();
    this.paths.clear();
  }
}

export class WellPlugs {
  readonly group = new Group();
  private readonly plugs: { level: number; group: Group }[] = [];

  constructor(
    plugs: readonly WellPlug[],
    lib: ModuleLibrary,
    materialsOf: (level: number) => LevelMaterials | null,
  ) {
    this.group.name = 'WellPlugs';
    const m = new Matrix4();
    const q = new Quaternion();
    const c = new Color();
    for (const plug of plugs) {
      const mats = materialsOf(plug.level);
      const holder = new Group();
      holder.name = `WellPlug:${plug.level}`;
      holder.visible = false;
      const byKey = new Map<string, PlacedModule[]>();
      for (const t of plug.modules) {
        if (!t.key) continue;
        byKey.set(t.key, [...(byKey.get(t.key) ?? []), t]);
      }
      for (const [key, tiles] of byKey) {
        const loaded = lib.get(key);
        for (const part of loaded?.lods[0] ?? []) {
          const mesh = new InstancedMesh(
            part.geometry,
            mats ? mats.for(part.material) : part.material,
            tiles.length,
          );
          mesh.matrixAutoUpdate = false;
          // (a plaster underside neither casts nor receives: see LevelBuilder)
          mesh.receiveShadow = part.role === 'solid' && part.name !== CEILING_PART;
          tiles.forEach((t, i) => {
            m.compose(new Vector3(t.x, t.y, t.z), q, new Vector3(1, 1, 1)).multiply(part.matrix);
            mesh.setMatrixAt(i, m);
            if (part.slot !== null) {
              const hex = t.paint?.[part.slot];
              if (hex) c.set(hex);
              else c.copy(part.base);
              mesh.setColorAt(i, c);
            }
          });
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          mesh.computeBoundingSphere();
          holder.add(mesh);
        }
      }
      this.plugs.push({ level: plug.level, group: holder });
      this.group.add(holder);
    }
  }

  update(whole: ((level: number) => boolean) | null): void {
    for (const p of this.plugs)
      p.group.visible = whole !== null && whole(p.level) !== whole(p.level - 1);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if ((o as InstancedMesh).isInstancedMesh) (o as InstancedMesh).dispose();
    });
    this.group.clear();
    this.plugs.length = 0;
  }
}

export interface ElevatorTrip {
  id: number;
  from: number;
  to: number;
  /** set by the walker: it stands in the cab / has left it */
  boarded: boolean;
  exited: boolean;
  aboard?: boolean;
  callOnly?: boolean;
  phase:
    | 'queued'
    | 'calling'
    | 'opening'
    | 'boarding'
    | 'closing'
    | 'riding'
    | 'arriving'
    | 'exiting'
    | 'done';
}

const DOOR_SECONDS = 1.0;
const SECONDS_PER_LEVEL = 1.5;
const SLIDE = 0.5;

export class ElevatorRig {
  readonly group = new Group();
  cabY: number;
  private readonly cab = new Group();
  private readonly cabDoors: { mesh: Mesh; part: ModulePart; sign: 1 | -1 }[] = [];
  private readonly landing = new Map<number, { mesh: Mesh; part: ModulePart; sign: 1 | -1 }[]>();
  private readonly levelGroups = new Map<number, Group>();
  private open = new Map<number, number>();
  private cabOpen = 0;
  private cabLevel: number;
  private trips: ElevatorTrip[] = [];
  private active: ElevatorTrip | null = null;
  private timer = 0;
  private nextId = 1;
  private readonly yaw: number;
  readonly standAt: Vec2;
  readonly doorAt: Vec2;
  readonly callPanel: Vec3;
  readonly carPanel: Vec3;

  constructor(
    readonly connector: Connector,
    planned: PlanConnector,
    lib: ModuleLibrary,
    materialsOf: (level: number) => LevelMaterials | null,
  ) {
    this.group.name = `Elevator:${connector.id}`;
    this.yaw = degToYaw(connector.yaw);
    this.cabLevel = connector.levels[0] ?? 0;
    this.cabY = levelY(this.cabLevel);
    const loaded = planned.key ? lib.get(planned.key) : null;
    const stand = loaded?.def?.anchors?.cab_stand;
    const so = rotateY(stand?.x ?? 0, stand?.z ?? 0.15, this.yaw);
    this.standAt = { x: planned.x + so.x, z: planned.z + so.z };
    const door = rotateY(0, 1.5, this.yaw);
    this.doorAt = { x: planned.x + door.x, z: planned.z + door.z };
    const anchor = (name: string, fallback: Vec3): Vec3 => {
      const a = loaded?.def?.anchors?.[name];
      return a ? { x: a.x, y: a.y, z: a.z } : fallback;
    };
    this.callPanel = anchor('call', { x: 0.68, y: 1.15, z: 1.04 });
    this.carPanel = anchor('cab_panel', { x: 0.69, y: 1.15, z: 0.41 });
    if (!loaded) return;
    const parts = loaded.lods[0] ?? [];
    for (const level of connector.levels) {
      const mats = materialsOf(level);
      const holder = new Group();
      holder.position.set(planned.x, levelY(level), planned.z);
      holder.rotation.y = this.yaw;
      holder.userData.level = level;
      const g = buildStandalone(parts, (p) => p.path[0] !== 'cab');
      const doors: { mesh: Mesh; part: ModulePart; sign: 1 | -1 }[] = [];
      g.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        const part = mesh.userData.part as ModulePart;
        if (mats) mesh.material = mats.for(mesh.material as Material);
        if (part.path[0] === 'door_l') doors.push({ mesh, part, sign: -1 });
        if (part.path[0] === 'door_r') doors.push({ mesh, part, sign: 1 });
      });
      holder.add(g);
      this.landing.set(level, doors);
      this.open.set(level, 0);
      this.levelGroups.set(level, holder);
      this.group.add(holder);
    }
    // The cab: its own group, at the cab's elevation.
    const cabMats = materialsOf(this.cabLevel);
    const cabGroup = buildStandalone(parts, (p) => p.path[0] === 'cab');
    cabGroup.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const part = mesh.userData.part as ModulePart;
      if (cabMats) mesh.material = cabMats.for(mesh.material as Material);
      if (part.path.includes('cab_door_l')) this.cabDoors.push({ mesh, part, sign: -1 });
      if (part.path.includes('cab_door_r')) this.cabDoors.push({ mesh, part, sign: 1 });
    });
    this.cab.add(cabGroup);
    this.cab.position.set(planned.x, this.cabY, planned.z);
    this.cab.rotation.y = this.yaw;
    this.group.add(this.cab);
  }

  /** The levels' shafts follow the level visibility; the cab shows while its level does */
  setLevelVisible(visible: (level: number) => boolean): void {
    for (const [level, g] of this.levelGroups) g.visible = visible(level);
    this.cab.visible = visible(this.cabLevel) || visible(Math.round(this.cabY / FLOOR_HEIGHT));
  }

  get cabAtLevel(): number {
    return this.cabY / FLOOR_HEIGHT;
  }

  /** Ask for a ride; the returned trip is updated as the rig works through it */
  request(from: number, to: number, opts: { aboard?: boolean } = {}): ElevatorTrip {
    const trip: ElevatorTrip = {
      id: this.nextId++,
      from,
      to,
      boarded: opts.aboard ?? false,
      exited: false,
      phase: 'queued',
      aboard: opts.aboard,
    };
    this.trips.push(trip);
    return trip;
  }

  call(level: number): ElevatorTrip {
    const trip: ElevatorTrip = {
      id: this.nextId++,
      from: level,
      to: level,
      boarded: false,
      exited: false,
      phase: 'queued',
      callOnly: true,
    };
    this.trips.push(trip);
    return trip;
  }

  // somebody stands in the cab (or at its door): the doors stay open while nothing else is going
  // on.
  hold = false;
  private idle = 0;

  get stoppedAt(): number {
    return this.cabLevel;
  }

  get doorsOpen(): number {
    return this.cabOpen;
  }

  doorOpenAt(level: number): number {
    return this.open.get(level) ?? 0;
  }

  // Is the cab (with its door open) at this level right now?
  cabReady(level: number): boolean {
    return (
      this.cabLevel === level && this.cabOpen > 0.9 && Math.abs(this.cabY - levelY(level)) < 0.02
    );
  }

  cancel(trip: ElevatorTrip): void {
    this.trips = this.trips.filter((t) => t !== trip);
    if (this.active === trip) {
      trip.phase = 'done';
      this.active = null;
    }
  }

  get busy(): boolean {
    return this.active !== null || this.trips.length > 0;
  }

  private driven: { level: number; doors: number } | null = null;

  drive(level: number, doors: number): void {
    this.driven = { level, doors: Math.max(0, Math.min(1, doors)) };
  }

  release(): void {
    if (!this.driven) return;
    const level = Math.round(this.driven.level);
    this.cabLevel = level;
    this.cabY = levelY(level);
    this.cabOpen = this.driven.doors;
    this.driven = null;
  }

  get isDriven(): boolean {
    return this.driven !== null;
  }

  update(dt: number): void {
    if (this.driven) {
      const d = this.driven;
      this.cabY = levelY(d.level);
      const near = Math.round(d.level);
      if (Math.abs(d.level - near) < 1e-4) this.cabLevel = near;
      this.cabOpen = d.doors;
      for (const level of this.landing.keys()) {
        const open =
          level === this.cabLevel && Math.abs(this.cabY - levelY(level)) < 0.02 ? d.doors : 0;
        this.open.set(level, open);
        for (const door of this.landing.get(level) ?? []) this.slide(door, open);
      }
      for (const door of this.cabDoors) this.slide(door, this.cabOpen);
      this.cab.position.y = this.cabY;
      return;
    }
    const trip = (this.active ??= this.trips.shift() ?? null);
    if (trip) {
      this.idle = 0;
      this.advance(trip, dt);
    } else if (this.cabOpen > 0 && !this.hold) {
      // Nobody is using it: the doors shut after a few seconds
      this.idle += dt;
      if (this.idle > 6) this.openCab(dt, 0);
    } else {
      this.idle = 0;
    }
    // Doors ease toward their targets: the cab's doors open only while the cab is stopped at a
    // floor.
    for (const level of this.landing.keys()) {
      const open = this.open.get(level) ?? 0;
      const want = this.cabLevel === level && this.cabOpen > 0.02 ? this.cabOpen : 0;
      const next =
        open + Math.sign(want - open) * Math.min(Math.abs(want - open), dt / DOOR_SECONDS);
      this.open.set(level, next);
      for (const d of this.landing.get(level) ?? []) this.slide(d, next);
    }
    for (const d of this.cabDoors) this.slide(d, this.cabOpen);
    this.cab.position.y = this.cabY;
  }

  private slide(d: { mesh: Mesh; part: ModulePart; sign: 1 | -1 }, open: number): void {
    d.mesh.matrix.copy(d.part.matrix);
    d.mesh.matrix.elements[12] = d.part.matrix.elements[12]! + d.sign * SLIDE * open;
  }

  private openCab(dt: number, to: 0 | 1): boolean {
    const step = dt / DOOR_SECONDS;
    this.cabOpen = to === 1 ? Math.min(1, this.cabOpen + step) : Math.max(0, this.cabOpen - step);
    return this.cabOpen === to;
  }

  private moveCab(dt: number, level: number): boolean {
    const goal = levelY(level);
    const speed = FLOOR_HEIGHT / SECONDS_PER_LEVEL;
    const d = goal - this.cabY;
    this.cabY += Math.sign(d) * Math.min(Math.abs(d), speed * dt);
    if (Math.abs(goal - this.cabY) < 1e-4) {
      this.cabY = goal;
      this.cabLevel = level;
      return true;
    }
    return false;
  }

  private advance(t: ElevatorTrip, dt: number): void {
    switch (t.phase) {
      case 'queued':
      case 'calling':
        if (t.aboard && this.cabLevel === t.from) {
          // The passenger is in the cab already: close the doors and go
          t.phase = 'closing';
          return;
        }
        if (t.callOnly && this.cabLevel === t.from) {
          t.phase = 'opening';
          return;
        }
        t.phase = 'calling';
        // Doors shut while the cab travels to the caller
        if (this.cabOpen > 0 && !this.openCab(dt, 0)) return;
        if (this.moveCab(dt, t.from)) t.phase = 'opening';
        return;
      case 'opening':
        if (this.openCab(dt, 1)) {
          if (t.callOnly) {
            // Doors are open and stay open (until nobody is around): done
            t.phase = 'done';
            this.active = null;
            return;
          }
          t.phase = 'boarding';
          this.timer = 0;
        }
        return;
      case 'boarding':
        // wait for the walker to step in (it sets `boarded`); never longer than 12 s.
        this.timer += dt;
        if (t.boarded || this.timer > 12) {
          t.phase = 'closing';
        }
        return;
      case 'closing':
        if (this.openCab(dt, 0)) t.phase = 'riding';
        return;
      case 'riding':
        if (this.moveCab(dt, t.to)) t.phase = 'arriving';
        return;
      case 'arriving':
        if (this.openCab(dt, 1)) {
          t.phase = 'exiting';
          this.timer = 0;
        }
        return;
      case 'exiting':
        this.timer += dt;
        if (t.exited || this.timer > 12) {
          // Leave the doors open a moment for the next caller, then finish
          t.phase = 'done';
          this.active = null;
        }
        return;
      case 'done':
        this.active = null;
        return;
    }
  }

  dispose(): void {
    this.group.clear();
    this.landing.clear();
    this.cabDoors.length = 0;
  }
}
