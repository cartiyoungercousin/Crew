// Fakes for the gag tests: an actor that records what a gag asks of it, a desk, and a context

import { Group, Vector3 } from 'three';
import type { VisualState } from '@shared/agent';
import type { PlaceId } from '../scene/places';
import type { DeskSlot } from '../scene/deskLayout';
import type { GagActor, GagContext } from './gagTypes';

export class FakeActor {
  agentId: string;
  isShown = true;
  moving = false;
  taskActive = false;
  seatedNow = true;
  visualNow: VisualState = 'idle';
  placeNow: PlaceId = 'desk';
  isAnimal = false;
  rigHeight = 1.4;
  stateAgeSeconds = 60;
  characterDef: { id: string; rig: string; custom?: { species: string } } | null = null;
  headWorld = new Vector3(0, 1.1, 0);
  readonly hand = new Group();
  hasHand = true;
  readonly deskHandle: GagActor['deskHandle'];
  /** where the crowd has it (floor) */
  pos = { x: 0, y: 0, z: 0 };
  // what the gag did
  offset = { x: 0, y: 0, z: 0 };
  yaw = 0;
  held: string | null = null;
  readonly played: (string | null)[] = [];
  face: object | null = null;
  wobble = { x: 0, z: 0 };
  readonly calls: string[] = [];
  gagClipTime = 0;
  target: { x: number; z: number; yaw: number } | null = null;
  faceYaw: number | null = null;
  maxOffsetY = 0;
  maxAbsYaw = 0;
  maxWobble = 0;

  constructor(id: string, deskAt = { x: 0, z: 0 }) {
    this.agentId = id;
    const group = new Group();
    group.position.set(deskAt.x, 0, deskAt.z);
    this.deskHandle = {
      group,
      chair: { height: 0.45 },
    } as unknown as GagActor['deskHandle'];
  }

  get gagHolds(): boolean {
    const o = this.offset;
    return (
      this.held !== null ||
      this.yaw !== 0 ||
      o.x !== 0 ||
      o.y !== 0 ||
      o.z !== 0 ||
      this.face !== null ||
      this.wobble.x !== 0 ||
      this.wobble.z !== 0
    );
  }

  beginTask(): void {
    this.taskActive = true;
    this.calls.push('beginTask');
  }

  endTask(): void {
    this.taskActive = false;
    this.calls.push('endTask');
  }

  taskGoTo(target: { x: number; z: number; yaw: number }): void {
    this.target = target;
    this.moving = true;
    this.calls.push('goTo');
  }

  taskFace(yaw: number | null): void {
    this.faceYaw = yaw;
  }

  arrive(): void {
    if (this.target) this.pos = { x: this.target.x, y: 0, z: this.target.z };
    this.moving = false;
  }

  floor(out: { x: number; z: number; yaw: number }): void {
    out.x = this.pos.x;
    out.z = this.pos.z;
    out.yaw = 0;
  }

  gagBase(out: { x: number; y: number; z: number }): void {
    out.x = this.pos.x;
    out.y = this.pos.y;
    out.z = this.pos.z;
  }

  gagPlay(ref: string | null): void {
    this.held = ref;
    this.played.push(ref);
  }

  setGagOffset(x: number, y: number, z: number): void {
    this.offset = { x, y, z };
    this.maxOffsetY = Math.max(this.maxOffsetY, y);
  }

  setGagYaw(radians: number): void {
    this.yaw = radians;
    this.maxAbsYaw = Math.max(this.maxAbsYaw, Math.abs(radians));
  }

  setGagFace(target: object | null): void {
    this.face = target;
  }

  setMugWobble(x: number, z: number): void {
    this.wobble = { x, z };
    this.maxWobble = Math.max(this.maxWobble, Math.abs(x), Math.abs(z));
  }

  clearGag(): void {
    this.offset = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.held = null;
    this.face = null;
    this.wobble = { x: 0, z: 0 };
    this.calls.push('clearGag');
  }

  boneOf(name: string): Group | null {
    return name === 'rightHand' && this.hasHand ? this.hand : null;
  }

  asActor(): GagActor {
    return this as unknown as GagActor;
  }
}

export function fakeSlot(x = 0, z = 0): DeskSlot {
  return {
    // the desk template puts the chair at (1.2, 2.2) and the standing spot behind it at (1.7, 2.2)
    approach: { x: x + 1.7, z: z + 2.2, yaw: 0 },
    seat: { x: x + 1.2, z: z + 2.2, yaw: Math.PI / 2 },
  } as unknown as DeskSlot;
}

export function fakeContext(
  actors: Record<string, FakeActor>,
  random: () => number = () => 0.3,
): GagContext & { scene: Group } {
  const scene = new Group();
  return {
    scene,
    actor: (id) => actors[id]?.asActor(),
    slotOf: (id) => {
      const at = actors[id]?.deskHandle.group.position;
      return at ? fakeSlot(at.x, at.z) : null;
    },
    random,
  };
}

// Step a gag for `seconds` at 60 fps; returns the time it ended (or null), calling `each(t)` every
// step
export function runFor(
  gag: { update(dt: number): boolean },
  seconds: number,
  each?: (t: number) => void,
): number | null {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    each?.(t);
    if (gag.update(dt)) return t;
  }
  return null;
}
