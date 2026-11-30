import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type SkinnedMesh,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CharacterRig } from './CharacterRig';
import { OUTLINE_WIDTH, disposeToon, toonModel, type ToonResult } from './glbToon';
import {
  ACCESSORY_SLOT,
  personalityOf,
  type AccessoryFit,
  type AccessorySlot,
  type AccessorySpec,
} from './personality';

export interface HeadMetrics {
  jointY: number;
  /** The crown: what a hat sits on (a high percentile, so a stray ahoge or ear tip does not lift it) */
  top: number;
  bottom: number;
  halfW: number;
  skullW: number;
  front: number;
  back: number;
  centerZ: number;
  /** the eye line and the half distance between the eyes */
  eyeY: number;
  eyeX: number;
  faceZ: number;
  // Ear height.
  earY: number;
  neck: { x: number; y: number; z: number; rx: number; rz: number; length: number; tilt: number };
  /** The chest's front at the sternum (for a lanyard), or null for a rig without one */
  chest: { y: number; z: number } | null;
}

export interface AccessoryFrame {
  frame: Object3D;
  /** The outline width the rig's own meshes use, in this frame's units */
  outline: number;
}

const _v = new Vector3();
const _inv = new Matrix4();

export function accessoryFrame(rig: CharacterRig): AccessoryFrame {
  const tilt = (rig as unknown as { tilt?: Object3D }).tilt;
  if (rig.animal && tilt) return { frame: tilt, outline: OUTLINE_WIDTH * rig.scale };
  return { frame: rig.root, outline: OUTLINE_WIDTH };
}

function settleRig(rig: CharacterRig): void {
  if (rig.animal) {
    const animator = rig.createAnimator?.();
    animator?.play('proc:animal.stand', 0, 0);
    animator?.update(0);
  }
  rig.update(0);
}

function forEachVertex(
  rig: CharacterRig,
  frame: Object3D,
  visit: (p: Vector3, mesh: Mesh, index: number) => void,
): void {
  frame.updateMatrixWorld(true);
  _inv.copy(frame.matrixWorld).invert();
  rig.root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const skinned = (o as SkinnedMesh).isSkinnedMesh === true;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i);
      if (skinned) (o as SkinnedMesh).applyBoneTransform(i, _v);
      _v.applyMatrix4(mesh.matrixWorld).applyMatrix4(_inv);
      visit(_v, mesh, i);
    }
  });
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))]!;
}

function subtree(root: Object3D): Set<Object3D> {
  const set = new Set<Object3D>();
  root.traverse((o) => set.add(o));
  return set;
}

/** Which bone a skinned vertex follows most */
function dominantBone(mesh: SkinnedMesh, index: number): Object3D | null {
  const si = mesh.geometry.getAttribute('skinIndex');
  const sw = mesh.geometry.getAttribute('skinWeight');
  if (!si || !sw) return null;
  let best = 0;
  let w = -1;
  for (let k = 0; k < 4; k++) {
    const x = sw.getComponent(index, k);
    if (x > w) {
      w = x;
      best = si.getComponent(index, k);
    }
  }
  return mesh.skeleton.bones[best] ?? null;
}

const named = (mesh: Mesh, re: RegExp): boolean => re.test(mesh.name);
const HAIR = /hair|ponytail|bangs|bun|ahoge|beard|moustache|mustache/i;
const EYES = /^eyes?([._]\d+)?$/i;
const isWorn = (mesh: Mesh): boolean => mesh.name.startsWith('Accessory:');

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

export interface RigBounds {
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  halfX: number;
}

export function rigBounds(rig: CharacterRig, options: { settle?: boolean } = {}): RigBounds {
  const { frame } = accessoryFrame(rig);
  if (options.settle !== false) settleRig(rig);
  const b: RigBounds = {
    minY: Infinity,
    maxY: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
    halfX: 0,
  };
  forEachVertex(rig, frame, (p, mesh) => {
    if (isWorn(mesh)) return;
    b.minY = Math.min(b.minY, p.y);
    b.maxY = Math.max(b.maxY, p.y);
    b.minZ = Math.min(b.minZ, p.z);
    b.maxZ = Math.max(b.maxZ, p.z);
    b.halfX = Math.max(b.halfX, Math.abs(p.x));
  });
  return b;
}

export function measureHead(
  rig: CharacterRig,
  options: { settle?: boolean } = {},
): HeadMetrics | null {
  const { frame } = accessoryFrame(rig);
  const head = rig.getBone('head');
  if (!head) return null;
  if (options.settle !== false) settleRig(rig);
  frame.updateMatrixWorld(true);
  const toFrame = (o: Object3D): Vector3 => frame.worldToLocal(o.getWorldPosition(new Vector3()));
  const joint = toFrame(head);
  const animal = rig.animal === true;
  const neckNode: Object3D | null = animal
    ? ((rig as unknown as { bones?: Map<string, { node: Object3D }> }).bones?.get('neck')?.node ??
      null)
    : rig.getBone('neck');
  const headSet = animal ? subtree(head) : null;

  const hx: number[] = [];
  const hy: number[] = [];
  const hz: number[] = [];
  const hHair: number[] = [];
  const bodyFront: { y: number; x: number; z: number }[] = [];
  const eyes: Vector3[] = [];
  forEachVertex(rig, frame, (p, mesh, i) => {
    if (isWorn(mesh)) return;
    if (named(mesh, EYES)) {
      eyes.push(p.clone());
      return;
    }
    if (animal) {
      const bone = (mesh as SkinnedMesh).isSkinnedMesh
        ? dominantBone(mesh as SkinnedMesh, i)
        : null;
      if (bone && headSet!.has(bone)) {
        hx.push(p.x);
        hy.push(p.y);
        hz.push(p.z);
        hHair.push(0);
      }
      return;
    }
    if (p.y >= joint.y - 0.005) {
      hx.push(p.x);
      hy.push(p.y);
      hz.push(p.z);
      hHair.push(named(mesh, HAIR) ? 1 : 0);
    }
    // the torso's front surface, for the chest
    if (Math.abs(p.x) < 0.07) bodyFront.push({ y: p.y, x: p.x, z: p.z });
  });
  if (hy.length < 20) return null;

  const top = percentile(hy, animal ? 0.985 : 0.97);
  const bottom = animal ? percentile(hy, 0.02) : joint.y;
  const H = Math.max(0.05, top - bottom);

  // eyes: the eye meshes, else the eye bones, else a proportion of the head
  let eyeY: number;
  let eyeX: number;
  if (eyes.length >= 4) {
    eyeY = eyes.reduce((s, e) => s + e.y, 0) / eyes.length;
    eyeX = Math.max(
      0.01,
      percentile(
        eyes.map((e) => Math.abs(e.x)),
        0.5,
      ),
    );
  } else {
    const l = rig.getBone('leftEye' as never);
    const r = rig.getBone('rightEye' as never);
    if (l && r) {
      const a = toFrame(l);
      const b = toFrame(r);
      eyeY = (a.y + b.y) / 2;
      eyeX = Math.abs(a.x - b.x) / 2;
    } else {
      eyeY = top - 0.46 * H;
      eyeX = 0.42 * H * 0.35;
    }
  }

  // the cranium band: from the eye line to just under the crown, where a hat or a band sits
  const bandLo = eyeY;
  const bandHi = top - 0.1 * H;
  const skullX: number[] = [];
  const allX: number[] = [];
  const bz: number[] = [];
  for (let i = 0; i < hy.length; i++) {
    const y = hy[i]!;
    if (y < bandLo || y > bandHi) continue;
    allX.push(Math.abs(hx[i]!));
    bz.push(hz[i]!);
    if (!hHair[i]) skullX.push(Math.abs(hx[i]!));
  }
  const hairW = Math.max(
    0.03,
    percentile(allX.length ? allX : hx.map(Math.abs), animal ? 0.96 : 0.9),
  );
  const skullW = skullX.length > 8 ? percentile(skullX, 0.95) : hairW * 0.82;
  // what a hat or a headband must clear
  const halfW = animal
    ? hairW > 0.14 * rig.height
      ? 0.08 * rig.height
      : clamp(hairW, 0.05 * rig.height, 0.14 * rig.height)
    : clamp(hairW, skullW + 0.004, skullW * 1.3 + 0.012);
  const front = percentile(bz.length ? bz : hz, 0.985);
  const back = percentile(bz.length ? bz : hz, 0.03);
  const centerZ = (front + back) / 2;

  // the face surface at the eyes
  const faceBand: number[] = [];
  for (let i = 0; i < hy.length; i++)
    if (Math.abs(hy[i]! - eyeY) < 0.03 && Math.abs(hx[i]!) < halfW * 0.7 && !hHair[i])
      faceBand.push(hz[i]!);
  const faceZ = faceBand.length ? percentile(faceBand, 0.9) : front;
  const earY = eyeY - 0.012 * (skullW / 0.085);

  // the neck: the segment from the neck bone to the head joint, as wide as the skin around it
  const neckPos = neckNode ? toFrame(neckNode) : joint.clone().add(new Vector3(0, -0.08, 0));
  const mid = neckPos.clone().lerp(joint, 0.55);
  const length = Math.max(0.03, neckPos.distanceTo(joint));
  let rx = clamp(skullW * 0.5, 0.025, 0.09);
  let rz = rx;
  let cz = mid.z;
  let tilt = 0;
  if (animal) {
    // A collar goes just behind and under the head
    const Hv = rig.height;
    const headLen = clamp(front - back, 0.05 * Hv, 0.3 * Hv);
    rx = clamp(halfW * 0.82, 0.04 * Hv, 0.13 * Hv);
    // a neck is about as deep as it is wide
    rz = clamp(headLen * 0.36, rx * 0.75, rx * 1.3);
    cz = back + headLen * 0.4;
    mid.y = bottom + 0.06 * H;
    tilt = 0.55;
  }
  let chest: HeadMetrics['chest'] = null;
  if (!animal) {
    const upper = rig.getBone('upperChest') ?? rig.getBone('chest');
    if (upper) {
      const y = toFrame(upper).y;
      const ys = bodyFront.filter((b) => Math.abs(b.y - y) < 0.04).map((b) => b.z);
      if (ys.length) chest = { y, z: percentile(ys, 0.92) };
    }
  }
  return {
    jointY: joint.y,
    top,
    bottom,
    halfW,
    skullW,
    front,
    back,
    centerZ,
    eyeY,
    eyeX,
    faceZ,
    earY,
    neck: { x: 0, y: mid.y, z: animal ? cz : mid.z, rx, rz, length, tilt: animal ? tilt : 0 },
    chest,
  };
}

class Parts {
  private readonly byColor = new Map<string, BufferGeometry[]>();

  add(geometry: BufferGeometry, color: string, matrix?: Matrix4): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    if (matrix) g.applyMatrix4(matrix);
    // every part carries exactly the same attributes, so they merge
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    const list = this.byColor.get(color) ?? [];
    list.push(g);
    this.byColor.set(color, list);
  }

  build(name: string): Group {
    const group = new Group();
    group.name = name;
    for (const [color, geometries] of this.byColor) {
      const merged = mergeGeometries(geometries, false);
      for (const g of geometries) g.dispose();
      if (!merged) continue;
      const material = new MeshStandardMaterial({ color: new Color(color) });
      material.name = `${name}_${color.slice(1)}`;
      const mesh = new Mesh(merged, material);
      mesh.name = `${name}_${color.slice(1)}`;
      group.add(mesh);
    }
    this.byColor.clear();
    return group;
  }
}

const M = new Matrix4();
const Q = new Quaternion();
const EULER_Q = new Quaternion();
const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const AXIS_Z = new Vector3(0, 0, 1);

function at(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = sx,
  sz = sx,
): Matrix4 {
  Q.identity();
  EULER_Q.setFromAxisAngle(AXIS_X, rx);
  Q.multiply(EULER_Q);
  EULER_Q.setFromAxisAngle(AXIS_Y, ry);
  Q.multiply(EULER_Q);
  EULER_Q.setFromAxisAngle(AXIS_Z, rz);
  Q.multiply(EULER_Q);
  return M.clone().compose(new Vector3(x, y, z), Q.clone(), new Vector3(sx, sy, sz));
}

/** A tube along the points (open or closed), constant radius */
function tube(points: Vector3[], radius: number, closed: boolean, segments = 48): BufferGeometry {
  return new TubeGeometry(
    new CatmullRomCurve3(points, closed, 'centripetal'),
    segments,
    radius,
    7,
    closed,
  );
}

type Neck = HeadMetrics['neck'];

function ringPoint(n: Neck, rx: number, rz: number, angle: number, dy = 0): Vector3 {
  const x = Math.sin(angle) * rx;
  const z = Math.cos(angle) * rz;
  const c = Math.cos(n.tilt);
  const s = Math.sin(n.tilt);
  return new Vector3(n.x + x, n.y + dy * c - z * s, n.z + dy * s + z * c);
}

function ringPoints(n: Neck, rx: number, rz: number, dy = 0, count = 28): Vector3[] {
  const out: Vector3[] = [];
  for (let i = 0; i < count; i++) out.push(ringPoint(n, rx, rz, (i / count) * Math.PI * 2, dy));
  return out;
}

// Points of an ellipse in the XZ plane around (cx, y, cz).
function ellipseXZ(cx: number, y: number, cz: number, rx: number, rz: number, n = 40): Vector3[] {
  const out: Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push(new Vector3(cx + Math.sin(a) * rx, y, cz + Math.cos(a) * rz));
  }
  return out;
}

function sphere(parts: Parts, color: string, m: Matrix4, detail = 14): void {
  parts.add(new SphereGeometry(1, detail, Math.max(6, detail - 4)), color, m);
}

function crown(parts: Parts, color: string, m: Matrix4, shoulder = 0.5): void {
  const profile: Vector2[] = [];
  const pts: [number, number][] = [
    [1, 0],
    [1, shoulder * 0.8],
    [0.985, shoulder],
    [0.93, shoulder + (1 - shoulder) * 0.35],
    [0.8, shoulder + (1 - shoulder) * 0.62],
    [0.58, shoulder + (1 - shoulder) * 0.84],
    [0.3, shoulder + (1 - shoulder) * 0.96],
    [0, 1],
  ];
  for (const [r, y] of pts) profile.push(new Vector2(r, y));
  parts.add(new LatheGeometry(profile, 36), color, m);
}

function band(
  parts: Parts,
  color: string,
  cx: number,
  y: number,
  cz: number,
  rx: number,
  rz: number,
  height: number,
  rotX = 0,
): void {
  const g = new CylinderGeometry(1, 1, height, 44, 1, true);
  parts.add(g, color, at(cx, y, cz, rotX, 0, 0, rx, 1, rz));
}

interface Build {
  parts: Parts;
  m: HeadMetrics;
  colors: Readonly<Record<string, string>>;
  fit: AccessoryFit;
  d(x: number): number;
}

const BUILDERS: Record<AccessorySpec['kind'], (b: Build) => void> = {
  headband({ parts, m, colors, d }) {
    // a sweatband across the forehead and round the crown, with a knot and two tails at the back
    const y = m.eyeY + (m.top - m.eyeY) * 0.58;
    const rx = m.halfW * 1.1;
    const rz = ((m.front - m.back) / 2) * 1.1;
    band(parts, colors.main!, 0, y, m.centerZ, rx, rz, d(0.036), 0.06);
    const bz = m.back - d(0.004);
    sphere(parts, colors.main!, at(0, y, bz, 0, 0, 0, d(0.016), d(0.016), d(0.012)));
    for (const s of [-1, 1])
      parts.add(
        new BoxGeometry(d(0.014), d(0.05), d(0.006)),
        colors.main!,
        at(s * d(0.012), y - d(0.03), bz - d(0.008), 0.35, 0, s * 0.35),
      );
  },
  bow({ parts, m, colors, d }) {
    // a hair bow high on one side of the head: two triangular wings meeting at a knot, two short
    // tails
    const x = m.halfW * 0.52;
    const y = m.top - (m.top - m.eyeY) * 0.1;
    const z = m.centerZ + (m.front - m.back) * 0.12;
    for (const sd of [-1, 1]) {
      const wing = new Shape();
      wing.moveTo(0, 0);
      wing.lineTo(sd * d(0.05), d(0.03));
      wing.lineTo(sd * d(0.054), 0);
      wing.lineTo(sd * d(0.05), -d(0.03));
      wing.closePath();
      parts.add(
        new ExtrudeGeometry(wing, { depth: d(0.01), bevelEnabled: false }),
        colors.main!,
        at(x, y, z - d(0.005), 0.25, 0, sd * 0.12),
      );
      parts.add(
        new BoxGeometry(d(0.012), d(0.045), d(0.006)),
        colors.main!,
        at(x + sd * d(0.008), y - d(0.034), z, 0.25, 0, sd * 0.3),
      );
    }
    sphere(parts, colors.trim!, at(x, y, z + d(0.004), 0, 0, 0, d(0.014), d(0.014), d(0.012)));
  },
  headphones(b) {
    headphonesFor(b, false);
  },
  headphonesBehind(b) {
    headphonesFor(b, true);
  },
  aliceBand({ parts, m, colors, d }) {
    // a slim band across the top of the head, from ear to ear, with a gem at one side
    const z = m.centerZ + (m.front - m.back) * 0.14;
    const rx = m.halfW * 1.02;
    const ry = m.top - m.earY + d(0.004);
    const pts: Vector3[] = [];
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI;
      pts.push(
        new Vector3(Math.cos(a) * rx, m.earY + Math.sin(a) * ry, z - Math.sin(a) * d(0.012)),
      );
    }
    parts.add(tube(pts, d(0.0065), false, 40), colors.main!);
    sphere(
      parts,
      colors.accent!,
      at(
        rx * Math.cos(Math.PI * 0.3),
        m.earY + Math.sin(Math.PI * 0.3) * ry + d(0.004),
        z + d(0.004),
        0,
        0,
        0,
        d(0.011),
      ),
      10,
    );
  },
  pencil({ parts, m, colors, d }) {
    // a pencil behind the left ear, point forward
    const len = d(0.17);
    const c = new Vector3(m.halfW * 1.1, m.earY + d(0.028), m.centerZ + d(0.01));
    const pose = at(c.x, c.y, c.z, Math.PI / 2 - 0.22, 0.08, 0);
    parts.add(new CylinderGeometry(d(0.0058), d(0.0058), len, 6), colors.main!, pose);
    // the point and the eraser sit at the two ends of the pencil's axis
    const axis = new Vector3(0, 1, 0).transformDirection(pose);
    const tip = c.clone().addScaledVector(axis, len / 2 + d(0.008));
    const end = c.clone().addScaledVector(axis, -len / 2 - d(0.004));
    parts.add(
      new CylinderGeometry(d(0.0014), d(0.0058), d(0.018), 6),
      colors.trim!,
      at(tip.x, tip.y, tip.z, Math.PI / 2 - 0.22, 0.08, 0),
    );
    parts.add(
      new CylinderGeometry(d(0.0062), d(0.0062), d(0.014), 6),
      colors.accent!,
      at(end.x, end.y, end.z, Math.PI / 2 - 0.22, 0.08, 0),
    );
  },
  glasses({ parts, m, colors, d }) {
    // round frames in front of the eyes, a bridge and two arms to the ears
    const ex = Math.max(m.eyeX, m.skullW * 0.38);
    const r = m.skullW * 0.3;
    const z = m.faceZ + d(0.012);
    for (const s of [-1, 1]) {
      parts.add(new TorusGeometry(r, d(0.0042), 6, 28), colors.main!, at(s * ex, m.eyeY, z));
      parts.add(
        tube(
          [
            new Vector3(s * (ex + r), m.eyeY, z),
            new Vector3(s * m.skullW * 1.0, m.eyeY + d(0.004), z - d(0.05)),
            new Vector3(s * m.skullW * 1.02, m.earY, m.centerZ + d(0.01)),
          ],
          d(0.0034),
          false,
          10,
        ),
        colors.main!,
      );
    }
    parts.add(
      tube(
        [
          new Vector3(-ex + r, m.eyeY + r * 0.15, z),
          new Vector3(0, m.eyeY + r * 0.28, z + d(0.004)),
          new Vector3(ex - r, m.eyeY + r * 0.15, z),
        ],
        d(0.0034),
        false,
        8,
      ),
      colors.main!,
    );
  },
  beanie({ parts, m, colors, d }) {
    // a knitted cap pushed a little back, with a folded brim
    const yb = m.eyeY + (m.top - m.eyeY) * 0.42;
    const rx = m.halfW * 1.17;
    const rz = ((m.front - m.back) / 2) * 1.14;
    const tilt = -0.14;
    const cz = m.centerZ - d(0.004);
    crown(
      parts,
      colors.main!,
      at(0, yb, cz, tilt, 0, 0, rx, (m.top - yb) * 1.25 + d(0.026), rz),
      0.5,
    );
    parts.add(
      tube(ellipseXZ(0, 0, 0, rx * 1.005, rz * 1.005, 44), d(0.0135), true, 44),
      colors.trim!,
      at(0, yb, cz, tilt),
    );
    sphere(parts, colors.trim!, at(0, m.top + d(0.022), cz - d(0.01), tilt, 0, 0, d(0.017)), 10);
  },
  visor({ parts, m, colors, d }) {
    // a sports visor: a band round the head at the brow and a curved peak, the crown open
    const y = m.eyeY + (m.top - m.eyeY) * 0.5;
    const rx = m.halfW * 1.03;
    const rz = ((m.front - m.back) / 2) * 1.03;
    band(parts, colors.main!, 0, y, m.centerZ, rx, rz, d(0.03), 0.04);
    band(parts, colors.trim!, 0, y - d(0.017), m.centerZ, rx * 1.006, rz * 1.006, d(0.006), 0.04);
    // the peak: a flattened disc pointing forward and a little down
    parts.add(
      new SphereGeometry(1, 20, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      colors.main!,
      at(
        0,
        y - d(0.004),
        m.front + d(0.012),
        0.16,
        0,
        0,
        m.skullW * 0.82,
        d(0.009),
        m.skullW * 0.74,
      ),
    );
  },
  flatCap({ parts, m, colors, d }) {
    // a flat cap: a low, wide crown that leans forward, a small peak
    const yb = m.eyeY + (m.top - m.eyeY) * 0.5;
    const rx = m.halfW * 1.13;
    const rz = ((m.front - m.back) / 2) * 1.12;
    const cz = m.centerZ + d(0.012);
    crown(
      parts,
      colors.main!,
      at(0, yb, cz, -0.1, 0, 0, rx, (m.top - yb) * 0.95 + d(0.014), rz),
      0.3,
    );
    parts.add(
      new CylinderGeometry(1, 1, d(0.012), 40),
      colors.trim!,
      at(0, yb, cz, -0.1, 0, 0, rx * 1.0, 1, rz * 1.0),
    );
    parts.add(
      new SphereGeometry(1, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      colors.trim!,
      at(0, yb - d(0.002), m.front + d(0.006), 0.28, 0, 0, m.halfW * 0.7, d(0.008), m.halfW * 0.5),
    );
    sphere(parts, colors.trim!, at(0, m.top + d(0.006), cz + d(0.01), 0, 0, 0, d(0.011)), 8);
  },
  neckerchief({ parts, m, colors, d }) {
    // a knotted bandana: a ring at the neck and a plain triangle hanging in front
    const n = m.neck;
    const rx = n.rx + d(0.012);
    const rz = n.rz + d(0.012);
    parts.add(tube(ringPoints(n, rx, rz), d(0.011), true, 28), colors.main!);
    const w = rx * 1.55;
    const hgt = Math.max(rz * 2.1, d(0.085));
    const shape = new Shape();
    shape.moveTo(-w, 0);
    shape.lineTo(w, 0);
    shape.lineTo(0, -hgt);
    shape.closePath();
    const f = ringPoint(n, rx, rz, 0, d(0.004));
    parts.add(
      new ExtrudeGeometry(shape, { depth: d(0.006), bevelEnabled: false }),
      colors.main!,
      at(f.x, f.y, f.z + d(0.002), n.tilt + 0.28),
    );
  },
  bellCollar({ parts, m, colors, d }) {
    // a collar with a small bell at the throat
    const n = m.neck;
    const rx = n.rx + d(0.01);
    const rz = n.rz + d(0.01);
    parts.add(tube(ringPoints(n, rx, rz), d(0.0125), true, 28), colors.main!);
    const f = ringPoint(n, rx, rz, 0, -d(0.018));
    sphere(parts, colors.accent!, at(f.x, f.y, f.z + d(0.01), 0, 0, 0, d(0.02)), 14);
    parts.add(
      new BoxGeometry(d(0.034), d(0.004), d(0.004)),
      colors.main!,
      at(f.x, f.y + d(0.002), f.z + d(0.027)),
    );
  },
  scarf({ parts, m, colors, d }) {
    // a thick knitted scarf wound round the neck with one end hanging down the front
    const n = m.neck;
    const rx = n.rx + d(0.02);
    const rz = n.rz + d(0.02);
    parts.add(tube(ringPoints(n, rx, rz), d(0.022), true, 28), colors.main!);
    parts.add(
      tube(ringPoints(n, rx * 1.02, rz * 1.02, -d(0.026)), d(0.017), true, 28),
      colors.trim!,
    );
    const f = ringPoint(n, rx, rz, 0, -d(0.09));
    parts.add(
      new BoxGeometry(d(0.05), d(0.15), d(0.014)),
      colors.main!,
      at(f.x + rx * 0.45, f.y, f.z + d(0.014), n.tilt + 0.12, 0, 0.06),
    );
    const g = ringPoint(n, rx, rz, 0, -d(0.12));
    parts.add(
      new BoxGeometry(d(0.05), d(0.026), d(0.0155)),
      colors.trim!,
      at(g.x + rx * 0.45, g.y, g.z + d(0.015), n.tilt + 0.12, 0, 0.06),
    );
  },
  lanyard({ parts, m, colors, d }) {
    // a lanyard round the neck's base with a badge on the chest
    const c = m.chest;
    if (!c) return;
    const n = m.neck;
    const rx = n.rx + d(0.03);
    const rz = n.rz + d(0.03);
    const y = n.y - n.length * 0.25;
    parts.add(tube(ellipseXZ(n.x, y, n.z, rx, rz, 28), d(0.0055), true, 28), colors.main!);
    const end = new Vector3(0, c.y - d(0.015), c.z + d(0.008));
    for (const s of [-1, 1])
      parts.add(
        tube(
          [
            new Vector3(s * rx, y - d(0.004), n.z + rz * 0.5),
            new Vector3(s * rx * 0.55, (y + end.y) / 2, (n.z + rz * 0.5 + end.z) / 2 + d(0.004)),
            end,
          ],
          d(0.0055),
          false,
          12,
        ),
        colors.main!,
      );
    parts.add(
      new BoxGeometry(d(0.058), d(0.078), d(0.006)),
      colors.trim!,
      at(0, end.y - d(0.04), end.z + d(0.004), 0.06),
    );
    parts.add(
      new BoxGeometry(d(0.058), d(0.02), d(0.0065)),
      colors.main!,
      at(0, end.y - d(0.012), end.z + d(0.005), 0.06),
    );
  },
};

function headphonesFor({ parts, m, colors, d }: Build, behind: boolean): void {
  const earY = m.earY;
  const x = m.halfW * 1.03;
  const z = m.centerZ - d(0.004);
  for (const s of [-1, 1]) {
    parts.add(
      new CylinderGeometry(d(0.034), d(0.034), d(0.022), 20),
      colors.accent!,
      at(s * x, earY, z, 0, 0, Math.PI / 2),
    );
    parts.add(
      new CylinderGeometry(d(0.038), d(0.038), d(0.014), 20),
      colors.main!,
      at(s * (x + d(0.014)), earY, z, 0, 0, Math.PI / 2),
    );
  }
  const pts: Vector3[] = [];
  if (behind) {
    // round the back of the head at ear height, clear of the ears on top
    const rz = (m.front - m.back) / 2 + d(0.01);
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI; // 0 = left ear, pi = right ear, through the back
      pts.push(
        new Vector3(Math.cos(a) * (x + d(0.012)), earY - d(0.004), m.centerZ - Math.sin(a) * rz),
      );
    }
  } else {
    const ry = m.top - earY + d(0.012);
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI;
      pts.push(new Vector3(Math.cos(a) * (x + d(0.014)), earY + Math.sin(a) * ry, z));
    }
  }
  parts.add(tube(pts, d(0.0095), false, 40), colors.main!);
}

const OUTLINE_SCALE: Partial<Record<AccessorySpec['kind'], number>> = {
  glasses: 0.22,
  pencil: 0.45,
  aliceBand: 0.45,
  lanyard: 0.45,
  headphones: 0.65,
  headphonesBehind: 0.65,
  bellCollar: 0.7,
};

export interface AccessoryHandle {
  readonly group: Group;
  readonly kind: AccessorySpec['kind'];
  readonly slot: AccessorySlot;
  readonly metrics: HeadMetrics;
  dispose(): void;
}

/** Are these two joints (in the rest pose) closer than a twelfth of the animal's height */
function jointsTogether(a: Object3D, b: Object3D, height: number): boolean {
  a.updateWorldMatrix(true, false);
  b.updateWorldMatrix(true, false);
  const pa = new Vector3().setFromMatrixPosition(a.matrixWorld);
  const pb = new Vector3().setFromMatrixPosition(b.matrixWorld);
  return pa.distanceTo(pb) < height / 12;
}

export function accessoryBone(rig: CharacterRig, slot: AccessorySlot): Object3D | null {
  if (slot === 'head') return rig.getBone('head');
  if (slot === 'neck') {
    if (rig.animal) {
      const neck = (rig as unknown as { bones?: Map<string, { node: Object3D }> }).bones?.get(
        'neck',
      )?.node;
      const head = rig.getBone('head');
      if (neck && head && jointsTogether(neck, head, rig.height)) return null;
      return neck ?? head;
    }
    return rig.getBone('neck') ?? rig.getBone('head');
  }
  return rig.getBone('upperChest') ?? rig.getBone('chest');
}

export function buildAccessory(
  spec: AccessorySpec,
  metrics: HeadMetrics,
  outline = OUTLINE_WIDTH,
): { group: Group; toon: ToonResult } {
  const parts = new Parts();
  const fit = spec.fit ?? {};
  const scale = fit.scale ?? 1;
  const d = (x: number) => x * (metrics.halfW / 0.09) * scale;
  const colors = { main: '#888888', trim: '#dddddd', accent: '#bb8844', ...spec.colors };
  BUILDERS[spec.kind]({ parts, m: metrics, colors, fit, d });
  const group = parts.build(`Accessory:${spec.kind}`);
  // fit: a shift in fractions of the head's half width (the whole accessory moves, whatever it is)
  group.position.set(
    (fit.side ?? 0) * metrics.halfW,
    (fit.up ?? 0) * metrics.halfW,
    (fit.fwd ?? 0) * metrics.halfW,
  );
  group.updateMatrix();
  group.traverse((o) => {
    o.frustumCulled = false;
  });
  const toon = toonModel(group, outline * (OUTLINE_SCALE[spec.kind] ?? 1));
  return { group, toon };
}

export function placementTrusted(rig: CharacterRig, metrics: HeadMetrics): boolean {
  const crew = (rig as unknown as { crew?: { faceYaw: number; anchors: { nose: number[] } } }).crew;
  if (!rig.animal || !crew) return true;
  const yaw = (crew.faceYaw * Math.PI) / 180;
  const nose = new Vector3(crew.anchors.nose[0], crew.anchors.nose[1], crew.anchors.nose[2])
    .applyAxisAngle(new Vector3(0, 1, 0), yaw)
    .multiplyScalar(rig.scale);
  return Math.abs(metrics.front - nose.z) < 0.25 * rig.height;
}

export function attachAccessory(
  rig: CharacterRig,
  spec: AccessorySpec,
  metrics: HeadMetrics | null = measureHead(rig),
  boneFor: (slot: AccessorySlot) => Object3D | null = (slot) => accessoryBone(rig, slot),
): AccessoryHandle | null {
  if (!metrics || !placementTrusted(rig, metrics)) return null;
  const slot = ACCESSORY_SLOT[spec.kind];
  const bone = boneFor(slot);
  if (!bone) return null;
  const { frame, outline } = accessoryFrame(rig);
  const { group, toon } = buildAccessory(spec, metrics, outline);
  frame.updateMatrixWorld(true);
  bone.updateWorldMatrix(true, false);
  // frame coordinates -> the bone's local frame (the rig is in its rest pose
  const offset = group.matrix.clone();
  const local = new Matrix4()
    .copy(bone.matrixWorld)
    .invert()
    .multiply(frame.matrixWorld)
    .multiply(offset);
  group.position.set(0, 0, 0);
  group.matrix.copy(local);
  group.matrix.decompose(group.position, group.quaternion, group.scale);
  group.matrixAutoUpdate = true;
  bone.add(group);
  let disposed = false;
  const handle: AccessoryHandle = {
    group,
    kind: spec.kind,
    slot,
    metrics,
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      group.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh) mesh.geometry.dispose();
      });
      disposeToon(toon);
    },
  };
  const rigDispose = rig.dispose.bind(rig);
  rig.dispose = () => {
    handle.dispose();
    rigDispose();
  };
  return handle;
}

export function dressRig(rig: CharacterRig, characterId: string): AccessoryHandle | null {
  const entry = personalityOf(characterId);
  return entry ? attachAccessory(rig, entry.accessory) : null;
}
