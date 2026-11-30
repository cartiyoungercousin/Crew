import type { MeshToonMaterial, Texture } from 'three';
import { toonMaterial } from './style/toon';

export const CLOCK_ALPHA_CUTOFF = 0.5;

export function clockFaceMaterial(map: Texture): MeshToonMaterial {
  const material = toonMaterial('#FFFFFF', { map, unique: true });
  material.alphaTest = CLOCK_ALPHA_CUTOFF;
  return material;
}
