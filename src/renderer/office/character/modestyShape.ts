// the shape of the modesty layer (the shorts under every skirt), as pure maths on plain points

import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

export interface SkinSample {
  p: Vector3;
  wHips: number;
  wLeft: number;
  wRight: number;
}

export interface ShapeInput {
  hipL: Vector3;
  hipR: Vector3;
  kneeL: Vector3;
  kneeR: Vector3;
  skin: readonly SkinSample[];
  /** The lowest point of the skirt cloth (y), or null when unknown */
  hemY: number | null;
}

export interface Pelvis {
  center: Vector3;
  lat: Vector3;
  up: Vector3;
  fwd: Vector3;
  a: number;
  b: number;
  c: number;
}

export interface ModestyShape {
  hipL: Vector3;
  hipR: Vector3;
  axisL: Vector3;
  axisR: Vector3;
  lengthL: number;
  lengthR: number;
  radius: [number, number, number];
  hemT: number;
  ball: number;
  pelvis: Pelvis;
  waistY: number;
}

export const SAMPLE_T = [0.1, 0.45, 0.8] as const;
export const SHELL_MARGIN = 1.04;
const SKIN_PERCENTILE = 0.97;
const RING_SEGMENTS = 14;
const TUBE_RINGS = 9;

function percentile(values: number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}

interface Leg {
  hip: Vector3;
  axis: Vector3;
  length: number;
}

function legOf(hip: Vector3, knee: Vector3): Leg {
  const axis = knee.clone().sub(hip);
  const length = Math.max(0.05, axis.length());
  return { hip, axis: axis.divideScalar(length), length };
}

const _q = new Vector3();

// Fit the shell to a body.
export function fitShape(input: ShapeInput): ModestyShape {
  const legL = legOf(input.hipL, input.kneeL);
  const legR = legOf(input.hipR, input.kneeR);
  const thigh = (legL.length + legR.length) / 2;
  const hipY = (input.hipL.y + input.hipR.y) / 2;
  const spacing = input.hipL.distanceTo(input.hipR);

  // How thick the skin of the thighs is, from the vertices that follow each thigh
  const radialAt = (t0: number, window: number): number[] => {
    const out: number[] = [];
    for (const s of input.skin) {
      for (const [leg, w] of [
        [legL, s.wLeft],
        [legR, s.wRight],
      ] as const) {
        if (w < 0.5) continue;
        _q.copy(s.p).sub(leg.hip);
        const along = _q.dot(leg.axis);
        if (Math.abs(along / leg.length - t0) > window) continue;
        out.push(_q.addScaledVector(leg.axis, -along).length());
      }
    }
    return out;
  };
  const fallback = spacing * 0.65;
  const radius = SAMPLE_T.map((t0) => {
    let values = radialAt(t0, 0.15);
    if (values.length < 6) values = radialAt(t0, 0.3);
    const r = percentile(values, SKIN_PERCENTILE);
    // never bulkier than the hip spacing allows (a stray vertex would otherwise fatten the
    // estimate)
    return Math.min(Number.isFinite(r) && r > 0.01 ? r : fallback, spacing * 0.75) * SHELL_MARGIN;
  }) as [number, number, number];
  const ball = radius[0];

  // The hem: just under the skirt's, measured on the real cloth.
  const hemT =
    input.hemY === null ? 0.5 : Math.min(0.6, Math.max(0.3, (hipY - input.hemY) / thigh + 0.08));
  const waistY = hipY + 0.25 * thigh;

  const lat = input.hipL.clone().sub(input.hipR).normalize();
  const up = new Vector3(0, 1, 0);
  const fwd = new Vector3().crossVectors(lat, up).normalize();
  const center = input.hipL.clone().add(input.hipR).multiplyScalar(0.5);
  center.y += ball * 0.15;
  const pelvis: Pelvis = {
    center,
    lat,
    up,
    fwd,
    a: spacing / 2 + ball * 0.55,
    b: ball * 1.25,
    c: ball * 1.2,
  };
  const shape: ModestyShape = {
    hipL: input.hipL.clone(),
    hipR: input.hipR.clone(),
    axisL: legL.axis,
    axisR: legR.axis,
    lengthL: legL.length,
    lengthR: legR.length,
    radius,
    hemT,
    ball,
    pelvis,
    waistY,
  };

  const base = { a: pelvis.a, b: pelvis.b, c: pelvis.c };
  for (let iteration = 0; iteration < 6; iteration++) {
    let worst = 1;
    for (const s of zoneOf(shape, input)) {
      if (coveredByLegs(shape, s.p)) continue;
      const n = pelvisNorm(pelvis, s.p);
      if (n > 1 && n < 2.2) worst = Math.max(worst, n);
    }
    if (worst <= 1) break;
    const k = worst * 1.02;
    pelvis.a = Math.min(base.a * 1.4, pelvis.a * k);
    pelvis.b = Math.min(base.b * 1.4, pelvis.b * k);
    pelvis.c = Math.min(base.c * 1.4, pelvis.c * k);
  }
  return shape;
}

/** The body vertices where underwear could be painted */
export function zoneOf(shape: ModestyShape, input: ShapeInput): SkinSample[] {
  const hipY = (shape.hipL.y + shape.hipR.y) / 2;
  const thigh = (shape.lengthL + shape.lengthR) / 2;
  // a hair above the hem itself: the skin right at the hem line is bare leg, not underwear
  const hemY = hipY - shape.hemT * thigh + 0.03 * thigh;
  return input.skin.filter((s) => {
    if (s.wHips + s.wLeft + s.wRight < 0.5) return false;
    return s.p.y <= shape.waistY && s.p.y >= hemY;
  });
}

function pelvisNorm(pelvis: Pelvis, p: Vector3): number {
  _q.copy(p).sub(pelvis.center);
  const x = _q.dot(pelvis.lat) / pelvis.a;
  const y = _q.dot(pelvis.up) / pelvis.b;
  const z = _q.dot(pelvis.fwd) / pelvis.c;
  return Math.sqrt(x * x + y * y + z * z);
}

/** The shell's radius along the thigh at fraction t (piecewise linear through the measured bands) */
export function radiusAt(shape: ModestyShape, t: number): number {
  const r = shape.radius;
  if (t <= SAMPLE_T[0]) return r[0];
  if (t >= SAMPLE_T[2]) return r[2];
  const [lo, hi, i] =
    t < SAMPLE_T[1] ? [SAMPLE_T[0], SAMPLE_T[1], 0] : [SAMPLE_T[1], SAMPLE_T[2], 1];
  const k = (t - lo) / (hi - lo);
  return r[i]! * (1 - k) + r[i! + 1]! * k;
}

function coveredByLegs(shape: ModestyShape, p: Vector3): boolean {
  for (const [hip, axis, length] of [
    [shape.hipL, shape.axisL, shape.lengthL],
    [shape.hipR, shape.axisR, shape.lengthR],
  ] as const) {
    _q.copy(p).sub(hip);
    if (_q.length() <= shape.ball) return true;
    const along = _q.dot(axis);
    if (along < 0 || along > length * shape.hemT) continue;
    const radial = _q.addScaledVector(axis, -along).length();
    if (radial <= radiusAt(shape, along / length)) return true;
  }
  return false;
}

/** Is this point inside the shell (so the shell, not the body, is what a viewer would see)? */
export function isCovered(shape: ModestyShape, p: Vector3): boolean {
  return pelvisNorm(shape.pelvis, p) <= 1 || coveredByLegs(shape, p);
}

export interface Coverage {
  /** Vertices that must be covered */
  zone: number;
  covered: number;
  // The worst uncovered vertex: how far outside the shell it is (world units).
  worstOutside: number;
}

export function coverage(shape: ModestyShape, input: ShapeInput): Coverage {
  const zone = zoneOf(shape, input);
  let covered = 0;
  let worstOutside = 0;
  for (const s of zone) {
    if (isCovered(shape, s.p)) {
      covered++;
      continue;
    }
    // distance outside the nearest piece, roughly (ellipsoid radial excess or tube radial excess)
    const n = pelvisNorm(shape.pelvis, s.p);
    worstOutside = Math.max(
      worstOutside,
      (n - 1) * Math.min(shape.pelvis.a, shape.pelvis.b, shape.pelvis.c),
    );
  }
  return { zone: zone.length, covered, worstOutside };
}

class MeshBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly skinIndex: number[] = [];
  readonly indices: number[] = [];

  vertex(p: Vector3, n: Vector3, bone: number): number {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.skinIndex.push(bone, 0, 0, 0);
    return this.positions.length / 3 - 1;
  }

  // A grid of vertices (rows x columns around) joined into quads.
  grid(rows: number, cols: number, first: number): void {
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols; c++) {
        const c1 = (c + 1) % cols;
        const a = first + r * cols + c;
        const b = first + r * cols + c1;
        const d = first + (r + 1) * cols + c;
        const e = first + (r + 1) * cols + c1;
        this.indices.push(a, b, d, b, e, d);
      }
    }
  }

  ellipsoid(center: Vector3, ax: Vector3, ay: Vector3, az: Vector3, bone: number): void {
    const rows = 9;
    const first = this.positions.length / 3;
    const p = new Vector3();
    const n = new Vector3();
    for (let r = 0; r < rows; r++) {
      const phi = (r / (rows - 1)) * Math.PI;
      for (let c = 0; c < RING_SEGMENTS; c++) {
        const theta = (c / RING_SEGMENTS) * Math.PI * 2;
        const x = Math.sin(phi) * Math.cos(theta);
        const y = Math.cos(phi);
        const z = Math.sin(phi) * Math.sin(theta);
        p.copy(center).addScaledVector(ax, x).addScaledVector(ay, y).addScaledVector(az, z);
        // the normal of an ellipsoid: the sphere direction through the inverse radii
        n.set(0, 0, 0)
          .addScaledVector(ax, x / ax.lengthSq())
          .addScaledVector(ay, y / ay.lengthSq())
          .addScaledVector(az, z / az.lengthSq())
          .normalize();
        this.vertex(p, n, bone);
      }
    }
    this.grid(rows, RING_SEGMENTS, first);
  }

  tube(
    start: Vector3,
    axis: Vector3,
    length: number,
    radii: (t: number) => number,
    bone: number,
  ): void {
    const u = new Vector3(1, 0, 0);
    if (Math.abs(axis.dot(u)) > 0.9) u.set(0, 0, 1);
    const v = new Vector3().crossVectors(axis, u).normalize();
    u.crossVectors(v, axis).normalize();
    const first = this.positions.length / 3;
    const p = new Vector3();
    const n = new Vector3();
    for (let r = 0; r < TUBE_RINGS; r++) {
      const t = r / (TUBE_RINGS - 1);
      const radius = radii(t);
      for (let c = 0; c < RING_SEGMENTS; c++) {
        const theta = (c / RING_SEGMENTS) * Math.PI * 2;
        n.set(0, 0, 0).addScaledVector(u, Math.cos(theta)).addScaledVector(v, Math.sin(theta));
        p.copy(start)
          .addScaledVector(axis, t * length)
          .addScaledVector(n, radius);
        this.vertex(p, n, bone);
      }
    }
    this.grid(TUBE_RINGS, RING_SEGMENTS, first);
  }
}

export function buildGeometry(shape: ModestyShape, withOutlineGroup = true): BufferGeometry {
  const b = new MeshBuilder();
  const { pelvis } = shape;
  b.ellipsoid(
    pelvis.center,
    pelvis.lat.clone().multiplyScalar(pelvis.a),
    pelvis.up.clone().multiplyScalar(pelvis.b),
    pelvis.fwd.clone().multiplyScalar(pelvis.c),
    0,
  );
  const ballAxes = [
    new Vector3(shape.ball, 0, 0),
    new Vector3(0, shape.ball, 0),
    new Vector3(0, 0, shape.ball),
  ] as const;
  for (const [bone, hip, axis, length] of [
    [1, shape.hipL, shape.axisL, shape.lengthL],
    [2, shape.hipR, shape.axisR, shape.lengthR],
  ] as const) {
    b.ellipsoid(hip, ballAxes[0], ballAxes[1], ballAxes[2], bone);
    b.tube(hip, axis, length * shape.hemT, (t) => radiusAt(shape, t * shape.hemT), bone);
  }
  const g = new BufferGeometry();
  const count = b.positions.length / 3;
  g.setAttribute('position', new BufferAttribute(new Float32Array(b.positions), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(b.normals), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(b.skinIndex), 4));
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) weights[i * 4] = 1;
  g.setAttribute('skinWeight', new BufferAttribute(weights, 4));
  g.setIndex(new BufferAttribute(new Uint32Array(b.indices), 1));
  g.addGroup(0, b.indices.length, 0);
  if (withOutlineGroup) g.addGroup(0, b.indices.length, 1);
  return g;
}
