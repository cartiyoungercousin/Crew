import { Color, Group, Matrix4, MeshBasicMaterial, type Mesh, type Object3D } from 'three';
import type { CatalogItem } from '@shared/home/catalog';
import { EnvironmentKit, type PlacedModel } from '../../office/scene/environment';
import { resolveDef, type FurnitureDef } from '../../office/scene/furnitureDefs';
import type { LoadedModule, ModulePart } from './ModuleLibrary';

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

export class FurnitureLibrary {
  private readonly templates = new Map<string, LoadedModule | null>();

  constructor(private readonly kit: EnvironmentKit) {}

  has(cat: Pick<CatalogItem, 'def'>): boolean {
    return !!cat.def && this.kit.has(cat.def);
  }

  def(cat: Pick<CatalogItem, 'def'>): FurnitureDef | null {
    return cat.def ? resolveDef(cat.def) : null;
  }

  template(cat: Pick<CatalogItem, 'id' | 'def'>, variant: string | null): LoadedModule | null {
    const key = `${cat.id}|${variant ?? ''}`;
    if (this.templates.has(key)) return this.templates.get(key) ?? null;
    const made = this.make(cat, variant);
    if (!made) {
      this.templates.set(key, null);
      return null;
    }
    made.group.updateMatrixWorld(true);
    const parts: ModulePart[] = [];
    made.group.traverse((o: Object3D) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!material) return;
      const base = (material as { color?: Color }).color?.clone() ?? new Color('#ffffff');
      parts.push({
        name: material.name,
        geometry: mesh.geometry,
        material,
        matrix: mesh.matrixWorld.clone(),
        slot: null,
        role: material instanceof MeshBasicMaterial ? 'glow' : 'solid',
        base,
        path: [],
      });
    });
    const loaded: LoadedModule = { key: `item/${key}`, def: null, lods: [parts] };
    this.templates.set(key, loaded);
    return loaded;
  }

  make(cat: Pick<CatalogItem, 'def'>, variant: string | null): PlacedModel | null {
    const def = this.def(cat);
    if (!def || !cat.def) return null;
    const fix = COLOUR_FIXES[cat.def];
    const recolor = fix
      ? { ...fix, ...variantRecolor(def, variant) }
      : variantRecolor(def, variant);
    return this.kit.make(cat.def, { recolor, noOutline: true });
  }

  makeGroup(
    cat: Pick<CatalogItem, 'def'>,
    variant: string | null,
  ): { group: Group; model: PlacedModel } | null {
    const model = this.make(cat, variant);
    if (!model) return null;
    return { group: model.group, model };
  }
}

export function placement(
  x: number,
  y: number,
  z: number,
  yaw: number,
  out = new Matrix4(),
): Matrix4 {
  return out.makeRotationY(yaw).setPosition(x, y, z);
}
