import { Box3, Group, Mesh, MeshBasicMaterial, RingGeometry, ConeGeometry, Vector3 } from 'three';
import { roomsOf } from '@shared/home/blueprint';
import type { HomeView } from '@shared/home/ipc';
import { degToYaw, rotateY } from '@shared/home/geometry';
import { roomLabel } from '@shared/home/roomNames';
import { lotToWorld } from '@shared/house/neighborhood';
import { settingsStore } from '../../shared/settingsStore';
import type { HouseScene } from '../HouseScene';
import { isTyping } from '../typingTarget';
import type { PresenceDirector } from '../agents/PresenceDirector';
import { TERRAIN_Y } from '../world/moduleIndex';
import type { HouseWorld } from '../world/HouseWorld';
import type { ModuleLibrary } from '../world/ModuleLibrary';
import type { ElevatorTrip } from '../world/Connectors';
import { floorLabel } from '../world/liftSigns';
import { levelY } from '../world/plan';
import {
  castleGateSolids,
  castleQuads,
  castleSolids,
  castleWinches,
} from '../world/castle/castleCollision';
import { backToOffice } from './actions';
import {
  buildCollisionPlan,
  doorGate,
  levelOfY,
  type CollisionPlan,
  type ModuleShape,
  type ShaftSpec,
  type Solid,
} from './collisionPlan';
import { CollisionWorld } from './CollisionWorld';
import { DoorLeaves } from './DoorLeaves';
import { EMOTES, emoteAtSlot, emoteByKey, wheelSlot, type EmoteDef } from './emotes';
import type { BotNeighborhood, PlayerProbe } from '../neighborhood/BotNeighborhood';
import type { FriendStreetPort } from '../friendsDoor';
import { HudStore, type HudCard, type LiftFloor, type ViewMode } from './hud';
import {
  agentLabel,
  nearestSpot,
  pickTarget,
  promptOf,
  spotLabel,
  type Ray,
  type Target,
} from './interactions';
import { LiftRide, rideSeconds, type LiftEvent } from './liftRide';
import { LocalPlayer } from './LocalPlayer';
import { PlayerAvatar } from './PlayerAvatar';
import { PlayerCamera } from './PlayerCamera';
import { obstacleOf } from './PlayerController';
import { compassDegrees, FOV_DEFAULT, fovTarget, lookDirection } from './playerMath';
import { Scenery } from './Scenery';
import { SEATED_PROMPT, isSeated, lockLossStands, seatedKeyStands } from './seat';
import { StepStones } from './StepStones';
import { isOutside, nearWell } from './worldView';
import { Effects } from '../toys/Effects';
import { ToySfx } from '../toys/toySfx';
import { HomeTools } from '../toys/HomeTools';
import { StationPlay, canPlay, type PlaySetup } from './stationPlay';
import type { GardenKit } from '../world/GardenKit';
import type { Interior } from '../interior/Interior';
import type { GadgetPort } from '../gadgets/Gadgets';
import { footprintDiscs } from './footprintDiscs';
import { Driving, type Place } from '../driving/Driving';
import type { Disc } from '../driving/carMotion';

export interface PlayerHost {
  readonly scene: HouseScene;
  readonly hud: HudStore;
  world(): HouseWorld | null;
  director(): PresenceDirector | null;
  lib(): ModuleLibrary;
  view(): HomeView | null;
  snowing?(): boolean;
  showMap(level: number): void;
  /** The map is done: the first-person view takes over again */
  leaveMap(): void;
  openBuild(): void;
  togglePanel(): void;
  /** P: the shop (build mode on the Shop tab) */
  openShop(): void;
  anchors(): { id: string; x: number; y: number; z: number; level: number; prompt: string }[];
  openAnchor(id: string): void;
  boardTarget(
    level: number,
  ): { x: number; z: number; y0: number; y1: number; hx: number; yaw: number } | null;
  /** E on the board, or N: the 2D board panel */
  openBoard(): void;
  openChat(agentId?: string): void;
  acceptPrompt(): boolean;
  bots?(): BotNeighborhood | null;
  friends?(): FriendStreetPort | null;
  // Y: a line of text to whoever is on the lot.
  openSay?(): void;
  // K: the host asks the visitor nearest to them to leave.
  askToLeave?(): void;
  interior?(): Interior | null;
  gadgets?(): GadgetPort | null;
  capture?(): HTMLCanvasElement | null;
}

const SPAWN_KEY = 'crew.' + 'houseSpawn';
let lastInside = false;

function readSpawn(): boolean {
  try {
    return window.localStorage.getItem(SPAWN_KEY) === 'inside' || lastInside;
  } catch {
    return lastInside;
  }
}

function writeSpawn(inside: boolean): void {
  lastInside = inside;
  try {
    window.localStorage.setItem(SPAWN_KEY, inside ? 'inside' : 'outside');
  } catch {
    // private window: the module variable remembers for this session
  }
}

export { floorLabel };

const NO_KEYS = { forward: false, back: false, left: false, right: false };
const MOVE_KEYS: Record<string, keyof typeof NO_KEYS> = {
  w: 'forward',
  arrowup: 'forward',
  s: 'back',
  arrowdown: 'back',
  a: 'left',
  arrowleft: 'left',
  d: 'right',
  arrowright: 'right',
};

const _eye = new Vector3();
const _dir = new Vector3();
const _v = new Vector3();

const HOOP_STAND = 3.4;
// metres below the lowest floor (or the lawn) after which a body is lost and starts afresh at the
// door.
const VOID_DEPTH = 6;
const HOOP_LOOK = 0.15;

export class HousePlayer {
  readonly hud: HudStore;
  readonly cam = new PlayerCamera();
  readonly scenery: Scenery;
  readonly local: LocalPlayer;
  mode: ViewMode = 'first';
  collision: CollisionWorld | null = null;
  plan: CollisionPlan | null = null;

  private avatar: PlayerAvatar | null = null;
  private doors: DoorLeaves | null = null;
  private steps: StepStones | null = null;
  private marker: Group | null = null;
  private active = false;
  private building = false;
  private panelFreeze = false;
  private buildFrom: ViewMode = 'first';
  private visible = true;
  private reduced = false;
  private pressed = new Set<string>();
  private crouchKeys = new Set<string>();
  /** the interior dressing the collision world's props were taken from (Interior.built) */
  private propsBuilt = -1;
  private shift = false;
  private locked = false;
  private dragLook = false;
  private dragging = false;
  private previous: ViewMode = 'first';
  private emoteBack: ViewMode | null = null;
  private emoteUntil = 0;
  private wheelOpen = false;
  private wheelX = 0;
  private wheelY = 0;
  private lastView = '';
  private interior = 0;
  private lampClock = 10;
  private lastCardAgent: string | null = null;
  private hintSince = 0;
  private spawned = false;
  private seatSpot: number | null = null;
  private seatAt: { x: number; z: number } | null = null;
  private tier: string | null = null;
  private lift: {
    rig: HouseWorld['elevators'][number];
    to: number;
    label: string;
  } | null = null;
  private readonly ride = new LiftRide();
  private cabRig: HouseWorld['elevators'][number] | null = null;
  private carried: HouseWorld['elevators'][number] | null = null;
  /** The user's own call: the car is on its way */
  private called: ElevatorTrip | null = null;
  private gateIds = new Set<string>();
  private castleGates: string[] = [];
  private gateMoving = false;
  private picked: ReturnType<typeof pickTarget> = null;
  private outsideNow = false;
  // A bonk from the bot street's guard: the push in progress (world metres per second, seconds
  // left)
  private knock: { vx: number; vz: number; left: number } | null = null;
  private readonly knockVy = { v: 0 };
  private readonly probeEye = new Vector3();
  private readonly probeDir = new Vector3();
  private readonly probeFeet = new Vector3();
  private unsubscribeSettings: (() => void) | null = null;
  private settingsKey = '';
  private canvas: HTMLCanvasElement;
  /** The user's home tools (camera, bubble wand, ball: keys 1 to 3, indoors and out) */
  readonly tools: HomeTools;
  private readonly toolFx = new Effects();
  private readonly toolSfx = new ToySfx();
  private readonly play: StationPlay;
  private pendingPlay: PlaySetup | null = null;
  private swingRide: { garden: GardenKit; i: number; pivotY: number; yaw: number } | null = null;
  private playVisits = 0;
  readonly driving: Driving;
  private handbrake = false;

  constructor(private readonly host: PlayerHost) {
    this.hud = host.hud;
    this.driving = new Driving({
      gadgets: () => host.gadgets?.() ?? null,
      people: () => this.peopleDiscs(),
      sound: (name, gain) => this.toolSfx.play(name, gain),
      shadowsChanged: () => host.scene.lighting.invalidateShadows(),
    });
    this.scenery = new Scenery(host.scene.scene);
    this.local = new LocalPlayer(
      new CollisionWorld({
        solids: [],
        quads: [],
        stairs: [],
        shafts: [],
        doors: [],
        steps: [],
        bounds: { minX: -10, maxX: 10, minZ: -10, maxZ: 10 },
        levels: [0],
      }),
    );
    this.canvas = host.scene.renderer.domElement;
    host.scene.scene.add(this.toolFx.group);
    this.play = new StationPlay(host.scene.scene, this.toolFx, this.toolSfx);
    this.tools = new HomeTools({
      root: host.scene.scene,
      effects: this.toolFx,
      sfx: this.toolSfx,
      ray: (ox, oy, oz, dx, dy, dz, far) =>
        this.collision?.raycastNormal(ox, oy, oz, dx, dy, dz, far) ?? null,
      capture: () => this.host.capture?.() ?? null,
      place: () => this.levelRoomName(),
      floorY: () => levelY(this.local.level),
      snowing: () => this.host.snowing?.() ?? false,
    });
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onLockError);
    this.unsubscribeSettings = settingsStore.subscribeChanges(() => this.applySettings());
    this.applySettings();
  }

  private applySettings(): void {
    const fov = settingsStore.get('house.fov');
    const sens = settingsStore.get('house.mouseSensitivity');
    const invert = settingsStore.get('house.invertY');
    const bob = settingsStore.get('house.headBob');
    const avatar = settingsStore.get('owner.avatar');
    this.cam.fovGoal = fov;
    this.local.sensitivity = sens;
    this.local.invertY = invert;
    this.local.headBob = bob;
    const key = `${avatar}`;
    if (key !== this.settingsKey) {
      this.settingsKey = key;
      void this.avatar?.setCharacter(avatar);
    }
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
    this.cam.reducedMotion = reduced;
    this.local.reducedMotion = reduced;
    this.ride.reducedMotion = reduced;
    this.hud.set({ reduced });
  }

  onHome(view: HomeView, world: HouseWorld): void {
    const plan = world.plan;
    if (!plan) return;
    // the far lawn lies under the house too: it never shows through a stair well
    // (world/groundHoles.ts)
    world.adoptGround(this.scenery.farLawnMaterial);
    this.disposeParts();
    const paths = new Map<string, readonly { x: number; y: number; z: number }[]>();
    for (const [id, p] of world.stairs?.paths ?? []) paths.set(id, p.points);
    this.plan = buildCollisionPlan({
      blueprint: view.blueprint,
      expansions: view.layout.expansions,
      plan,
      frame: { x: world.lot.origin.x, z: world.lot.origin.z, yaw: degToYaw(world.lot.yaw) },
      stairPaths: paths,
      street: world.streetPlan,
      // the dressing's boxes and ladders come from the kit's defs (the world loaded every module it
      // draws before this)
      moduleDef: (key) => (this.host.lib().get(key)?.def as ModuleShape | null | undefined) ?? null,
      // the user's cars drive and their garage doors open: both are gates (driving/Driving.ts)
      movingCars: true,
      garageDoors: true,
    });
    // the bot houses are solid too (nobody walks through them; they are drawn from the outside
    // only)
    const botSolids = this.host.bots?.()?.collisionSolids();
    if (botSolids) this.plan.solids.push(...botSolids);
    // Highmoor Castle: the moat's banks, the bridge's rails and deck, the built-in fixtures
    const castle = world.castle;
    const lotFrame = { x: world.lot.origin.x, z: world.lot.origin.z, yaw: degToYaw(world.lot.yaw) };
    if (castle) {
      this.plan.solids.push(...castleSolids(castle.plan, lotFrame));
      this.plan.quads.push(...castleQuads(castle.plan, lotFrame));
    }
    // a friend's house is walkable too (read only)
    const friendSteps = this.host.friends?.()?.mergeInto(this.plan) ?? [];
    const collision = new CollisionWorld(this.plan);
    this.collision = collision;
    this.propsBuilt = -1;
    this.host.friends?.()?.attachCollision(collision);
    this.local.setWorld(collision);
    // (asked before the doors shut: somebody in a doorway is not in the way of anything)
    const f = this.local.feet;
    const inTheWay = collision.overlaps(f.x, f.y, f.z);
    this.cam.wallRay = (o, d, far) => collision.raycast(o, d, far, true)?.distance ?? null;
    // Doors: a leaf in every d100 / d200 opening, and a gate that keeps it shut.
    this.doors = new DoorLeaves(this.plan.doors, this.host.lib(), view.blueprint.style);
    world.group.add(this.doors.group);
    this.gateIds.clear();
    for (const d of this.plan.doors) {
      if (!this.doors.has(d.id)) continue;
      collision.addGate(d.id, doorGate(d), true);
      this.gateIds.add(d.id);
    }
    // the castle's gate: the raised bridge and the portcullis are solid while it is shut
    // (CastleSet.gate)
    this.castleGates = castle
      ? castleGateSolids(castle.plan, lotFrame).map((g) => {
          collision.addGate(g.id, g.solid, castle.gate.solid);
          return g.id;
        })
      : [];
    // elevator landing doors: one gate per level, shut unless the cab is there with its doors open
    for (const sh of this.plan.shafts) {
      for (const level of sh.levels) {
        const reach = 1.0;
        const solid: Solid = {
          x: sh.x + sh.door.x * reach,
          z: sh.z + sh.door.z * reach,
          hx: 0.5,
          hz: 0.06,
          yaw: sh.yaw,
          y0: levelY(level),
          y1: levelY(level) + 2.3,
          tag: 'wall',
        };
        collision.addGate(`lift:${sh.connectorId}:${level}`, solid, true);
      }
    }
    // the user's cars: those that were out stay out, and a drive goes on through a rebuild of the
    // same house
    if (!this.driving.attach(view, world, this.plan, collision)) {
      const seat = this.local.feet;
      this.outOfCar(collision.nearestFree(seat.x, seat.z, seat.y, 5), this.local.yaw);
    }
    this.steps = new StepStones([...this.plan.steps, ...friendSteps]);
    world.group.add(this.steps.group);
    if (!this.avatar) {
      this.avatar = new PlayerAvatar(world.group, '__owner__', 'You', () => host_wake(this.host));
      void this.avatar.setCharacter(settingsStore.get('owner.avatar'));
      this.avatar.setVisible(false);
    }
    if (!this.spawned) {
      this.spawn(view, world, readSpawn());
      this.spawned = true;
    } else this.afterRebuild(view, world, collision, inTheWay);
    this.tier = view.tier;
    this.lastView = '';
    this.host.scene.wake();
  }

  private afterRebuild(
    view: HomeView,
    world: HouseWorld,
    collision: CollisionWorld,
    inTheWay: boolean,
  ): void {
    const l = this.local;
    if (l.mode === 'drive') return;
    if (this.lift) {
      // (a ride ends at once, on the floor it was going to)
      l.feet.y = levelY(this.lift.to);
      this.lift = null;
      this.ride.stop();
      this.hud.set({ lift: null });
    }
    if (l.mode === 'cab') l.leaveCab();
    const moved = this.tier !== view.tier;
    if (moved) {
      // an upgrade (or a move) built another house
      this.spawn(view, world, readSpawn());
      return;
    }
    if (
      this.seatSpot !== null ||
      this.swingRide ||
      l.mode === 'glide' ||
      (moved && l.mode !== 'walk')
    ) {
      const now = moved ? null : (this.host.director()?.playerSpotNow ?? null);
      const at = now && now.kind !== 'station' ? world.toWorld(now.at.x, now.at.z) : null;
      const was = this.seatAt;
      if (now && at && was && Math.hypot(at.x - was.x, at.z - was.z) < 0.05)
        this.seatSpot = now.index; // the same chair where it was: they stay in it
      else if (moved || !isSeated(l.mode)) {
        this.endPlay();
        this.seatSpot = null;
        this.host.director()?.holdPlayerSpot(null);
        l.teleport(l.feet.x, l.feet.y, l.feet.z, l.yaw, l.pitch);
        inTheWay = collision.overlaps(l.feet.x, l.feet.y, l.feet.z);
      } else this.standUp();
    }
    if (l.mode !== 'walk') return;
    for (const sh of this.plan?.shafts ?? []) {
      const r = sh.rect;
      if (l.feet.x < r.minX || l.feet.x > r.maxX || l.feet.z < r.minZ || l.feet.z > r.maxZ)
        continue;
      const level = levelOfY(l.feet.y);
      if (!sh.levels.includes(level)) continue;
      l.feet.y = levelY(level);
      world.elevators.find((e) => e.connector.id === sh.connectorId)?.standOpenAt(level);
      collision.setGate(`lift:${sh.connectorId}:${level}`, false);
      return;
    }
    if (!inTheWay) return;
    const free = collision.nearestFree(l.feet.x, l.feet.z, l.feet.y, 5);
    if (free) l.teleport(free.x, l.feet.y, free.z, l.yaw, l.pitch);
    else this.spawn(view, world, false);
  }

  rescueFromVoid(world: HouseWorld): void {
    const view = this.host.view();
    if (!view || !this.plan || this.local.mode === 'drive') return;
    const lowest = Math.min(TERRAIN_Y, levelY(Math.min(0, ...this.plan.levels)));
    if (this.local.feet.y >= lowest - VOID_DEPTH) return;
    this.spawn(view, world, readSpawn());
  }

  private disposeParts(): void {
    this.gateMoving = false;
    this.driving.detach();
    this.doors?.dispose();
    this.doors = null;
    this.steps?.dispose();
    this.steps = null;
    this.collision?.dispose();
    this.collision = null;
    if (this.carried) this.local.leaveCab();
    this.carried = null;
    this.called = null;
    this.cabRig = null;
  }

  spawn(view: HomeView, world: HouseWorld, inside: boolean): void {
    const bp = view.blueprint;
    const lot = world.lot;
    this.carsHome();
    if (this.seatSpot !== null) {
      this.seatSpot = null;
      this.host.director()?.holdPlayerSpot(null);
    }
    this.endPlay();
    if (inside) {
      const at = lotToWorld(lot, bp.entrance.at);
      this.local.teleport(at.x, levelY(0), at.z, degToYaw(lot.yaw), 0.02);
    } else {
      const spot = lotToWorld(lot, { x: bp.gate.at.x, z: -1.4 });
      const door = lotToWorld(lot, { x: bp.gate.at.x, z: 6 });
      const yaw = Math.atan2(door.x - spot.x, door.z - spot.z);
      this.local.teleport(spot.x, TERRAIN_Y, spot.z, yaw, 0.03);
    }
    this.cam.snap();
  }

  // The people a car stops for: the agents, the neighbours in their gardens, the friends on the
  // street
  private peopleDiscs(): readonly Disc[] {
    const out: Disc[] = [...(this.collision?.bodies ?? [])];
    for (const t of this.host.bots?.()?.world().targets ?? [])
      out.push({ x: t.x, z: t.z, r: Math.min(0.4, t.r), y0: t.y0, y1: t.y1 });
    for (const p of this.host.friends?.()?.people() ?? [])
      out.push({ x: p.x, z: p.z, r: 0.3, y0: p.y, y1: p.y + 1.7 });
    return out;
  }

  private getIn(ref: string): boolean {
    if (!this.driving.start(ref)) return false;
    this.endPlay();
    if (this.emoteUntil > 0) this.endEmote();
    this.tools.holsterAll();
    this.host.bots?.()?.toys.holsterAll();
    this.handbrake = false;
    this.crouchKeys.clear();
    this.sitInCar();
    this.driving.aim(0, this.cam.wallRay, this.reduced);
    this.cam.drive = this.driving.chase;
    this.cam.blendFrom(null, 0.6);
    return true;
  }

  private sitInCar(): void {
    const s = this.driving.seat();
    if (s) this.local.driveAt(s.x, s.y, s.z, s.yaw, s.surface);
  }

  private outOfCar(spot: (Partial<Place> & { x: number; z: number }) | null, yaw: number): void {
    const y = this.local.feet.y;
    this.cam.drive = null;
    this.handbrake = false;
    this.hud.set({ drive: null });
    if (spot) {
      this.local.teleport(spot.x, spot.y ?? y, spot.z, yaw, -0.08);
      this.cam.blendFrom(null, 0.45);
      return;
    }
    const view = this.host.view();
    const world = this.host.world();
    if (view && world?.plan) this.spawn(view, world, false);
    else this.local.teleport(this.local.feet.x, y, this.local.feet.z, yaw);
  }

  /** the drive ends here and now (the house is left, build mode, a teleport) */
  private endDrive(): void {
    const out = this.driving.stop();
    if (!out) return;
    const f = this.local.feet;
    this.outOfCar(out.spot ?? this.collision?.nearestFree(f.x, f.z, f.y, 5) ?? null, out.yaw);
  }

  private carsHome(): void {
    if (this.driving.active) {
      const out = this.driving.stop();
      const f = this.local.feet;
      const spot = out?.spot ?? { x: f.x, z: f.z };
      this.cam.drive = null;
      this.handbrake = false;
      this.hud.set({ drive: null });
      this.local.teleport(spot.x, out?.spot?.y ?? f.y, spot.z, out?.yaw ?? this.local.yaw, -0.08);
    }
    this.driving.sendHome();
    const l = this.local;
    if (l.mode !== 'walk' || !this.collision?.overlaps(l.feet.x, l.feet.y, l.feet.z)) return;
    const free = this.collision.nearestFree(l.feet.x, l.feet.z, l.feet.y, 4);
    if (free) l.teleport(free.x, l.feet.y, free.z, l.yaw, l.pitch);
  }

  private driveKey(k: string, e: KeyboardEvent): boolean {
    switch (k) {
      case 'e':
        if (!e.repeat) this.driving.requestExit();
        break;
      case 'v':
        if (!e.repeat) {
          this.driving.toggleView();
          this.cam.blendFrom(this.driving.anchor, 0.4);
        }
        break;
      case ' ':
        this.handbrake = true;
        break;
      case 'b':
      case 'h':
      case 'p':
      case 'n':
      case 't':
      case 'enter':
      case 'f':
      case 'y':
      case 'k':
      case 'escape':
        return false;
      default:
        return true;
    }
    e.preventDefault();
    return true;
  }

  enter(mode: ViewMode = 'first'): void {
    this.active = true;
    this.hintSince = performance.now();
    this.hud.set({ ready: true, hint: true });
    this.setMode(mode);
  }

  get isActive(): boolean {
    return this.active;
  }

  /** Does the player take the keys (so the overview's pan and orbit keys stay quiet)? */
  handlesKeys(): boolean {
    return this.active && this.mode !== 'map' && !this.building;
  }

  sees(x: number, y: number, z: number): boolean {
    return this.collision?.lineOfSight(this.cam.eye, new Vector3(x, y, z)) ?? true;
  }

  get isBuilding(): boolean {
    return this.building;
  }

  freeze(on: boolean): void {
    this.panelFreeze = on;
    if (on) {
      this.pressed.clear();
      this.crouchKeys.clear();
      this.exitLock();
    }
  }

  beginBuild(): number {
    this.buildFrom = this.mode;
    // the cars stand in their spots while the house is changed (that is what the layout says and
    // what is saved)
    this.carsHome();
    this.building = true;
    this.pause();
    this.setMode('map');
    this.showMarker(false);
    this.avatar?.setVisible(false);
    this.host.scene.keepAttended = false;
    this.hud.set({ card: null, prompt: null });
    return this.local.level;
  }

  /** Build mode is over: the view the user came from comes back */
  endBuild(): void {
    if (!this.building) return;
    this.building = false;
    this.setMode(this.buildFrom === 'map' ? 'map' : this.buildFrom);
  }

  setMode(mode: ViewMode): void {
    const world = this.host.world();
    if (!world) return;
    const scene = this.host.scene;
    if (mode === this.mode && this.active && (scene.camera === this.cam.camera || mode === 'map')) {
      if (mode !== 'map') return;
    }
    const from = this.mode;
    this.mode = mode;
    if (mode === 'map') {
      // the map from a moving car: it stops here, and the drive goes on when the map closes
      this.driving.halt();
      this.previous = from === 'map' ? this.previous : from;
      this.exitLock();
      scene.keepAttended = false;
      scene.setFirstPersonCap(false);
      scene.lighting.shadowPeriodMs = 2000;
      world.pool?.setGlow(1);
      this.scenery.setEnabled(false);
      this.setPlateVisible(true);
      scene.setCamera(scene.rig);
      this.avatar?.setVisible(true);
      // the map is lit like the overview (no warm indoor fill)
      this.interior = 0;
      this.host.scene.lighting.setInterior(0);
      this.host.showMap(this.local.level);
      this.showMarker(true);
    } else {
      this.showMarker(false);
      if (from === 'map') this.host.leaveMap();
      this.cam.mode = mode;
      scene.keepAttended = true;
      scene.setFirstPersonCap(true);
      scene.lighting.shadowPeriodMs = 5000;
      world.pool?.setGlow(0.5); // up close the lit water is a flat cyan wall otherwise
      scene.setCamera(this.cam);
      world.setViewHeight(0);
      this.scenery.setEnabled(true);
      this.setPlateVisible(false);
      this.avatar?.setVisible(mode === 'third');
      this.lastView = '';
      this.cam.snap();
    }
    this.hud.set({ mode, card: null, wheel: { open: false, slot: null } });
    scene.wake();
  }

  private setPlateVisible(visible: boolean): void {
    this.host.world()?.terrain.setPlateVisible(visible);
  }

  toggleThird(): void {
    if (this.mode === 'map') return;
    this.emoteBack = null;
    this.setMode(this.mode === 'first' ? 'third' : 'first');
  }

  toggleMap(): void {
    if (this.mode === 'map') this.setMode(this.previous);
    else this.setMode('map');
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) {
      this.pause();
      this.carsHome();
      this.rememberSpawn();
      this.host.scene.keepAttended = false;
    } else if (this.active && this.mode !== 'map') {
      this.host.scene.keepAttended = true;
      this.hintSince = performance.now();
      this.hud.set({ hint: true });
    }
  }

  private pause(): void {
    this.pressed.clear();
    this.crouchKeys.clear();
    this.shift = false;
    this.handbrake = false;
    this.wheelOpen = false;
    this.exitLock();
    this.hud.set({ wheel: { open: false, slot: null }, locked: false });
  }

  private rememberSpawn(): void {
    const world = this.host.world();
    if (!world?.plan) return;
    const l = world.toLot(this.local.feet.x, this.local.feet.z);
    writeSpawn(!isOutside(l.x, l.z, this.local.level, world.plan.indoor));
  }

  private typing(e: KeyboardEvent): boolean {
    return isTyping(e);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.active || !this.visible || this.building || this.panelFreeze || this.typing(e))
      return;
    this.shift = e.shiftKey;
    const k = e.key.toLowerCase();
    // Ctrl crouches (held), and walking keys still walk with it held (W with Ctrl is a crouch-walk,
    // not a shortcut)
    if (k === 'control' && this.mode !== 'map') {
      if (!this.driving.active) this.crouchKeys.add('control');
      return;
    }
    if (e.ctrlKey && k in MOVE_KEYS && this.mode !== 'map' && !this.hud.getState().card) {
      this.pressed.add(MOVE_KEYS[k] as string);
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'tab') {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) this.toggleMap();
      return;
    }
    if (this.mode === 'map') return;
    this.host.scene.wake();
    const card = this.hud.getState().card;
    if (card) {
      this.cardKey(card, k, e);
      return;
    }
    // riding the elevator: the keys belong to the ride (Esc while the doors close changes the
    // user's mind)
    if (this.ride.locked) {
      if (k === 'escape' && !e.repeat) this.cancelRide();
      if (k in MOVE_KEYS || k === ' ' || k === 'e') e.preventDefault();
      return;
    }
    // seated, lying or at a station
    if (isSeated(this.local.mode) && seatedKeyStands(k)) {
      if (!e.repeat) this.standUp();
      if (k === ' ' || k === 'e') e.preventDefault();
      if (!(k in MOVE_KEYS)) return;
    }
    if (k in MOVE_KEYS) {
      this.pressed.add(MOVE_KEYS[k] as string);
      e.preventDefault();
      return;
    }
    if (this.driving.active && this.driveKey(k, e)) return;
    if (e.repeat) {
      if (k === ' ') e.preventDefault();
      return;
    }
    // Space jumps (or lets go of a ladder); seated, it stood the player up above and never gets
    // here
    if (k === ' ' && !this.wheelOpen) {
      this.local.jump();
      e.preventDefault();
      return;
    }
    if (this.wheelOpen) {
      const emote = emoteByKey(k);
      if (emote) {
        this.closeWheel(emote);
        e.preventDefault();
      }
      return;
    }
    // the home tools (1 to 3, Q with a tool in hand) anywhere in first person
    if (this.mode === 'first' && this.tools.key(k)) {
      if (this.tools.state.equipped) this.host.bots?.()?.toys.holsterAll();
      e.preventDefault();
      return;
    }
    if (this.mode === 'first' && this.host.bots?.()?.toys.key(k, e.shiftKey)) {
      if (this.host.bots?.()?.toys.state.equipped) this.tools.holsterAll();
      e.preventDefault();
      return;
    }
    switch (k) {
      case 'e':
        this.interact();
        e.preventDefault();
        break;
      case 'v':
        this.toggleThird();
        break;
      case 'b':
        this.host.openBuild();
        e.preventDefault();
        break;
      case 'h':
        this.host.togglePanel();
        e.preventDefault();
        break;
      case 'p':
        this.host.openShop();
        e.preventDefault();
        break;
      case 'n':
        this.host.openBoard();
        e.preventDefault();
        break;
      case 't':
      case 'enter':
        // Enter on a focused button is that button's own click
        if (k === 'enter' && (e.target as HTMLElement | null)?.tagName === 'BUTTON') break;
        this.host.openChat();
        e.preventDefault();
        break;
      case 'f':
        if (this.host.acceptPrompt()) e.preventDefault();
        break;
      case 'q':
        this.openWheel();
        e.preventDefault();
        break;
      case 'y':
        this.host.openSay?.();
        e.preventDefault();
        break;
      case 'k':
        this.host.askToLeave?.();
        break;
      case 'c':
        // crouch while held (the street's spray can took C above when it is in hand)
        this.crouchKeys.add('c');
        e.preventDefault();
        break;
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.shift = e.shiftKey;
    const k = e.key.toLowerCase();
    if (k === 'c' || k === 'control') this.crouchKeys.delete(k);
    if (k === ' ') this.handbrake = false;
    if (k in MOVE_KEYS) this.pressed.delete(MOVE_KEYS[k] as string);
    if (k === 'q' && this.wheelOpen)
      this.closeWheel(emoteAtSlot(wheelSlot(this.wheelX, this.wheelY)));
  };

  private readonly onBlur = (): void => {
    this.pressed.clear();
    this.crouchKeys.clear();
    this.shift = false;
    this.handbrake = false;
    if (this.wheelOpen) this.closeWheel(null);
  };

  private moveKeys(): typeof NO_KEYS {
    return {
      forward: this.pressed.has('forward'),
      back: this.pressed.has('back'),
      left: this.pressed.has('left'),
      right: this.pressed.has('right'),
    };
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (!this.active || this.mode === 'map' || e.button !== 0) return;
    if (this.hud.getState().card || this.panelFreeze) return;
    // seated at a station or on the swing, a click plays it
    if ((this.locked || this.dragLook) && isSeated(this.local.mode) && this.playClick()) {
      e.preventDefault();
      return;
    }
    // a click with the pointer captured uses the home tool or the street toy in hand
    if ((this.locked || this.dragLook) && this.mode === 'first' && this.tools.pointerDown()) {
      e.preventDefault();
      return;
    }
    if (
      (this.locked || this.dragLook) &&
      this.mode === 'first' &&
      this.host.bots?.()?.toys.pointerDown()
    ) {
      e.preventDefault();
      return;
    }
    if (!this.locked) {
      this.hintSince = 0;
      this.hud.set({ hint: false });
      if (this.dragLook) this.dragging = true;
      else this.requestLock();
    }
  };

  private readonly onMouseUp = (): void => {
    this.dragging = false;
    // the ball's wind-up and the bubble wand end where the button comes up
    this.tools.pointerUp();
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (this.mode !== 'first' || this.panelFreeze || this.hud.getState().card) return;
    if (this.tools.wheel(e.deltaY) || this.host.bots?.()?.toys.wheel(e.deltaY)) e.preventDefault();
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.active || this.mode === 'map') return;
    if (!this.locked && !(this.dragLook && this.dragging)) return;
    if (this.hud.getState().card) return;
    if (this.wheelOpen) {
      this.wheelX += e.movementX;
      this.wheelY += e.movementY;
      this.wheelX = Math.max(-120, Math.min(120, this.wheelX));
      this.wheelY = Math.max(-120, Math.min(120, this.wheelY));
      this.hud.set({ wheel: { open: true, slot: wheelSlot(this.wheelX, this.wheelY) } });
      return;
    }
    if (this.driving.active)
      this.driving.chase.addLook(
        e.movementX,
        e.movementY,
        this.local.sensitivity,
        this.local.invertY,
      );
    else this.local.addLook(e.movementX, e.movementY);
    this.host.scene.wake();
  };

  private requestLock(): void {
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => this.onLockError());
    } catch {
      this.onLockError();
    }
  }

  exitLock(): void {
    try {
      if (document.pointerLockElement === this.canvas) {
        this.releasing = true;
        document.exitPointerLock();
      }
    } catch {
      // nothing to release
    }
  }

  private releasing = false;

  private readonly onLockChange = (): void => {
    const was = this.locked;
    this.locked = document.pointerLockElement === this.canvas;
    this.hud.set({ locked: this.locked });
    if (this.locked) this.hud.set({ hint: false });
    // Esc with the mouse captured only releases it (the key never reaches the page)
    if (
      was &&
      !this.locked &&
      lockLossStands(isSeated(this.local.mode), this.releasing, document.hasFocus())
    )
      this.standUp();
    this.releasing = false;
  };

  private readonly onLockError = (): void => {
    this.dragLook = true;
    this.dragging = true;
  };

  private openCard(card: HudCard): void {
    this.pressed.clear();
    this.exitLock();
    this.hud.set({ card, prompt: null });
  }

  closeCard(): void {
    this.hud.set({ card: null });
  }

  private cardKey(card: HudCard, k: string, e: KeyboardEvent): void {
    if (k === 'escape') {
      this.closeCard();
      e.preventDefault();
      return;
    }
    if (card.kind === 'elevator') {
      let sel = card.selected;
      if (k === 'arrowup' || k === 'w') sel = Math.max(0, sel - 1);
      else if (k === 'arrowdown' || k === 's') sel = Math.min(card.floors.length - 1, sel + 1);
      else if (k === 'enter' || k === 'e' || k === ' ') {
        this.rideTo(card.floors[sel]?.level ?? card.current);
        e.preventDefault();
        return;
      } else if (/^[0-9]$/.test(k)) {
        const target = k === '0' ? 0 : Number(k);
        const hit = card.floors.findIndex((f) => f.level === target);
        if (hit >= 0) {
          this.rideTo(target);
          e.preventDefault();
          return;
        }
      } else if (k === '-') {
        const hit = card.floors.findIndex((f) => f.level < 0);
        if (hit >= 0) sel = hit;
      }
      if (sel !== card.selected) this.hud.set({ card: { ...card, selected: sel } });
      e.preventDefault();
    }
    // talk and approval cards: the buttons in the HUD answer them (Y / N are wired in the card
    // itself)
  }

  private openWheel(): void {
    if (this.local.mode !== 'walk' && this.local.mode !== 'station') return;
    this.wheelOpen = true;
    this.wheelX = 0;
    this.wheelY = 0;
    this.hud.set({ wheel: { open: true, slot: null }, prompt: null });
  }

  private closeWheel(emote: EmoteDef | null): void {
    this.wheelOpen = false;
    this.hud.set({ wheel: { open: false, slot: null } });
    if (emote) this.playEmote(emote);
  }

  playEmote(def: EmoteDef): void {
    const now = performance.now();
    if (def.id === 'sit') {
      if (!this.sitNearest()) this.crouch(now);
      return;
    }
    this.startEmote(def, def.seconds, now);
  }

  private startEmote(def: EmoteDef, seconds: number, now: number): void {
    if (!this.avatar) return;
    this.avatar.setVisible(true);
    if (this.mode === 'first') {
      this.emoteBack = 'first';
      this.setMode('third');
    }
    this.avatar.playEmote({ ...def, seconds }, now);
    this.local.setPoseOverride('emote', def.id);
    this.emoteUntil = now + seconds * 1000;
  }

  private crouch(now: number): void {
    this.startEmote(
      { id: 'sit', label: 'Sit', ref: 'clip:Crouch_Idle_Loop', seconds: 3, slot: 3, key: '4' },
      3,
      now,
    );
  }

  private endEmote(): void {
    this.avatar?.stopEmote();
    this.local.setPoseOverride(null);
    this.emoteUntil = 0;
    if (this.emoteBack && this.mode === 'third') {
      const back = this.emoteBack;
      this.emoteBack = null;
      this.setMode(back);
    }
  }

  private levelRoomName(): string {
    // a guest on a friend's lot reads "alice’s house · Living room", not my own street
    const guestPlace = this.host
      .friends?.()
      ?.placeName(this.local.feet.x, this.local.feet.z, this.local.level);
    if (guestPlace) return guestPlace;
    const view = this.host.view();
    const world = this.host.world();
    if (!view || !world) return '';
    const l = world.toLot(this.local.feet.x, this.local.feet.z);
    const level = this.local.level;
    const room = roomsOf(view.blueprint, view.layout.expansions, level).find(
      (r) => l.x >= r.rect.minX && l.x < r.rect.maxX && l.z >= r.rect.minZ && l.z < r.rect.maxZ,
    );
    if (room) return roomLabel(room, view.layout.roomNames);
    return l.z < 0 || l.z > 48 || l.x < 0 || l.x > 40 ? 'Street' : 'Garden';
  }

  private buildTargets(level: number): Target[] {
    const world = this.host.world();
    const director = this.host.director();
    const out: Target[] = [];
    if (!world) return out;
    const feet = this.local.feet;
    if (director) {
      for (const a of director.people()) {
        if (!a.visible || a.level !== level) continue;
        if (Math.hypot(a.x - feet.x, a.z - feet.z) > 4) continue;
        out.push({
          id: `agent:${a.id}`,
          kind: a.alert ? 'approval' : 'agent',
          label: agentLabel(a.name, a.alert),
          shape: { kind: 'cyl', x: a.x, z: a.z, r: 0.34, y0: a.y, y1: a.y + 1.75 },
          priority: 3,
          ref: a.id,
        });
      }
      // Seats, beds and stations, one target per item.
      const seen = new Set<string>();
      for (const { spot, taken, item } of director.spotList()) {
        if (!item || taken || seen.has(spot.itemUid) || spot.level !== level) continue;
        const c = item.cat;
        const fp = c.footprint;
        if (!fp) continue;
        const o = rotateOffset(fp.dx ?? 0, fp.dz ?? 0, item.yaw);
        const w = world.toWorld(item.x + o.x, item.z + o.z);
        if (Math.hypot(w.x - feet.x, w.z - feet.z) > 3.8) continue;
        const lab = spotLabel({
          index: spot.index,
          kind: spot.kind,
          at: spot.at,
          activity: spot.activity,
        });
        if (!lab) continue;
        seen.add(spot.itemUid);
        out.push({
          id: `spot:${spot.itemUid}`,
          kind: lab.kind,
          label: lab.label,
          shape: {
            kind: 'box',
            x: w.x,
            z: w.z,
            hx: fp.w / 2 + 0.3,
            hz: fp.d / 2 + 0.3,
            yaw: item.yaw + degToYaw(world.lot.yaw),
            y0: item.y,
            y1: item.y + Math.max(c.height, 0.9),
          },
          priority: 1,
          ref: spot.itemUid,
        });
      }
    }
    if (this.doors) {
      for (const s of this.doors.specs()) {
        if (s.level !== level) continue;
        if (Math.hypot(s.x - feet.x, s.z - feet.z) > 3.5) continue;
        out.push({
          id: s.id,
          kind: 'door',
          label: this.doors.isOpen(s.id) ? 'Close door' : 'Open door',
          shape: {
            kind: 'box',
            x: s.x,
            z: s.z,
            hx: s.width / 2 + 0.1,
            hz: 0.45,
            yaw: s.yaw,
            y0: s.y,
            y1: s.y + 2.2,
          },
          priority: 1,
          ref: s.id,
        });
      }
    }
    // The lived-in rooms: floor lamps and the record player (E switches them)
    for (const t of this.host.interior?.()?.targets(level, feet) ?? []) {
      out.push({
        id: t.id,
        kind: t.kind,
        label: t.label,
        shape: { kind: 'cyl', x: t.x, z: t.z, r: t.r, y0: t.y0, y1: t.y1 },
        priority: t.kind === 'fixture' ? 2 : 1,
        ref: t.id,
      });
    }
    // The useful catalog pieces (the espresso bar, the jukebox, a car...)
    for (const g of this.host.gadgets?.()?.targets(level, feet) ?? [])
      out.push({
        id: g.id,
        kind: 'gadget',
        label: g.label,
        shape: g.shape,
        priority: g.priority,
        ref: g.id,
      });
    // The ball the user tossed: E picks it up
    const ball = this.tools.ballTarget(level);
    if (ball && Math.hypot(ball.x - feet.x, ball.z - feet.z) < 3.5) {
      out.push({
        id: 'ball',
        kind: 'ball',
        label: 'Pick up the ball',
        shape: { kind: 'cyl', x: ball.x, z: ball.z, r: 0.2, y0: ball.y - 0.15, y1: ball.y + 0.15 },
        priority: 2,
        ref: 'ball',
      });
    }
    // The bot street's mailbox cards (E: read the card)
    if (level === 0) out.push(...(this.host.bots?.()?.interactTargets(feet) ?? []));
    // The castle's winches either side of the gate (E: raise or lower the drawbridge)
    const castle = world.castle;
    if (castle) {
      const frame = { x: world.lot.origin.x, z: world.lot.origin.z, yaw: degToYaw(world.lot.yaw) };
      for (const w of castleWinches(castle.plan, frame, level)) {
        if (Math.hypot(w.x - feet.x, w.z - feet.z) > 4) continue;
        out.push({
          id: w.id,
          kind: 'gate',
          label: castle.gate.waiting
            ? 'Leave the bridge down (it rises once it is clear)'
            : castle.gate.target > 0.5
              ? 'Raise the drawbridge'
              : 'Lower the drawbridge',
          shape: { kind: 'cyl', x: w.x, z: w.z, r: 0.45, y0: w.y0, y1: w.y1 },
          priority: 2,
          ref: w.id,
        });
      }
    }
    // The house board on the wall of the entry room
    const board = this.host.boardTarget(level);
    if (board) {
      out.push({
        id: 'board',
        kind: 'board',
        label: 'Open board',
        shape: {
          kind: 'box',
          x: board.x,
          z: board.z,
          hx: board.hx,
          hz: 0.5,
          yaw: board.yaw,
          y0: board.y0,
          y1: board.y1,
        },
        priority: 2,
        ref: 'board',
        reach: 7,
      });
    }
    // the upgrade markers (a plus floating where the house can grow)
    for (const a of this.host.anchors()) {
      if (a.level !== level) continue;
      if (Math.hypot(a.x - feet.x, a.z - feet.z) > 9) continue;
      // (one that a parked car hides must not take the car's E)
      if (this.driving.covers(a.x, a.z)) continue;
      out.push({
        id: `anchor:${a.id}`,
        kind: 'upgrade',
        label: a.prompt,
        shape: { kind: 'cyl', x: a.x, z: a.z, r: 0.5, y0: a.y - 0.6, y1: a.y + 0.6 },
        priority: 2,
        ref: a.id,
        reach: 7,
      });
    }
    if (this.plan) {
      for (const sh of this.plan.shafts) {
        const rig = world.elevators.find((r) => r.connector.id === sh.connectorId);
        if (!rig || !sh.levels.includes(level)) continue;
        const panel = (
          p: { x: number; y: number; z: number },
          hx: number,
          hz: number,
          y: number,
        ) => {
          const o = rotateY(p.x, p.z, sh.yaw);
          return {
            kind: 'box' as const,
            x: sh.x + o.x,
            z: sh.z + o.z,
            hx,
            hz,
            yaw: sh.yaw,
            y0: y + p.y - 0.45,
            y1: y + p.y + 0.45,
          };
        };
        if (this.cabRig === rig && this.local.mode === 'walk' && rig.cabReady(level)) {
          out.push({
            id: `lift:panel:${sh.connectorId}`,
            kind: 'elevatorPanel',
            label: 'Choose floor',
            shape: panel(rig.carPanel, 0.18, 0.1, rig.cabY),
            priority: 5,
            ref: sh.connectorId,
          });
        } else if (!rig.cabReady(level)) {
          out.push({
            id: `lift:call:${sh.connectorId}`,
            kind: 'elevatorCall',
            label: 'Call elevator',
            shape: panel(rig.callPanel, 0.3, 0.12, levelY(level)),
            priority: 2,
            ref: sh.connectorId,
          });
        }
      }
    }
    return out;
  }

  interact(): void {
    const l = this.local;
    if (l.mode === 'sit' || l.mode === 'lie' || l.mode === 'station') {
      this.standUp();
      return;
    }
    if (l.mode === 'cab') return;
    const picked = this.picked;
    if (!picked) return;
    const t = picked.target;
    const world = this.host.world();
    const director = this.host.director();
    switch (t.kind) {
      case 'upgrade':
        this.host.openAnchor(String(t.ref));
        break;
      case 'board':
        this.host.openBoard();
        break;
      case 'mailbox': {
        // the garden's swing: sit on it and swing (the other garden pieces go to the street, which
        // owns their prompts)
        const swing = /^garden:swing:(\d+)$/.exec(String(t.ref));
        if (swing && world?.garden) {
          this.rideSwing(world.garden, Number(swing[1]));
          break;
        }
        this.host.bots?.()?.interact(String(t.ref));
        break;
      }
      case 'lamp':
      case 'record':
      case 'fixture': {
        const r = this.host.interior?.()?.interact(String(t.ref));
        if (r) this.toolSfx.play(r === 'tap-on' ? 'pour' : 'click', 0.7);
        break;
      }
      case 'ball':
        this.tools.pickUpBall();
        break;
      case 'gate': {
        // the winch: the bridge swings once nobody is on it (CastleSet animates it; the gate is
        // solid until it is down)
        world?.castle?.toggleGate();
        break;
      }
      case 'gadget': {
        // a car: into the driver's seat
        if (this.driving.owns(String(t.ref))) {
          this.getIn(String(t.ref));
          break;
        }
        const s = this.host.gadgets?.()?.use(String(t.ref));
        if (s) this.local.settleAt(s.x, s.y, s.z, s.facing, s.pose, s.surface);
        break;
      }
      case 'agent':
        this.host.openChat(String(t.ref));
        break;
      case 'approval':
        this.openCard({ kind: 'approval', agentId: String(t.ref) });
        break;
      case 'door':
        this.doors?.toggle(String(t.ref));
        break;
      case 'elevatorCall': {
        const rig = world?.elevators.find((r) => r.connector.id === t.ref);
        if (rig) {
          rig.hold = true;
          this.called = rig.call(l.level);
          this.toolSfx.play('liftButton', 0.8);
        }
        break;
      }
      case 'elevatorPanel':
        this.openLiftCard();
        break;
      case 'seat':
      case 'bed':
      case 'station': {
        if (!director || !world) break;
        const hitX = _eye.x + _dir.x * picked.distance;
        const hitZ = _eye.z + _dir.z * picked.distance;
        const spots = director.spotList().filter((s) => s.spot.itemUid === t.ref);
        const choice = nearestSpot(
          spots.map((s) => ({
            ...s.spot,
            at: world.toWorld(s.spot.at.x, s.spot.at.z),
            taken: s.taken,
          })),
          (s) => !s.taken,
          hitX,
          hitZ,
        );
        const spot = spots.find((s) => s.spot.index === choice?.index)?.spot;
        if (spot) this.sitAt(spot);
        break;
      }
    }
  }

  private playSetupFor(
    spot: NonNullable<ReturnType<PresenceDirector['spotList']>[number]['spot']>,
  ): (PlaySetup & { sit: boolean }) | null {
    const world = this.host.world();
    const st = this.host.director()?.stationWorldOf(spot.itemUid);
    if (!world || !st || !canPlay(st.kind)) return null;
    const floorY = levelY(spot.level);
    const points: PlaySetup['points'] = {};
    for (const [k, p] of Object.entries(st.points)) {
      const w = world.toWorld(p.x, p.z);
      points[k] = { x: w.x, y: floorY + p.y, z: w.z };
    }
    // a hoop's rim stands a fixed way under the top of its backboard (measured from the model
    // itself
    const model = world.standaloneOf(spot.itemUid);
    if (st.kind === 'basketball' && points.rebound && model) {
      const top = new Box3().setFromObject(model.group).max.y;
      points.rim = { x: points.rebound.x, y: top - 0.44, z: points.rebound.z };
    }
    const at = world.toWorld(spot.at.x, spot.at.z);
    const slot =
      st.slots.find((s) => s.role === 'player' && s.index === spot.slot) ?? st.slots[spot.slot];
    let seed = 2166136261;
    for (const ch of `${spot.itemUid}:${this.playVisits++}`)
      seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
    return {
      kind: st.kind,
      x: at.x,
      z: at.z,
      floorY,
      yaw: spot.yaw + degToYaw(world.lot.yaw),
      points,
      seed: seed >>> 0,
      model,
      sit: slot?.pose === 'sit',
    };
  }

  private updatePlay(dt: number, cam: PlayerCamera): void {
    const l = this.local;
    if (this.pendingPlay && l.mode !== 'glide') {
      if (isSeated(l.mode)) {
        this.play.reduced = this.reduced;
        this.play.begin(this.pendingPlay, cam.camera);
      }
      this.pendingPlay = null;
    }
    if (!isSeated(l.mode)) return;
    const sr = this.swingRide;
    if (sr) {
      // the view swings with the seat: back and forth along the swing, tipped with it
      const th = sr.garden.swingAngle(sr.i);
      const R = 1.03;
      cam.eye.x += Math.sin(sr.yaw) * -R * Math.sin(th);
      cam.eye.z += Math.cos(sr.yaw) * -R * Math.sin(th);
      cam.eye.y += R * (1 - Math.cos(th));
      cam.pitch -= th * 0.8;
      return;
    }
    if (!this.play.active) return;
    this.play.update(dt, cam.eye);
    const o = this.play.offset;
    cam.eye.x += o.dx;
    cam.eye.y += o.dy;
    cam.eye.z += o.dz;
    cam.pitch += o.pitch;
  }

  private playClick(): boolean {
    const l = this.local;
    const sr = this.swingRide;
    if (sr) {
      sr.garden.pump(sr.i);
      this.toolSfx.play('swing', 0.5);
      return true;
    }
    if (!this.play.active) return false;
    const d = lookDirection({ yaw: l.yaw, pitch: l.pitch });
    return this.play.press(this.cam.eye, _dir.set(d.x, d.y, d.z));
  }

  private rideSwing(garden: GardenKit, i: number): void {
    const s = garden.swingSeat(i, this.local.feet);
    if (!s) return;
    this.endPlay();
    this.local.settleAt(s.x, levelY(0), s.z, s.yaw, 'sit', s.surface);
    garden.setRider(i, s.seat);
    this.swingRide = { garden, i, pivotY: s.pivotY, yaw: s.yaw };
    this.toolSfx.play('swing', 0.7);
  }

  private sitAt(spot: NonNullable<ReturnType<PresenceDirector['spotList']>[number]['spot']>): void {
    const world = this.host.world();
    const director = this.host.director();
    if (!world || !director) return;
    const w = world.toWorld(spot.at.x, spot.at.z);
    const facing = spot.yaw + degToYaw(world.lot.yaw);
    const floorY = levelY(spot.level);
    if (spot.kind === 'bed')
      this.local.settleAt(w.x, floorY, w.z, facing, 'lie', director.lieHeightOf(spot), spot.index);
    else if (spot.kind === 'station') {
      const setup = this.playSetupFor(spot);
      // a lounger lies back, a sofa slot sits, the rest stand at the game
      const how = setup?.kind === 'sunbathe' ? 'lie' : setup?.sit ? 'sit' : 'stand';
      const surface = how === 'lie' ? 0.38 : how === 'sit' ? director.seatHeightOf(spot) : 0;
      const hoop = setup?.kind === 'basketball' ? setup.points.rebound : undefined;
      if (hoop) {
        // work from the hoop's own front
        const fx = -Math.sin(facing);
        const fz = -Math.cos(facing);
        // (on the hoop's own axis, whichever of its slots was taken)
        const lat = 0;
        const px = hoop.x + fx * HOOP_STAND + fz * lat;
        const pz = hoop.z + fz * HOOP_STAND - fx * lat;
        const yaw = Math.atan2(hoop.x - px, hoop.z - pz);
        this.local.settleAt(px, floorY, pz, yaw, how, surface, spot.index);
        // (standing, the glide turns only the body: the view is turned here)
        this.local.yaw = yaw;
        const lookY = (setup?.points.rim?.y ?? floorY + 2.3) + HOOP_LOOK;
        this.local.pitch = Math.atan2(lookY - (floorY + 1.5), Math.hypot(hoop.x - px, hoop.z - pz));
        if (setup) {
          setup.x = px;
          setup.z = pz;
          setup.yaw = yaw;
        }
      } else this.local.settleAt(w.x, floorY, w.z, facing, how, surface, spot.index);
      if (how === 'lie') this.local.pitch = 0.5;
      this.pendingPlay = setup;
    } else {
      // at a desk or a table: on its chair, clear of the desk, like the agents (deskFit.ts)
      const fit = director.workSeatOf(spot);
      const at = fit ? world.toWorld(fit.x, fit.z) : w;
      this.local.settleAt(
        at.x,
        floorY,
        at.z,
        facing,
        'sit',
        fit?.seat ?? director.seatHeightOf(spot),
        spot.index,
      );
    }
    this.seatSpot = spot.index;
    this.seatAt = { x: w.x, z: w.z };
    director.holdPlayerSpot(spot.index);
    if (spot.kind === 'bed') this.local.pitch = 0.5;
  }

  private sitNearest(): boolean {
    const director = this.host.director();
    const world = this.host.world();
    if (!director || !world) return false;
    const feet = this.local.feet;
    let best: { spot: ReturnType<PresenceDirector['spotList']>[number]['spot']; d: number } | null =
      null;
    for (const { spot, taken } of director.spotList()) {
      if (taken || spot.level !== this.local.level) continue;
      if (spot.kind !== 'work' && spot.kind !== 'sofa') continue;
      const w = world.toWorld(spot.at.x, spot.at.z);
      const d = Math.hypot(w.x - feet.x, w.z - feet.z);
      if (d < 3 && (!best || d < best.d)) best = { spot, d };
    }
    if (!best) return false;
    this.sitAt(best.spot);
    return true;
  }

  /** Whatever the user was playing or riding stops (they got up, or the house changed) */
  private endPlay(): void {
    this.play.end();
    this.pendingPlay = null;
    if (this.swingRide) this.swingRide.garden.setRider(this.swingRide.i, -1);
    this.swingRide = null;
  }

  private standUp(): void {
    this.endPlay();
    this.local.standUp();
    this.host.director()?.holdPlayerSpot(null);
    this.seatSpot = null;
  }

  private openLiftCard(): void {
    const world = this.host.world();
    const rig = this.cabRig;
    if (!world || !rig) return;
    const floors: LiftFloor[] = [...rig.connector.levels]
      .sort((a, b) => b - a)
      .map((level) => ({ level, label: floorLabel(level) }));
    const current = rig.stoppedAt;
    const selected = Math.max(
      0,
      floors.findIndex((f) => f.level === current),
    );
    this.openCard({ kind: 'elevator', floors, current, selected });
  }

  rideTo(level: number): void {
    const rig = this.cabRig;
    const sh = this.plan?.shafts.find((s) => s.connectorId === rig?.connector.id);
    this.closeCard();
    if (!rig || !sh || level === rig.stoppedAt || this.ride.locked) return;
    // (a car that is already on its way for somebody else finishes that trip first)
    if (!rig.cabReady(rig.stoppedAt)) return;
    const events = this.ride.start(rig.stoppedAt, level);
    if (!events) return;
    rig.hold = true;
    rig.drive(this.ride.level, this.ride.doors, level);
    this.lift = { rig, to: level, label: '' };
    this.pressed.clear();
    this.standInCab(rig, sh);
    this.liftSounds(events);
    this.showLift();
  }

  // The car carries the user: its floor is their floor and its walls hold them, until `leaveCab`.
  private standInCab(rig: HouseWorld['elevators'][number], sh: ShaftSpec): void {
    this.local.enterCab({
      x: sh.x,
      z: sh.z,
      yaw: sh.yaw,
      halfX: 0.5,
      halfZ: 0.5,
      floorY: () => rig.cabY,
      faceYaw: Math.atan2(sh.door.x, sh.door.z),
    });
  }

  private cancelRide(): void {
    const events = this.ride.cancel();
    if (events) this.liftSounds(events);
  }

  private liftSounds(events: readonly LiftEvent[]): void {
    for (const e of events) {
      if (e === 'button') this.toolSfx.play('liftButton', 0.8);
      else if (e === 'doorClose' || e === 'doorOpen') this.toolSfx.play('liftDoor', 0.9);
      else if (e === 'motor')
        this.toolSfx.liftHum(
          rideSeconds(this.ride.to - this.ride.from),
          this.ride.to > this.ride.from,
        );
      else if (e === 'chime') this.toolSfx.play('liftChime', 0.8);
    }
  }

  private showLift(): void {
    const lift = this.lift;
    if (!lift) return;
    const r = this.ride;
    const way = r.direction > 0 ? 'up' : 'down';
    const label =
      r.phase === 'moving'
        ? r.floor === lift.to
          ? `Floor ${floorLabel(r.floor)}`
          : `Floor ${floorLabel(r.floor)}, going ${way} to ${floorLabel(lift.to)}`
        : r.phase === 'closing'
          ? `Going ${way} to ${floorLabel(lift.to)}`
          : `Floor ${floorLabel(r.floor)}`;
    if (label !== lift.label) {
      lift.label = label;
      this.hud.set({ lift: label });
    }
  }

  private updateElevators(dt: number): void {
    const world = this.host.world();
    const collision = this.collision;
    if (!world || !collision || !this.plan) return;
    const feet = this.local.feet;
    let inside: HouseWorld['elevators'][number] | null = null;
    for (const sh of this.plan.shafts) {
      const rig = world.elevators.find((r) => r.connector.id === sh.connectorId);
      if (!rig) continue;
      for (const level of sh.levels) {
        collision.setGate(`lift:${sh.connectorId}:${level}`, !rig.cabReady(level));
      }
      const r = sh.rect;
      const within =
        feet.x > r.minX + 0.05 &&
        feet.x < r.maxX - 0.05 &&
        feet.z > r.minZ + 0.05 &&
        feet.z < r.maxZ - 0.05;
      const here = within && Math.abs(feet.y - rig.cabY) < 0.4;
      if (here) inside = rig;
      // the doors stay open while somebody stands in the cab or at the doors
      const doorDist = Math.hypot(
        feet.x - (sh.x + sh.door.x * 1.4),
        feet.z - (sh.z + sh.door.z * 1.4),
      );
      rig.hold = here || (doorDist < 1.6 && rig.cabReady(levelOfY(feet.y)));
    }
    this.cabRig = inside;
    // Somebody else's trip takes the car away with the user in it
    if (!this.lift) {
      const sh = this.plan.shafts.find((x) => x.connectorId === inside?.connector.id);
      if (inside && sh && this.local.mode === 'walk' && !inside.cabReady(inside.stoppedAt)) {
        this.standInCab(inside, sh);
        this.carried = inside;
      } else if (this.carried?.cabReady(this.carried.stoppedAt)) {
        this.local.leaveCab();
        this.carried = null;
      }
    }
    // The car the user called has come: a chime, and its doors open
    if (this.called?.phase === 'opening') {
      this.toolSfx.play('liftChime', 0.8);
      this.toolSfx.play('liftDoor', 0.9);
      this.called = null;
    } else if (this.called?.phase === 'done') this.called = null;
    const lift = this.lift;
    if (lift) {
      const events = this.ride.update(dt);
      lift.rig.drive(this.ride.level, this.ride.doors, this.ride.to);
      lift.rig.hold = true;
      this.liftSounds(events);
      if (events.includes('done')) {
        // arrived, doors open: the player may walk out
        lift.rig.release();
        this.local.leaveCab();
        this.lift = null;
        this.hud.set({ lift: null });
      } else this.showLift();
    }
  }

  update(dt: number, now: number): void {
    if (!this.active || !this.visible || this.building) return;
    const world = this.host.world();
    const collision = this.collision;
    if (!world?.plan || !collision) return;
    const director = this.host.director();
    const scene = this.host.scene;
    const l = this.local;
    const state = this.hud.getState();

    if (this.mode === 'map') {
      if (this.doors) this.doors.group.visible = false; // the cutaway's low walls would leave tall doors standing
      this.updateMap(now);
      director?.setPlayers(
        [obstacleOf(l.snapshot()), ...this.driving.obstacles()],
        null,
        null,
        false,
      );
      this.avatarShow(dt, now);
      return;
    }

    const frozen = state.card !== null || this.wheelOpen || this.panelFreeze;
    const keys = frozen ? NO_KEYS : this.moveKeys();
    l.keys = keys;
    l.sprint = this.shift;
    l.crouch = !frozen && this.crouchKeys.size > 0;
    const wantsMove = keys.forward || keys.back || keys.left || keys.right;
    if (wantsMove && (l.mode === 'sit' || l.mode === 'lie' || l.mode === 'station')) this.standUp();
    if (wantsMove && this.emoteUntil > 0) this.endEmote();
    if (this.emoteUntil > 0 && now >= this.emoteUntil) this.endEmote();

    const interior = this.host.interior?.();
    if (interior && interior.built !== this.propsBuilt) {
      this.propsBuilt = interior.built;
      const lampsAndPlants = interior.floorPieces().map((p) => {
        const w = lotToWorld(world.lot, { x: p.x, z: p.z });
        const y = levelY(p.level) + p.y;
        return { x: w.x, z: w.z, r: p.kind === 'floorLamp' ? 0.17 : 0.22, y0: y, y1: y + 1.2 };
      });
      // every other floor piece the dressing stands up (guitars, the piano, racks, the stove)
      collision.props = [
        ...lampsAndPlants,
        ...interior.floorSolids().flatMap(({ level, rect }) => footprintDiscs(rect, levelY(level))),
      ];
    }
    // The agents are people, not furniture: nobody walks through them (a seated one is a disc round
    // the chair).
    collision.bodies = director
      ? director
          .people()
          .filter((a) => a.visible && !a.riding)
          .map((a) => ({ x: a.x, z: a.z, r: 0.3, y0: a.y, y1: a.y + 1.7 }))
      : [];
    // a bonk from the street's guard: a small push, a third of a second
    const hit = this.host.bots?.()?.takeKnock();
    if (hit) this.knock = { vx: hit.dx / hit.seconds, vz: hit.dz / hit.seconds, left: hit.seconds };
    if (this.knock) {
      const step = Math.min(dt, this.knock.left);
      collision.move(l.feet, this.knock.vx * step, this.knock.vz * step, step, this.knockVy);
      this.knock.left -= dt;
      if (this.knock.left <= 0) this.knock = null;
    }
    if (this.driving.active) {
      const out = this.driving.drive(
        dt,
        frozen ? null : { ...keys, handbrake: this.handbrake },
        this.reduced,
      );
      if (out) this.outOfCar(out.spot, out.yaw);
      else this.sitInCar();
    }
    l.update(dt);
    this.rescueFromVoid(world);
    this.driving.updateDoors(dt, l.feet);
    this.updateElevators(dt);

    // What is drawn: the level, one up and one down, and the outsides of the rest
    const level = l.level;
    const lot = world.toLot(l.feet.x, l.feet.z);
    const outside = isOutside(lot.x, lot.z, level, world.plan.indoor);
    // Near a stair well or the elevator the floors above and below stay whole (you look up and down
    // the well)
    const wells = [
      ...(world.plan.voids.get(level) ?? []),
      ...(world.plan.voids.get(level + 1) ?? []),
    ];
    for (const c of world.plan.connectors)
      if (c.connector.kind === 'elevator') wells.push(c.connector.rect);
    const near = !outside && nearWell(lot.x, lot.z, wells);
    const viewKey = `${level}:${outside}:${near}`;
    if (viewKey !== this.lastView) {
      this.lastView = viewKey;
      world.setPlayerView({ level, outside, nearWell: near });
      this.host.scene.lighting.invalidateShadows();
    }
    this.interior +=
      ((outside ? 0 : 1) - this.interior) * Math.min(1, dt * (this.reduced ? 30 : 3));
    scene.lighting.setInterior(this.interior);

    // The camera
    const cam = this.cam;
    cam.yaw = l.yaw;
    // lying on a bed you look up at the ceiling; the over-the-shoulder camera looks down at the bed
    // instead
    cam.pitch = cam.mode === 'third' && l.mode === 'lie' ? Math.min(l.pitch, -0.45) : l.pitch;
    l.eye(cam.eye);
    if (this.driving.active) {
      if (this.driving.aim(dt, cam.wallRay, this.reduced)) cam.blendFrom(this.driving.anchor, 0.4);
      const chase = this.driving.chase;
      cam.drive = chase;
      // (the compass, the crosshair and whoever gets out look the way the camera does)
      l.yaw = chase.yaw;
      l.pitch = chase.pitch;
    }
    this.updatePlay(dt, cam);
    // the elevator's gentle sway while it travels (none with reduced motion)
    if (this.lift) cam.eye.y += this.ride.sway().y;
    this.outsideNow = outside && level <= 0;
    cam.fovGoal =
      fovTarget(settingsStore.get('house.fov') || FOV_DEFAULT, l.sprinting, this.reduced) /
      this.tools.zoom;
    this.scenery.update(scene.currentHour(), cam.camera.position);

    // The doors swing for whoever is near them. (nobody opens a front door by driving past it)
    const people: { x: number; y: number; z: number }[] = this.driving.active
      ? []
      : [{ x: l.feet.x, y: l.feet.y, z: l.feet.z }];
    if (director)
      for (const a of director.people())
        if (a.visible && !a.riding) people.push({ x: a.x, y: a.y, z: a.z });
    people.push(...(this.host.friends?.()?.people() ?? []));
    if (this.doors) this.doors.group.visible = true;
    this.doors?.setVisibility(
      (d) => world.levelShown(d.level) && Math.hypot(d.x - l.feet.x, d.z - l.feet.z) < 16,
    );
    const swinging =
      this.doors?.update(dt, people, this.reduced, (id, closed) => collision.setGate(id, closed)) ??
      false;
    if (swinging) scene.lighting.invalidateShadows();
    if (world.castle) {
      const castle = world.castle;
      const at = world.toLot(l.feet.x, l.feet.z);
      castle.hold('player', level === 0 && castle.inGate(at.x, at.z));
      castle.hold(
        'car',
        this.driving.onBridge((x, z, margin) => castle.inGate(x, z, margin)),
      );
      for (const id of this.castleGates) collision.setGate(id, castle.gate.solid);
      // chains rattle, the timbers creak
      const moving = castle.gate.moving;
      if (moving && !this.gateMoving) {
        const b = castle.plan.bridge;
        const near = 1 - Math.hypot(at.x - (b.x0 + b.x1) / 2, at.z - b.zHinge) / 30;
        if (near > 0) {
          this.toolSfx.play('chain', 0.8 * near);
          this.toolSfx.play('creak', 0.6 * near);
        }
      }
      this.gateMoving = moving;
    }

    // The crosshair
    cam.camera.updateMatrixWorld();
    const eyeNow = _eye.copy(cam.eye);
    const dir = lookDirection({ yaw: l.yaw, pitch: l.pitch });
    _dir.set(dir.x, dir.y, dir.z);
    this.picked = null;
    let prompt: { key: string; text: string } | null = null;
    if (this.driving.active) prompt = frozen ? null : this.driving.prompt();
    else if (!frozen && l.mode !== 'glide' && l.mode !== 'cab') {
      if (isSeated(l.mode)) {
        prompt = this.host.gadgets?.()?.seatedPrompt() ??
          (this.swingRide
            ? { key: 'Click', text: 'Pump the swing · E to get off' }
            : this.play.prompt) ?? {
            ...SEATED_PROMPT,
          };
      } else {
        const targets = this.buildTargets(level);
        const ray: Ray = {
          ox: eyeNow.x,
          oy: eyeNow.y,
          oz: eyeNow.z,
          dx: _dir.x,
          dy: _dir.y,
          dz: _dir.z,
        };
        this.picked = pickTarget(
          ray,
          targets,
          (d) => collision.raycast(eyeNow, _dir, Math.max(0, d - 0.08), true) !== null,
        );
        if (this.picked) prompt = promptOf(this.picked.target);
      }
    } else if (l.mode === 'cab' && !state.card) {
      prompt = null;
    }
    this.checkCard();

    // The people walking the house, for the agents
    const snap = l.snapshot();
    _v.set(l.feet.x, l.feet.y + 1.5, l.feet.z);
    director?.setPlayers(
      [obstacleOf(snap), ...this.driving.obstacles()],
      { x: _v.x, y: _v.y, z: _v.z, level },
      (x, y, z) => collision.lineOfSight(_v, new Vector3(x, y, z)),
      true,
    );

    this.avatarShow(dt, now);
    this.lampClock += dt;

    // the home tools (they read where the eyes are this frame)
    const probe = this.botProbe();
    this.tools.update(dt, {
      eye: probe.eye,
      dir: probe.dir,
      feet: probe.feet,
      camera: probe.camera,
      walking: probe.walking,
      speed: probe.speed,
      reduced: this.reduced,
      level,
      indoors: !this.outsideNow,
    });
    this.toolFx.reduced = this.reduced;
    this.toolFx.update(dt, cam.camera);

    const help = this.driving.hint();
    this.hud.set({
      prompt,
      drive: this.driving.active
        ? { bike: help?.bike ?? false, help: help !== null, brought: help?.brought ?? false }
        : null,
      floor: floorLabel(level),
      room: this.levelRoomName(),
      heading: Math.round(compassDegrees(l.yaw)),
      locked: this.locked,
      lift: this.lift ? this.hud.getState().lift : null,
      hint: state.hint && (this.hintSince === 0 ? false : now - this.hintSince < 14000),
    });
  }

  private avatarShow(dt: number, now: number): void {
    const a = this.avatar;
    if (!a || !a.ready) return;
    a.lean(this.driving.riderLean);
    if (this.driving.active) {
      // in a car without a roof (and on a bike) you see who drives; a closed one hides them
      const seen =
        this.driving.open && (this.mode === 'map' || this.driving.chase.shown === 'chase');
      a.setVisible(seen);
      if (seen) a.show(this.local.snapshot(), dt, now);
      return;
    }
    if (this.mode === 'first') {
      a.setVisible(false);
      return;
    }
    // With a wall right behind the player the camera is inside the body: the avatar steps out of
    // the picture.
    a.setVisible(this.mode === 'map' || this.cam.armLength > 0.85);
    a.show(this.local.snapshot(), dt, now);
  }

  private checkCard(): void {
    const card = this.hud.getState().card;
    if (!card) return;
    if (card.kind === 'elevator') {
      if (!this.cabRig) this.closeCard();
      return;
    }
    const director = this.host.director();
    const who = director?.people().find((p) => p.id === card.agentId);
    if (!who) this.closeCard();
    else if (card.kind === 'approval' && !who.alert) this.closeCard();
    this.lastCardAgent = card.agentId;
  }

  private showMarker(on: boolean): void {
    const world = this.host.world();
    if (!world) return;
    if (!this.marker) {
      const ring = new Mesh(
        new RingGeometry(0.55, 0.8, 40),
        new MeshBasicMaterial({
          color: '#E8744A',
          transparent: true,
          opacity: 0.95,
          depthTest: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 50;
      const arrow = new Mesh(
        new ConeGeometry(0.45, 1.1, 16),
        new MeshBasicMaterial({ color: '#E8744A', depthTest: false }),
      );
      arrow.rotation.x = Math.PI / 2;
      arrow.position.set(0, 0, 1.25);
      arrow.renderOrder = 51;
      const g = new Group();
      g.name = 'YouAreHere';
      const inner = new Group();
      inner.add(ring, arrow);
      g.add(inner);
      this.marker = g;
    }
    if (on) world.group.add(this.marker);
    else {
      this.marker.removeFromParent();
      this.hud.set({ marker: null });
    }
  }

  private updateMap(now: number): void {
    const m = this.marker;
    const l = this.local;
    if (m) {
      m.position.set(l.feet.x, l.feet.y + 0.5, l.feet.z);
      m.rotation.y = l.bodyYaw;
      const pulse = 1 + 0.12 * Math.sin(now / 280);
      m.scale.setScalar(this.reduced ? 1 : pulse);
      m.updateMatrixWorld(true);
      const out = { x: 0, y: 0, visible: false };
      // below the feet: above the head it sits on the agents' name tags and approval cards
      this.host.scene.project(_v.set(l.feet.x, l.feet.y - 0.05, l.feet.z), out);
      this.hud.set({ marker: out.visible ? { x: Math.round(out.x), y: Math.round(out.y) } : null });
    }
    this.hud.set({ floor: floorLabel(l.level), room: this.levelRoomName() });
  }

  lampPositions(): { x: number; y: number; z: number }[] {
    const world = this.host.world();
    const plan = world?.plan;
    if (!world || !plan) return [];
    const feet = this.local.feet;
    const level = this.local.level;
    const cands: { x: number; y: number; z: number }[] = [];
    // (a point light has no shadow: from outside, a lamp or pendant indoors would light the facade
    // through the wall)
    const outside = world.player?.outside ?? false;
    // the lamps the user bought that are switched on (or lit by the dark)
    for (const l of this.host.gadgets?.()?.litLamps({ level, outside }) ?? []) {
      if (!l.outdoor && !world.levelShown(l.level)) continue;
      cands.push({ x: l.x, y: l.y, z: l.z });
    }
    // the floor lamps of the lived-in rooms that are switched on (a lamp switched on lights the
    // corner it stands in)
    if (!outside) cands.push(...(this.host.interior?.()?.litLamps(level) ?? []));
    // the pendants of the rooms of the level the player is on and the ones above and below
    for (const l of world.lightSources()) {
      if (Math.abs(l.level - level) > 1) continue;
      if (l.kind === 'pendant' ? outside : this.host.scene.lighting.night < 0.05) continue;
      cands.push({ x: l.x, y: l.y, z: l.z });
    }
    return cands
      .sort(
        (a, b) => Math.hypot(a.x - feet.x, a.z - feet.z) - Math.hypot(b.x - feet.x, b.z - feet.z),
      )
      .slice(0, 6);
  }

  // What the bot street needs to know about the user each frame: where the eyes are, what the toys
  // may do now.
  botProbe(): PlayerProbe {
    const l = this.local;
    l.eye(this.probeEye);
    const dir = lookDirection({ yaw: l.yaw, pitch: l.pitch });
    this.probeDir.set(dir.x, dir.y, dir.z);
    this.probeFeet.copy(l.feet);
    const state = this.hud.getState();
    const walking =
      this.active &&
      this.visible &&
      this.mode === 'first' &&
      !this.building &&
      !this.panelFreeze &&
      state.card === null &&
      !this.wheelOpen &&
      this.emoteUntil === 0 &&
      this.lift === null &&
      l.mode === 'walk';
    return {
      eye: this.probeEye,
      dir: this.probeDir,
      feet: this.probeFeet,
      camera: this.cam.camera,
      outdoors: this.outsideNow && !(this.host.friends?.()?.onFriendLot() ?? false),
      walking,
      speed: l.speed,
      moveDir: { x: Math.sin(l.yaw), z: Math.cos(l.yaw) },
    };
  }

  // Dev: hide the hint and the paused line (pictures, automated checks).
  setQuiet(quiet: boolean): void {
    this.hud.set({ quiet });
  }

  describe(): Record<string, unknown> {
    const l = this.local;
    return {
      mode: this.mode,
      localMode: l.mode,
      feet: [l.feet.x, l.feet.y, l.feet.z].map((v) => Math.round(v * 100) / 100),
      yaw: Math.round(l.yaw * 100) / 100,
      pitch: Math.round(l.pitch * 100) / 100,
      level: l.level,
      speed: Math.round(l.speed * 100) / 100,
      grounded: l.isGrounded,
      crouched: l.isCrouched,
      sprinting: l.sprinting,
      climbing: l.climbing?.id ?? null,
      ladders: (this.collision?.ladders ?? []).map((d) => ({
        id: d.id,
        at: [d.x, d.bottomY, d.z].map((v) => Math.round(v * 100) / 100),
        yaw: Math.round(d.yaw * 100) / 100,
        topY: d.topY,
      })),
      fov: Math.round(this.cam.camera.fov * 10) / 10,
      picked: this.picked
        ? {
            id: this.picked.target.id,
            label: this.picked.target.label,
            distance: Math.round(this.picked.distance * 100) / 100,
          }
        : null,
      hud: this.hud.getState(),
      locked: this.locked,
      cab: this.cabRig?.connector.id ?? null,
      lift: this.lift ? this.ride.phase : null,
      seat: this.seatSpot,
      emoting: this.emoteUntil > 0,
      driving: this.driving.describe(),
      camera: this.cam.camera.position.toArray().map((v) => Math.round(v * 100) / 100),
      avatar: this.avatar?.report ?? null,
      lastCard: this.lastCardAgent,
      tools: this.tools.describe(),
    };
  }

  devStations(): {
    uid: string;
    kind: string;
    label: string;
    level: number;
    x: number;
    z: number;
    yaw: number;
  }[] {
    const world = this.host.world();
    const out: {
      uid: string;
      kind: string;
      label: string;
      level: number;
      x: number;
      z: number;
      yaw: number;
    }[] = [];
    const seen = new Set<string>();
    for (const { spot, item } of this.host.director()?.spotList() ?? []) {
      if (!item || !world || seen.has(spot.itemUid)) continue;
      const lab = spotLabel({
        index: spot.index,
        kind: spot.kind,
        at: spot.at,
        activity: spot.activity,
      });
      if (!lab) continue;
      seen.add(spot.itemUid);
      const w = world.toWorld(item.x, item.z);
      out.push({
        uid: spot.itemUid,
        kind: lab.kind,
        label: lab.label,
        level: spot.level,
        x: w.x,
        z: w.z,
        yaw: item.yaw + degToYaw(world.lot.yaw),
      });
    }
    return out;
  }

  devUse(pattern: string, x: number, z: number, level = 0): string | null {
    const re = new RegExp(pattern, 'i');
    for (const d of [0, 1.2, 1.8, 2.4]) {
      for (let k = 0; k < (d === 0 ? 1 : 8); k++) {
        const a = (k / 8) * Math.PI * 2;
        const sx = x + Math.cos(a) * d;
        const sz = z + Math.sin(a) * d;
        const yaw = Math.atan2(x - sx, z - sz);
        this.teleport(sx, levelY(level), sz, d === 0 ? 0 : yaw, -0.25);
        const t = this.buildTargets(level).find((q) => re.test(q.label));
        if (!t) continue;
        this.picked = { target: t, distance: 1.5 } as NonNullable<typeof this.picked>;
        this.interact();
        return t.label;
      }
    }
    return null;
  }

  devPlay(): unknown {
    return this.play.dev();
  }

  /** Dev: where the garden's swings stand */
  devSwings(): { x: number; z: number }[] {
    return this.host.world()?.garden?.devSwings() ?? [];
  }

  devPointer(down: boolean): void {
    if (!down) {
      this.onMouseUp();
      return;
    }
    if (isSeated(this.local.mode) && this.playClick()) return;
    if (this.tools.pointerDown()) return;
    this.host.bots?.()?.toys.pointerDown();
  }

  devKey(k: string): void {
    if (this.tools.key(k)) {
      if (this.tools.state.equipped) this.host.bots?.()?.toys.holsterAll();
      return;
    }
    if (this.host.bots?.()?.toys.key(k, false) && this.host.bots?.()?.toys.state.equipped)
      this.tools.holsterAll();
  }

  teleport(x: number, y: number, z: number, yaw: number, pitch = 0): void {
    this.endDrive();
    this.local.teleport(x, y, z, yaw, pitch);
    this.lastView = '';
  }

  respawn(inside: boolean): void {
    const view = this.host.view();
    const world = this.host.world();
    if (view && world) this.spawn(view, world, inside);
    this.lastView = '';
  }

  /** Dev: hold a movement key as if pressed ('forward', 'back', 'left', 'right', null releases all) */
  hold(key: keyof typeof NO_KEYS | null, shift = false): void {
    this.pressed.clear();
    if (key) this.pressed.add(key);
    this.shift = shift;
  }

  devDrive(keys: (keyof typeof NO_KEYS | 'handbrake')[]): void {
    this.pressed.clear();
    this.handbrake = keys.includes('handbrake');
    for (const k of keys) if (k !== 'handbrake') this.pressed.add(k);
  }

  doorReport(): { id: string; open: number }[] {
    return (this.doors?.specs() ?? []).map((s) => ({
      id: s.id,
      open: Math.round((this.doors?.openness(s.id) ?? 0) * 100) / 100,
    }));
  }

  dispose(): void {
    this.driving.stop();
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('pointerlockerror', this.onLockError);
    this.unsubscribeSettings?.();
    this.exitLock();
    this.rememberSpawn();
    this.host.scene.keepAttended = false;
    this.disposeParts();
    this.avatar?.dispose();
    this.avatar = null;
    this.marker?.removeFromParent();
    this.scenery.dispose();
    this.tools.dispose();
    this.play.dispose();
    this.toolFx.dispose();
    this.toolSfx.dispose();
    this.local.dispose();
    this.host.director()?.setPlayers([], null, null, false);
  }
}

function host_wake(host: PlayerHost): void {
  host.scene.wake();
}

function rotateOffset(x: number, z: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}

export { EMOTES, backToOffice };
