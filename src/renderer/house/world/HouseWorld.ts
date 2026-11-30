// The world of Crew House (C5)

import {
  Color as ColorValue,
  Group,
  Matrix4,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
  type Color,
  type BufferGeometry,
  type InstancedMesh,
  type Intersection,
  type Material,
  type Mesh,
  type MeshToonMaterial,
  type Object3D,
} from 'three';
import { dressingFixtures, type DressingFixture, type ModuleShape } from '../player/collisionPlan';
import { levelsOf, roomsOf, type Blueprint } from '@shared/home/blueprint';
import { roomLabel, type RoomNames } from '@shared/home/roomNames';
import { type Rect } from '@shared/home/geometry';
import type { CatalogLookup, HomeLayout } from '@shared/home/layout';
import { lotToWorld, worldToLot, type Lot, type Neighborhood } from '@shared/house/neighborhood';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';
import type { Box } from '../camera/overviewMath';
import { ElevatorRig, StairSet, WellPlugs } from './Connectors';
import {
  levelBrightness,
  levelVisible,
  pitOpen,
  roofsVisible,
  type CutView,
  type Focus,
  type WallMode,
} from './cutaway';
import { BlobAO } from './BlobAO';
import { Dressing } from './Dressing';
import { FurnitureLevel, ArchLevel, type StandaloneItem } from './LevelBuilder';
import { leafKeyCandidates } from '../player/DoorLeaves';
import { levelDetails, type LevelDetail } from '../player/worldView';
import type { FurnitureLibrary } from './FurnitureLibrary';
import type { CatalogItem } from '@shared/home/catalog';
import { glowLevel, type ModuleLibrary } from './ModuleLibrary';
import {
  buildPlan,
  levelY,
  planItems,
  type HousePlan,
  type PlacedModule,
  type PlanItem,
} from './plan';
import { PoolWater } from './PoolWater';
import { HelipadMarkings, helipadSpec } from './Helipad';
import { CastleSet } from './castle/CastleSet';
import {
  OWNER_GROUND_CHUNK,
  STREET_LEVEL,
  buildStreetPlan,
  onOwnerKerb,
  type StreetPlan,
} from './streetPlan';
import { Terrain } from './Terrain';
import { GroundHoles, groundHoleRects } from './groundHoles';
import { GROUNDS_LEVEL, groundsPlan, type GroundsPlan, type OutdoorAnchor } from './grounds';
import { GardenKit } from './GardenKit';
import type { Season } from '../../office/scene/backdrop/motion';
import { GroundsKit } from './GroundsKit';
import { LotLife } from './LotLife';
import { TERRAIN_Y, hasModule, moduleKey } from './moduleIndex';

export interface ProbeHit {
  /** Absolute y of the hit */
  y: number;
  /** The surface normal's y after the instance and world transforms (-1 faces down: a ceiling) */
  ny: number;
  name: string;
  /** The material's name (`ceil` is the plaster ceiling surface) */
  material: string;
  // A downward-facing plaster ceiling surface.
  ceiling: boolean;
}

const _probe = new Raycaster();

export interface HomeData {
  blueprint: Blueprint;
  layout: HomeLayout;
}

interface LevelSet {
  level: number;
  root: Group;
  arch: ArchLevel;
  furn: FurnitureLevel;
}

export interface WorldDeps {
  lib: ModuleLibrary;
  furniture: FurnitureLibrary;
  neighborhood: Neighborhood;
  catalog: CatalogLookup;
}

// The colour a winter frost turns the lawn toward, and how far.
const FROST = new ColorValue('#E6EEF0');
const FROST_AMOUNT = 0.62;

export const LOD_AT = [48, 120] as const;

export class HouseWorld {
  readonly group = new Group();
  readonly houseGroup = new Group();
  readonly lamps = new Set<MeshBasicMaterial>();
  readonly terrain: Terrain;
  readonly groundHoles = new GroundHoles();
  readonly lot: Lot;

  plan: HousePlan | null = null;
  private streetBase: StreetPlan | null = null;
  // The user's grounds (frontage, path, garden: grounds.ts), built with the house.
  private grounds: {
    plan: GroundsPlan;
    root: Group;
    arch: ArchLevel;
    furn: FurnitureLevel;
    kit: GroundsKit;
    garden: GardenKit;
    life: LotLife;
  } | null = null;
  private season: Season | null = null;
  // Where the user stands (world metres) while they walk: the garden gates open for them.
  viewer: { x: number; z: number } | null = null;

  get streetPlan(): StreetPlan | null {
    const base = this.streetBase;
    if (!base) return null;
    const g = this.grounds?.plan;
    if (!g) return base;
    return {
      modules: [...base.modules, ...g.modules, ...g.solids],
      items: [...base.items, ...g.items],
    };
  }
  data: HomeData | null = null;
  pool: PoolWater | null = null;
  helipad: HelipadMarkings | null = null;
  castle: CastleSet | null = null;
  stairs: StairSet | null = null;
  // The slabs that close a stair well while only one of its two levels is drawn whole (first
  // person)
  private wellPlugs: WellPlugs | null = null;
  dressing: Dressing | null = null;
  readonly elevators: ElevatorRig[] = [];
  readonly levels = new Map<number, LevelSet>();
  focus: Focus = 0;
  yawIndex = 0;
  wallMode: WallMode = 'cutaway';
  reducedMotion = false;
  player: { level: number; outside: boolean; nearWell?: boolean } | null = null;
  private details = new Map<number, LevelDetail>();
  /** The nameplates on the desks (their own dressing layer, rebuilt when the plates change) */
  private nameplates: Dressing | null = null;
  // what each level's furniture was last built from (build mode redraws only the levels that
  // changed).
  private furnKeys = new Map<number, string>();
  rising = false;

  private street: { root: Group; arch: ArchLevel; furn: FurnitureLevel } | null = null;
  private houseBlob: BlobAO | null = null;
  private streetBlob: BlobAO | null = null;
  private lod = 0;
  private moving = false;
  private poolLights = false;
  private night = 0;
  private clock = 0;

  glowParts(
    cat: Pick<CatalogItem, 'id' | 'def'>,
    variant: string | null,
  ): { geometry: BufferGeometry; matrix: Matrix4; material: Material }[] {
    const t = this.deps.furniture.template(cat, variant);
    return (t?.lods[0] ?? [])
      .filter((p) => p.role === 'glow')
      .map((p) => ({ geometry: p.geometry, matrix: p.matrix, material: p.material }));
  }

  constructor(private readonly deps: WorldDeps) {
    this.group.name = 'HouseWorld';
    this.terrain = new Terrain(deps.neighborhood);
    this.group.add(this.terrain.group);
    this.adoptGround(this.terrain.lawnMaterial);
    this.houseGroup.name = 'House';
    this.lot =
      deps.neighborhood.lots.find((l) => l.occupant.kind === 'owner') ??
      (deps.neighborhood.lots[0] as Lot);
    this.houseGroup.position.set(this.lot.origin.x, 0, this.lot.origin.z);
    this.houseGroup.rotation.y = (this.lot.yaw * Math.PI) / 180;
    this.group.add(this.houseGroup);
  }

  dressingFixtures(): DressingFixture[] {
    if (!this.plan) return [];
    return dressingFixtures(
      this.plan,
      (key) => (this.deps.lib.get(key)?.def as ModuleShape | null | undefined) ?? null,
    );
  }

  // A lot coordinate (lot-local x, z) in world metres.
  toWorld(x: number, z: number): { x: number; z: number } {
    return lotToWorld(this.lot, { x, z });
  }

  toLot(x: number, z: number): { x: number; z: number } {
    return worldToLot(this.lot, { x, z });
  }

  private streetKeys(plan: { modules: { key: string | null }[] }): string[] {
    return plan.modules.flatMap((m) => (m.key ? [m.key] : []));
  }

  async buildStreet(): Promise<void> {
    const plan = buildStreetPlan(this.deps.neighborhood, this.deps.catalog, (lot) =>
      lot.occupant.kind === 'owner' && this.data ? this.data.blueprint.gate.at.x : 20,
    );
    this.streetBase = plan;
    await this.deps.lib.ensure(this.streetKeys(plan));
    const root = new Group();
    root.name = 'Street';
    const arch = new ArchLevel(STREET_LEVEL, this.lamps, this.deps.lib, {
      unlitShare: 0,
      shadows: false,
      merge: true,
    });
    for (const m of plan.modules) arch.add(m);
    arch.build();
    const furn = new FurnitureLevel(STREET_LEVEL, this.lamps, this.deps.furniture);
    for (const it of plan.items) furn.add(it);
    furn.build();
    // the user's painted lawn tiles lie under the house too: they discard inside its walls
    // (groundHoles.ts)
    arch.group.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.name.endsWith(OWNER_GROUND_CHUNK)) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
        this.adoptGround(m);
    });
    root.add(arch.group, furn.group);
    // a soft disc under every tree and bush
    this.streetBlob?.dispose();
    const blob = new BlobAO();
    blob.setDiscs(
      plan.items
        .filter((i) => i.cat.category === 'plant' && /^(tree|bush)/i.test(i.cat.id))
        .map((i) => ({ x: i.x, z: i.z, r: /^tree/i.test(i.cat.id) ? 1.5 : 1.15 })),
    );
    this.streetBlob = blob;
    root.add(blob.group);
    this.street?.arch.dispose();
    this.street?.furn.dispose();
    this.street?.root.removeFromParent();
    this.street = { root, arch, furn };
    this.group.add(root);
  }

  async buildHouse(data: HomeData): Promise<void> {
    this.data = data;
    this.disposeHouse();
    const plan = buildPlan({
      blueprint: data.blueprint,
      layout: data.layout,
      catalog: this.deps.catalog,
    });
    this.plan = plan;
    const lib = this.deps.lib;
    const keys = new Set<string>();
    for (const m of plan.modules) if (m.key) keys.add(m.key);
    for (const c of plan.connectors) if (c.key) keys.add(c.key);
    for (const w of plan.wellPlugs ?? []) for (const m of w.modules) if (m.key) keys.add(m.key);
    for (const k of leafKeyCandidates(data.blueprint.style)) keys.add(k);
    await lib.ensure(keys);
    const style = data.blueprint.style;
    const unlit = style === 'skyscraper' ? 0.38 : style === 'tower' ? 0.22 : 0;
    for (const level of plan.levels) {
      const arch = new ArchLevel(level, this.lamps, lib, { unlitShare: unlit, shadows: true });
      const root = new Group();
      root.name = `L${level}`;
      const furn = new FurnitureLevel(level, this.lamps, this.deps.furniture, arch.materials);
      this.levels.set(level, { level, root, arch, furn });
    }
    const dressing = new Dressing(lib, this.lamps);
    for (const m of plan.modules) {
      if (m.dress) dressing.add(m);
      else this.levels.get(m.level)?.arch.add(m);
    }
    for (const it of plan.items) this.levels.get(it.level)?.furn.add(it);
    dressing.build();
    this.dressing = dressing;
    this.houseGroup.add(dressing.group);
    // the contact shadow under the building (the rooms of the ground floor and the porch)
    this.houseBlob?.dispose();
    const rects: Rect[] = [...(plan.indoor.get(0) ?? [])];
    if (plan.porch)
      rects.push({
        minX: plan.porch.x0,
        maxX: plan.porch.x1,
        minZ: plan.porch.zFront,
        maxZ: plan.porch.zWall,
      });
    this.houseBlob = new BlobAO();
    this.houseBlob.setBuilding(rects);
    this.setGroundHoles(plan);
    this.houseBlob.group.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material)) this.groundHoles.patch(mesh.material);
    });
    this.houseGroup.add(this.houseBlob.group);
    for (const set of this.levels.values()) {
      set.arch.build();
      set.furn.build();
      set.root.add(set.arch.group, set.furn.group, set.arch.roof);
      this.houseGroup.add(set.root);
    }
    // Stairs (clipped at the wall top while their lower level is the focus) and the elevator
    this.stairs = new StairSet(
      plan.connectors,
      lib,
      (l) => this.levels.get(l)?.arch.materials ?? null,
    );
    this.houseGroup.add(this.stairs.group);
    this.wellPlugs = new WellPlugs(
      plan.wellPlugs ?? [],
      lib,
      (l) => this.levels.get(l)?.arch.materials ?? null,
    );
    this.stairs.group.add(this.wellPlugs.group);
    for (const c of plan.connectors) {
      if (c.connector.kind !== 'elevator') continue;
      const rig = new ElevatorRig(
        c.connector,
        c,
        lib,
        (l) => this.levels.get(l)?.arch.materials ?? null,
      );
      this.elevators.push(rig);
      this.houseGroup.add(rig.group);
    }
    // The pool water over the basin.
    if (plan.pool) {
      const w = plan.pool.water;
      this.pool = new PoolWater({ x: w.x, z: w.z }, { w: w.w, d: w.d }, w.y, {
        x: this.houseGroup.position.x,
        z: this.houseGroup.position.z,
      });
      this.levels.get(0)?.root.add(this.pool.mesh);
      this.poolLights = plan.items.some((i) => i.cat.id === 'poolLights');
      this.pool.setLights(this.poolLights);
      this.pool.setNight(this.night);
      this.pool.setGlow(this.player ? 0.5 : 1);
    }
    if (data.blueprint.style === 'castle') {
      this.castle = new CastleSet(
        data.blueprint,
        this.houseGroup,
        (l) => this.levels.get(l)?.root ?? null,
      );
      this.castle.setNight(this.night);
      this.castle.setBeams(this.player !== null);
    }
    const pad = helipadSpec(data.blueprint, data.layout.expansions);
    if (pad) {
      this.helipad = new HelipadMarkings(pad);
      this.levels.get(pad.level)?.root.add(this.helipad.mesh);
    }
    await this.buildGrounds(data, plan);
    this.furnKeys = furnitureKeys(plan.items);
    this.applyFocus(true);
  }

  // The user's grounds for this house
  private async buildGrounds(data: HomeData, plan: HousePlan): Promise<void> {
    const avoid: { x: number; z: number; r: number }[] = [];
    for (const it of this.streetBase?.items ?? [])
      if (it.cat.category === 'plant')
        avoid.push({ x: it.x, z: it.z, r: /^tree/i.test(it.cat.id) ? 1.6 : 0.9 });
    for (const it of plan.items) {
      if (it.level !== 0 || !['yard', 'pool', 'garden'].includes(it.roomKind)) continue;
      const w = this.toWorld(it.x, it.z);
      const fp = it.cat.footprint ?? { w: 1, d: 1 };
      avoid.push({ x: w.x, z: w.z, r: Math.max(fp.w, fp.d) / 2 + 0.4 });
    }
    const g = groundsPlan({
      blueprint: data.blueprint,
      lot: this.lot,
      catalog: this.deps.catalog,
      footprint: plan.indoor.get(0) ?? [],
      porch: plan.porch,
      pool: plan.pool?.room ?? null,
      sidewalk: this.streetBase?.ownerSidewalk ?? [],
      avoid,
    });
    const lib = this.deps.lib;
    await lib.ensure([...g.modules.flatMap((m) => (m.key ? [m.key] : [])), 'street/fenceGate100']);
    if (this.data !== data) return;
    const root = new Group();
    root.name = 'Grounds';
    const arch = new ArchLevel(GROUNDS_LEVEL, this.lamps, lib, {
      unlitShare: 0,
      shadows: false,
      merge: true,
    });
    for (const m of g.modules) arch.add(m);
    arch.build();
    const furn = new FurnitureLevel(GROUNDS_LEVEL, this.lamps, this.deps.furniture);
    for (const it of g.items) furn.add(it);
    furn.build();
    const kit = new GroundsKit(g.kit, g.gates, () => lib.standalone('street/fenceGate100'));
    kit.setNight(this.night);
    const garden = new GardenKit(g.garden);
    garden.setNight(this.night);
    garden.setSeason(this.season);
    const life = new LotLife(g.life, this.lifeExtras(plan, g));
    life.setNight(this.night);
    life.setSeason(this.season);
    root.add(arch.group, furn.group, kit.group, garden.group, life.group);
    this.group.add(root);
    this.grounds = { plan: g, root, arch, furn, kit, garden, life };
  }

  private lifeExtras(
    plan: HousePlan,
    g: GroundsPlan,
  ): { chimneys: { x: number; y: number; z: number }[]; lamps: { x: number; y: number; z: number }[] } {
    const chimneys = plan.modules
      .filter((m) => m.id === 'chimney' && m.key)
      .map((m) => {
        const def = this.deps.lib.get(m.key as string)?.def as { size?: { h?: number } } | null | undefined;
        const w = this.toWorld(m.x, m.z);
        return { x: w.x, y: m.y + (def?.size?.h ?? 1.6) * (m.scale?.y ?? 1), z: w.z };
      });
    const lamps = [
      ...plan.lights
        .filter((l) => l.level === 0 && (l.kind === 'lantern' || l.kind === 'canopy'))
        .map((l) => ({ ...this.toWorld(l.x, l.z), y: l.y })),
      ...g.streetLamps.map((p) => ({ x: p.x, y: TERRAIN_Y + 3.15, z: p.z })),
    ].map((p) => ({ x: p.x, y: p.y, z: p.z }));
    return { chimneys, lamps };
  }

  private disposeGrounds(): void {
    const g = this.grounds;
    if (!g) return;
    g.arch.dispose();
    g.furn.dispose();
    g.kit.dispose();
    g.garden.dispose();
    g.life.dispose();
    g.root.removeFromParent();
    this.grounds = null;
  }

  get garden(): GardenKit | null {
    return this.grounds?.garden ?? null;
  }

  // the rope ladders of the garden (the treehouse's), world metres: for the player's ladders once
  // they exist.
  gardenLadders(): { x: number; z: number; y0: number; y1: number; yaw: number }[] {
    return this.grounds?.garden.ladders ?? [];
  }

  outdoorAnchors(): OutdoorAnchor[] {
    return this.grounds?.plan.anchors ?? [];
  }

  setSeason(season: Season): void {
    this.season = season;
    this.setFrost(season === 'winter' ? 1 : 0);
    this.grounds?.garden.setSeason(season);
    this.grounds?.life.setSeason(season);
  }

  streetLamps(): { x: number; z: number }[] {
    const owner = this.lot;
    const all = this.deps.neighborhood.lamps.map((l) => l.at);
    if (!this.grounds) return all;
    return [...all.filter((p) => !onOwnerKerb(owner, p.x, p.z)), ...this.grounds.plan.streetLamps];
  }

  gateReport(): { kind: string; open: number }[] {
    return this.grounds?.kit.describe() ?? [];
  }

  private readonly frostable = new Set<Material>();
  private frost = 0;

  adoptGround(material: Material): void {
    this.groundHoles.patch(material);
    if (!(material as MeshToonMaterial).isMeshToonMaterial) return;
    this.frostable.add(material);
    this.applyFrost(material);
  }

  setFrost(k: number): void {
    const v = Math.min(1, Math.max(0, k));
    if (v === this.frost) return;
    this.frost = v;
    for (const m of this.frostable) this.applyFrost(m);
  }

  private applyFrost(m: Material): void {
    const t = m as MeshToonMaterial;
    const base = (t.userData.frostBase as Color | undefined) ?? t.color.clone();
    t.userData.frostBase = base;
    t.color.copy(base).lerp(FROST, this.frost * FROST_AMOUNT);
  }

  /** The ground floor's indoor rooms, in world metres */
  private setGroundHoles(plan: HousePlan): void {
    const holes = groundHoleRects(plan.indoor.get(0) ?? []).map((r) => this.worldRect(r));
    this.groundHoles.set(holes);
  }

  private disposeHouse(): void {
    this.nameplates?.dispose();
    this.nameplates = null;
    for (const set of this.levels.values()) {
      set.arch.dispose();
      set.furn.dispose();
      set.root.removeFromParent();
    }
    this.levels.clear();
    this.houseBlob?.dispose();
    this.houseBlob = null;
    this.dressing?.dispose();
    this.dressing = null;
    this.wellPlugs?.dispose();
    this.wellPlugs = null;
    this.stairs?.dispose();
    this.stairs?.group.removeFromParent();
    this.stairs = null;
    for (const e of this.elevators) {
      e.dispose();
      e.group.removeFromParent();
    }
    this.elevators.length = 0;
    this.pool?.dispose();
    this.pool?.mesh.removeFromParent();
    this.pool = null;
    this.helipad?.dispose();
    this.helipad = null;
    this.castle?.dispose();
    this.castle = null;
    this.disposeGrounds();
  }

  setDraftLayout(layout: HomeLayout): boolean {
    const data = this.data;
    const plan = this.plan;
    if (!data || !plan) return false;
    const items = planItems(data.blueprint, layout, this.deps.catalog, layout.expansions);
    const keys = furnitureKeys(items);
    let changed = false;
    for (const set of this.levels.values()) {
      if (this.furnKeys.get(set.level) === keys.get(set.level)) continue;
      set.furn.replaceItems(items.filter((i) => i.level === set.level));
      changed = true;
    }
    this.furnKeys = keys;
    plan.items = items;
    this.data = { ...data, layout };
    if (changed) this.onChange?.();
    return changed;
  }

  // One small plate per agent on their own desk (kit module interior/nameplate
  async setNameplates(
    plates: readonly {
      x: number;
      y: number;
      z: number;
      yawDeg: number;
      level: number;
      color: string;
    }[],
  ): Promise<void> {
    const key = 'interior/nameplate';
    await this.deps.lib.ensure([key]);
    this.nameplates?.dispose();
    this.nameplates = null;
    if (plates.length === 0 || !this.deps.lib.get(key)) return;
    const layer = new Dressing(this.deps.lib, this.lamps);
    for (const p of plates) {
      const m: PlacedModule = {
        key,
        id: 'nameplate',
        cls: 'attach',
        level: p.level,
        roof: false,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yawDeg,
        size: { w: 0.18, h: 0.07, d: 0.05 },
        paint: { accent: p.color },
        dress: 'interior',
        // 1.6 times the real card: it has to be read from a step away, in first person
        scale: { x: 1.6, y: 1.6, z: 1.6 },
      };
      layer.add(m);
    }
    layer.build();
    this.houseGroup.add(layer.group);
    this.nameplates = layer;
    this.applyDressing();
  }

  beginRise(): void {
    this.rising = true;
    this.setRise({ levels: new Map(), roof: 0, furniture: 0 });
  }

  setRise(state: { levels: ReadonlyMap<number, number>; roof: number; furniture: number }): void {
    for (const set of this.levels.values()) {
      const p = state.levels.get(set.level) ?? 0;
      const s = Math.max(0.0005, Math.min(1, p));
      const base = levelY(set.level);
      set.root.visible = p > 0 && levelVisible(set.level, 'all');
      set.root.scale.y = s;
      set.root.position.y = base * (1 - s);
      const r = Math.max(0.0005, Math.min(1, state.roof));
      set.arch.roof.visible = set.root.visible && state.roof > 0 && roofsVisible('all');
      set.arch.roof.scale.y = r;
      set.arch.roof.position.y = (base + 3.2) * (1 - r);
    }
    const built = state.furniture > 0;
    if (this.dressing) this.dressing.group.visible = built;
    if (this.nameplates) this.nameplates.group.visible = built;
    if (this.stairs) this.stairs.group.visible = built;
    for (const e of this.elevators) e.group.visible = built;
    this.onChange?.();
  }

  /** The rise is over: every transform back to the identity and the view's own rules again */
  endRise(): void {
    this.rising = false;
    for (const set of this.levels.values()) {
      set.root.scale.y = 1;
      set.root.position.y = 0;
      set.arch.roof.scale.y = 1;
      set.arch.roof.position.y = 0;
    }
    if (this.dressing) this.dressing.group.visible = true;
    if (this.nameplates) this.nameplates.group.visible = true;
    if (this.stairs) this.stairs.group.visible = true;
    for (const e of this.elevators) e.group.visible = true;
    this.applyFocus(true);
  }

  get view(): CutView {
    if (this.player) return { focus: 'all', yawIndex: 0, wallMode: 'up' };
    return { focus: this.focus, yawIndex: this.yawIndex, wallMode: this.wallMode };
  }

  levelShown(level: number): boolean {
    if (this.player) return this.details.get(level) === 'full';
    return levelVisible(level, this.focus);
  }

  setPlayerView(view: { level: number; outside: boolean; nearWell?: boolean } | null): void {
    const same =
      (this.player === null && view === null) ||
      (this.player !== null &&
        view !== null &&
        this.player.level === view.level &&
        this.player.outside === view.outside &&
        (this.player.nearWell ?? false) === (view.nearWell ?? false));
    if (same) return;
    this.player = view;
    this.applyFocus(true);
  }

  get topLevel(): number {
    return this.plan ? Math.max(...this.plan.levels) : 0;
  }

  setFocus(focus: Focus): void {
    if (focus === this.focus) return;
    this.focus = focus;
    this.applyFocus(false);
  }

  setYawIndex(i: number): void {
    if (i === this.yawIndex) return;
    this.yawIndex = i;
    this.applyCuts(false);
  }

  setWallMode(mode: WallMode): void {
    if (mode === this.wallMode) return;
    this.wallMode = mode;
    this.applyCuts(false);
  }

  private applyFocus(instant: boolean): void {
    if (this.player) {
      this.applyPlayerView(instant);
      return;
    }
    const focus = this.focus;
    for (const set of this.levels.values()) {
      const visible = levelVisible(set.level, focus);
      set.arch.setShellOnly(false);
      set.furn.group.visible = true;
      set.root.visible = visible;
      set.arch.roof.visible = visible && roofsVisible(focus);
      const k = levelBrightness(set.level, focus);
      set.arch.setBrightness(k);
      this.stairs?.setLevelVisible(set.level, visible);
      this.stairs?.setClipped(
        set.level,
        focus !== 'all' && focus === set.level,
        set.arch.materials,
      );
    }
    this.wellPlugs?.update(null);
    // A stair whose lower level is below the focus is cut by the level above it: stand whole.
    for (const e of this.elevators)
      e.setLevelVisible((l) => this.levels.has(l) && levelVisible(l, focus));
    const pit = pitOpen(focus) && this.plan?.pit ? this.worldRect(this.plan.pit) : null;
    this.terrain.setPit(pit, levelY(focus === 'all' ? 0 : Math.min(0, focus)));
    this.street?.arch.setChunkHidden(OWNER_GROUND_CHUNK, pit !== null);
    if (this.houseBlob) this.houseBlob.group.visible = pit === null;
    this.applyCuts(instant);
    this.applyDressing();
    this.onChange?.();
  }

  // what the dressing draws for the view now
  private applyDressing(): void {
    // the castle's ceiling beams are for walking under: the overview cuts the walls down below them
    this.castle?.setBeams(this.player !== null);
    const dressing = this.dressing;
    if (!dressing) return;
    const details = new Map<number, LevelDetail>();
    let roofs: boolean;
    let outside: boolean;
    if (this.player) {
      for (const [level, d] of this.details) details.set(level, d);
      roofs = true;
      outside = this.player.outside;
    } else {
      for (const set of this.levels.values())
        details.set(set.level, levelVisible(set.level, this.focus) ? 'full' : 'hidden');
      roofs = roofsVisible(this.focus);
      outside = this.focus === 'all';
    }
    dressing.setState({ details, roofs, masks: this.night > 0.35 && outside });
    this.dressing?.setView(this.view, true);
    this.nameplates?.setState({ details, roofs, masks: false });
  }

  // The player's levels: whole, outside only, or not drawn (worldView.ts), no cut walls, no pit, no
  // dimming
  private applyPlayerView(instant: boolean): void {
    const p = this.player as { level: number; outside: boolean; nearWell?: boolean };
    const details = levelDetails([...this.levels.keys()], p.level, p.outside, p.nearWell ?? false);
    this.details = details;
    for (const set of this.levels.values()) {
      const d = details.get(set.level) ?? 'hidden';
      set.root.visible = d !== 'hidden';
      set.arch.roof.visible = d !== 'hidden';
      set.arch.setDetail(d === 'ceiling' || d === 'shell' ? d : 'full');
      set.furn.group.visible = d === 'full';
      set.arch.setBrightness(1);
      this.stairs?.setLevelVisible(set.level, d === 'full');
      this.stairs?.setClipped(set.level, false, set.arch.materials);
    }
    for (const e of this.elevators) e.setLevelVisible((l) => details.get(l) === 'full');
    this.wellPlugs?.update((l) => details.get(l) === 'full');
    this.terrain.setPit(null);
    // Under the lawn (a basement)
    const underground = p.level < 0 && !p.outside;
    this.street?.arch.setChunkHidden(OWNER_GROUND_CHUNK, underground);
    if (this.houseBlob) this.houseBlob.group.visible = !underground;
    this.applyCuts(instant);
    this.applyDressing();
    this.onChange?.();
  }

  private applyCuts(instant: boolean): void {
    const instantNow = instant || this.reducedMotion;
    for (const set of this.levels.values()) {
      if (set.arch.setView(this.view, instantNow)) this.moving = true;
    }
    if (this.dressing?.setView(this.view, instantNow)) this.moving = true;
    this.onChange?.();
  }

  onChange: (() => void) | null = null;

  setViewHeight(viewHeight: number): void {
    const lod = viewHeight > LOD_AT[1] ? 2 : viewHeight > LOD_AT[0] ? 1 : 0;
    if (lod === this.lod) return;
    this.lod = lod;
    for (const set of this.levels.values()) {
      set.arch.setLod(lod);
    }
    this.dressing?.setLod(lod);
    this.street?.arch.setLod(lod);
  }

  setNight(night: number): void {
    const was = this.night > 0.35;
    this.night = night;
    this.pool?.setNight(night);
    this.castle?.setNight(night);
    this.deps.lib.setNight(night);
    this.grounds?.kit.setNight(night);
    this.grounds?.garden.setNight(night);
    this.grounds?.life.setNight(night);
    // the lit-window masks come and go with the night: re-evaluate what the dressing draws when
    // that flips
    if (was !== night > 0.35) this.applyDressing();
  }

  lightSources(): { x: number; y: number; z: number; level: number; kind: string }[] {
    const lights = this.plan?.lights ?? [];
    return lights.map((l) => {
      const w = this.toWorld(l.x, l.z);
      return { x: w.x, y: l.y, z: w.z, level: l.level, kind: l.kind };
    });
  }

  /** The lamp glow level (shared lamp-shade materials of the house) */
  setLampGlow(k: number): void {
    const g = glowLevel(k);
    for (const m of this.lamps) {
      if (!m.userData.baseColor) {
        m.userData.baseColor = m.color.clone();
        m.userData.glowGain = /screen|monitor|display|tv/i.test(m.name) ? 0.2 : 0.5;
      }
      // a lamp shade is cream by day and blooms after dark (the point light beside it is the warm
      // pool)
      m.color
        .copy(m.userData.baseColor as Color)
        .multiplyScalar(1 + (m.userData.glowGain as number) * g);
    }
  }

  update(dt: number): boolean {
    let changed = false;
    if (this.moving) {
      let any = false;
      for (const set of this.levels.values()) if (set.arch.update(dt)) any = true;
      this.moving = any;
      changed = true;
    }
    this.pool?.update(dt);
    if (this.castle?.update(dt)) changed = true;
    this.clock += dt;
    this.deps.lib.blink(this.clock);
    for (const e of this.elevators) e.update(dt);
    if (this.dressing?.update(dt)) changed = true;
    // (the gates cast no shadow: their swing never asks for a shadow redraw)
    this.grounds?.kit.update(dt, this.player ? this.viewer : null);
    this.grounds?.garden.update(dt, this.player ? this.viewer : null, this.reducedMotion);
    this.grounds?.life.update(dt, this.player ? this.viewer : null, this.reducedMotion);
    return changed || this.elevators.some((e) => e.busy);
  }

  probe(x: number, y: number, z: number, dir: 1 | -1 = 1): ProbeHit | null {
    this.houseGroup.updateMatrixWorld(true);
    const w = this.toWorld(x, z);
    _probe.set(new Vector3(w.x, y, w.z), new Vector3(0, dir, 0));
    _probe.near = 0;
    _probe.far = 120;
    const hits: Intersection[] = [];
    const visit = (o: Object3D, dressing: boolean): void => {
      if (!o.visible) return;
      const mesh = o as Mesh;
      if (mesh.isMesh) {
        if (dressing && (o.name.startsWith('interior/') || o.name.startsWith('night/'))) return;
        _probe.intersectObject(o, false, hits);
      }
      for (const c of o.children) visit(c, dressing);
    };
    for (const set of this.levels.values()) {
      if (!set.root.visible) continue;
      visit(set.arch.group, false);
      visit(set.arch.roof, false);
    }
    if (this.dressing) visit(this.dressing.group, true);
    // the ground and the street's lawn tiles count too
    visit(this.terrain.group, false);
    if (this.street) visit(this.street.arch.group, false);
    hits.sort((a, b) => a.distance - b.distance);
    const hit = hits.find((h) => h.face);
    if (!hit?.face) return null;
    const mesh = hit.object as Mesh;
    const m = new Matrix4();
    if ((hit.instanceId ?? -1) >= 0) {
      (mesh as unknown as InstancedMesh).getMatrixAt(hit.instanceId as number, m);
      m.premultiply(mesh.matrixWorld);
    } else m.copy(mesh.matrixWorld);
    const normal = hit.face.normal.clone().transformDirection(m);
    const material = ((Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Material)
      .name;
    return {
      y: Math.round(hit.point.y * 1000) / 1000,
      ny: Math.round(normal.y * 1000) / 1000,
      name: mesh.name,
      material,
      ceiling: normal.y < -0.9 && material === 'ceil',
    };
  }

  probeUp(x: number, y: number, z: number): ProbeHit | null {
    return this.probe(x, y, z, 1);
  }

  probeDown(x: number, y: number, z: number): ProbeHit | null {
    return this.probe(x, y, z, -1);
  }

  // A lot rectangle in world metres (axis aligned; the user lot has yaw 0 or 180).
  worldRect(r: Rect): Rect {
    const a = this.toWorld(r.minX, r.minZ);
    const b = this.toWorld(r.maxX, r.maxZ);
    return {
      minX: Math.min(a.x, b.x),
      maxX: Math.max(a.x, b.x),
      minZ: Math.min(a.z, b.z),
      maxZ: Math.max(a.z, b.z),
    };
  }

  /** The house (building and pool) as a box in world metres, for framing and the shadow */
  houseBox(margin = 3): Box {
    const bp = this.data?.blueprint;
    if (!bp || !this.plan) return { minX: 0, maxX: 40, minY: -1, maxY: 4, minZ: 0, maxZ: 40 };
    const rects: Rect[] = [];
    for (const level of this.plan.levels)
      for (const r of this.plan.indoor.get(level) ?? []) rects.push(r);
    if (this.plan.pool) rects.push(this.plan.pool.room);
    const rect = {
      minX: Math.min(...rects.map((r) => r.minX)) - margin,
      maxX: Math.max(...rects.map((r) => r.maxX)) + margin,
      minZ: Math.min(...rects.map((r) => r.minZ)) - margin,
      maxZ: Math.max(...rects.map((r) => r.maxZ)) + margin,
    };
    const w = this.worldRect(rect);
    const levels = levelsOf(bp);
    return {
      minX: w.minX,
      maxX: w.maxX,
      minZ: w.minZ,
      maxZ: w.maxZ,
      minY: levelY(levels[0] ?? 0) - 0.4,
      maxY: levelY(levels[levels.length - 1] ?? 0) + FLOOR_HEIGHT + 1,
    };
  }

  focusBox(focus: Focus, margin = 2): Box {
    const plan = this.plan;
    if (!plan || focus === 'all') return this.houseBox(margin);
    const rects: Rect[] = [...(plan.indoor.get(focus) ?? [])];
    if (focus === 0 && plan.pool) rects.push(plan.pool.room);
    if (rects.length === 0) return this.houseBox(margin);
    const w = this.worldRect({
      minX: Math.min(...rects.map((r) => r.minX)) - margin,
      maxX: Math.max(...rects.map((r) => r.maxX)) + margin,
      minZ: Math.min(...rects.map((r) => r.minZ)) - margin,
      maxZ: Math.max(...rects.map((r) => r.maxZ)) + margin,
    });
    return { ...w, minY: levelY(focus) - 0.3, maxY: levelY(focus) + 3.4 };
  }

  standaloneOf(uid: string): StandaloneItem | null {
    for (const set of this.levels.values()) {
      const s = set.furn.standalone.get(uid);
      if (s) return s;
    }
    return null;
  }

  /** A level's root, for the agents of that level to hang their meshes under */
  levelRoot(level: number): Object3D | null {
    return this.levels.get(level)?.root ?? null;
  }

  roomNames(names?: Readonly<RoomNames>): Map<number, string> {
    const out = new Map<number, string>();
    if (!this.data) return out;
    const bp = this.data.blueprint;
    const own = names ?? this.data.layout.roomNames;
    for (const level of levelsOf(bp)) {
      const rooms = roomsOf(bp, this.data.layout.expansions, level).filter(
        (r) => r.kind !== 'yard' && r.kind !== 'hall' && r.kind !== 'pool',
      );
      const labels = rooms.slice(0, 3).map((r) => roomLabel(r, own));
      if (labels.length > 0) out.set(level, labels.join(', '));
    }
    return out;
  }

  stats(): {
    levels: number;
    instances: number;
    meshes: number;
    furniture: number;
    standalone: number;
  } {
    let instances = 0;
    let meshes = 0;
    let furniture = 0;
    let standalone = 0;
    for (const set of this.levels.values()) {
      const a = set.arch.stats();
      const f = set.furn.stats();
      instances += a.instances;
      meshes += a.meshes;
      furniture += f.instances;
      meshes += f.meshes;
      standalone += f.standalone;
    }
    return { levels: this.levels.size, instances, meshes, furniture, standalone };
  }

  dispose(): void {
    this.disposeHouse();
    this.street?.arch.dispose();
    this.street?.furn.dispose();
    this.street = null;
    this.streetBlob?.dispose();
    this.streetBlob = null;
    this.terrain.dispose();
    this.lamps.clear();
    this.group.clear();
  }
}

// A fingerprint of each level's furniture: build mode rebuilds only the levels whose fingerprint
// changed
function furnitureKeys(items: readonly PlanItem[]): Map<number, string> {
  const by = new Map<number, string[]>();
  for (const i of items) {
    const list = by.get(i.level) ?? [];
    list.push(
      `${i.item.uid}:${i.item.itemId}:${i.x}:${i.y}:${i.z}:${i.yaw}:${i.item.variant ?? ''}`,
    );
    by.set(i.level, list);
  }
  return new Map([...by].map(([level, list]) => [level, list.sort().join('|')]));
}

export { TERRAIN_Y, hasModule, moduleKey };
