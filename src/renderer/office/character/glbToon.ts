// The VRM look for a plain glTF character

import {
  BackSide,
  FrontSide,
  Color,
  type BufferGeometry,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from 'three';
import { MToonMaterial } from '@pixiv/three-vrm';

export const OUTLINE_WIDTH = 0.012;
export const OUTLINE_COLOR = '#5A4636';
export const OUTLINE_HOVER_WIDTH = 0.02;
export const OUTLINE_HOVER_COLOR = '#FFFFFF';

/** Mesh names that carry fine face details (eyes, brows, mouth) */
const NO_OUTLINE = /^(eyes?|brows?|eyebrows?|mouth)(\.\d+)?$/i;

export interface OutlineMaterial {
  outlineWidthFactor: number;
  outlineColorFactor: Color;
  isOutline?: boolean;
}

export interface ToonResult {
  // The surface materials created (one per source material).
  surfaces: MToonMaterial[];
  outlines: MToonMaterial[];
  all: Material[];
}

interface Source {
  color: Color;
  map: Texture | null;
  name: string;
  /** Alpha cut-outs and blended cloth (hair cards, lace, glass) keep their transparency */
  transparent: boolean;
  alphaTest: number;
  opacity: number;
  side: Material['side'];
  vertexColors: boolean;
}

function sourceOf(m: Material, faithful: boolean): Source {
  const std = m as MeshStandardMaterial;
  return {
    color: std.color?.clone() ?? new Color(0.8, 0.8, 0.8),
    map: std.map ?? null,
    name: m.name,
    transparent: faithful && m.transparent === true,
    alphaTest: faithful ? (m.alphaTest ?? 0) : 0,
    opacity: faithful ? (m.opacity ?? 1) : 1,
    side: faithful ? m.side : FrontSide,
    vertexColors: faithful && m.vertexColors === true,
  };
}

export function shadeOf(base: Color, k = 0.74): Color {
  const shade = base.clone().multiplyScalar(k);
  // Pull a hair toward warm brown, as the VRoid shade colours do, so the shadow side is not grey
  return shade.lerp(new Color('#7A5A4A'), 0.1);
}

export function toonModel(
  root: Object3D,
  width = OUTLINE_WIDTH,
  options: { faithful?: boolean } = {},
): ToonResult {
  const surfaces = new Map<string, MToonMaterial>();
  const outlines = new Map<string, MToonMaterial>();
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh);
  });
  for (const mesh of meshes) {
    const source = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!source) continue;
    const src = sourceOf(source, options.faithful === true);
    const key = `${src.name}|${src.color.getHexString()}|${src.map?.uuid ?? ''}|${src.transparent ? 't' : ''}${src.alphaTest}${src.side}${src.vertexColors ? 'v' : ''}`;
    let surface = surfaces.get(key);
    if (!surface) {
      surface = new MToonMaterial({
        color: src.color.clone(),
        ...(src.map ? { map: src.map } : {}),
        shadeColorFactor: shadeOf(src.color),
        shadingToonyFactor: 0.9,
        shadingShiftFactor: -0.05,
        outlineWidthMode: 'none',
      });
      surface.name = src.name;
      if (src.transparent || src.alphaTest > 0 || src.opacity < 1) {
        surface.transparent = src.transparent;
        surface.alphaTest = src.alphaTest;
        surface.opacity = src.opacity;
      }
      if (src.side !== surface.side) surface.side = src.side;
      if (src.vertexColors) surface.vertexColors = true;
      surfaces.set(key, surface);
    }
    const geometry = mesh.geometry as BufferGeometry;
    // A cut-out or see-through mesh (hair cards, glass) would get a solid ink hull: it is not
    // outlined
    const outlined =
      !NO_OUTLINE.test(mesh.name) &&
      !mesh.userData.noOutline &&
      !src.transparent &&
      !(src.alphaTest > 0);
    if (outlined) {
      let outline = outlines.get(key);
      if (!outline) {
        outline = new MToonMaterial({
          color: src.color.clone(),
          ...(src.map ? { map: src.map } : {}),
          shadeColorFactor: shadeOf(src.color),
          outlineWidthMode: 'worldCoordinates',
          outlineWidthFactor: width,
          outlineColorFactor: new Color(OUTLINE_COLOR),
        });
        outline.name = `${src.name} (Outline)`;
        outline.isOutline = true;
        outline.side = BackSide;
        outlines.set(key, outline);
      }
      mesh.material = [surface, outline];
      const count = geometry.index ? geometry.index.count : geometry.attributes.position.count;
      geometry.clearGroups();
      geometry.addGroup(0, count, 0);
      geometry.addGroup(0, count, 1);
    } else {
      mesh.material = surface;
    }
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false; // skinned meshes have unreliable bounds
  }
  return {
    surfaces: [...surfaces.values()],
    outlines: [...outlines.values()],
    all: [...surfaces.values(), ...outlines.values()],
  };
}

export function setOutlineHover(outlines: readonly OutlineMaterial[], amount: number): void {
  const k = Math.min(1, Math.max(0, amount));
  const width = OUTLINE_WIDTH + (OUTLINE_HOVER_WIDTH - OUTLINE_WIDTH) * k;
  const color = _hover.set(OUTLINE_COLOR).lerp(_white.set(OUTLINE_HOVER_COLOR), k);
  for (const m of outlines) {
    m.outlineWidthFactor = width;
    m.outlineColorFactor.copy(color);
  }
}

const _hover = new Color();
const _white = new Color();

export function disposeToon(result: ToonResult): void {
  for (const m of result.all) m.dispose();
}

export function disposeOwnMaps(result: ToonResult): void {
  for (const m of [...result.surfaces, ...result.outlines]) m.map?.dispose();
}
