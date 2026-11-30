// The little things the gags bring

import {
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  BoxGeometry,
  Group,
  Mesh,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { toonMaterial } from '../scene/style/toon';
import { addOutline, PROP_OUTLINE } from '../scene/style/outline';

export const PEN = { length: 0.23, radius: 0.0125, tip: 0.034 } as const;

export class PenProp {
  /** The pen as a child of the hand: positioned in the palm, turned by `setSpin` */
  readonly group = new Group();
  private readonly pivot = new Group();
  private readonly owned: { dispose(): void }[] = [];
  private hand: Object3D | null = null;
  private readonly scaleProbe = new Vector3();

  constructor(accent = '#4d86c6') {
    this.group.name = 'GagPen';
    this.group.visible = false;
    // built along +X with its tip toward -X (a right hand's fingers point to -X in the T-pose the
    // bones are in)
    const body = new CylinderGeometry(PEN.radius, PEN.radius, PEN.length, 10);
    body.rotateZ(Math.PI / 2);
    const tip = new ConeGeometry(PEN.radius, PEN.tip, 10);
    tip.rotateZ(Math.PI / 2); // points to -X after the turn below
    tip.translate(-(PEN.length / 2 + PEN.tip / 2), 0, 0);
    const clip = new BoxGeometry(PEN.length * 0.32, PEN.radius * 0.55, PEN.radius * 0.7);
    clip.translate(PEN.length * 0.28, PEN.radius * 1.15, 0);
    const cap = new CylinderGeometry(PEN.radius * 1.12, PEN.radius * 1.12, PEN.length * 0.14, 10);
    cap.rotateZ(Math.PI / 2);
    cap.translate(PEN.length * 0.43, 0, 0);
    this.owned.push(body, tip, clip, cap);
    const bodyMesh = new Mesh(body, toonMaterial(accent, { unique: true }));
    const tipMesh = new Mesh(tip, toonMaterial('#4a4547'));
    const clipMesh = new Mesh(clip, toonMaterial('#d9d4cb'));
    const capMesh = new Mesh(cap, toonMaterial('#fff9ee'));
    this.owned.push(bodyMesh.material as Material);
    for (const m of [bodyMesh, tipMesh, clipMesh, capMesh]) {
      m.castShadow = true;
      this.pivot.add(m);
    }
    this.group.add(this.pivot);
    addOutline(this.group, PROP_OUTLINE * 0.7);
  }

  attach(hand: Object3D | null): boolean {
    this.group.removeFromParent();
    this.hand = hand;
    if (!hand) return false;
    hand.updateWorldMatrix(true, false);
    hand.getWorldScale(this.scaleProbe);
    const k = 1 / Math.max(1e-4, this.scaleProbe.x);
    this.group.scale.setScalar(k);
    // held between thumb and fingers
    this.group.position.set(-0.058 * k, 0.004 * k, 0.014 * k);
    hand.add(this.group);
    return true;
  }

  get attached(): boolean {
    return this.hand !== null && this.group.parent === this.hand;
  }

  setShown(on: boolean): void {
    this.group.visible = on && this.attached;
  }

  // Turn the pen in the plane of the palm (radians): the spin. 0 = along the fingers, the tip
  // toward them.
  setSpin(angle: number): void {
    this.pivot.rotation.y = angle;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.hand = null;
  }
}

// The pen turns in the fingers
export function penSpinAngle(t: number): number {
  const turns = 2.5;
  const k = Math.min(1, Math.max(0, t / 2.4));
  // ease out so the last turn is the slowest: the pen is "caught"
  const eased = 1 - (1 - k) * (1 - k);
  return eased * turns * Math.PI * 2 + 0.35 * Math.sin(t * 9) * (1 - k) * 0.4;
}

function zTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const z = () => {
      ctx.beginPath();
      ctx.moveTo(18, 18);
      ctx.lineTo(46, 18);
      ctx.lineTo(18, 46);
      ctx.lineTo(46, 46);
    };
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 13;
    z();
    ctx.stroke();
    ctx.strokeStyle = '#7a675a';
    ctx.lineWidth = 7;
    z();
    ctx.stroke();
  }
  return new CanvasTexture(canvas);
}

const Z_COUNT = 3;
const Z_SECONDS = 2.6;

export class ZzzFx {
  readonly group = new Group();
  private readonly sprites: Sprite[] = [];
  private readonly texture: CanvasTexture;
  private clock = 0;
  private amount = 0;

  constructor() {
    this.group.name = 'GagZzz';
    this.texture = zTexture();
    for (let i = 0; i < Z_COUNT; i++) {
      const s = new Sprite(
        new SpriteMaterial({ map: this.texture, transparent: true, opacity: 0, depthWrite: false }),
      );
      s.userData.noAO = true;
      s.visible = false;
      this.group.add(s);
      this.sprites.push(s);
    }
  }

  update(dt: number, on: boolean, reduced = false): void {
    this.amount += ((on ? 1 : 0) - this.amount) * Math.min(1, dt * 3);
    if (!on && this.amount < 0.02) this.amount = 0;
    this.clock += dt;
    this.sprites.forEach((s, i) => {
      const k = (this.clock / Z_SECONDS + i / Z_COUNT) % 1;
      const rise = reduced ? 0.12 : k * 0.3;
      s.visible = this.amount > 0.02;
      s.position.set(0.04 + k * 0.05 + Math.sin(this.clock * 1.4 + i * 2) * 0.012, rise, 0);
      s.scale.setScalar(0.05 + k * 0.05);
      (s.material as SpriteMaterial).opacity = 0.9 * this.amount * Math.sin(Math.PI * k);
    });
  }

  get visible(): boolean {
    return this.amount > 0.02;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const s of this.sprites) s.material.dispose();
    this.texture.dispose();
  }
}
