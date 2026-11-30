// Shared parts of the activity runs (Crew House C7, fix2)

import {
  CanvasTexture,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
  type Object3D,
} from 'three';
import type { ActivityKind } from '@shared/home/activities';
import { rotateY } from '@shared/home/geometry';
import { placement, type Placement } from '../../shared/anim/grip';
import type { PlanItem } from '../world/plan';
import type { HouseActor } from './HouseActor';
import type { WorldSlot, WorldStation } from './stations';

export type RunKind = ActivityKind | 'work' | 'sleep';

export class ItemFrame {
  constructor(readonly plan: Pick<PlanItem, 'x' | 'y' | 'z' | 'yaw'>) {}
  to(x: number, y: number, z: number, out = new Vector3()): Vector3 {
    const o = rotateY(x, z, this.plan.yaw);
    return out.set(this.plan.x + o.x, this.plan.y + y, this.plan.z + o.z);
  }
  /** A direction of the item's frame in the house (no translation) */
  dir(x: number, y: number, z: number, out = new Vector3()): Vector3 {
    const o = rotateY(x, z, this.plan.yaw);
    return out.set(o.x, y, o.z);
  }
  get yaw(): number {
    return this.plan.yaw;
  }
}

export interface RunEnv {
  actor: HouseActor;
  station: WorldStation;
  slot: WorldSlot;
  frame: ItemFrame;
  model: { group: Object3D; root: Object3D } | null;
  root: Object3D;
  // state two runs at the same station share (a pool game, a rally).
  shared: Map<string, unknown>;
  tick: () => number;
  rand: () => number;
  ripple?: (x: number, z: number, amp: number) => void;
  waterY?: number;
  // The pool basin in lot coordinates: swimmers keep inside it.
  basin?: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface Run {
  readonly kind: RunKind;
  update(dt: number): void;
  post?(dt: number): void;
  stop(): void;
}

export const PI = Math.PI;

export function fwd(yaw: number): { x: number; z: number } {
  return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

export function setPos(env: RunEnv, x: number, z: number, yaw: number, y = env.frame.plan.y): void {
  env.actor.place(x, y, z, yaw);
}

export function slotPlace(env: RunEnv, dx = 0, dz = 0): { x: number; z: number } {
  return { x: env.slot.x + dx, z: env.slot.z + dz };
}

export function shoulderMid(actor: HouseActor, out: Vector3): Vector3 | null {
  const l = actor.armJoint('left', 'upper', out);
  if (!l) return null;
  const r = actor.armJoint('right', 'upper', new Vector3());
  return r ? out.add(r).multiplyScalar(0.5) : out;
}

/** A flat placement with a yaw (a prop lying on a surface, its z axis along the heading) */
export function lying(position: Vector3, yaw: number): Placement {
  const p = placement();
  p.position.copy(position);
  p.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), yaw);
  return p;
}

const W = 96;
const H = 60;

export class ScreenGlow {
  readonly mesh: Mesh;
  private readonly material: MeshBasicMaterial;
  private readonly texture: CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D | null;
  private t = 0;
  private drawn = -1;
  flash = 0;

  constructor(
    parent: Object3D,
    frame: ItemFrame,
    anchor: { x: number; y: number; z: number; w: number; h: number; tilt?: number },
    private readonly game: 'tv' | 'arcade' | 'attract' = 'tv',
  ) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    this.ctx = canvas.getContext('2d');
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.magFilter = NearestFilter;
    this.texture.minFilter = NearestFilter;
    this.material = new MeshBasicMaterial({ map: this.texture, toneMapped: false });
    this.mesh = new Mesh(new PlaneGeometry(anchor.w, anchor.h), this.material);
    this.mesh.position.copy(frame.to(anchor.x, anchor.y, anchor.z + 0.015));
    // (the cabinet's screen leans back: the picture lies on it, not through it)
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.y = frame.yaw;
    this.mesh.rotation.x = -(anchor.tilt ?? 0);
    this.mesh.userData.noAO = true;
    parent.add(this.mesh);
    this.draw(0);
  }

  update(dt: number, rate: number): void {
    this.t += dt * rate;
    this.flash = Math.max(0, this.flash - dt * 1.5);
    const step = Math.floor(this.t * 2.5);
    if (step !== this.drawn) this.draw(step);
  }

  private draw(step: number): void {
    this.drawn = step;
    const g = this.ctx;
    if (!g) return;
    const t = this.t;
    if (this.game === 'tv') {
      const hue = (Math.floor(t / 14) * 47) % 360;
      g.fillStyle = `hsl(${200 + (hue % 40)}, 70%, 72%)`;
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#FFFFFF';
      for (let i = 0; i < 3; i++)
        g.fillRect(((((i * 41 - t * 3) % (W + 20)) + W + 20) % (W + 20)) - 10, 8 + i * 7, 14, 4);
      g.fillStyle = '#7CC9A2';
      g.fillRect(0, H - 14, W, 14);
      g.fillStyle = '#5FA873';
      for (let i = 0; i < 8; i++)
        g.fillRect(((((i * 14 - t * 9) % (W + 14)) + W + 14) % (W + 14)) - 7, H - 14, 6, 14);
      // a pipe or two, then the hero, jumping now and then
      g.fillStyle = '#F28B82';
      const px = ((((70 - t * 9) % 140) + 140) % 140) - 20;
      g.fillRect(px, H - 28, 10, 14);
      const jump = Math.max(0, Math.sin(t * 1.6));
      g.fillStyle = '#4A3B32';
      g.fillRect(22, H - 14 - 10 - jump * 14, 8, 10);
      g.fillStyle = '#E8C547';
      g.fillRect(23, H - 14 - 14 - jump * 14, 6, 4);
    } else if (this.game === 'attract') {
      // the cabinet's title screen while nobody plays: stars, the name, a blinking-looking prompt
      g.fillStyle = '#20203A';
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#E8C547';
      for (let i = 0; i < 18; i++) g.fillRect((i * 37) % W, (i * 23) % H, 1, 1);
      g.fillStyle = '#F28B82';
      g.font = 'bold 20px monospace';
      g.textAlign = 'center';
      g.fillText('CREW', W / 2, 26);
      g.fillStyle = '#74B9E8';
      g.fillRect(W / 2 - 24, 31, 48, 2);
      g.fillStyle = '#FFFDF6';
      g.font = 'bold 8px monospace';
      g.fillText('INSERT COIN', W / 2, 48);
    } else {
      g.fillStyle = '#20203A';
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#E8C547';
      for (let i = 0; i < 14; i++)
        g.fillRect((i * 37) % W, (((i * 23 + t * 14) % H) + H) % H, 1, 1);
      g.fillStyle = '#F28B82';
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 6; c++)
          g.fillRect(14 + c * 12 + Math.sin(t * 0.8) * 6, 6 + r * 8, 8, 5);
      g.fillStyle = '#74B9E8';
      const sx = W / 2 + Math.sin(t * 1.1) * 28;
      g.fillRect(sx - 4, H - 8, 8, 5);
      g.fillRect(sx - 1, H - 11, 2, 3);
      g.fillStyle = '#FFFDF6';
      g.fillRect(sx, (H - 12 - ((t * 30) % 40) + H) % H, 1, 4);
    }
    if (this.flash > 0.01) {
      g.fillStyle = `rgba(255,255,255,${(this.flash * 0.7).toFixed(2)})`;
      g.fillRect(0, 0, W, H);
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
