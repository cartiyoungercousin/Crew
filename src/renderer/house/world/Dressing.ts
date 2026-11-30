// The dressing layer (Crew House housefx)

import { Group, type MeshBasicMaterial } from 'three';
import { degToYaw } from '@shared/home/geometry';
import { targetCut, type CutView } from './cutaway';
import { InstanceGroup, LevelMaterials, type Rec } from './LevelBuilder';
import type { ModuleLibrary } from './ModuleLibrary';
import type { PlacedModule } from './plan';
import type { LevelDetail } from '../player/worldView';

const CUT_RATE = 1 / 0.28;

export interface DressingState {
  /** How much of each level is drawn (the first-person rule, or whole / hidden for the overview) */
  details: ReadonlyMap<number, LevelDetail>;
  // Roofs (and what stands on them) show.
  roofs: boolean;
  masks: boolean;
}

// Does a piece of dressing draw for a level's detail and the state's switches?
export function dressVisible(
  dress: PlacedModule['dress'],
  detail: LevelDetail | undefined,
  state: Pick<DressingState, 'roofs' | 'masks'>,
): boolean {
  if (!detail || detail === 'hidden') return false;
  switch (dress ?? 'shell') {
    case 'interior':
      return detail === 'full';
    case 'mask':
      return state.masks;
    case 'roof':
      return state.roofs;
    default:
      return true;
  }
}

export class Dressing {
  readonly group = new Group();
  readonly materials: LevelMaterials;
  private readonly groups = new Map<string, InstanceGroup>();
  private built = false;
  private moving = false;
  private lastState: DressingState | null = null;

  constructor(
    private readonly lib: ModuleLibrary,
    lamps: Set<MeshBasicMaterial>,
  ) {
    this.group.name = 'Dressing';
    this.group.matrixAutoUpdate = false;
    this.materials = new LevelMaterials(lamps);
  }

  add(m: PlacedModule): void {
    const module = m.key ? this.lib.get(m.key) : null;
    if (!module) return;
    const id = `${module.key}|${m.cast ? 1 : 0}`;
    let g = this.groups.get(id);
    if (!g) {
      g = new InstanceGroup(module, m.cast === true, true);
      this.groups.set(id, g);
    }
    g.add({
      x: m.x,
      y: m.y,
      z: m.z,
      yaw: degToYaw(m.yaw),
      when: m.when,
      animated: m.cut !== undefined && m.when !== undefined,
      cur: 0,
      target: 0,
      mod: m,
      lit: 1,
      scale: m.scale,
      paint: m.paint,
    });
  }

  build(): void {
    if (this.built) return;
    this.built = true;
    for (const g of this.groups.values()) {
      g.build(
        this.group,
        this.materials,
        g.recs.some((r) => r.animated),
      );
    }
  }

  setState(state: DressingState): void {
    this.lastState = state;
    for (const g of this.groups.values()) {
      for (let i = 0; i < g.recs.length; i++) {
        const rec = g.recs[i] as Rec;
        const mod = rec.mod as PlacedModule;
        const off = !dressVisible(mod.dress, state.details.get(mod.level), state);
        if (off === (rec.off ?? false)) continue;
        rec.off = off;
        g.rewrite(i);
      }
    }
  }

  setView(view: CutView, instant = false): boolean {
    let changed = false;
    for (const g of this.groups.values()) {
      for (let i = 0; i < g.recs.length; i++) {
        const rec = g.recs[i] as Rec;
        if (!rec.animated || !rec.mod) continue;
        const target = targetCut(rec.mod, view) ? 1 : 0;
        if (target === rec.target) continue;
        rec.target = target;
        changed = true;
        if (instant) {
          rec.cur = target;
          g.rewrite(i);
        }
      }
    }
    if (changed) this.moving = true;
    return changed;
  }

  update(dt: number): boolean {
    if (!this.moving) return false;
    let moving = false;
    for (const g of this.groups.values()) {
      for (let i = 0; i < g.recs.length; i++) {
        const rec = g.recs[i] as Rec;
        if (!rec.animated || rec.cur === rec.target) continue;
        const step = CUT_RATE * dt;
        rec.cur =
          rec.target > rec.cur
            ? Math.min(rec.target, rec.cur + step)
            : Math.max(rec.target, rec.cur - step);
        g.rewrite(i);
        if (rec.cur !== rec.target) moving = true;
      }
    }
    this.moving = moving;
    return moving;
  }

  setLod(l: number): void {
    for (const g of this.groups.values()) g.setLod(l);
  }

  stats(): { instances: number; meshes: number } {
    let instances = 0;
    let meshes = 0;
    for (const g of this.groups.values()) {
      instances += g.recs.length;
      meshes += g.meshes.filter((m) => m.lod === 0).length;
    }
    return { instances, meshes };
  }

  get state(): DressingState | null {
    return this.lastState;
  }

  dispose(): void {
    for (const g of this.groups.values()) g.dispose();
    this.groups.clear();
    this.materials.dispose();
    this.group.removeFromParent();
  }
}
