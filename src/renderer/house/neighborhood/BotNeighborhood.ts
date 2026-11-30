import {
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  SphereGeometry,
  Vector3,
  type Camera,
} from 'three';
import { loadBlueprints } from '@shared/home/blueprints';
import {
  BOT_HOUSES,
  BOT_BY_ID,
  MAILBOX_PROMPT,
  botByLot,
  pickBotCharacters,
  repairNote,
  type BotHouseDef,
  type BotHouseId,
} from '@shared/home/bots';
import {
  BOT_WORLD_KEY,
  SPLASH_DRY_MS,
  addDamage,
  damageOf,
  dueDamage,
  leavePrank,
  markPranked,
  newPrank,
  parseBotWorld,
  planTrip,
  prankAlpha,
  prankVisible,
  removeDamage,
  repairPrank,
  serializeBotWorld,
  shouldPrankBack,
  PRANK_REPAIR_BEANS,
  type BotWorld,
  type Damage,
} from '@shared/home/botsDamage';
import { withinAlert } from '@shared/home/botsGuard';
import type { StencilId } from '@shared/home/botsStencils';
import { SPRAY_PALETTE } from '@shared/home/botsStencils';
import { LOT } from '@shared/home/blueprint';
import type { CatalogLookup } from '@shared/home/layout';
import { botPieces, botProps, CORAL_DECK } from '@shared/house/botLots';
import {
  lotToWorld,
  lotWorldRect,
  worldToLot,
  type Lot,
  type Neighborhood,
} from '@shared/house/neighborhood';
import { STREET_MESSAGES } from './copy';
import { settingsStore } from '../../shared/settingsStore';
import type { HouseScene } from '../HouseScene';
import type { Solid } from '../player/collisionPlan';
import type { Target as PickTarget } from '../player/interactions';
import type { FurnitureLibrary } from '../world/FurnitureLibrary';
import type { HouseWorld } from '../world/HouseWorld';
import type { ModuleLibrary } from '../world/ModuleLibrary';
import { TERRAIN_Y } from '../world/moduleIndex';
import {
  type Hit,
  type HitSolid,
  type Target,
  type Vec3,
  type World,
  sprayable,
} from '../toys/ballistics';
import { CELLS, cellOfStencil } from '../toys/stencilArt';
import { Decals } from '../toys/Decals';
import { Effects } from '../toys/Effects';
import { PhysicsWorld, makeBody, type Body } from '../toys/physics';
import { makePropMesh, poseProp } from '../toys/PropMeshes';
import { ToyKit, type ToyProbe, type ToyWorld } from '../toys/ToyKit';
import { ToySfx } from '../toys/toySfx';
import { BotHouse } from './BotHouse';
import { tripItems, type Rect } from './botBrain';
import { BotResident, type ResidentEnv } from './BotResident';
import { BotSign, MailboxCard } from './BotSigns';
import { ComingSoonStreet, isComingSoonRef } from './ComingSoon';
import { FRIENDS_ENABLED } from '@shared/features';
import { Coaster } from './Coaster';
import { NeighborhoodStore } from './NeighborhoodStore';
import { prankSlotX } from './prankSlots';
import { OWNER_MAILBOX_PROMPT } from './ownerMail';

// The interaction ref prefix of the back garden's set pieces.
export const GARDEN_REF = 'garden:';

/** The mailbox panel's lot id for the user's own mailbox */
export const OWNER_MAIL_REF = 'owner-mail';

export interface BotDeps {
  scene: HouseScene;
  world: HouseWorld;
  lib: ModuleLibrary;
  furniture: FurnitureLibrary;
  neighborhood: Neighborhood;
  catalog: CatalogLookup;
  takenCharacters: () => string[];
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

export interface PlayerProbe {
  eye: Vector3;
  dir: Vector3;
  feet: Vector3;
  camera: Camera;
  outdoors: boolean;
  walking: boolean;
  speed: number;
  moveDir: { x: number; z: number };
}

interface Runtime {
  def: BotHouseDef;
  lot: Lot;
  house: BotHouse;
  sign: BotSign;
  physics: PhysicsWorld;
  props: { body: Body; mesh: Group }[];
  residents: BotResident[];
  coaster: Coaster | null;
  solids: HitSolid[];
  center: { x: number; z: number };
  mounds: Map<string, Mesh>;
  due: Damage[];
  dueClock: number;
  lastGuardNote: number;
  extras: Group;
}

interface Note {
  el: HTMLDivElement;
  x: number;
  y: number;
  z: number;
  age: number;
}

/** Where the last visit ended (localStorage */
const LAST_SEEN_KEY = 'crew.' + 'houseLastSeen';
const LOT_RECT: Rect = { minX: 0.5, maxX: 39.5, minZ: 0.5, maxZ: 47.5 };
const SPRAY_SIZE = 0.95;
const MAX_PROP_DIST = 90;

const r2 = (v: number): number => Math.round(v * 100) / 100;

export class BotNeighborhood implements ToyWorld {
  readonly store = new NeighborhoodStore();
  readonly decals = new Decals();
  readonly effects = new Effects();
  readonly sfx = new ToySfx();
  readonly toys: ToyKit;
  readonly group = new Group();
  readonly runtimes = new Map<BotHouseId, Runtime>();
  onPanel: ((open: boolean) => void) | null = null;
  state: BotWorld;
  private readonly notes: Note[] = [];
  private pendingKnock: { dx: number; dz: number; seconds: number } | null = null;
  private readonly pokes = new Set<string>();
  private prankedAt: Vec3 | null = null;
  private clock = 0;
  private tempN = 0;
  private saveTimer = 0;
  private dirty = false;
  private fading = new Set<string>();
  private hiddenAt: number | null = null;
  private prankTimer: number | null = null;
  private tipClock = 0;
  private tipShown = false;
  private disposed = false;
  private ready = false;
  private lastCam = new Vector3();
  private readonly storage: BotDeps['storage'];
  private ownerSolids: HitSolid[] = [];
  private friendSolids: HitSolid[] = [];
  private prankDecalId: string | null = null;
  private worldCache: World | null = null;
  private worldClock = -1;

  constructor(private readonly deps: BotDeps) {
    this.group.name = 'BotNeighborhood';
    this.storage = deps.storage === undefined ? safeStorage() : deps.storage;
    this.state = parseBotWorld(this.storage?.getItem(BOT_WORLD_KEY) ?? null, Date.now());
    this.toys = new ToyKit(this, this.effects, this.sfx, deps.scene.scene);
    this.group.add(this.decals.mesh, this.effects.group);
    deps.scene.scene.add(this.group);
  }

  async build(): Promise<void> {
    const { lib, neighborhood } = this.deps;
    this.picks = pickBotCharacters(this.deps.takenCharacters());
    await lib.ensure(['night/stringLights4']);
    for (const lot of neighborhood.lots) {
      if (lot.occupant.kind !== 'bot') continue;
      await this.addBot(lot);
      if (this.disposed) return;
    }
    for (const lot of neighborhood.lots) {
      if (lot.occupant.kind === 'owner') continue;
      const accent = botByLot(lot.id)?.accent ?? '#F6A25B';
      const card = new MailboxCard(accent, !FRIENDS_ENABLED && lot.occupant.kind === 'empty');
      const at = { x: LOT.w - 4.5, z: 0.5 };
      card.group.position.set(at.x, TERRAIN_Y, at.z);
      card.group.rotation.y = Math.PI;
      const g = new Group();
      g.position.set(lot.origin.x, 0, lot.origin.z);
      g.rotation.y = (lot.yaw * Math.PI) / 180;
      g.add(card.group);
      g.visible = lot.occupant.kind !== 'friend';
      this.group.add(g);
      this.cards.push(card);
      this.cardLots.set(lot.id, g);
    }
    // friends' houses are not offered yet
    if (!FRIENDS_ENABLED) {
      this.soon = new ComingSoonStreet(neighborhood);
      this.group.add(this.soon.group);
    }
    this.buildOwnerSolids();
    this.restoreDecals();
    this.ready = true;
    this.store.set({ prankBack: settingsStore.get('house.botsPrankBack') });
    this.checkPrankOnReturn();
  }

  private readonly cards: MailboxCard[] = [];
  private readonly cardLots = new Map<string, Group>();
  soon: ComingSoonStreet | null = null;
  private picks = new Map<string, string>();

  /** Build one bot house on its lot (the lot's occupant says which) */
  private async addBot(lot: Lot): Promise<void> {
    const { world, lib, furniture, catalog } = this.deps;
    const def = botByLot(lot.id);
    if (!def || lot.occupant.kind !== 'bot') return;
    const house = new BotHouse(lot, loadBlueprints()[def.tier], {
      lib,
      furniture,
      catalog,
      lamps: world.lamps,
    });
    await house.build();
    if (this.disposed) {
      house.dispose();
      return;
    }
    this.group.add(house.group);
    const rt = this.makeRuntime(def, lot, house, this.picks);
    this.runtimes.set(def.id, rt);
    for (const d of this.state.damage) if (d.houseId === def.id) this.decalFor(rt, d);
  }

  /** A bot leaves (a friend moved into its lot): its house, residents, props, marks and sign go */
  private retire(rt: Runtime): void {
    for (const r of rt.residents) r.dispose();
    rt.coaster?.dispose();
    rt.sign.dispose();
    rt.house.dispose();
    for (const d of this.state.damage) if (d.houseId === rt.def.id) this.decals.remove(d.id);
    for (const id of [...rt.mounds.keys()]) this.removeMound(rt, id);
    this.runtimes.delete(rt.def.id);
    this.worldCache = null;
  }

  async syncLots(): Promise<void> {
    if (!this.ready || this.disposed) return;
    for (const rt of [...this.runtimes.values()]) {
      const o = rt.lot.occupant;
      if (o.kind !== 'bot' || o.botId !== rt.def.id) this.retire(rt);
    }
    for (const lot of this.deps.neighborhood.lots) {
      const o = lot.occupant;
      if (o.kind === 'bot' && !this.runtimes.has(o.botId as BotHouseId)) {
        await this.addBot(lot);
        if (this.disposed) return;
      }
      const card = this.cardLots.get(lot.id);
      if (card) card.visible = o.kind !== 'friend';
    }
    this.worldCache = null;
  }

  setFriendSolids(solids: HitSolid[]): void {
    this.friendSolids = solids;
    this.worldCache = null;
  }

  private makeRuntime(
    def: BotHouseDef,
    lot: Lot,
    house: BotHouse,
    picks: Map<string, string>,
  ): Runtime {
    const { scene, lib } = this.deps;
    const extras = new Group();
    extras.name = 'BotExtras';
    house.group.add(extras);
    // the sign at the gate, facing the street
    const sign = new BotSign(def.name, def.accent);
    const gx = lot.occupant.kind === 'bot' ? lot.occupant.gateX : 14;
    sign.group.position.set(gx + 3.1, TERRAIN_Y, 1.45);
    sign.group.rotation.y = Math.PI;
    extras.add(sign.group);
    const center = lotToWorld(lot, { x: LOT.w / 2, z: LOT.d / 2 });
    const physics = new PhysicsWorld();
    const rt: Runtime = {
      def,
      lot,
      house,
      sign,
      physics,
      props: [],
      residents: [],
      coaster: null,
      solids: house.solids(def.id),
      center,
      mounds: new Map(),
      due: [],
      dueClock: 0,
      lastGuardNote: -99,
      extras,
    };
    this.buildYard(rt);
    // physics: the house, the car, the hoop's pole, the loungers
    physics.bounds = { minX: 0.4, maxX: 39.6, minZ: 0.55, maxZ: 47.4 };
    physics.boxes = this.physicsBoxes(rt);
    for (const p of botProps(def.id)) {
      const body = physics.add(makeBody(p.id, p.kind, p.x, p.z, p.yaw));
      const mesh = makePropMesh(p.kind);
      mesh.position.set(p.x, TERRAIN_Y, p.z);
      mesh.rotation.y = body.yaw;
      house.group.add(mesh);
      rt.props.push({ body, mesh });
    }
    // the rooftop coaster at Bot Summit
    if (def.id === 'summit') {
      const coaster = new Coaster(def.accent);
      const roof = this.roofY(house);
      coaster.group.position.set(20, roof, 9.9);
      house.group.add(coaster.group);
      rt.coaster = coaster;
    }
    // residents
    def.residents.forEach((r, i) => {
      const id = picks.get(r.id) ?? 'maya';
      rt.residents.push(new BotResident(r, def, id, house.group, scene.labelLayer, i));
    });
    void lib;
    return rt;
  }

  // The height of the rooftop terrace floor (the highest storey) above the lawn.
  private roofY(house: BotHouse): number {
    const plan = house.plan;
    const top = plan ? Math.max(...plan.levels) : 4;
    return top * 3.2 + 0.05;
  }

  private buildYard(rt: Runtime): void {
    if (rt.def.id !== 'coral') return;
    const { lib } = this.deps;
    const timber = new MeshBasicMaterial({ color: '#8A6A4A' });
    const poles = CORAL_DECK.poles;
    for (const p of poles) {
      const m = new Mesh(new CylinderGeometry(0.045, 0.06, 2.7, 8), timber);
      m.position.set(p.x, TERRAIN_Y + 1.35, p.z);
      m.castShadow = true;
      rt.extras.add(m);
      const cap = new Mesh(new SphereGeometry(0.075, 8, 6), timber);
      cap.position.set(p.x, TERRAIN_Y + 2.72, p.z);
      rt.extras.add(cap);
    }
    for (let i = 0; i + 1 < poles.length; i++) {
      const a = poles[i];
      const b = poles[i + 1];
      if (!a || !b) continue;
      const s = lib.standalone('night/stringLights4');
      if (!s) continue;
      s.position.set((a.x + b.x) / 2, TERRAIN_Y + 2.7, (a.z + b.z) / 2);
      rt.extras.add(s);
    }
  }

  private physicsBoxes(rt: Runtime): PhysicsWorld['boxes'] {
    const boxes: PhysicsWorld['boxes'] = [];
    const f = rt.house.footprint;
    boxes.push({
      id: 'house',
      minX: f.minX - 0.1,
      maxX: f.maxX + 0.1,
      minZ: f.minZ - 0.1,
      maxZ: f.maxZ + 0.1,
      top: 9,
    });
    const bot = { botId: rt.def.id };
    for (const p of botPieces(bot)) {
      if (p.kind !== 'item') continue;
      if (!['car', 'hoop', 'lounger', 'bench'].includes(p.role)) continue;
      const cat = this.deps.catalog(p.id);
      if (!cat?.footprint) continue;
      const swap = Math.abs(Math.round(p.yaw / 90)) % 2 === 1;
      const w = (swap ? cat.footprint.d : cat.footprint.w) / 2;
      const d = (swap ? cat.footprint.w : cat.footprint.d) / 2;
      boxes.push({
        id: `${p.role}:${p.x}:${p.z}`,
        minX: p.x - w,
        maxX: p.x + w,
        minZ: p.z - d,
        maxZ: p.z + d,
        top: Math.min(cat.height, 1.6),
      });
    }
    return boxes;
  }

  private buildOwnerSolids(): void {
    const w = this.deps.world;
    const plan = w.plan;
    if (!plan) return;
    const out: HitSolid[] = [];
    for (const level of plan.levels) {
      if (level < 0) continue;
      const rects = plan.indoor.get(level) ?? [];
      if (rects.length === 0) continue;
      const r = {
        minX: Math.min(...rects.map((q) => q.minX)),
        maxX: Math.max(...rects.map((q) => q.maxX)),
        minZ: Math.min(...rects.map((q) => q.minZ)),
        maxZ: Math.max(...rects.map((q) => q.maxZ)),
      };
      const a = w.toWorld(r.minX, r.minZ);
      const b = w.toWorld(r.maxX, r.maxZ);
      out.push({
        x: (a.x + b.x) / 2,
        z: (a.z + b.z) / 2,
        hx: Math.abs(b.x - a.x) / 2,
        hz: Math.abs(b.z - a.z) / 2,
        yaw: 0,
        y0: level === 0 ? TERRAIN_Y : level * 3.2,
        y1: level * 3.2 + 3.3,
        tag: 'owner',
        house: null,
      });
    }
    this.ownerSolids = out;
  }

  onHome(): void {
    this.buildOwnerSolids();
    this.worldCache = null;
  }

  collisionSolids(): Solid[] {
    const out: Solid[] = this.soon?.collisionSolids() ?? [];
    for (const rt of this.runtimes.values())
      for (const s of rt.solids) {
        if (s.tag !== 'wall') continue;
        out.push({
          x: s.x,
          z: s.z,
          hx: s.hx,
          hz: s.hz,
          yaw: s.yaw,
          y0: s.y0,
          y1: s.y1,
          tag: 'wall',
        });
      }
    return out;
  }

  private fenceSolids(): HitSolid[] {
    const plan = this.deps.world.streetPlan;
    if (!plan) return [];
    const out: HitSolid[] = [];
    for (const m of plan.modules) {
      if (m.id !== 'fence200' && m.id !== 'fence100' && m.id !== 'fence050') continue;
      const rt = this.runtimeAt(m.x, m.z);
      if (!rt) continue;
      const len = m.id === 'fence200' ? 2 : m.id === 'fence100' ? 1 : 0.5;
      out.push({
        x: m.x,
        z: m.z,
        hx: len / 2,
        hz: 0.09,
        yaw: (m.yaw * Math.PI) / 180,
        y0: TERRAIN_Y,
        y1: TERRAIN_Y + 1,
        tag: 'fence',
        house: rt.def.id,
      });
    }
    return out;
  }

  private fences: HitSolid[] | null = null;

  world(): World {
    if (this.worldCache && this.worldClock === this.clock) return this.worldCache;
    if (!this.fences) this.fences = this.fenceSolids();
    const solids: HitSolid[] = [...this.ownerSolids, ...this.friendSolids, ...this.fences];
    const targets: Target[] = [];
    for (const rt of this.runtimes.values()) {
      solids.push(...rt.solids);
      for (const r of rt.residents) {
        if (!r.actor.ready || r.mode === 'coaster') continue;
        const w = lotToWorld(rt.lot, { x: r.x, z: r.z });
        const lying = r.mode === 'lounge' || r.mode === 'down' || r.mode === 'flail';
        targets.push({
          id: r.def.id,
          x: w.x,
          z: w.z,
          y0: TERRAIN_Y,
          y1: TERRAIN_Y + (lying ? 0.8 : 1.7),
          r: lying ? 0.7 : 0.38,
        });
      }
    }
    // the cars (not paintable, but they stop the spray)
    for (const it of this.deps.world.streetPlan?.items ?? []) {
      if (it.cat.category !== 'car' || !it.cat.footprint) continue;
      const rt = this.runtimeAt(it.x, it.z);
      solids.push({
        x: it.x,
        z: it.z,
        hx: it.cat.footprint.w / 2,
        hz: it.cat.footprint.d / 2,
        yaw: it.yaw,
        y0: TERRAIN_Y,
        y1: TERRAIN_Y + it.cat.height,
        tag: 'car',
        house: rt?.def.id ?? null,
      });
    }
    this.worldCache = { solids, targets, groundY: TERRAIN_Y };
    this.worldClock = this.clock;
    return this.worldCache;
  }

  // The bot runtime whose lot holds a world point (null on the street and the user's lot).
  runtimeAt(x: number, z: number): Runtime | null {
    for (const rt of this.runtimes.values()) {
      const r = lotWorldRect(rt.lot);
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return rt;
    }
    return null;
  }

  private toLot(rt: Runtime, p: Vec3): Vec3 {
    const l = worldToLot(rt.lot, { x: p.x, z: p.z });
    return { x: l.x, y: p.y, z: l.z };
  }

  private normalToLot(rt: Runtime, n: Vec3): Vec3 {
    return rt.lot.yaw === 180 ? { x: -n.x, y: n.y, z: -n.z } : n;
  }

  private decalFor(rt: Runtime, d: Damage): void {
    const w = lotToWorld(rt.lot, { x: d.x, z: d.z });
    const n = this.normalToLot(rt, { x: d.nx, y: d.ny, z: d.nz });
    const cell =
      d.kind === 'stencil'
        ? cellOfStencil(d.stencil ?? 'star')
        : d.kind === 'scorch'
          ? CELLS.scorch
          : d.kind === 'splash'
            ? CELLS.splash
            : CELLS.hole;
    this.decals.add({
      id: d.id,
      cell,
      x: w.x,
      y: d.y,
      z: w.z,
      nx: n.x,
      ny: n.y,
      nz: n.z,
      size: d.size,
      spin: d.spin,
      color: d.kind === 'stencil' ? (SPRAY_PALETTE[d.color] as string) : undefined,
    });
    if (d.kind === 'hole') this.addMound(rt, d);
  }

  private addMound(rt: Runtime, d: Damage): void {
    const m = new Mesh(new SphereGeometry(0.5, 10, 7), new MeshBasicMaterial({ color: '#8A6A4A' }));
    m.scale.set(1, 0.42, 0.9);
    const k = ((Number(d.id.split('-')[1]) || 1) % 4) * (Math.PI / 2);
    m.position.set(d.x + Math.cos(k) * 0.95, d.y + 0.08, d.z + Math.sin(k) * 0.95);
    rt.house.group.add(m);
    rt.mounds.set(d.id, m);
  }

  private restoreDecals(): void {
    for (const d of this.state.damage) {
      const rt = this.runtimes.get(d.houseId);
      if (rt) this.decalFor(rt, d);
    }
    this.syncPrankDecal();
  }

  private temp(
    rt: Runtime | null,
    hit: Hit,
    cell: number,
    size: number,
    color?: string,
    fade = 1.4,
  ): void {
    const id = `tmp-${this.tempN++}`;
    const n = hit.normal;
    this.decals.add({
      id,
      cell,
      x: hit.point.x,
      y: hit.point.y,
      z: hit.point.z,
      nx: n.x,
      ny: n.y,
      nz: n.z,
      size,
      spin: ((this.tempN * 37) % 100) / 100,
      color,
    });
    this.decals.fadeOut(id, fade);
    void rt;
  }

  private commit(
    rt: Runtime,
    input: Parameters<typeof addDamage>[1],
  ): 'ok' | 'guard' | 'enough_holes' | 'bad' {
    const r = addDamage(this.state, input, Date.now());
    if (!r.ok)
      return r.reason === 'guard' ? 'guard' : r.reason === 'enough_holes' ? 'enough_holes' : 'bad';
    this.state = r.world;
    for (const d of r.dropped) {
      this.decals.fadeOut(d.id, 0.3);
      this.removeMound(rt, d.id);
    }
    this.decalFor(rt, r.damage);
    this.dirty = true;
    return 'ok';
  }

  private removeMound(rt: Runtime, id: string): void {
    const m = rt.mounds.get(id);
    if (!m) return;
    rt.mounds.delete(id);
    m.removeFromParent();
    m.geometry.dispose();
    (m.material as MeshBasicMaterial).dispose();
  }

  private guardBlocked(
    rt: Runtime,
    hit: Hit | null,
    cell: number,
    size: number,
    color?: string,
  ): void {
    if (hit) this.temp(rt, hit, cell, size, color, 1.5);
    if (this.clock - rt.lastGuardNote > 6) {
      rt.lastGuardNote = this.clock;
      const g = rt.residents.find((r) => r.guard);
      const at = g ? lotToWorld(rt.lot, { x: g.x, z: g.z }) : rt.center;
      this.note(`${rt.def.name}'s security wiped that off`, at.x, TERRAIN_Y + 2.1, at.z);
    }
  }

  private readonly raycaster = new Raycaster();

  private refine(hit: Hit, dir?: Vec3): Hit {
    if (!dir || hit.kind !== 'solid' || !hit.solid?.house) return hit;
    const rt = this.runtimes.get(hit.solid.house as BotHouseId);
    if (!rt) return hit;
    const o = new Vector3(
      hit.point.x - dir.x * 0.9,
      hit.point.y - dir.y * 0.9,
      hit.point.z - dir.z * 0.9,
    );
    this.raycaster.set(o, new Vector3(dir.x, dir.y, dir.z));
    this.raycaster.near = 0;
    this.raycaster.far = 1.8;
    const roots = rt.house.surfaceRoots();
    for (const r of roots) r.updateWorldMatrix(true, true);
    const hits = this.raycaster.intersectObjects(roots, true);
    const first = hits.find((h) => (h.object as Mesh).isMesh && h.object.visible);
    if (!first) return hit;
    // keep the box's own normal (it is clean); move the point to the real surface
    return {
      ...hit,
      point: { x: first.point.x, y: first.point.y, z: first.point.z },
      t: hit.t + (first.distance - 0.9),
    };
  }

  // toys: spray
  spray(
    rough: Hit,
    stencil: StencilId,
    color: number,
    dir?: Vec3,
  ): 'painted' | 'blocked' | 'nowall' {
    if (!sprayable(rough)) return 'nowall';
    const hit = this.refine(rough, dir) as typeof rough;
    const rt = this.runtimes.get(hit.solid.house as BotHouseId);
    if (!rt) return 'nowall';
    const p = this.toLot(rt, hit.point);
    const n = this.normalToLot(rt, hit.normal);
    const res = this.commit(rt, {
      houseId: rt.def.id,
      kind: 'stencil',
      x: p.x,
      y: p.y,
      z: p.z,
      nx: n.x,
      ny: n.y,
      nz: n.z,
      size: SPRAY_SIZE,
      stencil,
      color,
    });
    if (res === 'guard') {
      this.guardBlocked(rt, hit, cellOfStencil(stencil), SPRAY_SIZE, SPRAY_PALETTE[color]);
      return 'blocked';
    }
    return res === 'ok' ? 'painted' : 'nowall';
  }

  // toys: shovel
  dig(at: Vec3): 'dug' | 'not_a_bot_lawn' | 'enough_holes' {
    const rt = this.runtimeAt(at.x, at.z);
    if (!rt) return 'not_a_bot_lawn';
    const p = this.toLot(rt, at);
    const f = rt.house.footprint;
    if (p.x > f.minX - 1.2 && p.x < f.maxX + 1.2 && p.z > f.minZ - 1.2 && p.z < f.maxZ + 1.2)
      return 'not_a_bot_lawn';
    if (p.z < 1.2) return 'not_a_bot_lawn';
    const res = this.commit(rt, {
      houseId: rt.def.id,
      kind: 'hole',
      x: r2(p.x),
      y: TERRAIN_Y + 0.012,
      z: r2(p.z),
      nx: 0,
      ny: 1,
      nz: 0,
      size: 1.15,
    });
    if (res === 'guard') {
      this.guardBlocked(
        rt,
        {
          t: 0,
          point: { x: at.x, y: TERRAIN_Y + 0.012, z: at.z },
          normal: { x: 0, y: 1, z: 0 },
          kind: 'ground',
        },
        CELLS.hole,
        1.15,
      );
      return 'dug';
    }
    return res === 'ok' ? 'dug' : res === 'enough_holes' ? 'enough_holes' : 'not_a_bot_lawn';
  }

  prank(at: Vec3): void {
    this.prankedAt = at;
  }

  private wake(rt: Runtime, b: Body): void {
    const prop = rt.props.find((p) => p.body === b);
    if (prop) poseProp(prop.mesh, b, TERRAIN_Y);
  }

  note(text: string, x: number, y: number, z: number): void {
    const el = document.createElement('div');
    el.className = 'bn-note';
    el.textContent = text;
    this.deps.scene.labelLayer.appendChild(el);
    this.notes.push({ el, x, y, z, age: 0 });
  }

  private tickNotes(dt: number): void {
    const out = { x: 0, y: 0, visible: false };
    const v = new Vector3();
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const n = this.notes[i] as Note;
      n.age += dt;
      if (n.age > 4.2) {
        n.el.remove();
        this.notes.splice(i, 1);
        continue;
      }
      const rise = this.deps.scene.reducedMotion ? 0 : Math.min(1.4, n.age * 0.45);
      v.set(n.x, n.y + rise, n.z);
      this.deps.scene.project(v, out);
      const dist = this.lastCam.distanceTo(v);
      n.el.style.opacity =
        out.visible && dist < 60 ? String(Math.min(1, (4.2 - n.age) / 0.9)) : '0';
      n.el.style.transform = `translate3d(${out.x.toFixed(1)}px, ${out.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  private maybeTip(dt: number, probe: PlayerProbe): void {
    if (this.tipShown || this.state.tipSeen) return;
    // first time on the asphalt, or within a short walk of a bot gate
    const onRoad = Math.abs(probe.feet.z) < 3.6 && probe.feet.x > 4;
    let near = false;
    for (const rt of this.runtimes.values())
      if (Math.hypot(probe.feet.x - rt.center.x, probe.feet.z - rt.center.z) < 22) near = true;
    if (!(onRoad || near)) return;
    this.tipClock += dt;
    if (this.tipClock < 1.2) return;
    this.tipShown = true;
    this.state = { ...this.state, tipSeen: true };
    this.dirty = true;
    this.store.set({ tip: STREET_MESSAGES.tip });
    window.setTimeout(() => this.store.set({ tip: null }), 11000);
  }

  dismissTip(): void {
    this.store.set({ tip: null });
  }

  /** The prank mark on the user's fence, from the stored state */
  private syncPrankDecal(): void {
    const p = this.state.prank;
    const now = Date.now();
    const owner = this.deps.neighborhood.lots.find((l) => l.occupant.kind === 'owner');
    if (!owner) return;
    if (!prankVisible(p, now) || !p) {
      if (this.prankDecalId) this.decals.fadeOut(this.prankDecalId, 0.6);
      this.prankDecalId = null;
      return;
    }
    const gate = this.deps.world.data?.blueprint.gate.at.x ?? 20;
    const lx = prankSlotX(p.slot, gate);
    const w = lotToWorld(owner, { x: lx, z: 0.12 });
    const n = owner.yaw === 180 ? { x: 0, z: 1 } : { x: 0, z: -1 };
    this.prankDecalId = `prank-${p.id}`;
    this.decals.add({
      id: this.prankDecalId,
      cell: cellOfStencil(p.stencil),
      x: w.x,
      y: TERRAIN_Y + 0.5,
      z: w.z,
      nx: n.x,
      ny: 0,
      nz: n.z,
      size: 0.72,
      spin: 0.05,
      color: SPRAY_PALETTE[p.color],
      alpha: prankAlpha(p, now),
    });
  }

  private pendingPrankToast(): void {
    const p = this.state.prank;
    if (p && p.status === 'pending') {
      this.store.set({
        prank: { id: p.id, text: STREET_MESSAGES.prankToast, cost: PRANK_REPAIR_BEANS },
      });
    } else this.store.set({ prank: null });
  }

  private checkPrankOnReturn(): void {
    const now = Date.now();
    const away = this.lastSeenAway(now);
    if (
      shouldPrankBack({
        enabled: settingsStore.get('house.botsPrankBack'),
        now,
        lastPrankAt: this.state.lastPrankAt,
        awayMs: away,
        pending: this.state.prank?.status === 'pending',
        roll: Math.random(),
      })
    )
      this.doPrank(now);
    this.pendingPrankToast();
  }

  private lastSeenAway(now: number): number {
    try {
      const v = Number(this.storage?.getItem(LAST_SEEN_KEY) ?? 0);
      return v > 0 ? now - v : 0;
    } catch {
      return 0;
    }
  }

  private markSeen(): void {
    try {
      this.storage?.setItem(LAST_SEEN_KEY, String(Date.now()));
    } catch {
      // private window
    }
  }

  private doPrank(now: number): void {
    const r = Math.random;
    const prank = newPrank(this.state, now, [r(), r(), r()]);
    this.state = markPranked(this.state, prank);
    this.dirty = true;
    this.syncPrankDecal();
  }

  // The house is shown (true) or hidden (false). While it is hidden a bot may prank the user's
  // fence.
  setVisible(visible: boolean): void {
    if (this.disposed) return;
    if (visible) {
      if (this.prankTimer !== null) window.clearInterval(this.prankTimer);
      this.prankTimer = null;
      this.hiddenAt = null;
      this.pendingPrankToast();
      this.syncPrankDecal();
      return;
    }
    this.toys.holsterAll();
    this.hiddenAt = Date.now();
    this.markSeen();
    this.save();
    this.prankTimer ??= window.setInterval(() => {
      const now = Date.now();
      if (this.hiddenAt === null) return;
      if (
        shouldPrankBack({
          enabled: settingsStore.get('house.botsPrankBack'),
          now,
          lastPrankAt: this.state.lastPrankAt,
          awayMs: now - this.hiddenAt,
          pending: this.state.prank?.status === 'pending',
          roll: Math.random(),
        })
      )
        this.doPrank(now);
    }, 15000);
  }

  leavePrank(): void {
    this.state = leavePrank(this.state, Date.now());
    this.dirty = true;
    this.store.set({ prank: null, confirmRepair: false });
    this.syncPrankDecal();
  }

  repairPrankPaid(): void {
    this.state = repairPrank(this.state);
    this.dirty = true;
    this.store.set({ prank: null, confirmRepair: false });
    this.syncPrankDecal();
  }

  interactTargets(feet: Vec3): PickTarget[] {
    const out: PickTarget[] = this.soon?.interactTargets(feet) ?? [];
    // the back garden's set pieces: feed the koi, light the campfire, push the swing, ring the
    // chime..
    this.lastFeet = { x: feet.x, z: feet.z };
    for (const t of this.deps.world.garden?.targets(feet) ?? [])
      out.push({
        id: GARDEN_REF + t.id,
        kind: 'mailbox',
        label: t.label,
        shape: { kind: 'cyl', x: t.x, z: t.z, r: t.r, y0: t.y0, y1: t.y1 },
        priority: 2,
        ref: GARDEN_REF + t.id,
        reach: 3.2,
      });
    // the user's own mailbox (the one the layout puts by the gate): today's post
    const owner = this.ownerMailbox();
    if (owner && Math.hypot(owner.x - feet.x, owner.z - feet.z) < 6)
      out.push({
        id: 'mailbox:owner',
        kind: 'mailbox',
        label: OWNER_MAILBOX_PROMPT,
        shape: {
          kind: 'box',
          x: owner.x,
          z: owner.z,
          hx: 0.45,
          hz: 0.45,
          yaw: 0,
          y0: TERRAIN_Y,
          y1: TERRAIN_Y + 1.4,
        },
        priority: 3,
        ref: OWNER_MAIL_REF,
        reach: 3,
      });
    for (const lot of this.deps.neighborhood.lots) {
      if (lot.occupant.kind === 'owner' || lot.occupant.kind === 'friend') continue;
      const w = lotToWorld(lot, { x: LOT.w - 4.5, z: 0.7 });
      if (Math.hypot(w.x - feet.x, w.z - feet.z) > 6) continue;
      out.push({
        id: `mailbox:${lot.id}`,
        kind: 'mailbox',
        label: MAILBOX_PROMPT,
        shape: {
          kind: 'box',
          x: w.x,
          z: w.z,
          hx: 0.75,
          hz: 0.6,
          yaw: 0,
          y0: TERRAIN_Y,
          y1: TERRAIN_Y + 1.5,
        },
        priority: 3,
        ref: lot.id,
        reach: 3.6,
      });
    }
    return out;
  }

  interact(ref: string): boolean {
    if (isComingSoonRef(ref)) {
      this.setSoon(true);
      return true;
    }
    if (ref.startsWith(GARDEN_REF)) {
      const sound = this.deps.world.garden?.interact(ref.slice(GARDEN_REF.length), this.lastFeet);
      if (sound) this.sfx.play(sound, sound === 'chime' ? 0.7 : 0.8);
      return sound !== null && sound !== undefined;
    }
    if (ref === OWNER_MAIL_REF) {
      this.store.set({ mailbox: { lotId: OWNER_MAIL_REF } });
      this.onPanel?.(true);
      return true;
    }
    const lot = this.deps.neighborhood.lots.find((l) => l.id === ref);
    if (!lot) return false;
    this.store.set({ mailbox: { lotId: ref } });
    this.onPanel?.(true);
    return true;
  }

  private lastFeet: { x: number; z: number } | null = null;

  ownerMailbox(): { x: number; z: number } | null {
    const world = this.deps.world;
    const box = world.plan?.items.find((i) => i.level === 0 && i.cat.id === 'mailbox');
    return box ? world.toWorld(box.x, box.z) : null;
  }

  ownerTier(): string | null {
    return this.deps.world.data?.blueprint.tier ?? null;
  }

  closeMailbox(): void {
    this.store.set({ mailbox: null });
    this.panelsChanged();
  }

  setPanel(open: boolean): void {
    this.store.set({ panel: open });
    this.panelsChanged();
  }

  /** The "What's coming" panel (friends' houses, coming soon) */
  setSoon(open: boolean): void {
    this.store.set({ soon: open });
    this.panelsChanged();
  }

  /** The walker stands still and lets go of the pointer while any of the street's panels is up */
  private panelsChanged(): void {
    const s = this.store.getState();
    this.onPanel?.(s.panel || s.mailbox !== null || s.soon);
  }

  takeKnock(): { dx: number; dz: number; seconds: number } | null {
    const k = this.pendingKnock;
    this.pendingKnock = null;
    return k;
  }

  update(dt: number, probe: PlayerProbe, reduced: boolean): void {
    if (!this.ready || this.disposed) return;
    this.clock += dt;
    this.lastCam.copy(probe.camera.position);
    const { scene } = this.deps;
    const night = scene.lighting.night;
    this.decals.setLight(1 - 0.5 * night);
    const camPos = probe.camera.getWorldPosition(new Vector3());
    this.lastCam.copy(camPos);
    const fwd = probe.camera.getWorldDirection(new Vector3());
    const now = Date.now();
    const env = (rt: Runtime): ResidentEnv => ({
      groundY: TERRAIN_Y,
      effects: this.effects,
      coaster: rt.coaster,
      sound: (name, x, z) => {
        const w = lotToWorld(rt.lot, { x, z });
        const d = Math.hypot(w.x - camPos.x, w.z - camPos.z);
        this.sfx.play(
          name === 'thud' ? 'thud' : name === 'fix' ? 'fix' : name === 'hey' ? 'hey' : 'bonk',
          Math.max(0.15, 1 - d / 40),
        );
      },
    });
    const playerLot = (rt: Runtime): { x: number; z: number } | null => {
      const l = worldToLot(rt.lot, { x: probe.feet.x, z: probe.feet.z });
      return l.x > -22 && l.x < 62 && l.z > -22 && l.z < 70 ? l : null;
    };

    for (const rt of this.runtimes.values()) {
      const dist = Math.hypot(rt.center.x - camPos.x, rt.center.z - camPos.z);
      rt.house.group.visible = dist < 150;
      if (!rt.house.group.visible) continue;
      rt.house.setLod(dist < 48 ? 0 : dist < 100 ? 1 : 2);
      rt.house.setNight(night);
      rt.house.update(dt);
      const near = dist < MAX_PROP_DIST;
      // props
      if (near) {
        rt.physics.update(dt);
        for (const p of rt.props) if (!p.body.sleeping) poseProp(p.mesh, p.body, TERRAIN_Y);
        for (const ev of rt.physics.events)
          if (ev.speed > 3.2) this.sfx.play('thud', Math.max(0.2, 1 - dist / 50), 0);
      }
      // the player nudges props they walk into
      if (probe.walking && near) this.nudge(rt, probe);
      // the coaster
      if (rt.coaster && dist < 110) rt.coaster.update(reduced ? dt * 0.6 : dt);
      // the repairs that are due (checked once a second)
      rt.dueClock -= dt;
      if (rt.dueClock <= 0) {
        rt.dueClock = 1;
        rt.due = dueDamage(this.state, rt.def.id, now);
        this.dryAndRemove(rt, now);
      }
      const visibleRes = dist < 75;
      for (const r of rt.residents) {
        r.setVisible(visibleRes);
        const repairer = r === rt.residents[0] && rt.def.security === 'none' && !r.isAnimal;
        const trip =
          repairer &&
          (r.brain.phase === 'activity' || r.brain.phase === 'return') &&
          rt.due.length > 0
            ? tripItems(planTrip(rt.due))
            : null;
        const poke = this.pokes.delete(r.def.id);
        const pl = playerLot(rt);
        const prankNear =
          this.prankedAt !== null &&
          r.guard !== null &&
          withinAlert(
            rt.def.residents.find((q) => q.activity === 'guard')?.home ?? { x: 0, z: 0 },
            ...this.lotXZ(rt, this.prankedAt),
          );
        const out = r.update(
          dt,
          {
            dt,
            footprint: rt.house.footprint,
            lot: LOT_RECT,
            startTrip: trip,
            hit: null,
            poke,
          },
          env(rt),
          r.guard ? { player: pl, prank: prankNear } : null,
        );
        if (out.repaired.length > 0) this.repaired(rt, out.repaired);
        if (out.tripEnded) {
          const w = lotToWorld(rt.lot, { x: r.x, z: r.z });
          this.note(repairNote(rt.def.name, out.tripEnded.beans), w.x, TERRAIN_Y + 2.2, w.z);
          this.sfx.play('fix', 0.6);
        }
        if (r.pendingKnock) {
          const k = r.pendingKnock;
          r.pendingKnock = null;
          // the bonk in WORLD terms
          const dx = rt.lot.yaw === 180 ? -k.dx : k.dx;
          const dz = rt.lot.yaw === 180 ? -k.dz : k.dz;
          this.pendingKnock = { dx, dz, seconds: k.seconds };
          const w = lotToWorld(rt.lot, { x: r.x, z: r.z });
          this.sfx.play('bonk', 1);
          this.effects.puff(w.x, TERRAIN_Y + 1.1, w.z, 3, '#FFF4E4', 0.3);
          this.note('Bonk!', probe.feet.x, TERRAIN_Y + 2, probe.feet.z);
        }
        this.placeLabel(r, rt, camPos, fwd);
      }
    }
    this.prankedAt = null;
    this.maybeTip(dt, probe);
    this.decals.update(dt);
    this.effects.update(dt, probe.camera);
    this.tickNotes(dt);
    // the toys
    const toyProbe: ToyProbe = {
      eye: probe.eye,
      dir: probe.dir,
      camera: probe.camera,
      outdoors: probe.outdoors,
      walking: probe.walking,
      speed: probe.speed,
      reduced,
    };
    this.toys.update(dt, toyProbe);
    const st = this.toys.state;
    this.store.set({
      toysShown: probe.walking && probe.outdoors,
      equipped: st.equipped,
      stencil: st.stencil,
      color: st.color,
      ready: Math.round(this.toys.ready * 20) / 20,
      note: this.toys.note?.text ?? null,
    });
    this.worldClock = -1;
    if (this.dirty) {
      this.saveTimer += dt;
      if (this.saveTimer > 0.8) this.save();
    }
    // prank-back marks fade
    if (this.state.prank && this.state.prank.status === 'left') this.syncPrankDecalOccasionally(dt);
  }

  private fadeClock = 0;
  private syncPrankDecalOccasionally(dt: number): void {
    this.fadeClock += dt;
    if (this.fadeClock < 60) return;
    this.fadeClock = 0;
    this.syncPrankDecal();
  }

  private lotXZ(rt: Runtime, p: Vec3): [number, number] {
    const l = worldToLot(rt.lot, { x: p.x, z: p.z });
    return [l.x, l.z];
  }

  private nudge(rt: Runtime, probe: PlayerProbe): void {
    if (probe.speed < 0.5) return;
    const l = worldToLot(rt.lot, { x: probe.feet.x, z: probe.feet.z });
    const dir = rt.lot.yaw === 180 ? { x: -probe.moveDir.x, z: -probe.moveDir.z } : probe.moveDir;
    for (const b of rt.physics.bodies) {
      const d = Math.hypot(b.x - l.x, b.z - l.z);
      if (d > b.spec.radius + 0.42 || d < 1e-3) continue;
      const k = Math.min(1, probe.speed / 4);
      const away = { x: (b.x - l.x) / d, z: (b.z - l.z) / d };
      const along = Math.max(0, away.x * dir.x + away.z * dir.z);
      if (along < 0.2) continue;
      const moved = rt.physics.push(
        b,
        away.x * 1.6 * k * (0.5 + along),
        0.25 * k,
        away.z * 1.6 * k * (0.5 + along),
      );
      if (moved) this.wake(rt, b);
    }
  }

  private repaired(rt: Runtime, ids: string[]): void {
    this.state = removeDamage(this.state, ids);
    this.dirty = true;
    for (const id of ids) {
      this.decals.fadeOut(id, 0.6);
      this.removeMound(rt, id);
    }
    this.sfx.play('fix', 0.5);
  }

  private dryAndRemove(rt: Runtime, now: number): void {
    const gone: string[] = [];
    for (const d of damageOf(this.state, rt.def.id)) {
      if (d.kind !== 'splash') continue;
      if (d.repairAt - now < 7000 && !this.fading.has(d.id)) {
        this.fading.add(d.id);
        this.decals.fadeOut(d.id, Math.max(0.5, (d.repairAt - now) / 1000));
      }
      if (d.repairAt <= now) gone.push(d.id);
    }
    if (gone.length > 0) {
      this.state = removeDamage(this.state, gone);
      for (const id of gone) this.fading.delete(id);
    }
    void SPLASH_DRY_MS;
  }

  private placeLabel(r: BotResident, rt: Runtime, cam: Vector3, fwd: Vector3): void {
    const a = r.actor;
    const label = a.label;
    if (!a.ready || !a.group.visible) {
      label.setVisible(false);
      return;
    }
    const head = a.headWorld;
    const dx = head.x - cam.x;
    const dz = head.z - cam.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 26 || (dx * fwd.x + dz * fwd.z) / Math.max(dist, 1e-3) < 0.05) {
      label.setVisible(false);
      return;
    }
    const out = { x: 0, y: 0, visible: false };
    this.deps.scene.project(new Vector3(head.x, head.y + 0.32, head.z), out);
    label.setVisible(out.visible);
    if (out.visible) label.place(out.x, out.y);
    void rt;
  }

  save(): void {
    this.saveTimer = 0;
    this.dirty = false;
    try {
      this.storage?.setItem(BOT_WORLD_KEY, serializeBotWorld(this.state));
    } catch {
      // private window: the street is kept for this session
    }
  }

  describe(): Record<string, unknown> {
    return {
      ready: this.ready,
      houses: [...this.runtimes.values()].map((rt) => ({
        id: rt.def.id,
        tier: rt.def.tier,
        lot: rt.lot.id,
        center: rt.center,
        footprint: rt.house.footprint,
        height: rt.house.height,
        damage: damageOf(this.state, rt.def.id).length,
        due: rt.due.length,
        props: rt.props.map((p) => [
          p.body.id,
          r2(p.body.x),
          r2(p.body.z),
          p.body.sleeping,
          r2(p.body.tip),
        ]),
        residents: rt.residents.map((r) => ({
          id: r.def.id,
          character: r.characterId,
          phase: r.brain.phase,
          mode: r.mode,
          x: r2(r.x),
          z: r2(r.z),
          ready: r.actor.ready,
          text: r.text,
          guard: r.guard?.phase ?? null,
        })),
      })),
      decals: this.decals.count,
      particles: this.effects.active,
      toy: this.toys.state,
      uses: this.toys.uses,
      prank: this.state.prank,
      tipSeen: this.state.tipSeen,
      sounds: this.sfx.played.slice(-8).map((s) => s.name),
    };
  }

  devDueNow(houseId: BotHouseId): number {
    let n = 0;
    this.state = {
      ...this.state,
      damage: this.state.damage.map((d) => {
        if (d.houseId !== houseId) return d;
        n++;
        return { ...d, repairAt: Date.now() - 1 };
      }),
    };
    return n;
  }

  devMark(
    houseId: BotHouseId,
    x: number,
    y: number,
    z: number,
    nz: number,
    stencil: StencilId = 'heart',
    color = 3,
  ): boolean {
    const rt = this.runtimes.get(houseId);
    if (!rt) return false;
    return (
      this.commit(rt, {
        houseId,
        kind: 'stencil',
        x,
        y,
        z,
        nx: 0,
        ny: 0,
        nz,
        size: SPRAY_SIZE,
        stencil,
        color,
      }) === 'ok'
    );
  }

  dispose(): void {
    this.disposed = true;
    this.soon?.dispose();
    this.soon = null;
    if (this.prankTimer !== null) window.clearInterval(this.prankTimer);
    this.save();
    for (const n of this.notes) n.el.remove();
    this.notes.length = 0;
    this.toys.dispose();
    for (const rt of this.runtimes.values()) {
      for (const r of rt.residents) r.dispose();
      rt.coaster?.dispose();
      rt.sign.dispose();
      rt.house.dispose();
      for (const id of [...rt.mounds.keys()]) this.removeMound(rt, id);
    }
    this.runtimes.clear();
    for (const c of this.cards) c.dispose();
    this.decals.dispose();
    this.effects.dispose();
    this.sfx.dispose();
    this.group.removeFromParent();
  }
}

function safeStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export { BOT_HOUSES, BOT_BY_ID };
