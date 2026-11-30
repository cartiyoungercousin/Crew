import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { SURFACE } from '../../../shared/theme/sceneTokens';

export const PROP_OUTLINE = 0.01;
export const CHARACTER_OUTLINE = 0.012;

const hullGeometry = new WeakMap<BufferGeometry, BufferGeometry>();
const hullMaterials = new Map<string, MeshBasicMaterial>();

// A copy of `source` (position only) whose normals are averaged across coincident vertices.
export function smoothedHull(source: BufferGeometry): BufferGeometry {
  const hit = hullGeometry.get(source);
  if (hit) return hit;
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  const hull = new BufferGeometry();
  if (!position) return hull;
  hull.setAttribute('position', position);
  if (source.index) hull.setIndex(source.index);
  if (position && normal) {
    const sums = new Map<string, [number, number, number]>();
    const key = (i: number): string =>
      `${Math.round(position.getX(i) * 1e4)},${Math.round(position.getY(i) * 1e4)},${Math.round(position.getZ(i) * 1e4)}`;
    for (let i = 0; i < position.count; i++) {
      const k = key(i);
      const s = sums.get(k) ?? [0, 0, 0];
      s[0] += normal.getX(i);
      s[1] += normal.getY(i);
      s[2] += normal.getZ(i);
      sums.set(k, s);
    }
    const out = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const s = sums.get(key(i)) ?? [0, 1, 0];
      const len = Math.hypot(s[0], s[1], s[2]) || 1;
      out[i * 3] = s[0] / len;
      out[i * 3 + 1] = s[1] / len;
      out[i * 3 + 2] = s[2] / len;
    }
    hull.setAttribute('normal', new BufferAttribute(out, 3));
  } else if (normal) {
    hull.setAttribute('normal', normal);
  }
  hullGeometry.set(source, hull);
  return hull;
}

export function outlineMaterial(
  thickness: number,
  color: string = SURFACE.outline,
): MeshBasicMaterial {
  const key = `${thickness}|${color}`;
  const hit = hullMaterials.get(key);
  if (hit) return hit;
  const material = new MeshBasicMaterial({ color: new Color(color), side: BackSide });
  material.toneMapped = false;
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uOutline = { value: thickness };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uOutline;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Push out by a fixed WORLD distance, whatever scale the model is drawn at.
        mat3 crewModel3 = mat3( modelMatrix );
        vec3 crewWorldPush = normalize( crewModel3 * normal ) * uOutline;
        transformed += inverse( crewModel3 ) * crewWorldPush;`,
      );
  };
  material.customProgramCacheKey = () => 'crew-outline';
  hullMaterials.set(key, material);
  return material;
}

export function addOutline(
  root: Object3D,
  thickness = PROP_OUTLINE,
  color: string = SURFACE.outline,
): void {
  const material = outlineMaterial(thickness, color);
  const targets: Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || mesh.userData.isOutline || mesh.userData.hasOutline) return;
    if (mesh.userData.noOutline) return;
    targets.push(mesh);
  });
  for (const mesh of targets) {
    const hull = new Mesh(smoothedHull(mesh.geometry), material);
    hull.userData.isOutline = true;
    hull.castShadow = false;
    hull.receiveShadow = false;
    hull.name = `${mesh.name}:outline`;
    hull.matrixAutoUpdate = mesh.matrixAutoUpdate;
    mesh.userData.hasOutline = true;
    mesh.add(hull);
  }
}

// Hide or show the outlines under `root` (hover and selection turn them on and off).
export function setOutlineVisible(root: Object3D, visible: boolean): void {
  root.traverse((o) => {
    if (o.userData.isOutline) o.visible = visible;
  });
}

export function disposeOutlines(): void {
  for (const m of hullMaterials.values()) m.dispose();
  hullMaterials.clear();
}
