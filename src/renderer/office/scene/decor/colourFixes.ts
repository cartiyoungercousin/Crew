// How a shop item is recoloured

import { type FurnitureDef } from '../furnitureDefs';

export function variantRecolor(
  def: FurnitureDef,
  variant: string | null,
): Record<string, string> | undefined {
  if (!variant || !def.materials) return undefined;
  const suffix = `_${variant}`;
  const out: Record<string, string> = {};
  for (const [name, color] of Object.entries(def.materials)) {
    if (name.endsWith(suffix)) out[name.slice(0, -suffix.length)] = color;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export const COLOUR_FIXES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  fernBig: { Leaves: '#5E9F5A' },
  treeCone: { colormap: '#5FA873' },
  bushFlowers: { Leaves_NormalTree: '#7CC079', Flowers: '#F29BB4' },
  flowerPatch: { Leaves: '#6FB56C', Flowers: '#F6C26B' },
};

