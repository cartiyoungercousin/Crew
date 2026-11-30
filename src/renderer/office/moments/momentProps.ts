import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SphereGeometry,
  type Material,
  type Object3D,
} from 'three';
import { addOutline, PROP_OUTLINE } from '../scene/style/outline';
import { toonMaterial } from '../scene/style/toon';
import { DOOR_HEIGHT } from '../scene/wallTrim';
import { popScale } from './momentPlan';

export const FLAPS_CARRIED = 1.15;
export const FLAPS_OPEN = 2.25;

const KRAFT = '#C9965F';
const KRAFT_DARK = '#B07E4B';
const CREAM = '#FFF4DE';
const LEAF = '#6DAA62';
const POT = '#D9845B';
const FRAME = '#8A6248';
const BINDLE_CLOTH = '#D8605A';
const BINDLE_STICK = '#9A6F45';
const BUNDLE_REACH = 0.34;

class MomentGeometry {
  readonly body = new BoxGeometry(0.26, 0.17, 0.2);
  readonly flap = new BoxGeometry(0.26, 0.007, 0.1);
  readonly label = new BoxGeometry(0.11, 0.05, 0.004);
  readonly leaf = new SphereGeometry(0.045, 10, 8);
  readonly pot = new CylinderGeometry(0.034, 0.028, 0.05, 10);
  readonly mug = new CylinderGeometry(0.03, 0.028, 0.06, 10);
  readonly frame = new BoxGeometry(0.075, 0.09, 0.01);
  readonly stick = new CylinderGeometry(0.016, 0.016, 0.42, 6);
  readonly bundle = new SphereGeometry(0.088, 12, 9);
  readonly knot = new SphereGeometry(0.03, 8, 6);
  readonly paper = new PlaneGeometry(0.095, 0.06);
  readonly all: BufferGeometry[] = [
    this.body,
    this.flap,
    this.label,
    this.leaf,
    this.pot,
    this.mug,
    this.frame,
    this.stick,
    this.bundle,
    this.knot,
    this.paper,
  ];
}

function part(parent: Object3D, geometry: BufferGeometry, material: Material, x: number, y: number, z: number): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

// A cardboard box of belongings. Origin at the centre of the box; +z faces the way its carrier
// faces.
export class CarryBox {
  readonly group = new Group();
  private readonly front = new Group();
  private readonly back = new Group();
  inUse = false;

  constructor(g: MomentGeometry) {
    this.group.name = 'MomentBox';
    const kraft = toonMaterial(KRAFT);
    const body = part(this.group, g.body, kraft, 0, 0, 0);
    addOutline(body, PROP_OUTLINE);
    part(this.group, g.label, toonMaterial(CREAM), 0, 0.01, 0.102);
    // the flaps, hinged on the top edges (front at +z, back at -z); 0 = closed, they swing up and
    // out
    const flapMat = toonMaterial(KRAFT_DARK);
    this.front.position.set(0, 0.085, 0.1);
    part(this.front, g.flap, flapMat, 0, 0, -0.05);
    this.back.position.set(0, 0.085, -0.1);
    part(this.back, g.flap, flapMat, 0, 0, 0.05);
    this.group.add(this.front, this.back);
    // what pokes out: a little plant in its pot, a mug, a photo frame
    const plant = new Group();
    plant.position.set(0.065, 0.075, 0.02);
    part(plant, g.pot, toonMaterial(POT), 0, 0, 0);
    const leaves = part(plant, g.leaf, toonMaterial(LEAF), 0, 0.055, 0);
    leaves.scale.set(1, 1.25, 1);
    this.group.add(plant);
    part(this.group, g.mug, toonMaterial(CREAM), -0.07, 0.07, 0.03);
    const frame = part(this.group, g.frame, toonMaterial(FRAME), -0.02, 0.09, -0.06);
    frame.rotation.x = -0.25;
    this.group.visible = false;
  }

  // How far the flaps stand open (radians).
  setFlaps(angle: number): void {
    this.front.rotation.x = angle;
    this.back.rotation.x = -angle;
  }
}

export class Bindle {
  readonly group = new Group();
  private readonly stick: Mesh;
  private readonly bundle = new Group();
  inUse = false;

  constructor(g: MomentGeometry) {
    this.group.name = 'MomentBindle';
    // the stick lies across the mouth (along x), the bundle hangs from its outer end
    this.stick = part(this.group, g.stick, toonMaterial(BINDLE_STICK), 0.15, 0, 0);
    this.stick.rotation.z = Math.PI / 2;
    const cloth = toonMaterial(BINDLE_CLOTH);
    part(this.bundle, g.bundle, cloth, 0, -0.075, 0);
    part(this.bundle, g.knot, cloth, 0, 0.012, 0);
    this.bundle.position.set(BUNDLE_REACH, 0, 0);
    this.group.add(this.bundle);
    addOutline(this.group, PROP_OUTLINE);
    this.group.visible = false;
  }

  // On the back: only the bundle, sitting on the anchor. In the mouth: the stick and the hanging
  // bundle.
  setOnBack(onBack: boolean): void {
    this.stick.visible = !onBack;
    this.bundle.position.set(onBack ? 0 : BUNDLE_REACH, onBack ? 0.05 : 0, 0);
    // on the back it is the whole silhouette (no stick): a touch bigger, so it reads as a pack from
    // across the room
    this.bundle.scale.setScalar(onBack ? 1.3 : 1);
  }
}

const GLOW_COLOUR = '#FFD49A';
const GLOW_PANEL = 0.5;
const GLOW_FLOOR = 0.32;
const GLOW_RATE = 7;

export class DoorGlow {
  readonly group = new Group();
  private readonly panelMat: MeshBasicMaterial;
  private readonly floorMat: MeshBasicMaterial;
  private readonly panelGeo: PlaneGeometry;
  private readonly floorGeo: BufferGeometry;
  private level = 0;
  private holdFor = 0;

  constructor() {
    this.group.name = 'DoorGlow';
    this.panelMat = new MeshBasicMaterial({
      color: GLOW_COLOUR,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.panelMat.toneMapped = false;
    this.panelGeo = new PlaneGeometry(0.8, DOOR_HEIGHT * 0.95);
    const panel = new Mesh(this.panelGeo, this.panelMat);
    panel.position.set(0, (DOOR_HEIGHT * 0.95) / 2, 0.035);
    panel.userData.noAO = true;
    this.group.add(panel);
    // the wedge on the floor
    this.floorGeo = new BufferGeometry();
    const near = 0.42;
    const far = 0.85;
    const depth = 1.6;
    this.floorGeo.setAttribute(
      'position',
      new Float32BufferAttribute(
        [-near, 0, 0.04, near, 0, 0.04, far, 0, depth, -far, 0, depth],
        3,
      ),
    );
    const warm = new Color(GLOW_COLOUR);
    this.floorGeo.setAttribute(
      'color',
      new Float32BufferAttribute([warm.r, warm.g, warm.b, warm.r, warm.g, warm.b, 0, 0, 0, 0, 0, 0], 3),
    );
    this.floorGeo.setIndex([0, 2, 1, 0, 3, 2]);
    this.floorMat = new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
    this.floorMat.toneMapped = false;
    const floor = new Mesh(this.floorGeo, this.floorMat);
    floor.position.y = 0.014;
    floor.userData.noAO = true;
    this.group.add(floor);
    this.group.visible = false;
  }

  place(x: number, width: number): void {
    this.group.position.set(x, 0, 0);
    this.group.scale.set(Math.max(0.6, width / 0.9), 1, 1);
  }

  // Light the doorway for at least `seconds` (several walkers share it: the longest hold wins).
  open(seconds: number): void {
    this.holdFor = Math.max(this.holdFor, seconds);
  }

  get animating(): boolean {
    return this.holdFor > 0 || this.level > 0.002;
  }

  update(dt: number, reduced: boolean): void {
    this.holdFor = Math.max(0, this.holdFor - dt);
    const target = this.holdFor > 0 ? 1 : 0;
    if (reduced) this.level = target * 0.6;
    else this.level += (target - this.level) * Math.min(1, dt * GLOW_RATE);
    if (this.level < 0.002 && target === 0) this.level = 0;
    this.group.visible = this.level > 0;
    this.panelMat.opacity = GLOW_PANEL * this.level;
    this.floorMat.opacity = GLOW_FLOOR * this.level;
  }

  // Off at once (the room is changing).
  reset(): void {
    this.holdFor = 0;
    this.level = 0;
    this.group.visible = false;
  }

  dispose(): void {
    this.panelGeo.dispose();
    this.floorGeo.dispose();
    this.panelMat.dispose();
    this.floorMat.dispose();
    this.group.removeFromParent();
  }
}

const PIECES = 22;
const PUFF_SECONDS = 1.7;
const GRAVITY = -2.2;
const CONFETTI_COLOURS = ['#FFE7A3', '#FFC94A', '#FF8F70', '#62D6B6', '#93B8FF'] as const;

export class ConfettiPuff {
  readonly group = new Group();
  private readonly pieces: Mesh[] = [];
  // Per piece: velocity x, y, z and spin rates.
  private readonly vel = new Float32Array(PIECES * 3);
  private readonly spin = new Float32Array(PIECES * 2);
  private t = PUFF_SECONDS;
  inUse = false;

  constructor(g: MomentGeometry, materials: readonly Material[]) {
    this.group.name = 'MomentConfetti';
    for (let i = 0; i < PIECES; i++) {
      const mesh = new Mesh(g.paper, materials[i % materials.length]!);
      mesh.userData.noAO = true;
      this.group.add(mesh);
      this.pieces.push(mesh);
      // a fixed, even spread with a little variety (no randomness: every puff is the same pleasant
      // shape)
      const a = (i / PIECES) * Math.PI * 2 + (i % 3) * 0.21;
      const out = 0.7 + ((i * 37) % 10) * 0.04;
      this.vel[i * 3] = Math.cos(a) * out;
      this.vel[i * 3 + 1] = 1.45 + ((i * 53) % 10) * 0.07;
      this.vel[i * 3 + 2] = Math.sin(a) * out;
      this.spin[i * 2] = 3 + (i % 4) * 1.4;
      this.spin[i * 2 + 1] = 3 + (i % 5) * 1.7;
    }
    this.group.visible = false;
  }

  burst(x: number, y: number, z: number): void {
    this.group.position.set(x, y, z);
    this.t = 0;
    this.group.visible = true;
  }

  get playing(): boolean {
    return this.t < PUFF_SECONDS;
  }

  update(dt: number): void {
    if (this.t >= PUFF_SECONDS) return;
    this.t += dt;
    const t = Math.min(this.t, PUFF_SECONDS);
    // air drag: the pieces slow down as they spread, then flutter down
    const drift = (1 - Math.exp(-2.2 * t)) / 2.2;
    const shrink = t < PUFF_SECONDS * 0.7 ? 1 : 1 - (t - PUFF_SECONDS * 0.7) / (PUFF_SECONDS * 0.3);
    const grow = popScale(Math.min(1, t / 0.15));
    for (let i = 0; i < PIECES; i++) {
      const p = this.pieces[i]!;
      p.position.set(
        this.vel[i * 3]! * drift,
        this.vel[i * 3 + 1]! * drift + 0.5 * GRAVITY * t * t * 0.35,
        this.vel[i * 3 + 2]! * drift,
      );
      p.rotation.set(t * this.spin[i * 2]!, t * this.spin[i * 2 + 1]!, 0);
      p.scale.setScalar(Math.max(0.001, shrink * grow));
    }
    if (this.t >= PUFF_SECONDS) {
      this.group.visible = false;
      this.inUse = false;
    }
  }

  stop(): void {
    this.t = PUFF_SECONDS;
    this.group.visible = false;
    this.inUse = false;
  }
}

export class MomentKit {
  private readonly geo = new MomentGeometry();
  private readonly confettiMats: MeshBasicMaterial[];
  private readonly boxes: CarryBox[] = [];
  private readonly bindles: Bindle[] = [];
  private readonly puffs: ConfettiPuff[] = [];
  readonly door: DoorGlow;

  constructor(private readonly parent: Object3D) {
    this.confettiMats = CONFETTI_COLOURS.map((c) => {
      const m = new MeshBasicMaterial({ color: c, side: DoubleSide });
      m.toneMapped = false;
      return m;
    });
    this.door = new DoorGlow();
    parent.add(this.door.group);
  }

  takeBox(): CarryBox {
    let box = this.boxes.find((b) => !b.inUse);
    if (!box) {
      box = new CarryBox(this.geo);
      this.boxes.push(box);
      this.parent.add(box.group);
    }
    box.inUse = true;
    box.setFlaps(FLAPS_CARRIED);
    box.group.scale.setScalar(1);
    return box;
  }

  giveBox(box: CarryBox): void {
    box.inUse = false;
    box.group.visible = false;
  }

  takeBindle(): Bindle {
    let bindle = this.bindles.find((b) => !b.inUse);
    if (!bindle) {
      bindle = new Bindle(this.geo);
      this.bindles.push(bindle);
      this.parent.add(bindle.group);
    }
    bindle.inUse = true;
    bindle.group.scale.setScalar(1);
    return bindle;
  }

  giveBindle(bindle: Bindle): void {
    bindle.inUse = false;
    bindle.group.visible = false;
  }

  confetti(x: number, y: number, z: number): boolean {
    let puff = this.puffs.find((p) => !p.inUse);
    if (!puff) {
      if (this.puffs.length >= 3) return false;
      puff = new ConfettiPuff(this.geo, this.confettiMats);
      this.puffs.push(puff);
      this.parent.add(puff.group);
    }
    puff.inUse = true;
    puff.burst(x, y, z);
    return true;
  }

  get animating(): boolean {
    return this.door.animating || this.puffs.some((p) => p.playing);
  }

  update(dt: number, reduced: boolean): void {
    this.door.update(dt, reduced);
    for (const puff of this.puffs) if (puff.inUse) puff.update(dt);
  }

  reset(): void {
    for (const box of this.boxes) this.giveBox(box);
    for (const bindle of this.bindles) this.giveBindle(bindle);
    for (const puff of this.puffs) puff.stop();
    this.door.reset();
  }

  get pooled(): { boxes: number; bindles: number; puffs: number } {
    return { boxes: this.boxes.length, bindles: this.bindles.length, puffs: this.puffs.length };
  }

  dispose(): void {
    // the outline hulls are cached per source geometry and shared by every box: free each once
    const hulls = new Set<BufferGeometry>();
    for (const root of [...this.boxes.map((b) => b.group), ...this.bindles.map((b) => b.group)]) {
      root.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh && mesh.userData.isOutline) hulls.add(mesh.geometry);
      });
      root.removeFromParent();
    }
    for (const hull of hulls) hull.dispose();
    for (const puff of this.puffs) puff.group.removeFromParent();
    for (const geometry of this.geo.all) geometry.dispose();
    for (const material of this.confettiMats) material.dispose();
    this.door.dispose();
    this.boxes.length = 0;
    this.bindles.length = 0;
    this.puffs.length = 0;
  }
}
