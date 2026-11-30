// One level of the house as instanced meshes (Crew House C5)

import {
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  Quaternion,
  StaticDrawUsage,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { degToYaw } from '@shared/home/geometry';
import { CUT_SCALE, scaleAt, targetCut, type CutView } from './cutaway';
import { FurnitureLibrary } from './FurnitureLibrary';
import { ItemFrame, ScreenGlow } from '../agents/runBase';
import { mergeByMaterial, type MergeInput } from './StaticMerge';
import { warmRamp } from './warmRamp';
import { lampKindOf } from '../gadgets/catalogLamps';
import { CarBody } from '../driving/CarBody';
import type { LoadedModule, ModuleLibrary, ModulePart } from './ModuleLibrary';
import type { PlacedModule, PlanItem } from './plan';
import { OWNER_GROUND_CHUNK } from './streetPlan';

// How fast a wall moves between full and cut, per second (1 / 0.28 s).
const CUT_RATE = 1 / 0.28;

export const CEILING_PART = 'ceil';

export class LevelMaterials {
  private readonly map = new Map<Material, Material>();
  private brightness = 1;

  constructor(private readonly lamps: Set<MeshBasicMaterial>) {}

  for(src: Material): Material {
    if (src.userData.shared) return src;
    const hit = this.map.get(src);
    if (hit) return hit;
    let out: Material;
    if ((src as MeshToonMaterial).isMeshToonMaterial) {
      const clone = warmRamp((src as MeshToonMaterial).clone());
      clone.userData = {};
      clone.userData.base = clone.color.clone();
      clone.color.multiplyScalar(this.brightness);
      out = clone;
    } else if ((src as MeshBasicMaterial).isMeshBasicMaterial) {
      // A lamp shade: the office drives its own shared one; the house has its own, tied to the lamp
      // level.
      const clone = (src as MeshBasicMaterial).clone();
      clone.userData = { lamp: true };
      this.lamps.add(clone);
      out = clone;
    } else {
      out = src;
    }
    this.map.set(src, out);
    return out;
  }

  setBrightness(k: number): void {
    this.brightness = k;
    for (const m of this.map.values()) {
      const base = m.userData.base as Color | undefined;
      if (base && (m as MeshToonMaterial).color)
        (m as MeshToonMaterial).color.copy(base).multiplyScalar(k);
    }
  }

  dispose(): void {
    for (const [src, m] of this.map) if (m !== src) m.dispose();
    for (const m of this.map.values()) this.lamps.delete(m as MeshBasicMaterial);
    this.map.clear();
  }
}

export interface Rec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  when?: PlacedModule['when'];
  animated: boolean;
  cur: number;
  target: number;
  mod?: PlacedModule;
  paint?: PlacedModule['paint'];
  lit: number;
  // A scale along the module's own axes (a lit-window mask is a unit sheet fitted to its opening).
  scale?: { x: number; y: number; z: number };
  off?: boolean;
  rolled?: number;
}

const ROLL_HEAD = 2.28;
const ROLL_REST = 0.05;

interface PartMesh {
  lod: number;
  part: ModulePart;
  mesh: InstancedMesh;
}

const _m = new Matrix4();
const _p = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3();
const _t = new Vector3();
const _c = new Color();
const AXIS_Y = new Vector3(0, 1, 0);

function writeRec(mesh: InstancedMesh, i: number, rec: Rec, part: ModulePart, sy: number): void {
  _q.setFromAxisAngle(AXIS_Y, rec.yaw);
  _t.set(rec.x, rec.y, rec.z);
  if (rec.off) _s.set(0, 0, 0);
  else if (rec.scale) _s.set(rec.scale.x, sy * rec.scale.y, rec.scale.z);
  else _s.set(1, sy, 1);
  _m.compose(_t, _q, _s);
  if (rec.rolled) {
    const k = 1 - rec.rolled * (1 - ROLL_REST);
    _m.multiply(_p.makeScale(1, k, 1).setPosition(0, ROLL_HEAD * (1 - k), 0));
  }
  _p.multiplyMatrices(_m, part.matrix);
  mesh.setMatrixAt(i, _p);
}

export class InstanceGroup {
  readonly recs: Rec[] = [];
  // A label the user of the group sets (the street's pit chunk
  tag: string | undefined;
  readonly meshes: PartMesh[] = [];
  private lod = 0;
  // hidden as a whole (the interior pieces of a level that shows only its outside).
  private hidden = false;

  constructor(
    readonly module: LoadedModule,
    private readonly shadows: boolean,
    readonly shell = true,
    /** A floor slab: the level above's floor is the ceiling of the room under it */
    readonly slab = false,
  ) {}

  add(rec: Rec): void {
    this.recs.push(rec);
  }

  build(parent: Group, mats: LevelMaterials, animated: boolean): void {
    const n = this.recs.length;
    this.module.lods.forEach((parts, lod) => {
      for (const part of parts) {
        const material = mats.for(part.material);
        const mesh = new InstancedMesh(part.geometry, material, n);
        mesh.name = this.module.key;
        mesh.instanceMatrix.setUsage(animated ? DynamicDrawUsage : StaticDrawUsage);
        const ceiling = part.name === CEILING_PART;
        // The inside pieces (floors, partitions) cast no shadows: the sun cannot reach them through
        // the roof and walls
        mesh.castShadow = this.shadows && part.role === 'solid' && this.shell && !ceiling;
        mesh.receiveShadow = part.role === 'solid' && !ceiling;
        mesh.matrixAutoUpdate = false;
        mesh.frustumCulled = true;
        const colored = part.slot !== null || part.role === 'glass';
        for (let i = 0; i < n; i++) {
          const rec = this.recs[i] as Rec;
          writeRec(
            mesh,
            i,
            rec,
            part,
            scaleAt(rec.when, rec.cur, rec.mod?.cut?.exterior !== false),
          );
          if (colored) {
            const hex = part.slot ? rec.paint?.[part.slot] : undefined;
            if (part.role === 'glass') _c.setScalar(rec.lit);
            else if (hex) _c.set(hex);
            else _c.copy(part.base);
            mesh.setColorAt(i, _c);
          }
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.visible = lod === this.lod && !this.hidden;
        this.meshes.push({ lod, part, mesh });
        parent.add(mesh);
      }
    });
  }

  setLod(l: number): void {
    const best = Math.min(l, this.module.lods.length - 1);
    if (best === this.lod) return;
    this.lod = best;
    for (const m of this.meshes) m.mesh.visible = m.lod === best && !this.hidden;
  }

  setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    for (const m of this.meshes) m.mesh.visible = m.lod === this.lod && !hidden;
  }

  rewrite(i: number): void {
    const rec = this.recs[i] as Rec;
    const sy = scaleAt(rec.when, rec.cur, rec.mod?.cut?.exterior !== false);
    for (const pm of this.meshes) {
      writeRec(pm.mesh, i, rec, pm.part, sy);
      pm.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const pm of this.meshes) pm.mesh.dispose();
    this.meshes.length = 0;
  }
}

export interface ArchLevelOptions {
  unlitShare: number;
  shadows: boolean;
  merge?: boolean;
  garageDoors?: boolean;
}

// The matrix of an instance record with the part's matrix inside its module (what an InstancedMesh
// would hold)
function fullMatrix(rec: Rec, part: ModulePart, out = new Matrix4()): Matrix4 {
  const sy = scaleAt(rec.when, rec.cur, rec.mod?.cut?.exterior !== false);
  _q.setFromAxisAngle(AXIS_Y, rec.yaw);
  _t.set(rec.x, rec.y, rec.z);
  if (rec.scale) _s.set(rec.scale.x, sy * rec.scale.y, rec.scale.z);
  else _s.set(1, sy, 1);
  _m.compose(_t, _q, _s);
  return out.multiplyMatrices(_m, part.matrix);
}

function hash01(a: number, b: number, c: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

export function isShell(m: Pick<PlacedModule, 'cls' | 'cut' | 'id' | 'roof'>): boolean {
  if (m.roof) return true;
  if (m.cut) return m.cut.exterior;
  if (m.cls === 'floor' || m.cls === 'stairs') return false;
  if (m.cls === 'rail') return m.id.startsWith('glassRail');
  return true;
}

export class ArchLevel {
  readonly level: number;
  readonly group = new Group();
  readonly roof = new Group();
  readonly materials: LevelMaterials;
  private readonly groups = new Map<string, InstanceGroup>();
  private readonly roofGroups = new Map<string, InstanceGroup>();
  private readonly merged: { tag: string | undefined; mesh: Mesh }[] = [];
  private readonly bakedStats = { instances: 0 };
  private built = false;

  constructor(
    level: number,
    lamps: Set<MeshBasicMaterial>,
    private readonly lib: ModuleLibrary,
    private readonly options: ArchLevelOptions,
  ) {
    this.level = level;
    this.materials = new LevelMaterials(lamps);
    this.group.name = `Level${level}`;
    this.roof.name = `Roof${level}`;
    this.group.matrixAutoUpdate = false;
    this.roof.matrixAutoUpdate = false;
  }

  private readonly mownTiles = new Map<string, LoadedModule>();
  private mown(m: PlacedModule, module: LoadedModule): LoadedModule {
    if (m.chunk !== OWNER_GROUND_CHUNK || !/^street\/lawn8/.test(module.key)) return module;
    let bare = this.mownTiles.get(module.key);
    if (!bare) {
      bare = {
        ...module,
        lods: module.lods.map((parts) => parts.filter((p) => !/^(tuft|bloom)/.test(p.name))),
      };
      this.mownTiles.set(module.key, bare);
    }
    return bare;
  }

  private readonly garages = new Map<string, { wall: LoadedModule; door: LoadedModule }>();
  private garage(module: LoadedModule): { wall: LoadedModule; door: LoadedModule } {
    let g = this.garages.get(module.key);
    if (!g) {
      const split = (door: boolean): ModulePart[][] =>
        module.lods.map((parts) => parts.filter((p) => p.path.includes('door') === door));
      g = {
        wall: { ...module, lods: split(false) },
        door: { ...module, key: `${module.key}:door`, lods: split(true) },
      };
      this.garages.set(module.key, g);
    }
    return g;
  }

  // Roll the garage door at a spot of the plan up (1) or down (0).
  setGarageDoor(x: number, z: number, open: number): void {
    for (const g of this.groups.values()) {
      if (!g.module.key.endsWith(':door')) continue;
      g.recs.forEach((rec, i) => {
        if (Math.abs(rec.x - x) > 0.05 || Math.abs(rec.z - z) > 0.05) return;
        rec.rolled = open;
        g.rewrite(i);
      });
    }
  }

  add(m: PlacedModule): void {
    const module = m.key ? this.lib.get(m.key) : null;
    if (module && this.options.garageDoors && m.id === 'g300') {
      const g = this.garage(module);
      this.place(m, g.wall);
      this.place(m, g.door);
    } else this.place(m, this.mown(m, module ?? this.lib.placeholder(m.size)));
  }

  private place(m: PlacedModule, resolved: LoadedModule): void {
    const bucket = m.roof ? this.roofGroups : this.groups;
    // Pieces of the outside and of the inside are separate instance groups
    const shell = isShell(m);
    const id = (m.chunk ? `${resolved.key}@${m.chunk}` : resolved.key) + (shell ? '' : '#in');
    let g = bucket.get(id);
    if (!g) {
      g = new InstanceGroup(resolved, this.options.shadows, shell, m.cls === 'floor');
      g.tag = m.chunk;
      bucket.set(id, g);
    }
    const animated = m.cut !== undefined || m.when !== undefined;
    g.add({
      x: m.x,
      y: m.y,
      z: m.z,
      yaw: degToYaw(m.yaw),
      when: m.when,
      animated,
      cur: m.when === 'cutOnly' ? 0 : 0,
      target: 0,
      mod: m,
      paint: m.paint,
      scale: m.scale,
      lit: hash01(m.x, m.y, m.z) < this.options.unlitShare ? 0.3 : 1,
    });
  }

  build(): void {
    if (this.built) return;
    this.built = true;
    const bake = new Map<string | undefined, MergeInput[]>();
    for (const [id, g] of [...this.groups]) {
      const staticGroup =
        this.options.merge &&
        g.module.lods.length === 1 &&
        !g.recs.some((r) => r.animated) &&
        !g.module.lods[0]?.some((p) => p.slot !== null || p.role === 'glass');
      if (!staticGroup) {
        g.build(
          this.group,
          this.materials,
          g.recs.some((r) => r.animated),
        );
        continue;
      }
      this.groups.delete(id);
      const inputs = bake.get(g.tag) ?? [];
      for (const part of g.module.lods[0] as ModulePart[])
        inputs.push({
          geometry: part.geometry,
          material: this.materials.for(part.material),
          matrices: g.recs.map((rec) => fullMatrix(rec, part)),
        });
      bake.set(g.tag, inputs);
      this.bakedStats.instances += g.recs.length;
    }
    for (const [tag, inputs] of bake) {
      const meshes = mergeByMaterial(inputs, {
        castShadow: () => false,
        receiveShadow: (m) => !(m as MeshBasicMaterial).isMeshBasicMaterial,
      });
      for (const mesh of meshes) {
        mesh.name = tag ? 'Merged:' + tag : 'Merged';
        this.group.add(mesh);
        this.merged.push({ tag, mesh });
      }
    }
    for (const g of this.roofGroups.values()) g.build(this.roof, this.materials, false);
  }

  setDetail(detail: 'full' | 'ceiling' | 'shell'): void {
    for (const g of this.groups.values()) {
      g.setHidden(
        detail === 'shell' ? !g.shell : detail === 'ceiling' ? !g.shell && !g.slab : false,
      );
    }
  }

  // Hide or show every group of a chunk (the user's lawn tiles while the basement's pit is open).
  setChunkHidden(chunk: string, hidden: boolean): void {
    for (const g of this.groups.values()) if (g.tag === chunk) g.setHidden(hidden);
    for (const m of this.merged) if (m.tag === chunk) m.mesh.visible = !hidden;
  }

  setShellOnly(on: boolean): void {
    this.setDetail(on ? 'shell' : 'full');
  }

  setView(view: CutView, instant = false): boolean {
    let changed = false;
    for (const g of this.groups.values()) {
      for (let i = 0; i < g.recs.length; i++) {
        const rec = g.recs[i] as Rec;
        if (!rec.animated || !rec.mod) continue;
        const target = targetCut(rec.mod, view) ? 1 : 0;
        if (target !== rec.target) {
          rec.target = target;
          changed = true;
          if (instant) {
            rec.cur = target;
            g.rewrite(i);
          }
        }
      }
    }
    return changed;
  }

  update(dt: number): boolean {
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
    return moving;
  }

  setLod(l: number): void {
    for (const g of this.groups.values()) g.setLod(l);
    for (const g of this.roofGroups.values()) g.setLod(l);
  }

  setBrightness(k: number): void {
    this.materials.setBrightness(k);
  }

  stats(): { instances: number; meshes: number } {
    let instances = this.bakedStats.instances;
    let meshes = this.merged.length;
    for (const g of [...this.groups.values(), ...this.roofGroups.values()]) {
      instances += g.recs.length;
      meshes += g.meshes.filter((m) => m.lod === 0).length;
    }
    return { instances, meshes };
  }

  dispose(): void {
    for (const g of this.groups.values()) g.dispose();
    for (const g of this.roofGroups.values()) g.dispose();
    for (const m of this.merged) {
      m.mesh.geometry.dispose();
      m.mesh.removeFromParent();
    }
    this.merged.length = 0;
    this.groups.clear();
    this.roofGroups.clear();
    this.materials.dispose();
  }
}

export interface StandaloneItem {
  plan: PlanItem;
  group: Group;
  root: Object3D;
  car?: CarBody;
}

export interface FurnitureLevelOptions {
  cars?: boolean;
}

function samePose(a: PlanItem, b: PlanItem): boolean {
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.z === b.z &&
    a.yaw === b.yaw &&
    a.item.variant === b.item.variant &&
    a.item.itemId === b.item.itemId
  );
}

export const ARCADE_SCREEN = { x: 0, y: 1.2422, z: 0.1717, w: 0.56, h: 0.44, tilt: 0.26 };

export class FurnitureLevel {
  readonly group = new Group();
  readonly standalone = new Map<string, StandaloneItem>();
  private readonly groups = new Map<string, InstanceGroup>();
  private readonly lampKeys = new Set<string>();
  private readonly mats: LevelMaterials;

  constructor(
    readonly level: number,
    lamps: Set<MeshBasicMaterial>,
    private readonly library: FurnitureLibrary,
    materials?: LevelMaterials,
    private readonly options: FurnitureLevelOptions = {},
  ) {
    this.mats = materials ?? new LevelMaterials(lamps);
    this.group.name = `Furniture${level}`;
    this.group.matrixAutoUpdate = false;
  }

  // Items whose stations animate need their own meshes; everything else instances.
  add(plan: PlanItem): void {
    if (!this.standsAlone(plan)) this.addInstance(plan);
    else if (plan.cat.activity) this.addStandalone(plan);
    else this.addCar(plan);
  }

  private standsAlone(plan: PlanItem): boolean {
    return !!plan.cat.activity || (!!this.options.cars && plan.cat.category === 'car');
  }

  /** A vehicle: its body and its wheels as their own meshes, at its parking spot */
  private addCar(plan: PlanItem): void {
    const { cat, item } = plan;
    const template = this.library.template(cat, item.variant);
    if (!template) return;
    const car = new CarBody(cat.id, template.lods[0] ?? [], (m) => this.mats.for(m), {
      w: cat.footprint?.w ?? 2,
      d: cat.footprint?.d ?? 4,
    });
    car.place({ x: plan.x, y: plan.y, z: plan.z, yaw: plan.yaw, pitch: 0, roll: 0 });
    this.group.add(car.group);
    this.standalone.set(item.uid, { plan, group: car.group, root: car.group, car });
  }

  // A station: its own meshes, so its nodes (pool balls, the screen) can move.
  private addStandalone(plan: PlanItem): void {
    const { cat, item } = plan;
    {
      const made = this.library.makeGroup(cat, item.variant);
      if (!made) return;
      made.group.position.set(plan.x, plan.y, plan.z);
      made.group.rotation.y = plan.yaw;
      made.group.traverse((o) => {
        const mesh = o as {
          isMesh?: boolean;
          material?: Material | Material[];
          castShadow?: boolean;
          receiveShadow?: boolean;
        };
        if (!mesh.isMesh || !mesh.material) return;
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map((m) => this.mats.for(m))
          : this.mats.for(mesh.material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      });
      // a pool table remembers where its balls were racked, so the user's game can rack them again
      for (let b = 0; b < 16; b++) {
        const ball = made.model.root.getObjectByName(`ball_${b}`);
        if (ball) ball.userData.rest = ball.position.clone();
      }
      if (cat.def === 'arcadeCabinet') {
        const attract = new ScreenGlow(
          made.group,
          new ItemFrame({ x: 0, y: 0, z: 0, yaw: 0 }),
          ARCADE_SCREEN,
          'attract',
        );
        attract.mesh.name = 'ArcadeAttract';
      }
      this.group.add(made.group);
      this.standalone.set(item.uid, { plan, group: made.group, root: made.model.root });
    }
  }

  private addInstance(plan: PlanItem): void {
    const { cat, item } = plan;
    const template = this.library.template(cat, item.variant);
    if (!template) return;
    let g = this.groups.get(template.key);
    if (!g) {
      g = new InstanceGroup(template, true);
      this.groups.set(template.key, g);
      // a bought lamp draws its own shade (gadgets/lampFx.ts)
      if (lampKindOf(cat)) this.lampKeys.add(template.key);
    }
    g.add({
      x: plan.x,
      y: plan.y,
      z: plan.z,
      yaw: plan.yaw,
      animated: false,
      cur: 0,
      target: 0,
      lit: 1,
    });
  }

  build(): void {
    const inputs: MergeInput[] = [];
    for (const g of this.groups.values()) {
      this.bakedInstances += g.recs.length;
      const lamp = this.lampKeys.has(g.module.key);
      for (const part of g.module.lods[0] ?? []) {
        if (lamp && part.role === 'glow') continue;
        inputs.push({
          geometry: part.geometry,
          material: this.mats.for(part.material),
          matrices: g.recs.map((rec) => fullMatrix(rec, part)),
        });
      }
    }
    this.groups.clear();
    this.merged = mergeByMaterial(inputs, {
      castShadow: (m) => !(m as MeshBasicMaterial).isMeshBasicMaterial,
      receiveShadow: (m) => !(m as MeshBasicMaterial).isMeshBasicMaterial,
    });
    for (const mesh of this.merged) {
      mesh.name = 'FurnitureMerged';
      this.group.add(mesh);
    }
  }

  private merged: Mesh[] = [];
  private bakedInstances = 0;

  replaceItems(plans: readonly PlanItem[]): void {
    const wanted = new Map<string, PlanItem>();
    for (const p of plans) if (this.standsAlone(p)) wanted.set(p.item.uid, p);
    for (const [uid, s] of [...this.standalone]) {
      const w = wanted.get(uid);
      if (w && samePose(s.plan, w)) {
        s.plan = w;
        wanted.delete(uid);
        continue;
      }
      s.car?.dispose();
      s.group.removeFromParent();
      this.standalone.delete(uid);
    }
    for (const p of wanted.values()) this.add(p);
    for (const mesh of this.merged) {
      mesh.geometry.dispose();
      mesh.removeFromParent();
    }
    this.merged = [];
    this.bakedInstances = 0;
    for (const p of plans) if (!this.standsAlone(p)) this.addInstance(p);
    this.build();
  }

  setBrightness(k: number): void {
    this.mats.setBrightness(k);
  }

  stats(): { instances: number; meshes: number; standalone: number } {
    return {
      instances: this.bakedInstances,
      meshes: this.merged.length,
      standalone: this.standalone.size,
    };
  }

  dispose(): void {
    for (const g of this.groups.values()) g.dispose();
    this.groups.clear();
    for (const mesh of this.merged) mesh.geometry.dispose();
    this.merged = [];
    for (const s of this.standalone.values()) s.car?.dispose();
    this.standalone.clear();
    this.mats.dispose();
  }
}

export { CUT_SCALE };
