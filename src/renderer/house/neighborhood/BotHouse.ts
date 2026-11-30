import { Group, MeshBasicMaterial, type Object3D } from 'three';
import { levelsOf, type Blueprint } from '@shared/home/blueprint';
import { degToYaw, type Rect } from '@shared/home/geometry';
import type { CatalogLookup } from '@shared/home/layout';
import { lotToWorld, type Lot } from '@shared/house/neighborhood';
import { BlobAO } from '../world/BlobAO';
import { Dressing } from '../world/Dressing';
import type { FurnitureLibrary } from '../world/FurnitureLibrary';
import { ArchLevel, FurnitureLevel } from '../world/LevelBuilder';
import type { ModuleLibrary } from '../world/ModuleLibrary';
import { TERRAIN_Y } from '../world/moduleIndex';
import { buildPlan, isOutdoor, levelY, type HousePlan } from '../world/plan';
import { PoolWater } from '../world/PoolWater';
import { DoorLeaves, leafKeyCandidates } from '../player/DoorLeaves';
import type { DoorSpec } from '../player/collisionPlan';
import type { LevelDetail } from '../player/worldView';
import type { HitSolid } from '../toys/ballistics';
import { botLayout } from './botLayout';

export interface BotHouseDeps {
  lib: ModuleLibrary;
  furniture: FurnitureLibrary;
  catalog: CatalogLookup;
  lamps: Set<MeshBasicMaterial>;
}

const SKIP_ITEMS = new Set(['basketballHoop']);

const WALL_TOP = 3.3;

export class BotHouse {
  readonly group = new Group();
  plan: HousePlan | null = null;
  footprint: Rect = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  height = 3;
  private arch: ArchLevel | null = null;
  private furn: FurnitureLevel | null = null;
  private dressing: Dressing | null = null;
  private blob: BlobAO | null = null;
  private pool: PoolWater | null = null;
  private doors: DoorLeaves | null = null;
  private night = 0;
  private lod = 0;
  private disposed = false;

  constructor(
    readonly lot: Lot,
    readonly blueprint: Blueprint,
    private readonly deps: BotHouseDeps,
  ) {
    this.group.name = `BotHouse:${lot.id}`;
    this.group.position.set(lot.origin.x, 0, lot.origin.z);
    this.group.rotation.y = (lot.yaw * Math.PI) / 180;
  }

  async build(): Promise<void> {
    const { lib, furniture, catalog, lamps } = this.deps;
    const layout = botLayout(this.blueprint);
    const plan = buildPlan({ blueprint: this.blueprint, layout, catalog });
    this.plan = plan;
    // nobody looks under the lawn: the basement's pieces are never built
    plan.modules = plan.modules.filter((m) => m.level >= 0);
    plan.levels = plan.levels.filter((l) => l >= 0);
    const keys = new Set<string>();
    for (const m of plan.modules) if (m.key) keys.add(m.key);
    for (const k of leafKeyCandidates(this.blueprint.style)) keys.add(k);
    await lib.ensure(keys);
    if (this.disposed) return;

    const style = this.blueprint.style;
    const unlit = style === 'skyscraper' ? 0.38 : style === 'tower' ? 0.22 : 0;
    const arch = new ArchLevel(0, lamps, lib, { unlitShare: unlit, shadows: true });
    const dressing = new Dressing(lib, lamps);
    for (const m of plan.modules) {
      if (m.dress) dressing.add(m);
      else arch.add(m);
    }
    arch.build();
    dressing.build();
    arch.group.name = 'BotArch';
    // the outside and the floor slabs only: nobody looks in, so no partitions
    arch.setDetail('ceiling');
    arch.setView({ focus: 'all', yawIndex: 0, wallMode: 'up' }, true);
    this.group.add(arch.group, arch.roof, dressing.group);
    this.arch = arch;
    this.dressing = dressing;

    // the yard's own furniture (the loungers by the pool, the garden bed, ...): outdoors only
    const furn = new FurnitureLevel(0, lamps, furniture, arch.materials);
    for (const it of plan.items) {
      if (!isOutdoor({ kind: it.roomKind }) || SKIP_ITEMS.has(it.cat.id)) continue;
      furn.add(it);
    }
    furn.build();
    this.group.add(furn.group);
    this.furn = furn;

    // the closed front door (a leaf in every exterior door of the ground floor)
    const specs: DoorSpec[] = [];
    for (const m of plan.modules) {
      if (m.cls !== 'door' || (m.id !== 'd100' && m.id !== 'd200')) continue;
      if (m.when === 'cutOnly' || m.level !== 0 || m.cut?.exterior === false) continue;
      specs.push({
        id: `botdoor:${m.x}:${m.z}`,
        level: m.level,
        x: m.x,
        z: m.z,
        yaw: degToYaw(m.yaw),
        width: m.id === 'd200' ? 2 : 1,
        module: m.id,
        key: m.key,
        exterior: true,
        y: m.y,
      });
    }
    this.doors = new DoorLeaves(specs, lib, style);
    this.group.add(this.doors.group);

    // the footprint of the ground floor (and its porch), a soft shadow under it, the pool
    const ground = plan.indoor.get(0) ?? [];
    const rects: Rect[] = [...ground];
    if (plan.porch)
      rects.push({
        minX: plan.porch.x0,
        maxX: plan.porch.x1,
        minZ: plan.porch.zFront,
        maxZ: plan.porch.zWall,
      });
    this.blob = new BlobAO();
    this.blob.setBuilding(rects);
    this.group.add(this.blob.group);
    const hull = bounds(ground.length ? ground : rects);
    this.footprint = hull;
    const levels = levelsOf(this.blueprint);
    this.height = levelY(levels[levels.length - 1] ?? 0) + WALL_TOP;
    if (plan.pool) {
      const w = plan.pool.water;
      this.pool = new PoolWater({ x: w.x, z: w.z }, { w: w.w, d: w.d }, w.y, {
        x: this.lot.origin.x,
        z: this.lot.origin.z,
      });
      this.pool.setGlow(0.5);
      this.pool.setNight(this.night);
      this.group.add(this.pool.mesh);
    }
    this.applyDressing();
  }

  private applyDressing(): void {
    const plan = this.plan;
    if (!plan || !this.dressing) return;
    const details = new Map<number, LevelDetail>();
    for (const level of plan.levels) details.set(level, 'full');
    this.dressing.setState({ details, roofs: true, masks: this.night > 0.35 });
    this.dressing.setView({ focus: 'all', yawIndex: 0, wallMode: 'up' }, true);
  }

  setNight(night: number): void {
    const was = this.night > 0.35;
    this.night = night;
    this.pool?.setNight(night);
    if (was !== night > 0.35) this.applyDressing();
  }

  setLod(lod: number): void {
    if (lod === this.lod) return;
    this.lod = lod;
    this.arch?.setLod(lod);
    this.dressing?.setLod(lod);
  }

  update(dt: number): void {
    this.pool?.update(dt);
    this.dressing?.update(dt);
  }

  surfaceRoots(): Object3D[] {
    return [this.arch?.group, this.arch?.roof, this.dressing?.group, this.doors?.group].filter(
      (o): o is Group => o !== undefined && o !== null,
    );
  }

  get entrance(): { x: number; z: number } {
    return { x: this.blueprint.entrance.at.x, z: this.blueprint.entrance.at.z };
  }

  solids(houseId: string): HitSolid[] {
    const plan = this.plan;
    if (!plan) return [];
    const out: HitSolid[] = [];
    const lot = this.lot;
    const push = (r: Rect, y0: number, y1: number, tag: HitSolid['tag']): void => {
      const a = lotToWorld(lot, { x: r.minX, z: r.minZ });
      const b = lotToWorld(lot, { x: r.maxX, z: r.maxZ });
      out.push({
        x: (a.x + b.x) / 2,
        z: (a.z + b.z) / 2,
        hx: Math.abs(b.x - a.x) / 2,
        hz: Math.abs(b.z - a.z) / 2,
        yaw: 0,
        y0,
        y1,
        tag,
        house: houseId,
      });
    };
    for (const level of plan.levels) {
      const rects = plan.indoor.get(level) ?? [];
      if (rects.length === 0) continue;
      const r = bounds(rects);
      push(r, level === 0 ? TERRAIN_Y : levelY(level), levelY(level) + WALL_TOP, 'wall');
    }
    // a garage door (the garage's front, a hair proud of the wall so a spray lands on the door)
    const bp = this.blueprint;
    for (const room of bp.floors.flatMap((f) => f.rooms)) {
      if (room.kind !== 'garage') continue;
      const r = room.rect;
      push(
        { minX: r.minX + 0.4, maxX: r.maxX - 0.4, minZ: r.minZ - 0.03, maxZ: r.minZ + 0.2 },
        TERRAIN_Y,
        TERRAIN_Y + 2.4,
        'garage',
      );
    }
    return out;
  }

  dispose(): void {
    this.disposed = true;
    this.arch?.dispose();
    this.furn?.dispose();
    this.dressing?.dispose();
    this.blob?.dispose();
    this.pool?.dispose();
    this.doors?.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}

function bounds(rects: readonly Rect[]): Rect {
  return {
    minX: Math.min(...rects.map((r) => r.minX)),
    maxX: Math.max(...rects.map((r) => r.maxX)),
    minZ: Math.min(...rects.map((r) => r.minZ)),
    maxZ: Math.max(...rects.map((r) => r.maxZ)),
  };
}
