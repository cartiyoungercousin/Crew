// A small prop from a Crew-Original glTF (assets/props/)

import type { Object3D } from 'three';
import { assetLoader } from '../../shared/assets/AssetLoader';
import { addOutline, PROP_OUTLINE } from '../scene/style/outline';
import { toonify } from '../scene/style/toon';

export async function loadToonProp(
  id: string,
  colors: Record<string, string>,
): Promise<Object3D | null> {
  const gltf = await assetLoader.loadGltf(id);
  if (!gltf) return null;
  const root = gltf.scene.clone(true);
  toonify(root, { materials: colors, castShadow: true, receiveShadow: false });
  addOutline(root, PROP_OUTLINE);
  return root;
}
