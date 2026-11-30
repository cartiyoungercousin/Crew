import { Color, Group, Matrix4, MeshBasicMaterial, type Mesh, type Object3D } from 'three';
import type { CatalogItem } from '@shared/home/catalog';
import { EnvironmentKit, type PlacedModel } from '../../office/scene/environment';
import { resolveDef, type FurnitureDef } from '../../office/scene/furnitureDefs';
import { PAVING_RANK, type LoadedModule, type ModulePart } from './ModuleLibrary';
import { HOUSE_FIT } from '../data/houseFit';
import { isHouseBuilt, isProcedural, makeProcedural } from './catalog/registry';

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
  oakTree: { Bark_NormalTree: '#8A6245', Leaves_NormalTree: '#74B267' },
  pineTree: { Bark_NormalTree: '#8A6245', Leaves_Pine: '#4F9560' },
  mossyRock: { Rocks: '#9FA58F' },
};

const PAVING_ITEMS: ReadonlySet<string> = new Set(['driveway', 'pathStones', 'stepStones']);

export class FurnitureLibrary {
  private readonly templates = new Map<string, LoadedModule | null>();

  constructor(private readonly kit: EnvironmentKit) {}

  has(cat: Pick<CatalogItem, 'def'>): boolean {
    return !!cat.def && (this.kit.has(cat.def) || isProcedural(cat.def));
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
    // a kit model the house draws at real proportions (data/houseFit.ts): the stretch is part of
    // every part's matrix
    const fit = HOUSE_FIT[cat.id];
    if (fit) made.group.scale.set(fit[0], fit[1], fit[2]);
    made.group.updateMatrixWorld(true);
    const parts: ModulePart[] = [];
    made.group.traverse((o: Object3D) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      let material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!material) return;
      if (PAVING_ITEMS.has(cat.id)) {
        material = material.clone();
        material.polygonOffset = true;
        material.polygonOffsetFactor = -PAVING_RANK;
        material.polygonOffsetUnits = -PAVING_RANK * 4;
      }
      const base = (material as { color?: Color }).color?.clone() ?? new Color('#ffffff');
      parts.push({
        name: material.name,
        geometry: mesh.geometry,
        material,
        matrix: mesh.matrixWorld.clone(),
        slot: null,
        role: material instanceof MeshBasicMaterial ? 'glow' : 'solid',
        base,
        path: namesAbove(mesh, made.group),
      });
    });
    const loaded: LoadedModule = { key: `item/${key}`, def: null, lods: [parts] };
    this.templates.set(key, loaded);
    return loaded;
  }

  // A fresh model of an item (own meshes, so its nodes can move), or null. The caller owns the
  // group.
  make(cat: Pick<CatalogItem, 'def'>, variant: string | null): PlacedModel | null {
    const def = this.def(cat);
    if (!def || !cat.def) return null;
    // the pieces built in code (world/catalog/): their defs have no glTF model
    if ((def.model === null && isProcedural(cat.def)) || isHouseBuilt(cat.def))
      return makeProcedural(def, variant);
    const fix = COLOUR_FIXES[cat.def];
    const recolor = fix
      ? { ...fix, ...variantRecolor(def, variant) }
      : variantRecolor(def, variant);
    return this.kit.make(cat.def, { recolor, noOutline: true });
  }

  makeGroup(
    cat: Pick<CatalogItem, 'def'> & { id?: string },
    variant: string | null,
  ): { group: Group; model: PlacedModel } | null {
    const model = this.make(cat, variant);
    if (!model) return null;
    const fit = cat.id ? HOUSE_FIT[cat.id] : undefined;
    if (fit) model.group.scale.set(fit[0], fit[1], fit[2]);
    return { group: model.group, model };
  }
}

// the named nodes from a model's root down to a mesh: a car's wheels are found by them
// (driving/CarBody.ts)
function namesAbove(mesh: Object3D, root: Object3D): string[] {
  const out: string[] = [];
  for (let o: Object3D | null = mesh; o && o !== root; o = o.parent)
    if (o.name) out.unshift(o.name);
  return out;
}

// A matrix for an item standing at (x, y, z) turned by yaw.
export function placement(
  x: number,
  y: number,
  z: number,
  yaw: number,
  out = new Matrix4(),
): Matrix4 {
  return out.makeRotationY(yaw).setPosition(x, y, z);
}
