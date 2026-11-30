// Somebody's things on the coat rack by the door

import { Vector3, type BufferAttribute, type Mesh, type Object3D } from 'three';
import { ball, box, cyl } from '../furniture';

export const RACK_COLOURS = {
  hat: '#6E8FA0',
  pompom: '#F1E8D6',
  scarf: '#C9644F',
  scarfEnd: '#F1E8D6',
  tote: '#E6D9BF',
  strap: '#B48A5E',
} as const;

export interface RackHooks {
  top: { x: number; y: number; z: number };
  tips: { x: number; y: number; z: number }[];
}

export function rackHooks(
  points: readonly { x: number; y: number; z: number }[],
  foot: { x: number; z: number },
): RackHooks | null {
  if (points.length === 0) return null;
  let top = points[0]!;
  let minY = Infinity;
  for (const p of points) {
    if (p.y > top.y) top = p;
    minY = Math.min(minY, p.y);
  }
  const h = top.y - minY;
  if (h < 0.5) return null;
  const upper = points.filter((p) => p.y > minY + h * 0.55);
  const tips: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let best: { x: number; y: number; z: number } | null = null;
    let reach = 0.1;
    for (const p of upper) {
      const r = (p.x - foot.x) * dx + (p.z - foot.z) * dz;
      if (r > reach) {
        reach = r;
        best = p;
      }
    }
    if (best && !tips.some((t) => Math.hypot(t.x - best.x, t.z - best.z) < 0.08)) tips.push(best);
  }
  const facing = (p: { x: number; z: number }): number => p.x - foot.x + (p.z - foot.z);
  tips.sort((a, b) => facing(b) - facing(a));
  return { top, tips };
}

const _v = new Vector3();

// Hang the beanie, the scarf and the tote on the rack `root` (already placed under `parent`
export function dressCoatRack(root: Object3D, parent: Object3D): void {
  root.updateMatrixWorld(true);
  const points: { x: number; y: number; z: number }[] = [];
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position') as BufferAttribute | undefined;
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      points.push({ x: _v.x, y: _v.y, z: _v.z });
    }
  });
  const hooks = rackHooks(points, { x: root.position.x, z: root.position.z });
  if (!hooks) return;
  const C = RACK_COLOURS;

  // the beanie on the top, a folded band and a pompom
  const { top } = hooks;
  const crown = ball(parent, 0.07, C.hat, top.x, top.y + 0.01, top.z);
  crown.scale.set(1, 0.85, 1);
  cyl(parent, 0.072, 0.074, 0.035, C.hat, top.x, top.y - 0.005, top.z, 14);
  ball(parent, 0.026, C.pompom, top.x, top.y + 0.075, top.z);

  // the scarf over the first hook: two ends hanging, the fold over the hook, a pale fringe at each
  // end
  const a = hooks.tips[0];
  if (a) {
    const out = Math.atan2(a.z - root.position.z, a.x - root.position.x);
    const ox = Math.cos(out) * 0.02;
    const oz = Math.sin(out) * 0.02;
    const fold = box(parent, 0.085, 0.04, 0.07, C.scarf, a.x, a.y + 0.005, a.z);
    fold.rotation.y = -out;
    const ends: [number, number, number][] = [
      [-0.03, 0.42, 0.07],
      [0.03, 0.34, -0.06],
    ];
    for (const [side, len, tilt] of ends) {
      const sx = a.x + ox - Math.sin(out) * side;
      const sz = a.z + oz + Math.cos(out) * side;
      const strip = box(parent, 0.012, len, 0.065, C.scarf, sx, a.y - len / 2, sz);
      strip.rotation.set(0, -out, tilt * 0.4);
      const fringe = box(parent, 0.013, 0.03, 0.066, C.scarfEnd, sx, a.y - len - 0.012, sz);
      fringe.rotation.set(0, -out, tilt * 0.4);
    }
  }

  // the tote on the second hook
  const b = hooks.tips[1];
  if (b) {
    const out = Math.atan2(b.z - root.position.z, b.x - root.position.x);
    const tx = -Math.sin(out);
    const tz = Math.cos(out);
    const drop = 0.11;
    const half = 0.075;
    const len = Math.hypot(drop, half);
    const lean = Math.atan2(half, drop);
    for (const side of [-1, 1]) {
      const strap = box(
        parent,
        0.006,
        len,
        0.014,
        C.strap,
        b.x + tx * side * half * 0.5,
        b.y - drop / 2,
        b.z + tz * side * half * 0.5,
      );
      strap.rotation.order = 'YXZ';
      strap.rotation.set(-side * lean, -out, 0);
    }
    const bagY = b.y - drop - 0.13;
    const bag = box(parent, 0.045, 0.26, 0.23, C.tote, b.x, bagY, b.z);
    bag.rotation.y = -out;
    // a darker gusset along the bottom, so it reads as a bag and not a card
    const base = box(parent, 0.05, 0.035, 0.232, C.strap, b.x, bagY - 0.13 + 0.0175, b.z);
    base.rotation.y = -out;
  }
}
