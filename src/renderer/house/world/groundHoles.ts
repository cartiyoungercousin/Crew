// The ground stays outside (Crew House)

import { Vector4, type Material, type WebGLProgramParametersWithUniforms } from 'three';
import type { Rect } from '@shared/home/geometry';

export const MAX_GROUND_HOLES = 16;
export const HOLE_INSET = 0;

export function groundHoleRects(rooms: readonly Rect[], inset = HOLE_INSET): Rect[] {
  const merged = mergeRects(rooms);
  const touches = (r: Rect, side: 'minX' | 'maxX' | 'minZ' | 'maxZ'): boolean =>
    merged.some((o) => {
      if (o === r) return false;
      const overlapZ = Math.min(r.maxZ, o.maxZ) - Math.max(r.minZ, o.minZ);
      const overlapX = Math.min(r.maxX, o.maxX) - Math.max(r.minX, o.minX);
      if (side === 'minX') return Math.abs(o.maxX - r.minX) < 1e-6 && overlapZ > 1e-6;
      if (side === 'maxX') return Math.abs(o.minX - r.maxX) < 1e-6 && overlapZ > 1e-6;
      if (side === 'minZ') return Math.abs(o.maxZ - r.minZ) < 1e-6 && overlapX > 1e-6;
      return Math.abs(o.minZ - r.maxZ) < 1e-6 && overlapX > 1e-6;
    });
  return merged
    .map((r) => ({
      minX: r.minX + (touches(r, 'minX') ? 0 : inset),
      maxX: r.maxX - (touches(r, 'maxX') ? 0 : inset),
      minZ: r.minZ + (touches(r, 'minZ') ? 0 : inset),
      maxZ: r.maxZ - (touches(r, 'maxZ') ? 0 : inset),
    }))
    .filter((r) => r.maxX - r.minX > 0.01 && r.maxZ - r.minZ > 0.01)
    .slice(0, MAX_GROUND_HOLES);
}

export function mergeRects(input: readonly Rect[]): Rect[] {
  const rects = input.map((r) => ({ ...r }));
  const eq = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < rects.length; i++)
      for (let k = i + 1; k < rects.length; k++) {
        const a = rects[i] as Rect;
        const b = rects[k] as Rect;
        const sameZ = eq(a.minZ, b.minZ) && eq(a.maxZ, b.maxZ);
        const sameX = eq(a.minX, b.minX) && eq(a.maxX, b.maxX);
        if (sameZ && (eq(a.maxX, b.minX) || eq(b.maxX, a.minX))) {
          rects[i] = { ...a, minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX) };
        } else if (sameX && (eq(a.maxZ, b.minZ) || eq(b.maxZ, a.minZ))) {
          rects[i] = { ...a, minZ: Math.min(a.minZ, b.minZ), maxZ: Math.max(a.maxZ, b.maxZ) };
        } else continue;
        rects.splice(k, 1);
        changed = true;
        break outer;
      }
  }
  return rects;
}

export function inGroundHole(x: number, z: number, holes: readonly Rect[]): boolean {
  return holes.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
}

const VERTEX_PARS = /* glsl */ `
varying vec3 vGroundHoleW;`;
const VERTEX_MAIN = /* glsl */ `
{
  vec4 ghP = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
  ghP = instanceMatrix * ghP;
  #endif
  vGroundHoleW = ( modelMatrix * ghP ).xyz;
}`;
const FRAGMENT_PARS = /* glsl */ `
varying vec3 vGroundHoleW;
uniform vec4 uGroundHoles[ ${MAX_GROUND_HOLES} ];
uniform int uGroundHoleCount;`;
const FRAGMENT_MAIN = /* glsl */ `
for ( int i = 0; i < ${MAX_GROUND_HOLES}; i++ ) {
  if ( i >= uGroundHoleCount ) break;
  vec4 h = uGroundHoles[ i ];
  if ( vGroundHoleW.x > h.x && vGroundHoleW.x < h.z && vGroundHoleW.z > h.y && vGroundHoleW.z < h.w ) discard;
}`;

export class GroundHoles {
  readonly uniforms = {
    uGroundHoles: { value: Array.from({ length: MAX_GROUND_HOLES }, () => new Vector4()) },
    uGroundHoleCount: { value: 0 },
  };
  private readonly patched = new WeakSet<Material>();

  // the holes in WORLD metres (at most MAX_GROUND_HOLES).
  set(rects: readonly Rect[]): void {
    const list = rects.slice(0, MAX_GROUND_HOLES);
    list.forEach((r, i) =>
      this.uniforms.uGroundHoles.value[i]?.set(r.minX, r.minZ, r.maxX, r.maxZ),
    );
    this.uniforms.uGroundHoleCount.value = list.length;
  }

  get count(): number {
    return this.uniforms.uGroundHoleCount.value;
  }

  patch(material: Material): void {
    if (this.patched.has(material)) return;
    this.patched.add(material);
    const previous = material.onBeforeCompile;
    const previousKey = material.customProgramCacheKey.bind(material);
    const uniforms = this.uniforms;
    material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
      previous.call(material, shader, renderer);
      shader.uniforms.uGroundHoles = uniforms.uGroundHoles;
      shader.uniforms.uGroundHoleCount = uniforms.uGroundHoleCount;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>${VERTEX_PARS}`)
        .replace('#include <project_vertex>', `#include <project_vertex>${VERTEX_MAIN}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${FRAGMENT_PARS}`)
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>${FRAGMENT_MAIN}`,
        );
    };
    material.customProgramCacheKey = () => `${previousKey()}|groundHoles`;
    material.needsUpdate = true;
  }
}
