// Shared bits of the furniture family

import { MeshToonMaterial, type Material, type Mesh, type Object3D } from 'three';
import { toonGradient } from '../../style/toon';
import { box, cyl, lathe, tube } from './kit';

const panes = new Map<string, Material>();

export function glassMaterial(tint = '#CFE9F7', opacity = 0.24): Material {
  const key = `${tint}|${opacity}`;
  let m = panes.get(key);
  if (!m) {
    m = new MeshToonMaterial({
      color: tint,
      gradientMap: toonGradient(),
      transparent: true,
      opacity,
      depthWrite: false,
    });
    panes.set(key, m);
  }
  return m;
}

export function pane(p: Object3D, w: number, h: number, x: number, y: number, z: number, thick = 0.006, tint?: string): Mesh {
  return box(p, w, h, thick, glassMaterial(tint), x, y, z);
}

export function glassSlab(p: Object3D, w: number, d: number, x: number, y: number, z: number, thick = 0.012): Mesh {
  return box(p, w, thick, d, glassMaterial(), x, y, z);
}

export function rod(
  p: Object3D,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  radius: number,
  color: string,
): Mesh {
  return tube(p, [a, b], radius, color, 4);
}

export function disc(
  p: Object3D,
  rx: number,
  rz: number,
  h: number,
  color: string,
  x: number,
  y0: number,
  z: number,
  segments = 40,
): Mesh {
  const m = cyl(p, 1, 1, h, color, x, y0 + h / 2, z, segments);
  m.scale.set(rx, 1, rz);
  return m;
}

export function slab(p: Object3D, w: number, d: number, h: number, color: string, x: number, y0: number, z: number): Mesh {
  return box(p, w, h, d, color, x, y0 + h / 2, z);
}

export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function around(n: number, place: (angle: number, i: number) => void, offset = 0): void {
  for (let i = 0; i < n; i++) place(offset + (i / n) * Math.PI * 2, i);
}

export function band(p: Object3D, r: number, h: number, color: string, x: number, y: number, z: number, segments = 24): Mesh {
  return lathe(
    p,
    [
      [r, -h / 2],
      [r, h / 2],
    ],
    color,
    x,
    y,
    z,
    segments,
  );
}

export function rimRing(p: Object3D, ro: number, ri: number, color: string, x: number, y: number, z: number, segments = 24): Mesh {
  return lathe(
    p,
    [
      [ro, 0],
      [ri, 0],
    ],
    color,
    x,
    y,
    z,
    segments,
  );
}
