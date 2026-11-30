// The coffee mug prop (a Crew-Original Blender model, assets/props/mug) in the room's toon material

import type { Object3D } from 'three';
import { loadToonProp } from '../character/propModel';

export const MUG_COLORS = { mug_ceramic: '#FFF9EE', mug_coffee: '#8A5A3B' };

export function loadMugModel(): Promise<Object3D | null> {
  return loadToonProp('props/mug/mug', MUG_COLORS);
}

// the mug model's own measurements (a Blender prop built for a character 1.625 tall)
export const MUG_GEOMETRY = {
  rim: { x: 0, y: 0.085, z: 0 },
  grip: { x: 0.049, y: 0.045, z: 0 },
} as const;
