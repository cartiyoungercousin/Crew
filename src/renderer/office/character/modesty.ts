// the modesty layer: a thin, opaque pair of shorts under every skirt.

import {
  BackSide,
  Color,
  DoubleSide,
  Matrix4,
  Skeleton,
  SkinnedMesh,
  Vector3,
  type Bone,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import type { VRM } from '@pixiv/three-vrm';
import { buildGeometry, fitShape, type ModestyShape, type SkinSample } from './modestyShape';

export const MODESTY_FALLBACK_COLOR = '#37343f';

export interface ModestyInfo {
  color: string;
  hipRadius: number;
  hemT: number;
  // Triangles in the mesh.
  triangles: number;
}

export interface ModestyLayer {
  readonly mesh: SkinnedMesh;
  readonly info: ModestyInfo;
  readonly shape: ModestyShape;
  dispose(): void;
}

const SKIRT_NODE = /skirt/i;
export const SKIRT_MATERIAL = /bottoms|onepi?e?ce?|skirt|dress/i;

export function hasSkirt(vrm: VRM): boolean {
  let found = false;
  vrm.scene.traverse((o) => {
    if (!found && SKIRT_NODE.test(o.name)) found = true;
  });
  return found;
}

interface SkinnedParts {
  mesh: SkinnedMesh;
  material: Material;
}

function skinnedMeshes(vrm: VRM): SkinnedParts[] {
  const out: SkinnedParts[] = [];
  vrm.scene.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (m) out.push({ mesh, material: m });
  });
  return out;
}

const _v = new Vector3();
const _toScene = new Matrix4();

function scenePosition(mesh: SkinnedMesh, sceneInverse: Matrix4, index: number, out: Vector3) {
  _toScene.multiplyMatrices(sceneInverse, mesh.matrixWorld);
  return out
    .fromBufferAttribute(mesh.geometry.getAttribute('position'), index)
    .applyMatrix4(_toScene);
}

/** The body skin that follows the hips or an upper leg, with its weights (for fitting the shell) */
function skinSamples(
  parts: SkinnedParts[],
  sceneInverse: Matrix4,
  hips: Object3D,
  upperL: Object3D,
  upperR: Object3D,
): SkinSample[] {
  const samples: SkinSample[] = [];
  for (const { mesh, material } of parts) {
    // Only the body skin (not the clothes, which hang off other bones or flare away from the leg)
    if (!/skin/i.test(material.name) || /face/i.test(material.name)) continue;
    const bones = mesh.skeleton.bones as Object3D[];
    const idx = [bones.indexOf(hips), bones.indexOf(upperL), bones.indexOf(upperR)];
    const skinIndex = mesh.geometry.getAttribute('skinIndex');
    const skinWeight = mesh.geometry.getAttribute('skinWeight');
    if (!skinIndex || !skinWeight) continue;
    for (let i = 0; i < skinIndex.count; i++) {
      const w = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const j = idx.indexOf(skinIndex.getComponent(i, k));
        if (j >= 0 && idx[j]! >= 0) w[j]! += skinWeight.getComponent(i, k);
      }
      if (w[0]! + w[1]! + w[2]! < 0.5) continue;
      samples.push({
        p: scenePosition(mesh, sceneInverse, i, new Vector3()),
        wHips: w[0]!,
        wLeft: w[1]!,
        wRight: w[2]!,
      });
    }
  }
  return samples;
}

function skirtHemY(parts: SkinnedParts[], sceneInverse: Matrix4): number | null {
  let lowestCloth = Infinity;
  let lowestAny = Infinity;
  for (const { mesh, material } of parts) {
    if (!SKIRT_MATERIAL.test(material.name)) continue;
    const position = mesh.geometry.getAttribute('position');
    const skinIndex = mesh.geometry.getAttribute('skinIndex');
    const skinWeight = mesh.geometry.getAttribute('skinWeight');
    const bones = mesh.skeleton.bones;
    for (let i = 0; i < position.count; i++) {
      const y = scenePosition(mesh, sceneInverse, i, _v).y;
      lowestAny = Math.min(lowestAny, y);
      if (!skinIndex || !skinWeight) continue;
      let cloth = 0;
      for (let k = 0; k < 4; k++) {
        if (SKIRT_NODE.test(bones[skinIndex.getComponent(i, k)]?.name ?? '')) {
          cloth += skinWeight.getComponent(i, k);
        }
      }
      if (cloth >= 0.5) lowestCloth = Math.min(lowestCloth, y);
    }
  }
  if (Number.isFinite(lowestCloth)) return lowestCloth;
  return Number.isFinite(lowestAny) ? lowestAny : null;
}

export function skirtColor(parts: SkinnedParts[]): string {
  try {
    for (const { mesh, material } of parts) {
      if (!SKIRT_MATERIAL.test(material.name)) continue;
      const map = (material as unknown as { map?: Texture | null }).map;
      const image = map?.image as CanvasImageSource & { width?: number; height?: number };
      const uv = mesh.geometry.getAttribute('uv');
      if (!image || !uv || !image.width || !image.height) continue;
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      if (!g) continue;
      g.drawImage(image, 0, 0);
      let r = 0;
      let gr = 0;
      let b = 0;
      let n = 0;
      const step = Math.max(1, Math.floor(uv.count / 96));
      for (let i = 0; i < uv.count; i += step) {
        const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(uv.getX(i) * canvas.width)));
        const y = Math.min(canvas.height - 1, Math.max(0, Math.floor(uv.getY(i) * canvas.height)));
        const px = g.getImageData(x, y, 1, 1).data;
        if (px[3]! < 200) continue;
        r += px[0]!;
        gr += px[1]!;
        b += px[2]!;
        n++;
      }
      if (n === 0) continue;
      const average = new Color().setRGB(r / n / 255, gr / n / 255, b / n / 255, 'srgb');
      // A little darker and calmer than the skirt itself: it reads as a lining, not a second skirt
      average.lerp(new Color(MODESTY_FALLBACK_COLOR), 0.3).multiplyScalar(0.9);
      return `#${average.getHexString('srgb')}`;
    }
  } catch {
    // an image that cannot be read back: use the neutral
  }
  return MODESTY_FALLBACK_COLOR;
}

const TEXTURE_PROPS = [
  'map',
  'emissiveMap',
  'normalMap',
  'shadeMultiplyTexture',
  'shadingShiftTexture',
  'matcapTexture',
  'rimMultiplyTexture',
  'outlineWidthMultiplyTexture',
  'uvAnimationMaskTexture',
] as const;

function toonMaterialPair(parts: SkinnedParts[]): [Material, Material | null] | null {
  const pick = (mesh: SkinnedMesh): [Material, Material | null] => {
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const outline = list.find((m) => (m as unknown as { isOutline?: boolean }).isOutline) ?? null;
    return [list[0]!, outline];
  };
  const skirt = parts.find((p) => SKIRT_MATERIAL.test(p.material.name));
  if (skirt) return pick(skirt.mesh);
  const any = parts.find((p) => !/face|eye|hair/i.test(p.material.name));
  return any ? pick(any.mesh) : null;
}

function flatten(material: Material, color: Color): Material {
  const m = material.clone() as Material & Record<string, unknown>;
  for (const prop of TEXTURE_PROPS) if (prop in m) m[prop] = null;
  (m.color as Color | undefined)?.copy(color);
  (m.shadeColorFactor as Color | undefined)?.copy(color).multiplyScalar(0.62);
  // The surface shows from inside too (a low camera looks up the legs)
  m.side = (m as { isOutline?: boolean }).isOutline ? BackSide : DoubleSide;
  m.transparent = false;
  m.alphaTest = 0;
  m.name = 'Modesty';
  m.needsUpdate = true;
  return m;
}

export function buildModestyLayer(vrm: VRM): ModestyLayer | null {
  if (!hasSkirt(vrm)) return null;
  const humanoid = vrm.humanoid;
  const hips = humanoid.getRawBoneNode('hips');
  const upperL = humanoid.getRawBoneNode('leftUpperLeg');
  const upperR = humanoid.getRawBoneNode('rightUpperLeg');
  const kneeL = humanoid.getRawBoneNode('leftLowerLeg');
  const kneeR = humanoid.getRawBoneNode('rightLowerLeg');
  if (!hips || !upperL || !upperR || !kneeL || !kneeR) return null;

  vrm.scene.updateMatrixWorld(true);
  const sceneInverse = new Matrix4().copy(vrm.scene.matrixWorld).invert();
  const parts = skinnedMeshes(vrm);
  const pair = toonMaterialPair(parts);
  if (!pair) return null;

  const at = (bone: Object3D) => vrm.scene.worldToLocal(bone.getWorldPosition(new Vector3()));
  const shape = fitShape({
    hipL: at(upperL),
    hipR: at(upperR),
    kneeL: at(kneeL),
    kneeR: at(kneeR),
    skin: skinSamples(parts, sceneInverse, hips, upperL, upperR),
    hemY: skirtHemY(parts, sceneInverse),
  });

  const color = skirtColor(parts);
  const colorValue = new Color(color);
  const [surface, outline] = pair;
  const materials: Material[] = [flatten(surface, colorValue)];
  if (outline) materials.push(flatten(outline, colorValue));
  const geometry = buildGeometry(shape, outline !== null);

  const mesh = new SkinnedMesh(geometry, materials.length > 1 ? materials : materials[0]!);
  mesh.name = 'Modesty';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  vrm.scene.add(mesh);
  vrm.scene.updateMatrixWorld(true);

  const bones = [hips, upperL, upperR] as Bone[];
  const skeleton = new Skeleton(
    bones,
    bones.map((b) => new Matrix4().copy(b.matrixWorld).invert()),
  );
  mesh.bind(skeleton, mesh.matrixWorld);

  const triangles = (geometry.index?.count ?? 0) / 3;
  return {
    mesh,
    shape,
    info: { color, hipRadius: shape.ball, hemT: shape.hemT, triangles },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      for (const m of materials) m.dispose();
      skeleton.dispose();
    },
  };
}
