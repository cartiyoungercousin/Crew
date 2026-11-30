// The 3D side of one buddy: the mini, its blob shadow and its place in the scene

import {
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
  type Object3D,
  type Texture,
} from 'three';
import type { Buddy } from '../sim/Buddy';
import { GESTURES } from '../sim/vocab';
import { clamp, easeOutBack } from '../world/math';
import { World } from '../world/world';
import type { MiniOptions } from './mini';
import { createVrmMini, type VrmMini } from './vrmMini';
import { RIG_H } from './props';
import { bodyHit, buddyRect, laneZ, type BodyHit, type Circle, type PxRect } from './projection';

const PIVOT = { held: 0.72, default: 0.5 } as const;

export class BuddyView {
  readonly mini: VrmMini;
  readonly pivot = new Group();
  /** cancels the pivot offset and applies squash and stretch about the feet */
  readonly body = new Group();
  private readonly shadow: Mesh;
  private readonly shadowMaterial: MeshBasicMaterial;
  private lastSerial = 0;
  private lastVisual: string | null = null;
  private pxPerUnit = 1;
  private readonly tmp = new Vector3();
  lastRect: PxRect | null = null;
  rect: PxRect = { left: 0, top: 0, right: 0, bottom: 0 };
  circle: Circle = { x: 0, y: 0, r: 0 };
  /** The mouse target (a body capsule) */
  hit: BodyHit = { x: 0, y0: 0, y1: 0, r: 0 };
  head = { x: 0, y: 0 };
  changed = true;
  private lastSig = NaN;

  constructor(
    readonly buddy: Buddy,
    scene: Object3D,
    shadowTexture: Texture,
    miniOptions?: MiniOptions,
  ) {
    // The agent's roster character as a chibi (the code-built mini until it has loaded, and for
    // helpers).
    this.mini = createVrmMini(
      {
        id: buddy.id,
        name: buddy.name,
        color: buddy.color,
        characterId: buddy.characterId,
        ...(buddy.helper ? { helper: true } : {}),
      },
      miniOptions,
    );
    this.body.add(this.mini.object3d);
    this.pivot.add(this.body);
    scene.add(this.pivot);
    this.shadowMaterial = new MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.shadow = new Mesh(new PlaneGeometry(1, 1), this.shadowMaterial);
    scene.add(this.shadow);
    this.pxPerUnit = buddy.size / this.mini.height;
  }

  get id(): string {
    return this.buddy.id;
  }

  get scale(): number {
    return this.pxPerUnit;
  }

  update(
    dt: number,
    world: World,
    height: number,
    reduced: boolean,
    cursor: { x: number; y: number } | null,
  ): void {
    const b = this.buddy;
    const mini = this.mini;
    if (!b.helper) {
      mini.setCharacter(b.characterId);
      if (b.visual !== this.lastVisual) {
        this.lastVisual = b.visual;
        mini.setState(b.visual, b.label);
      }
    }
    const px = b.size / this.mini.height;
    this.pxPerUnit = px;

    mini.setMotion({
      gait: b.gait,
      speed: b.speed / px,
      facing: b.yaw,
      reduced,
      lean: b.lean.value,
      swing: b.swing,
      look: this.lookFor(b, cursor),
    });
    mini.setPose?.({ id: b.pose, t: b.poseT, amount: b.poseAmount, upper: b.upper });
    mini.setHeld?.(b.held);
    if (b.gestureSerial !== this.lastSerial) {
      this.lastSerial = b.gestureSerial;
      if (b.gesture) mini.playGesture?.(b.gesture.id, b.gesture.rate);
    }
    mini.update(dt);
    let sig = mini.fingerprint ?? 0;
    sig = (Math.imul(sig, 31) + Math.round(b.x * 4)) | 0;
    sig = (Math.imul(sig, 31) + Math.round(b.y * 4)) | 0;
    sig = (Math.imul(sig, 31) + Math.round(b.yaw * 100)) | 0;
    sig = (Math.imul(sig, 31) + Math.round(b.tilt * 200)) | 0;
    sig = (Math.imul(sig, 31) + Math.round(b.squash.value * 100)) | 0;
    sig = (Math.imul(sig, 31) + Math.round(b.pop * 100)) | 0;
    this.changed = sig !== this.lastSig;
    this.lastSig = sig;

    const pop = easeOutBack(b.pop);
    const sq = clamp(b.squash.value, -0.4, 0.5);
    const sy = 1 - 0.5 * sq;
    const sx = 1 + 0.34 * sq;
    const pivotFrac = b.held ? PIVOT.held : PIVOT.default;
    const pivotPx = pivotFrac * b.size;
    const z = laneZ(b.depth);
    // While held, (x, y) is the collar: the feet hang below it. Otherwise (x, y) is the feet.
    const feetY = b.held ? b.y + pivotPx : b.y;
    this.pivot.position.set(b.x, height - (feetY - pivotPx), z);
    this.pivot.rotation.z = -b.tilt;
    this.body.position.set(0, -pivotPx, 0);
    const s = px * Math.max(0.001, pop);
    this.body.scale.set(s * sx, s * sy, s * sx);
    this.pivot.visible = b.alpha > 0.01 && pop > 0.001;

    const floorY = world.floorYFor(b.depth);
    const onFloorLike = b.surface === 'floor' || b.surface === 'air' || b.surface === 'held';
    const lift = clamp((floorY - (b.held ? b.y + pivotPx : b.y)) / (b.size * 2), 0, 1);
    const fade = clamp(1 - lift * 0.85, 0, 1) * pop;
    this.shadow.visible = onFloorLike && fade > 0.02;
    const sw = b.size * (b.pose === 'prone_read' ? 1.5 : 0.95) * (0.65 + 0.35 * fade);
    this.shadow.scale.set(sw, sw * 0.26, 1);
    this.shadow.position.set(b.x, height - floorY + b.size * 0.02, z - 8);
    this.shadowMaterial.opacity = 0.9 * fade;

    const wide = b.pose === 'prone_read' || b.pose === 'sit_kick' ? 1.45 : 1;
    const feetForRect = b.held ? b.y + pivotPx : b.y;
    this.rect = buddyRect(b.x, feetForRect, b.size, wide);
    const cy = b.held ? b.y + pivotPx * 0.15 : b.y - b.size * (b.pose === 'prone_read' ? 0.2 : 0.5);
    this.circle = { x: b.x, y: cy, r: b.size * 0.52 + 4 };
    this.hit = bodyHit(b.x, feetForRect, b.size);
    this.updateHead(height, feetForRect);
  }

  // Where the head is on screen: from the head bone when the mini has an attach point for it.
  private updateHead(height: number, feetY: number): void {
    const b = this.buddy;
    const head = this.mini.attachPoint?.('head');
    if (head) {
      this.pivot.updateMatrixWorld(true);
      head.getWorldPosition(this.tmp);
      // The head anchor sits above the head centre; bring it back to the top of the head.
      this.head = { x: this.tmp.x, y: height - this.tmp.y - b.size * 0.05 };
    } else this.head = { x: b.x, y: feetY - b.size };
  }

  private lookFor(
    b: Buddy,
    cursor: { x: number; y: number } | null,
  ): { yaw: number; pitch: number } | null {
    const target = b.look ?? null;
    if (!target) return null;
    const dx = target.x - b.x;
    const dy = target.y - (b.y - b.size * 0.8);
    const want = Math.atan2(dx, 220);
    const yaw = clamp(want - b.yaw, -0.9, 0.9);
    const pitch = clamp(Math.atan2(dy, 260), -0.5, 0.5);
    void cursor;
    return { yaw, pitch };
  }

  get gesturing(): boolean {
    const g = this.buddy.gesture;
    return g !== null && g.t < GESTURES[g.id].dur;
  }

  dispose(): void {
    this.mini.dispose();
    this.pivot.removeFromParent();
    this.shadow.geometry.dispose();
    this.shadowMaterial.dispose();
    this.shadow.removeFromParent();
  }
}

export { RIG_H };
