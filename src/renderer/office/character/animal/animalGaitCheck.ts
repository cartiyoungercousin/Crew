// An automatic check of an animal's walk and run

import { Matrix4, Vector3, type Object3D, type SkinnedMesh } from 'three';
import { AnimalAnimator, strideOf } from './animalPlayer';
import {
  boundVertex,
  legOwnership,
  posedVertex,
  soleHeight,
  solePointOf,
  soleVertices,
  LEG_ORDER,
} from './animalLegs';
import { LEG_NAMES, type AnimalBone, type AnimalRig } from './AnimalRig';

export type GaitName = 'clipWalk' | 'clipRun' | 'procWalk' | 'procRun' | 'trotWalk' | 'trotRun';

export const GAITS: Readonly<
  Record<GaitName, { ref: string; run: boolean; label: string; perUnit: number }>
> = {
  clipWalk: { ref: 'clip:Walk', run: false, label: 'walk clip', perUnit: 8 },
  clipRun: { ref: 'clip:Run', run: true, label: 'run clip', perUnit: 6 },
  procWalk: { ref: 'proc:animal.gait', run: false, label: 'procedural walk', perUnit: 8 },
  procRun: { ref: 'proc:animal.gaitRun', run: true, label: 'procedural run', perUnit: 6 },
  trotWalk: { ref: 'proc:animal.trot', run: false, label: 'trot walk', perUnit: 8 },
  trotRun: { ref: 'proc:animal.trotRun', run: true, label: 'trot run', perUnit: 6 },
};

export const GAIT_LIMITS = {
  stretch: 1.03,
  // any leg bone's own axes against rest.
  scaleDev: 0.03,
  skinEdge: 1.6,
  skinEdgeMax: 4,
  /** Worst planted sole in the world, as a fraction of the stride */
  drift: 0.1,
  /** worst sole speed in stance against the body's speed (0 = planted) */
  slide: 0.35,
  strideError: 0.12,
  minDuty: 0.2,
} as const;

export interface GaitOptions {
  /** Whole cycles to sample (the last one is analysed; the first lets the pose settle). Default 2. */
  cycles?: number;
  samplesPerCycle?: number;
  stridePerCycle?: number;
  groundTol?: number;
}

export interface LegReport {
  leg: (typeof LEG_NAMES)[number];
  duty: number;
  driftAbs: number;
  drift: number;
  slide: number;
  // Highest the lowest part of the sole gets above the floor (fraction of the animal's height).
  clearance: number;
  fitStride: number;
}

export interface GaitReport {
  animal: string;
  gait: GaitName;
  ref: string;
  stride: number;
  fitStride: number;
  strideError: number;
  stretch: number;
  scaleDev: number;
  boneSlide: number;
  skinEdge: number;
  skinEdgeMax: number;
  drift: number;
  driftMean: number;
  driftAbs: number;
  slide: number;
  duty: number;
  clearance: number;
  legs: LegReport[];
}

interface LegChain {
  leg: (typeof LEG_NAMES)[number];
  nodes: Object3D[];
  sole: { mesh: SkinnedMesh; index: number }[];
}

interface SkinEdge {
  mesh: SkinnedMesh;
  a: number;
  b: number;
  rest: number;
}

const MIN_EDGE = 0.03;

const _v = new Vector3();
const _w = new Vector3();
const _m = new Matrix4();

function legNodes(rig: AnimalRig, leg: (typeof LEG_NAMES)[number]): Object3D[] {
  const out: Object3D[] = [];
  for (const part of ['girdle', 'upper', 'lower', 'paw'] as const) {
    const node = rig.bones.get(`leg${leg}_${part}` as AnimalBone)?.node;
    if (node) out.push(node);
  }
  return out;
}

function findLegs(rig: AnimalRig): { legs: LegChain[]; edges: SkinEdge[] } {
  rig.resetToRest();
  rig.root.updateMatrixWorld(true);
  const owners = legOwnership(rig);
  const soles = soleVertices(owners);
  const legs: LegChain[] = LEG_ORDER.map((leg) => ({
    leg,
    nodes: legNodes(rig, leg),
    sole: soles[leg],
  }));
  const edges: SkinEdge[] = [];
  for (const { mesh, owner } of owners) {
    const index = mesh.geometry.getIndex();
    if (!index) continue;
    const count = owner.length;
    const seen = new Set<number>();
    for (let t = 0; t < index.count; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = index.getX(t + e);
        const b = index.getX(t + ((e + 1) % 3));
        if (owner[a]! < 0 && owner[b]! < 0) continue;
        const key = a < b ? a * count + b : b * count + a;
        if (seen.has(key)) continue;
        seen.add(key);
        const rest = boundVertex(mesh, a, _v).distanceTo(boundVertex(mesh, b, _w));
        // near-duplicate vertices (a seam, a fold) are a few millimetres apart
        if (rest > MIN_EDGE * rig.height) edges.push({ mesh, a, b, rest });
      }
    }
  }
  return { legs, edges };
}

function axisLengths(node: Object3D, out: number[]): number[] {
  _m.copy(node.matrixWorld);
  const e = _m.elements;
  out[0] = Math.hypot(e[0]!, e[1]!, e[2]!);
  out[1] = Math.hypot(e[4]!, e[5]!, e[6]!);
  out[2] = Math.hypot(e[8]!, e[9]!, e[10]!);
  return out;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 1;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}

function solePoint(chain: LegChain, out: Vector3): Vector3 {
  return solePointOf(chain.sole, out);
}

/** Joint-to-joint length of a leg's bone chain (girdle, upper, lower, paw) */
function chainLength(leg: LegChain): number {
  let sum = 0;
  let prev: Vector3 | null = null;
  for (const node of leg.nodes) {
    const p = node.getWorldPosition(new Vector3());
    if (prev) sum += p.distanceTo(prev);
    prev = p;
  }
  return sum;
}

/** Longest run (also across the end of the cycle) of consecutive `true`s */
function longestRun(flags: boolean[]): { start: number; length: number } {
  const n = flags.length;
  if (flags.every(Boolean)) return { start: 0, length: n };
  let best = { start: 0, length: 0 };
  let k = 0;
  while (k < 2 * n) {
    if (!flags[k % n]) {
      k++;
      continue;
    }
    const start = k;
    while (k < 2 * n && flags[k % n] && k - start < n) k++;
    if (k - start > best.length) best = { start: start % n, length: k - start };
  }
  return best;
}

function slope(x: number[], y: number[]): number {
  const n = x.length;
  if (n < 2) return 0;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (x[i]! - mx) * (y[i]! - my);
    den += (x[i]! - mx) ** 2;
  }
  return den > 0 ? num / den : 0;
}

export function hasGait(rig: AnimalRig, gait: GaitName): boolean {
  const ref = GAITS[gait].ref;
  return ref.startsWith('clip:') ? rig.clips.has(ref.slice(5)) : true;
}

export function checkGaitOnRig(
  rig: AnimalRig,
  animal: string,
  gait: GaitName,
  options: GaitOptions = {},
): GaitReport {
  const spec = GAITS[gait];
  const cycles = Math.max(2, options.cycles ?? 2);
  const perCycle = options.samplesPerCycle ?? 96;
  const animator = rig.createAnimator() as AnimalAnimator;
  const own = strideOf(rig)[spec.run ? 'run' : 'walk'];
  const stride = options.stridePerCycle ?? own;
  const tolFrac = options.groundTol ?? 0.015;

  const { legs, edges } = findLegs(rig);
  // the rest pose: chain lengths, axis lengths, local bone positions
  rig.resetToRest();
  rig.root.updateMatrixWorld(true);
  const restChain = legs.map((leg) => chainLength(leg));
  const restAxes = legs.map((leg) => leg.nodes.map((n) => axisLengths(n, [0, 0, 0])));
  const restPos = legs.map((leg) => leg.nodes.map((n) => n.position.clone()));

  animator.params.seated = false;
  animator.params.walkPhase = 0;
  animator.substituteGaits = !spec.ref.startsWith('clip:');
  animator.play(spec.ref, 0, 0.05);
  animator.update(1); // finish the cross-fade from nothing

  const frames = cycles * perCycle;
  const sole: Vector3[][] = legs.map(() => []);
  const lowest: number[][] = legs.map(() => []);
  let stretch = 1;
  let scaleDev = 0;
  let boneSlide = 0;
  const edgeRatios: number[] = [];
  const a = new Vector3();
  const b = new Vector3();
  for (let k = 0; k < frames; k++) {
    const cycle = k / perCycle;
    // the animator turns walkPhase back into cycles with its own stride; the ground covered per
    // cycle is `stride`
    animator.params.walkPhase = cycle * own * spec.perUnit;
    animator.update(1 / 60);
    rig.root.updateMatrixWorld(true);
    legs.forEach((leg, l) => {
      sole[l]!.push(solePoint(leg, new Vector3()));
      lowest[l]!.push(soleHeight(leg.sole));
      if (k < perCycle) return;
      stretch = Math.max(stretch, chainLength(leg) / restChain[l]!);
      leg.nodes.forEach((node, i) => {
        const now = axisLengths(node, [0, 0, 0]);
        const was = restAxes[l]![i]!;
        for (let c = 0; c < 3; c++)
          scaleDev = Math.max(scaleDev, Math.abs(now[c]! / Math.max(1e-9, was[c]!) - 1));
        // local position change, in world units (the holder scales the model)
        boneSlide = Math.max(
          boneSlide,
          (node.position.distanceTo(restPos[l]![i]!) * rig.scale) / rig.height,
        );
      });
    });
    if (k >= perCycle && k % 4 === 0) {
      for (const e of edges) {
        posedVertex(e.mesh, e.a, a);
        posedVertex(e.mesh, e.b, b);
        edgeRatios.push(a.distanceTo(b) / e.rest);
      }
    }
  }

  // analyse the last cycle
  const lastCycle = (list: Vector3[]) => list.slice(frames - perCycle);
  const lastHeights = (list: number[]) => list.slice(frames - perCycle);
  const floor = Math.min(...lowest.flatMap((list) => lastHeights(list)));
  const tol = tolFrac * rig.height;
  const legReports: LegReport[] = legs.map((leg, l) => {
    const pts = lastCycle(sole[l]!);
    const heights = lastHeights(lowest[l]!);
    const planted = heights.map((h) => h <= floor + tol);
    const run = longestRun(planted);
    const duty = planted.filter(Boolean).length / perCycle;
    // body-frame sole z over the longest stance, with the cycle fraction unrolled across the end of
    // the cycle
    const cyc: number[] = [];
    const zBody: number[] = [];
    for (let i = 0; i < run.length; i++) {
      cyc.push(i / perCycle);
      zBody.push(pts[(run.start + i) % perCycle]!.z);
    }
    // in the world the body has advanced stride * cycle: a planted sole keeps zBody + stride *
    // cycle
    const world = zBody.map((z, i) => z + cyc[i]! * stride);
    const driftAbs = world.length > 0 ? Math.max(...world) - Math.min(...world) : 0;
    let slideSum = 0;
    for (let i = 1; i < world.length; i++)
      slideSum += Math.abs(world[i]! - world[i - 1]!) / (stride / perCycle);
    return {
      leg: leg.leg,
      duty,
      driftAbs,
      drift: driftAbs / stride,
      slide: world.length > 1 ? slideSum / (world.length - 1) : 0,
      clearance: (Math.max(...heights) - floor) / rig.height,
      // the stride that plants the sole: it moves back at -slope(zBody, cycle) per cycle while it
      // stands
      fitStride: -slope(cyc, zBody),
    };
  });
  const fitStride = legReports.reduce((s, r) => s + r.fitStride, 0) / legReports.length;
  return {
    animal,
    gait,
    ref: spec.ref,
    stride,
    fitStride,
    strideError: (stride - fitStride) / fitStride,
    stretch,
    scaleDev,
    boneSlide,
    skinEdge: percentile(edgeRatios, 0.98),
    skinEdgeMax: Math.max(...edgeRatios, 1),
    drift: Math.max(...legReports.map((r) => r.drift)),
    driftMean: legReports.reduce((s, r) => s + r.drift, 0) / legReports.length,
    driftAbs: Math.max(...legReports.map((r) => r.driftAbs)),
    slide: Math.max(...legReports.map((r) => r.slide)),
    duty: legReports.reduce((s, r) => s + r.duty, 0) / legReports.length,
    clearance: Math.max(...legReports.map((r) => r.clearance)),
    legs: legReports,
  };
}

export function gaitRow(r: GaitReport): string {
  const f = (v: number, d = 2) => v.toFixed(d);
  const pct = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(0)}%`;
  return (
    `| ${r.animal} | ${GAITS[r.gait].label} | ${f(r.stride, 3)} | ${f(r.fitStride, 3)} (${pct(r.strideError)}) ` +
    `| ${f(r.stretch, 3)} | ${f(r.scaleDev, 3)} | ${f(r.boneSlide, 3)} | ${f(r.skinEdge, 2)} / ${f(r.skinEdgeMax, 2)} ` +
    `| ${f(r.drift * 100, 1)}% (${f(r.driftAbs * 100, 1)} cm) | ${f(r.slide, 2)} | ${f(r.duty * 100, 0)}% |`
  );
}

export const GAIT_TABLE_HEADER =
  '| animal | gait | stride | fitted stride (error) | chain stretch | bone scale | bone slide | skin edge p98 / max | worst planted drift | slide | duty |\n' +
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |';

export function formatGaitTable(reports: readonly GaitReport[]): string {
  return [GAIT_TABLE_HEADER, ...reports.map(gaitRow)].join('\n');
}
