// One shop item as a three.js group, standing in its slot

import { Group, Mesh, type Object3D } from 'three';
import { recolorOf, toneFor, type OfficeItem } from '@shared/roomStyle/shop';
import { COLOUR_FIXES, variantRecolor } from '../../../house/world/FurnitureLibrary';
import { itemCentre, type DecorSpot } from '../decorSlots';
import type { EnvironmentKit } from '../environment';
import { resolveDef } from '../furnitureDefs';
import { mergeStatic } from '../room';
import { AQUARIUM_HEIGHT, buildAquarium } from './aquarium';
import { PROCEDURAL_BUILDERS, type ItemMotion } from './items';

export interface BuiltItem {
  group: Group;
  animate: ((t: number, motion: ItemMotion) => void) | null;
  casters: number;
}

export interface BuildOptions {
  cast: boolean;
  /** Quarter turns (0 to 3) on top of the way the spot faces */
  turn?: number;
  y?: number;
}

export function recolorFor(item: OfficeItem, variant: string | null): Record<string, string> {
  const def = item.model ? resolveDef(item.model) : null;
  const fix = item.model ? COLOUR_FIXES[item.model] : undefined;
  const house = def && variant ? variantRecolor(def, variant) : undefined;
  return { ...fix, ...house, ...recolorOf(item, variant) };
}

export function castsShadow(item: OfficeItem): boolean {
  return item.height >= 0.6 && item.kinds.includes('floor');
}

function setShadow(root: Object3D, cast: boolean): void {
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    // see-through parts (glass, water) never cast
    const see = (m.material as { transparent?: boolean }).transparent === true;
    m.castShadow = cast && !see;
  });
}

function countCasters(root: Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && m.castShadow) n++;
  });
  return n;
}

export function placeInSlot(
  group: Group,
  spot: DecorSpot,
  how: { turn?: number; y?: number } = {},
): void {
  const y = how.y ?? spot.y;
  if (spot.kind === 'wall') {
    // the item was built with its back on z = 0 and its centre at y = 0
    group.position.set(
      spot.wall === 'z0' ? spot.x : 0.03,
      spot.y,
      spot.wall === 'z0' ? 0.03 : spot.z,
    );
  } else if (spot.flush && typeof group.userData.depth === 'number' && group.userData.depth > 0) {
    // a piece against a wall: its back is on the wall plane whatever its depth, centred on the spot
    // along the wall
    const at = itemCentre(spot, group.userData.depth);
    group.position.set(at.x, y, at.z);
  } else {
    // a rug lies a hair above the room's own rugs, so it never fights them
    group.position.set(spot.x, spot.kind === 'rug' ? 0.025 : y, spot.z);
  }
  // (a piece on a wall or against one never turns: the shop gives it no turns)
  group.rotation.y = spot.yaw + (how.turn ?? 0) * (Math.PI / 2);
}

// build one item for a slot, placed. Null when the model is not there (the kit failed to load it).
export function buildItem(
  kit: EnvironmentKit | null,
  item: OfficeItem,
  variant: string | null,
  spot: DecorSpot,
  options: BuildOptions,
): BuiltItem | null {
  const group = new Group();
  group.name = `Decor:${item.id}`;
  let animate: ((t: number, motion: ItemMotion) => void) | null = null;
  if (item.procedural === 'aquarium') {
    const aquarium = buildAquarium(recolorOf(item, variant).frame ?? '#8A6A3A');
    group.add(aquarium.group);
    if (spot.kind === 'wall') aquarium.group.position.y = -AQUARIUM_HEIGHT / 2;
    // the fish swim unless motion is off (the tank itself stands still)
    animate = (t, motion) => {
      if (motion !== 'still') aquarium.swim(t);
    };
  } else if (item.procedural) {
    const build = PROCEDURAL_BUILDERS[item.procedural];
    if (!build) return null;
    const made = build({
      tone: toneFor(item, variant),
      look: item.looks?.some((l) => l.id === variant) ? variant : null,
      kind: spot.kind,
    });
    group.add(made.group);
    // a wall piece is built with its bottom at y = 0: its middle hangs at the mounting height
    if (spot.kind === 'wall') made.group.position.y -= item.height / 2;
    if (made.animate) {
      animate = made.animate;
      made.animate(0, 'still');
    }
  } else {
    if (!kit || !item.model) return null;
    const placed = kit.make(item.model, {
      recolor: recolorFor(item, variant),
      noOutline: true,
      shareColours: true,
    });
    if (!placed) return null;
    if (spot.kind === 'wall') {
      // the back on the wall plane, the middle at the mounting height
      const turned = Math.abs(Math.sin(placed.def.yaw)) > 0.7;
      const depth = turned ? placed.size.x : placed.size.z;
      placed.group.position.set(0, -placed.size.y / 2, depth / 2);
    }
    group.add(placed.group);
  }
  group.userData.depth = item.size?.d ?? 0;
  // A box, a cylinder or a cone from three.js carries one draw group per face
  group.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && !Array.isArray(m.material) && m.geometry.groups.length > 1) m.geometry.clearGroups();
  });
  setShadow(group, options.cast);
  // merge within the item while it sits at the origin (the merge bakes world matrices), then put it
  // in its slot
  mergeStatic(group);
  placeInSlot(group, spot, { turn: options.turn, y: options.y });
  return { group, animate, casters: countCasters(group) };
}
