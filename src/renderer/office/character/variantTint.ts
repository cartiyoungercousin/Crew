// Dressing a rig in one of its character's colour variants (`CharacterDef.variants`)

import { Color, type Material, type Mesh, type Object3D, type Texture } from 'three';
import type { VariantTint } from '@shared/character';
import { shadeOf } from './glbToon';

interface Tintable {
  color?: Color;
  map?: Texture | null;
  shadeColorFactor?: Color;
}

interface Original {
  color: Color;
  shade: Color | null;
}

const originals = new WeakMap<Material, Original>();

const _tint = new Color();

export function materialsUnder(root: Object3D): Material[] {
  const seen = new Set<Material>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const m = mesh.material as Material | Material[] | undefined;
    for (const x of Array.isArray(m) ? m : m ? [m] : []) seen.add(x);
  });
  return [...seen];
}

// The tint for a material name: the first whose pattern matches (a bad pattern matches nothing).
export function tintFor(name: string, tints: readonly VariantTint[]): VariantTint | null {
  for (const tint of tints) {
    try {
      if (new RegExp(tint.match, 'i').test(name)) return tint;
    } catch {
      // a pattern the validator should have refused: it matches nothing
    }
  }
  return null;
}

export function applyTintsToMaterials(
  materials: readonly Material[],
  tints: readonly VariantTint[] | null,
): number {
  let changed = 0;
  for (const material of materials) {
    const m = material as unknown as Tintable;
    if (!m.color || !m.color.isColor) continue;
    let base = originals.get(material);
    if (!base) {
      base = { color: m.color.clone(), shade: m.shadeColorFactor?.clone() ?? null };
      originals.set(material, base);
    }
    // always start from the original colours
    m.color.copy(base.color);
    if (m.shadeColorFactor && base.shade) m.shadeColorFactor.copy(base.shade);
    const tint =
      tints && tints.length > 0 ? tintFor(material.name.replace(/ \(Outline\)$/, ''), tints) : null;
    if (!tint) continue;
    _tint.set(tint.color);
    if (m.map) {
      // a textured material: the tint multiplies the picture (and the shade with it)
      m.color.multiply(_tint);
      m.shadeColorFactor?.multiply(_tint);
    } else {
      m.color.copy(_tint);
      if (m.shadeColorFactor) m.shadeColorFactor.copy(shadeOf(_tint));
    }
    changed++;
  }
  return changed;
}

export function applyVariantTints(root: Object3D, tints: readonly VariantTint[] | null): number {
  return applyTintsToMaterials(materialsUnder(root), tints);
}
