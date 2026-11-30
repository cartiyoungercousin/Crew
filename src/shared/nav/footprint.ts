// Floor-plan helpers shared by the layout and the furniture defs. Pure (no three.js).

import type { Rect, Vec2 } from './navGrid';

/** Rotate a floor offset the way three.js rotation.y = yaw rotates an object */
export function rotateY(x: number, z: number, yaw: number): Vec2 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}

export function rectAround(cx: number, cz: number, w: number, d: number, yaw = 0): Rect {
  const hw = w / 2;
  const hd = d / 2;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ]) {
    const p = rotateY(x, z, yaw);
    minX = Math.min(minX, cx + p.x);
    maxX = Math.max(maxX, cx + p.x);
    minZ = Math.min(minZ, cz + p.z);
    maxZ = Math.max(maxZ, cz + p.z);
  }
  // snap away float fuzz from sin/cos of multiples of PI/2
  const snap = (v: number): number => Math.round(v * 1e9) / 1e9;
  return { minX: snap(minX), maxX: snap(maxX), minZ: snap(minZ), maxZ: snap(maxZ) };
}
