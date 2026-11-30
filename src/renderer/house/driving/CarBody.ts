import {
  Box3,
  DataTexture,
  Group,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RGBAFormat,
  Vector3,
  type BufferGeometry,
  type Material,
  type MeshToonMaterial,
  type Object3D,
} from 'three';
import type { ModulePart } from '../world/ModuleLibrary';
import { mergeByMaterial } from '../world/StaticMerge';
import { VEHICLE_POINTS } from '../world/catalog/models/vehicles';

interface Wheel {
  pivot: Group;
  /** Rolls */
  spin: Group;
  front: boolean;
  radius: number;
}

export interface CarPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

const WHEEL = /^wheel_([fr])[lr]?$/;

let patch: DataTexture | null = null;
function patchTexture(): DataTexture {
  if (patch) return patch;
  const n = 48;
  const px = new Uint8Array(n * n * 4);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const u = Math.max(0, Math.abs((i + 0.5) / n - 0.5) * 2 - 0.55) / 0.45;
      const v = Math.max(0, Math.abs((k + 0.5) / n - 0.5) * 2 - 0.55) / 0.45;
      const f = Math.max(0, 1 - Math.hypot(u, v));
      px[(k * n + i) * 4 + 3] = Math.round(255 * f * f * (3 - 2 * f));
    }
  patch = new DataTexture(px, n, n, RGBAFormat);
  patch.magFilter = LinearFilter;
  patch.minFilter = LinearFilter;
  patch.needsUpdate = true;
  return patch;
}

function merged(
  parts: readonly ModulePart[],
  frame: Matrix4,
  materialFor: (m: Material) => Material,
): Mesh[] {
  return mergeByMaterial(
    parts.map((p) => ({
      geometry: p.geometry,
      material: materialFor(p.material),
      matrices: [new Matrix4().multiplyMatrices(frame, p.matrix)],
    })),
    {
      castShadow: (m) => !(m as MeshBasicMaterial).isMeshBasicMaterial,
      receiveShadow: (m) => (m as MeshToonMaterial).isMeshToonMaterial === true,
    },
  );
}

function boxOf(parts: readonly ModulePart[]): Box3 {
  const out = new Box3();
  const one = new Box3();
  for (const p of parts) {
    if (!p.geometry.boundingBox) p.geometry.computeBoundingBox();
    out.union(one.copy(p.geometry.boundingBox as Box3).applyMatrix4(p.matrix));
  }
  return out;
}

export class CarBody {
  readonly group = new Group();
  private readonly tilt = new Group();
  private readonly wheels: Wheel[] = [];
  private fork: { group: Group; axis: Vector3 } | null = null;
  private readonly geometries: BufferGeometry[] = [];
  private readonly solid: Mesh[] = [];
  private blob: Mesh | null = null;
  private rolled = 0;
  private indoors: Object3D | null = null;

  constructor(
    itemId: string,
    parts: readonly ModulePart[],
    materialFor: (m: Material) => Material,
    private readonly footprint: { w: number; d: number },
  ) {
    this.group.name = `Car:${itemId}`;
    this.group.rotation.order = 'YXZ';
    this.tilt.rotation.order = 'YXZ';
    this.group.add(this.tilt);
    const wheels = new Map<string, ModulePart[]>();
    const fork: ModulePart[] = [];
    const body: ModulePart[] = [];
    const steers = VEHICLE_POINTS[itemId]?.fork;
    for (const p of parts) {
      const wheel = p.path.find((n) => WHEEL.test(n));
      if (wheel) wheels.set(wheel, [...(wheels.get(wheel) ?? []), p]);
      else if (steers && p.path.includes('fork')) fork.push(p);
      else body.push(p);
    }
    this.take(this.tilt, merged(body, new Matrix4(), materialFor));
    let bars: Group | null = null;
    let hub = new Vector3();
    if (steers) {
      hub = new Vector3(...steers.hub);
      bars = new Group();
      bars.position.copy(hub);
      this.take(
        bars,
        merged(fork, new Matrix4().makeTranslation(-hub.x, -hub.y, -hub.z), materialFor),
      );
      this.tilt.add(bars);
      this.fork = { group: bars, axis: new Vector3(...steers.head).sub(hub).normalize() };
    }
    for (const [name, list] of wheels) {
      const box = boxOf(list);
      const c = box.getCenter(new Vector3());
      const size = box.getSize(new Vector3());
      const front = name.startsWith('wheel_f');
      // (a model drawn a little shorter than built has oval wheels
      const round = size.z > 1e-6 ? size.y / size.z : 1;
      const frame = new Matrix4()
        .makeScale(1, 1, round)
        .multiply(new Matrix4().makeTranslation(-c.x, -c.y, -c.z));
      const spin = new Group();
      this.take(spin, merged(list, frame, materialFor));
      const pivot = new Group();
      pivot.name = name;
      pivot.add(spin);
      if (bars && front) {
        pivot.position.copy(c).sub(hub);
        bars.add(pivot);
      } else {
        pivot.position.copy(c);
        this.tilt.add(pivot);
      }
      this.wheels.push({ pivot, spin, front: front && !bars, radius: Math.max(0.05, size.y / 2) });
    }
  }

  private take(parent: Group, meshes: Mesh[]): void {
    for (const m of meshes) {
      m.name = 'CarPart';
      this.geometries.push(m.geometry);
      this.solid.push(m);
      parent.add(m);
    }
  }

  /** The names of the wheels that turn (the tests and the checks) */
  get wheelNames(): string[] {
    return this.wheels.map((w) => w.pivot.name);
  }

  moveOut(to: Object3D): void {
    if (this.group.parent === to) return;
    this.indoors ??= this.group.parent;
    to.add(this.group);
  }

  place(p: CarPose): void {
    this.group.position.set(p.x, p.y, p.z);
    this.group.rotation.set(-p.pitch, p.yaw, p.roll);
  }

  roll(steer: number, metres: number): void {
    this.rolled += metres;
    for (const w of this.wheels) {
      if (w.front) w.pivot.rotation.y = steer;
      w.spin.rotation.x = (this.rolled / w.radius) % (Math.PI * 2);
    }
    if (this.fork) this.fork.group.quaternion.setFromAxisAngle(this.fork.axis, steer);
  }

  lean(pitch: number, roll: number): void {
    this.tilt.rotation.set(-pitch, 0, roll);
  }

  setMoving(on: boolean, patchOn = on): void {
    for (const m of this.solid)
      m.castShadow = !on && !(m.material as MeshBasicMaterial).isMeshBasicMaterial;
    if (patchOn && !this.blob) {
      const mat = new MeshBasicMaterial({
        map: patchTexture(),
        color: '#1b2230',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -40,
        polygonOffsetUnits: -160,
      });
      // the house's lamp level never touches it
      mat.userData.shared = true;
      this.blob = new Mesh(new PlaneGeometry(1, 1), mat);
      this.blob.name = 'CarShadow';
      this.blob.rotation.x = -Math.PI / 2;
      this.blob.position.y = 0.03;
      this.blob.scale.set(this.footprint.w * 1.12, this.footprint.d * 1.06, 1);
      this.blob.renderOrder = 3;
      this.group.add(this.blob);
    }
    if (this.blob) this.blob.visible = patchOn;
  }

  rest(): void {
    this.indoors?.add(this.group);
    this.indoors = null;
    this.roll(0, 0);
    this.lean(0, 0);
    this.setMoving(false);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    if (this.blob) {
      this.blob.geometry.dispose();
      (this.blob.material as Material).dispose();
      this.blob = null;
    }
    this.group.removeFromParent();
  }
}
