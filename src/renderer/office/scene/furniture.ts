// Furniture and desks.

import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Sprite,
  SpriteMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type MeshToonMaterial,
  type Texture,
} from 'three';
import type { MonitorMode } from '../character/stateMap';
import { CHAIR_PUSH_OFFSET, DESK_SEAT_LOCAL } from './layout';
import { DESK_TOP_Y } from './deskLayout';
import { DeskInfo, disposeDeskInfoShared } from './DeskInfo';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paintShadeGradient } from './deskDressing';
import { FAN_HUB, buildClutterGeometry, fanBladesGeometry, hasFan } from './decor/deskClutter';
import { disposeFabricTextures } from './decor/fabric';
import { DeskCues, disposeDeskCuesShared } from './DeskCues';
import { StateScreen, disposeStateScreenShared, type CueMotionLevel } from './StateScreen';
import { displayPixels, isNear, type CueScreen } from './stateCues';
import { EnvironmentKit, type PlacedModel } from './environment';
import { addOutline, PROP_OUTLINE } from './style/outline';
import { isSharedMaterial, lampShadeMaterial, toonMaterial, disposeToon } from './style/toon';
import { disposeOutlines } from './style/outline';
import { LAMP_COLOR, SCREEN, SURFACE } from '../../shared/theme/sceneTokens';
import { GLOBE, decay, globeKick, globeSettled } from '../props/propModel';
import {
  drawNameplate,
  makeArtTexture,
  makeGlobeTexture,
  makeGlowTexture,
  makeIdleScreenTexture,
  makeLogoTexture,
  makeNameplateTexture,
  makePuffTexture,
  makeScreenTexture,
} from './textures';
import {
  MONITOR_BOOT_SECONDS,
  NAMEPLATE_FLIP_SECONDS,
  UNPACK_POP_SECONDS,
  bootLevel,
  nameplateFlip,
  popScale,
  type FlipPose,
} from '../moments/momentPlan';

const geometryCache = new Map<string, BufferGeometry>();
const sharedResources = new WeakSet<object>();

export function flat(color: number | string): Material {
  return toonMaterial(color);
}

function sharedGeometry<T extends BufferGeometry>(key: string, make: () => T): T {
  let g = geometryCache.get(key) as T | undefined;
  if (!g) {
    g = make();
    geometryCache.set(key, g);
    sharedResources.add(g);
  }
  return g;
}

/** Free the shared geometries and materials (when the whole scene goes away) */
export function disposeSharedFurniture(): void {
  for (const g of geometryCache.values()) g.dispose();
  geometryCache.clear();
  disposeScreens();
  disposeDeskInfoShared();
  disposeDeskCuesShared();
  disposeStateScreenShared();
  disposeFabricTextures();
  puffTexture?.dispose();
  puffTexture = null;
  disposeToon();
  disposeOutlines();
}

export function box(
  parent: Object3D,
  w: number,
  h: number,
  d: number,
  color: number | string | Material | Material[],
  x: number,
  y: number,
  z: number,
): Mesh {
  const material = typeof color === 'number' || typeof color === 'string' ? flat(color) : color;
  const m = new Mesh(
    sharedGeometry(`b${w}|${h}|${d}`, () => new BoxGeometry(w, h, d)),
    material,
  );
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function cyl(
  parent: Object3D,
  rTop: number,
  rBottom: number,
  h: number,
  color: number | string,
  x: number,
  y: number,
  z: number,
  segments = 12,
): Mesh {
  const m = new Mesh(
    sharedGeometry(
      `c${rTop}|${rBottom}|${h}|${segments}`,
      () => new CylinderGeometry(rTop, rBottom, h, segments),
    ),
    flat(color),
  );
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function ball(
  parent: Object3D,
  r: number,
  color: number | string,
  x: number,
  y: number,
  z: number,
): Mesh {
  const m = new Mesh(
    sharedGeometry(`s${r}`, () => new SphereGeometry(r, 14, 10)),
    flat(color),
  );
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function disposeObject(root: Object3D): void {
  const seen = new Set<unknown>();
  root.traverse((o) => {
    const mesh = o as Mesh & { skeleton?: { dispose(): void } };
    mesh.skeleton?.dispose(); // a skinned mesh's bone texture is its own GPU memory
    const geometry = mesh.geometry as BufferGeometry | undefined;
    if (
      geometry &&
      !seen.has(geometry) &&
      !sharedResources.has(geometry) &&
      !geometry.userData.crewKeep
    ) {
      seen.add(geometry);
      geometry.dispose();
    }
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
        ? [mesh.material]
        : [];
    for (const m of materials) {
      if (seen.has(m) || sharedResources.has(m) || isSharedMaterial(m)) continue;
      seen.add(m);
      const map = (m as MeshBasicMaterial).map as Texture | null;
      if (map && !map.userData.crewKeep) map.dispose();
      m.dispose();
    }
  });
}

let sharedScreens: {
  idle: CanvasTexture;
  code: CanvasTexture;
  term: CanvasTexture;
  logo: CanvasTexture;
  glow: CanvasTexture;
} | null = null;

function screens(): NonNullable<typeof sharedScreens> {
  sharedScreens ??= {
    idle: makeIdleScreenTexture(),
    code: makeScreenTexture('code'),
    term: makeScreenTexture('terminal'),
    logo: makeLogoTexture(),
    glow: makeGlowTexture(),
  };
  return sharedScreens;
}

function disposeScreens(): void {
  if (!sharedScreens) return;
  for (const t of Object.values(sharedScreens)) t.dispose();
  sharedScreens = null;
}

function cloneTexture(source: CanvasTexture): CanvasTexture {
  const t = source.clone();
  t.needsUpdate = true;
  return t;
}

let viewPxPerUnit = 0;
export function setMonitorViewScale(pxPerUnit: number): void {
  viewPxPerUnit = pxPerUnit;
}

const SCREEN_LEVEL = { idle: 1.15, code: 1.5, terminal: 1.5 } as const;
/** The live output tail is text: a little less glow than the scrolling shapes so it stays crisp */
const TAIL_LEVEL = 1.25;
const MONITOR_BACK_Z = -0.07;

export interface TailSurface {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: CanvasTexture;
}

export class MonitorScreen {
  readonly group = new Group();
  private readonly mat: MeshBasicMaterial;
  private readonly idleTex: CanvasTexture;
  private readonly codeTex: CanvasTexture;
  private readonly termTex: CanvasTexture;
  private readonly cursor: Mesh;
  private readonly backMat: MeshBasicMaterial;
  private readonly backDisplay: Mesh;
  private readonly cards: StateScreen;
  private card: CueScreen = 'none';
  private near = false;
  private readonly logo: Mesh;
  private readonly spill: Mesh;
  private readonly spillMat: MeshBasicMaterial;
  private readonly screenW: number;
  private readonly screenH: number;
  private mode: MonitorMode = 'idle';
  // The live output tail (DeskInfo) is on screen instead of the fake code / terminal / screensaver.
  private tailOn = false;
  private tailSurface: TailSurface | null = null;
  private glowLevel = 0;
  private readonly owned: Object3D[] = [];
  private placed: PlacedModel | null = null;
  private power = 1;
  // Seconds into a boot (moments/momentPlan.ts bootLevel), or -1 when not booting.
  private bootT = -1;

  constructor(kit: EnvironmentKit | null) {
    const s = screens();
    this.idleTex = cloneTexture(s.idle);
    this.codeTex = cloneTexture(s.code);
    this.termTex = cloneTexture(s.term);
    this.mat = new MeshBasicMaterial({ map: this.idleTex });
    this.mat.toneMapped = false;
    this.mat.color.setScalar(SCREEN_LEVEL.idle);

    this.placed = kit?.make('computerScreen') ?? null;
    let host: Object3D;
    let w = 0.56;
    let h = 0.32;
    if (this.placed) {
      this.group.add(this.placed.group);
      const anchor = this.placed.anchors.screen;
      const spec = (anchor?.userData.box ?? {}) as { w?: number; h?: number };
      w = spec.w ?? 0.35;
      h = spec.h ?? 0.2;
      host = anchor ?? this.placed.root;
    } else {
      // Placeholder monitor
      host = new Group();
      host.rotation.y = Math.PI / 2;
      host.position.set(0.027, 0.3, 0);
      this.group.add(host);
      box(this.group, 0.05, 0.38, 0.62, 0x2b2f3a, 0, 0.3, 0);
      box(this.group, 0.04, 0.12, 0.06, 0x3a3f4d, 0.0, 0.07, 0);
      cyl(this.group, 0.1, 0.12, 0.02, 0x3a3f4d, 0, 0.01, 0);
    }
    this.screenW = w;
    this.screenH = h;
    const display = new Mesh(new PlaneGeometry(w, h), this.mat);
    host.add(display);
    this.owned.push(display);
    // The default camera looks at every desk from behind its monitor (the screens face the chairs)
    this.backMat = new MeshBasicMaterial({ map: null });
    this.backMat.toneMapped = false;
    this.backMat.color.setScalar(TAIL_LEVEL);
    this.backDisplay = new Mesh(new PlaneGeometry(w * 0.94, h * 0.94), this.backMat);
    this.backDisplay.rotation.y = Math.PI;
    this.backDisplay.position.z = this.placed ? MONITOR_BACK_Z : -0.054;
    this.backDisplay.visible = false;
    host.add(this.backDisplay);
    this.owned.push(this.backDisplay);
    this.cards = new StateScreen(
      w * 0.94,
      h * 0.94,
      this.backDisplay.position.z - 0.002,
      Math.random() * 40,
    );
    host.add(this.cards.group);

    this.cursor = new Mesh(
      new PlaneGeometry(w * 0.045, h * 0.12),
      emissiveBasic(SCREEN.code.fg, 1.7),
    );
    this.cursor.position.set(-w / 2 + w * 0.2, -h / 2 + h * 0.2, 0.001);
    this.cursor.visible = false;
    host.add(this.cursor);
    this.logo = new Mesh(
      new PlaneGeometry(h * 0.28, h * 0.28),
      new MeshBasicMaterial({ map: s.logo, transparent: true }),
    );
    (this.logo.material as MeshBasicMaterial).toneMapped = false;
    (this.logo.material as MeshBasicMaterial).color.setScalar(1.25);
    this.logo.position.z = 0.001;
    host.add(this.logo);

    // Light spilling onto the desk in front of the screen while it is busy.
    this.spillMat = new MeshBasicMaterial({
      map: s.glow,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      color: new Color(SCREEN.code.fg),
    });
    this.spill = new Mesh(new PlaneGeometry(1.0, 1.0), this.spillMat);
    this.spill.rotation.x = -Math.PI / 2;
    this.spill.position.set(0.45, 0.006, 0);
    this.spill.visible = false;
    this.spill.userData.noAO = true;
    this.group.add(this.spill);
  }

  get isIdle(): boolean {
    return this.mode === 'idle';
  }

  /** The canvas and texture for the output tail (one per desk, created once and redrawn in place) */
  ensureTailSurface(width: number, height: number): TailSurface {
    if (!this.tailSurface) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('2D canvas is not available');
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      this.tailSurface = { canvas, ctx, texture };
    }
    return this.tailSurface;
  }

  setTailDisplay(on: boolean): void {
    const next = on && this.tailSurface !== null;
    if (next === this.tailOn) return;
    this.tailOn = next;
    this.applyDisplay();
  }

  private applyDisplay(): void {
    const mode = this.mode;
    this.mat.map = this.tailOn
      ? (this.tailSurface?.texture ?? this.idleTex)
      : mode === 'code'
        ? this.codeTex
        : mode === 'terminal'
          ? this.termTex
          : this.idleTex;
    this.mat.color.setScalar((this.tailOn ? TAIL_LEVEL : SCREEN_LEVEL[mode]) * this.power);
    this.mat.needsUpdate = true;
    this.cursor.visible = mode !== 'idle' && !this.tailOn;
    this.logo.visible = mode === 'idle' && !this.tailOn;
    // From afar the back of the screen shows the state card; close enough to read, it shows the
    // output text instead.
    const showText = this.tailOn && (this.near || this.card === 'none');
    this.backMat.map = showText ? (this.tailSurface?.texture ?? null) : null;
    this.backMat.needsUpdate = true;
    this.backDisplay.visible = showText;
    this.cards.setScreen(showText ? 'none' : this.card);
  }

  setPowered(on: boolean): void {
    this.bootT = -1;
    this.power = on ? 1 : 0;
    this.applyPower();
  }

  /** Switch on with a little boot */
  boot(): void {
    this.bootT = 0;
    this.power = 0;
    this.applyPower();
  }

  get booting(): boolean {
    return this.bootT >= 0;
  }

  tickPower(dt: number): void {
    if (this.bootT < 0) return;
    this.bootT += dt;
    const k = this.bootT / MONITOR_BOOT_SECONDS;
    this.power = k >= 1 ? 1 : bootLevel(k);
    if (k >= 1) this.bootT = -1;
    this.applyPower();
  }

  private applyPower(): void {
    this.mat.color.setScalar((this.tailOn ? TAIL_LEVEL : SCREEN_LEVEL[this.mode]) * this.power);
    // the state card on the back comes on with the screen (it is what the camera sees of a monitor
    // from afar)
    this.cards.group.scale.setScalar(this.power < 0.4 ? 0.001 : Math.min(1, this.power));
    // the boot's flash spills a soft glow onto the desk, like a screen waking up in a dim room
    const flash = this.bootT >= 0 ? Math.max(0, this.power - 0.6) * 0.9 : 0;
    this.spillMat.opacity = Math.max(this.glowLevel * Math.min(1, this.power), flash);
    this.spill.visible = this.spillMat.opacity > 0.01;
  }

  // Which state card the back of the screen shows ('none' = no card: the plain back, or the output
  // text).
  setStateCard(screen: CueScreen): void {
    if (screen === this.card) return;
    this.card = screen;
    this.applyDisplay();
  }

  bodyBounds(): Box3 | null {
    const root = this.placed?.group;
    if (!root) return null;
    this.group.updateMatrixWorld(true);
    const box = new Box3().setFromObject(root);
    return box.isEmpty() ? null : box;
  }

  /** is the camera close enough that the screen shows its output text rather than its card? */
  get cardNear(): boolean {
    return this.near;
  }

  cardSnapshot(): ReturnType<StateScreen['snapshot']> {
    return this.cards.snapshot();
  }

  /** How wide the display is on screen now (px, estimated from the camera scale) */
  get displayWidthPx(): number {
    return displayPixels(viewPxPerUnit, this.screenW);
  }

  updateCards(t: number, level: CueMotionLevel): void {
    const near = isNear(this.near, this.displayWidthPx);
    if (near !== this.near) {
      this.near = near;
      this.applyDisplay();
    }
    this.cards.update(t, level);
  }

  setMode(mode: MonitorMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.applyDisplay();
    this.cursor.position.y =
      mode === 'terminal'
        ? -this.screenH / 2 + this.screenH * 0.12
        : -this.screenH / 2 + this.screenH * 0.2;
    this.spillMat.color.set(mode === 'terminal' ? SCREEN.terminal.fg : SCREEN.code.fg);
  }

  // Free the textures (only the one on screen is reached by disposeObject).
  dispose(): void {
    for (const t of [this.idleTex, this.codeTex, this.termTex]) t.dispose();
    this.tailSurface?.texture.dispose();
    this.tailSurface = null;
    this.cards.dispose();
    this.mat.dispose();
    this.backMat.dispose();
    this.spillMat.dispose();
    this.cursor.geometry.dispose();
    (this.cursor.material as Material).dispose();
    this.logo.geometry.dispose();
    (this.logo.material as Material).dispose();
    this.spill.geometry.dispose();
    for (const o of this.owned) (o as Mesh).geometry?.dispose();
    this.group.removeFromParent();
  }

  update(dt: number, t: number): void {
    if (this.mode === 'code') this.codeTex.offset.y -= dt * 0.1;
    else if (this.mode === 'terminal') this.termTex.offset.y -= dt * 0.22;
    // Blinking cursor (code and terminal) and the drifting screensaver logo (idle)
    if (this.mode !== 'idle') this.cursor.visible = !this.tailOn && Math.sin(t * 7) > -0.2;
    else {
      const rangeX = this.screenW / 2 - this.screenH * 0.2;
      const rangeY = this.screenH / 2 - this.screenH * 0.2;
      const tri = (x: number): number => Math.abs((((x % 2) + 2) % 2) - 1) * 2 - 1;
      this.logo.position.x = tri(t * 0.07) * rangeX;
      this.logo.position.y = tri(t * 0.11 + 0.3) * rangeY;
    }
    const target = this.mode === 'idle' ? 0 : 0.3 + Math.sin(t * 8) * 0.03;
    this.glowLevel += (target - this.glowLevel) * Math.min(1, dt * 6);
    if (this.bootT >= 0) return; // the boot owns the spill while it plays (tickPower)
    this.spillMat.opacity = this.glowLevel * Math.min(1, this.power);
    this.spill.visible = this.spillMat.opacity > 0.01;
  }
}

const emissiveCacheLocal = new Map<string, MeshBasicMaterial>();
function emissiveBasic(color: string, level: number): MeshBasicMaterial {
  const key = `${color}|${level}`;
  let m = emissiveCacheLocal.get(key);
  if (!m) {
    m = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(level) });
    m.toneMapped = false;
    emissiveCacheLocal.set(key, m);
    sharedResources.add(m);
  }
  return m;
}

export function chairCushionColor(accent: string): string {
  const c = new Color(accent).lerp(new Color('#FFF9F0'), 0.5);
  return `#${c.getHexString()}`;
}

export class Chair {
  readonly group = new Group();
  private readonly seat = new Group();
  private readonly column: Mesh | null;
  private pushed = 0;
  private readonly home = DESK_SEAT_LOCAL;
  private model: PlacedModel | null = null;
  private seatNode: Object3D | null = null;
  private seatBaseY = 0;
  private cushion: Material | null = null;
  private seatY = 0.3;

  constructor(kit: EnvironmentKit | null) {
    this.model = kit?.make('chairDesk', { recolor: { carpet: SURFACE.chairFabric } }) ?? null;
    if (this.model) {
      this.group.add(this.model.group);
      this.seatNode = this.model.anchors.seat ?? this.model.root.getObjectByName('chair') ?? null;
      this.seatBaseY = this.seatNode?.position.y ?? 0;
      this.model.root.traverse((o) => {
        const m = (o as Mesh).material as Material | undefined;
        if (m?.name === 'carpet') this.cushion = m;
      });
      this.column = null;
    } else {
      this.group.add(this.seat);
      cyl(this.seat, 0.25, 0.25, 0.06, 0x8fa9c4, 0, 0, 0, 10);
      box(this.seat, 0.4, 0.38, 0.06, 0x8fa9c4, 0, 0.23, -0.23);
      this.column = cyl(this.group, 0.03, 0.03, 1, 0x7a6e63, 0, 0.1, 0, 8);
      cyl(this.group, 0.24, 0.24, 0.03, 0x6f655b, 0, 0.015, 0, 8);
    }
    this.group.position.copy(this.home);
    this.group.rotation.y = -Math.PI / 2; // facing the desk until a character sits down
  }

  setAccent(color: string): void {
    const hex = chairCushionColor(color);
    const m = this.cushion as { color?: Color } | null;
    m?.color?.set(hex);
  }

  /** Raise or lower the seat so a character's feet reach the floor */
  setSeatHeight(y: number): void {
    this.seatY = y;
    if (this.model && this.seatNode) {
      const nominal = (this.model.def.anchors.seat?.nominalSeatY ?? 0.265) * 1.15;
      const scale = typeof this.model.def.scale === 'number' ? this.model.def.scale : 1.15;
      this.seatNode.position.y = this.seatBaseY + (y - nominal) / scale;
      return;
    }
    this.seat.position.y = y - 0.03;
    if (this.column) {
      this.column.scale.y = Math.max(0.05, y - 0.05);
      this.column.position.y = 0.03 + (y - 0.05) / 2;
    }
  }

  update(dt: number, pushed: boolean, yaw: number | null, pullBack = 0): void {
    this.pushed += ((pushed ? 1 : 0) - this.pushed) * Math.min(1, dt * 9);
    this.group.position.set(
      this.home.x + CHAIR_PUSH_OFFSET.x * this.pushed + pullBack,
      0,
      this.home.z + CHAIR_PUSH_OFFSET.z * this.pushed,
    );
    if (yaw !== null) this.group.rotation.y = yaw;
  }

  get height(): number {
    return this.seatY;
  }
}

export type UnpackItem = 'nameplate' | 'touch' | 'monitor';

export interface DeskHandle {
  group: Group;
  monitor: MonitorScreen;
  info: DeskInfo;
  cues: DeskCues;
  chair: Chair;
  papers: Group;
  /** Rotates a loose sheet to look like a page being turned */
  pageFlip: Object3D;
  button: Group;
  plunger: Object3D;
  /** Redraw the nameplate */
  setNameplate(name: string, role: string, color: string, flip?: boolean): void;
  setPacked(packed: boolean): void;
  /** Unpack one thing with a small pop (`instant`: just put it back). The monitor boots. */
  unpack(item: UnpackItem, instant?: boolean): void;
  readonly settling: boolean;
  /** Tint the agent's desk mat and chair with their accent color */
  setAccent(color: string): void;
  setSlot(index: number): void;
  setClutterVisible(visible: boolean): boolean;
  /** 0..1: the desk lamp's brightness (shade glow, light disc on the desk) */
  setLamp(level: number): void;
  readonly lampLocal: Vector3;
  ambient(dt: number, t: number, motion?: CueMotionLevel): void;
  dispose(): void;
}

export const SPOT = {
  monitor: { x: 0.36, z: 2.2 },
  keyboard: { x: 0.88, z: 2.2 },
  mouse: { x: 0.88, z: 1.86 },
  mat: { x: 0.77, z: 2.2 },
  lamp: { x: 0.2, z: 1.52 },
  inTray: { x: 0.62, z: 1.42 },
  papers: { x: 0.86, z: 2.82 },
  touch: { x: 0.9, z: 3.0 },
  nameplate: { x: 0.95, z: 1.72 },
} as const;

function placeOnDesk(
  group: Group,
  placed: PlacedModel | null,
  x: number,
  z: number,
  yaw = 0,
  lift = 0,
): PlacedModel | null {
  if (!placed) return null;
  placed.group.position.set(x, DESK_TOP_Y + lift, z);
  placed.group.rotation.y = yaw;
  group.add(placed.group);
  return placed;
}

const SHADE_TRIM = { colour: '#B89F7E', band: 0.06, proud: 1.035 } as const;
const _shadeBox = new Box3();
const _shadeSize = new Vector3();
const _shadeMid = new Vector3();
function addShadeTrim(shade: Mesh): void {
  const g = shade.geometry;
  g.computeBoundingBox();
  if (!g.boundingBox) return;
  _shadeBox.copy(g.boundingBox);
  _shadeBox.getSize(_shadeSize);
  _shadeBox.getCenter(_shadeMid);
  const h = _shadeSize.y * SHADE_TRIM.band;
  const corners = [..._shadeBox.min.toArray(), ..._shadeBox.max.toArray()];
  const key = `shade-trim|${corners.map((v) => v.toFixed(4)).join('|')}`;
  // both bands in one shared geometry (one draw per lamp, the same buffer for every lamp of this
  // model)
  const geometry = sharedGeometry(key, () => {
    const bands = [_shadeBox.min.y + h / 2, _shadeBox.max.y - h / 2].map((y) =>
      new BoxGeometry(_shadeSize.x * SHADE_TRIM.proud, h, _shadeSize.z * SHADE_TRIM.proud).translate(_shadeMid.x, y, _shadeMid.z),
    );
    const merged = mergeGeometries(bands, false) ?? bands[0]!;
    if (merged !== bands[0]) for (const b of bands) b.dispose();
    return merged;
  });
  const trim = new Mesh(geometry, flat(SHADE_TRIM.colour));
  trim.castShadow = false;
  trim.receiveShadow = true;
  shade.add(trim);
}

function buildDeskClutter(slot: number): { group: Group; blades: Mesh | null } {
  const g = new Group();
  g.name = 'DeskClutter';
  const material = toonMaterial('#FFFFFF', { vertexColors: true });
  const mesh = new Mesh(buildClutterGeometry(slot, DESK_TOP_Y), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  let blades: Mesh | null = null;
  if (hasFan(slot)) {
    blades = new Mesh(fanBladesGeometry(), material);
    blades.position.set(FAN_HUB.x, DESK_TOP_Y + FAN_HUB.y, FAN_HUB.z);
    blades.castShadow = false;
    g.add(blades);
  }
  return { group: g, blades };
}

export function buildDesk(kit: EnvironmentKit | null = null, slotIndex = 0): DeskHandle {
  const group = new Group();
  group.name = 'Desk';

  // The desk itself: the kit's desk (stretched to 1.8 x 0.9 x 0.6) or the placeholder boxes
  const deskModel = kit?.make('desk') ?? null;
  if (deskModel) {
    deskModel.group.position.set(0.55, 0, 2.2);
    group.add(deskModel.group);
  } else {
    const wood = 0xd9a877;
    const darkWood = 0xa9794f;
    box(group, 0.9, 0.05, 1.8, wood, 0.55, DESK_TOP_Y - 0.025, 2.2);
    for (const dz of [-0.82, 0.82]) {
      box(group, 0.07, DESK_TOP_Y - 0.05, 0.07, darkWood, 0.95, (DESK_TOP_Y - 0.05) / 2, 2.2 + dz);
      box(group, 0.07, DESK_TOP_Y - 0.05, 0.07, darkWood, 0.15, (DESK_TOP_Y - 0.05) / 2, 2.2 + dz);
    }
    box(group, 0.8, DESK_TOP_Y - 0.05, 0.5, darkWood, 0.5, (DESK_TOP_Y - 0.05) / 2, 2.2 - 0.62);
  }

  const monitor = new MonitorScreen(kit);
  monitor.group.position.set(SPOT.monitor.x, DESK_TOP_Y, SPOT.monitor.z);
  group.add(monitor.group);
  const info = new DeskInfo(monitor);
  group.add(info.group);

  // Desk mat in the agent's accent colour, under the keyboard and mouse
  const matMaterial = toonMaterial('#888888', { unique: true });
  const mat = box(
    group,
    0.46,
    0.008,
    0.86,
    matMaterial,
    SPOT.mat.x,
    DESK_TOP_Y + 0.004,
    SPOT.mat.z,
  );
  mat.castShadow = false;

  // Keyboard, mouse and lamp: kit models, or boxes when they are missing
  const keyboard = placeOnDesk(
    group,
    kit?.make('computerKeyboard') ?? null,
    SPOT.keyboard.x,
    SPOT.keyboard.z,
    0,
    0.008,
  );
  if (!keyboard)
    box(group, 0.17, 0.016, 0.42, 0xdcd6cc, SPOT.keyboard.x, DESK_TOP_Y + 0.016, SPOT.keyboard.z);
  const mouse = placeOnDesk(
    group,
    kit?.make('computerMouse') ?? null,
    SPOT.mouse.x,
    SPOT.mouse.z,
    0,
    0.008,
  );
  if (!mouse) box(group, 0.07, 0.02, 0.1, 0xdcd6cc, SPOT.mouse.x, DESK_TOP_Y + 0.02, SPOT.mouse.z);

  const lampLocal = new Vector3(SPOT.lamp.x, DESK_TOP_Y + 0.4, SPOT.lamp.z);
  // This desk's own lamp shade (a copy of the shared one)
  const sharedShade = lampShadeMaterial();
  const shadeMaterial = sharedShade.clone();
  const lamp = placeOnDesk(
    group,
    kit?.make('lampSquareTable') ?? null,
    SPOT.lamp.x,
    SPOT.lamp.z,
    Math.PI * 0.75,
  );
  if (!lamp) {
    cyl(group, 0.05, 0.07, 0.04, 0xdcd6cc, SPOT.lamp.x, DESK_TOP_Y + 0.02, SPOT.lamp.z);
    cyl(group, 0.012, 0.012, 0.3, 0xdcd6cc, SPOT.lamp.x, DESK_TOP_Y + 0.17, SPOT.lamp.z);
    const shade = cyl(
      group,
      0.07,
      0.11,
      0.1,
      0xfff0c8,
      SPOT.lamp.x,
      DESK_TOP_Y + 0.34,
      SPOT.lamp.z,
    );
    shade.material = shadeMaterial;
  } else {
    const shades: Mesh[] = [];
    lamp.group.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh && mesh.material === sharedShade) shades.push(mesh);
    });
    for (const mesh of shades) {
      mesh.material = shadeMaterial;
      paintShadeGradient(mesh.geometry);
      shadeMaterial.vertexColors = true;
      addShadeTrim(mesh);
    }
  }
  // Warm light disc on the desk, brighter with the lamp
  const glowTex = screens().glow;
  const lampDiscMaterial = new MeshBasicMaterial({
    map: glowTex,
    color: new Color(LAMP_COLOR),
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const lampDisc = new Mesh(new PlaneGeometry(1.1, 1.1), lampDiscMaterial);
  lampDisc.rotation.x = -Math.PI / 2;
  lampDisc.position.set(SPOT.lamp.x + 0.3, DESK_TOP_Y + 0.012, SPOT.lamp.z + 0.3);
  lampDisc.visible = false;
  lampDisc.userData.noAO = true;
  group.add(lampDisc);

  // What the desk says about its agent's state
  const cues = new DeskCues({
    desk: group,
    monitor,
    info,
    shade: shadeMaterial,
    discMaterial: lampDiscMaterial,
    disc: lampDisc,
  });

  // Paper stack (reading), to the character's left. Hidden unless reading.
  const papers = new Group();
  papers.position.set(SPOT.papers.x, DESK_TOP_Y, SPOT.papers.z);
  for (let i = 0; i < 5; i++) {
    const sheet = box(papers, 0.22, 0.008, 0.3, SURFACE.paper, 0, 0.004 + i * 0.008, 0);
    sheet.rotation.y = (i - 2) * 0.05;
  }
  const pageFlip = new Object3D();
  pageFlip.position.set(0, 0.045, -0.15);
  box(pageFlip, 0.22, 0.004, 0.3, '#F5F0E6', 0, 0, 0.15);
  papers.add(pageFlip);
  group.add(papers);

  // Big red button (running), to the character's left (shares the spot with the papers)
  const button = new Group();
  button.position.set(SPOT.papers.x, DESK_TOP_Y, SPOT.papers.z);
  cyl(button, 0.1, 0.11, 0.035, '#C7BFB2', 0, 0.0175, 0, 14);
  const plunger = new Mesh(
    new SphereGeometry(0.07, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    flat('#E5484D'),
  );
  plunger.castShadow = true;
  plunger.position.y = 0.035;
  plunger.scale.y = 0.8;
  button.add(plunger);
  group.add(button);
  addOutline(button, PROP_OUTLINE);

  // In-tray (a key prop: outlined)
  const tray = new Group();
  tray.position.set(SPOT.inTray.x, DESK_TOP_Y, SPOT.inTray.z);
  box(tray, 0.26, 0.02, 0.34, '#B7A99A', 0, 0.01, 0);
  box(tray, 0.26, 0.05, 0.02, '#B7A99A', 0, 0.035, 0.16);
  box(tray, 0.26, 0.05, 0.02, '#B7A99A', 0, 0.035, -0.16);
  box(tray, 0.02, 0.05, 0.34, '#B7A99A', 0.12, 0.035, 0);
  for (let i = 0; i < 3; i++) {
    box(tray, 0.2, 0.006, 0.28, i === 1 ? SURFACE.sticky : SURFACE.paper, 0, 0.026 + i * 0.008, 0);
  }
  group.add(tray);
  addOutline(tray, PROP_OUTLINE);

  // Nameplate on the front edge, facing the camera side (+X)
  const plate = makeNameplateTexture();
  const plateSide = flat(SURFACE.paper);
  const plateFront = new MeshBasicMaterial({ map: plate.texture });
  const plateMesh = box(
    group,
    0.03,
    0.11,
    0.44,
    [plateFront, plateSide, plateSide, plateSide, plateSide, plateSide],
    SPOT.nameplate.x,
    DESK_TOP_Y + 0.055,
    SPOT.nameplate.z,
  );
  const PLATE_TILT = -0.12;
  const PLATE_Y = DESK_TOP_Y + 0.055;
  plateMesh.rotation.z = PLATE_TILT;
  // the rename flip and the unpack pops (moments/momentPlan.ts): eased in `ambient`, nothing
  // allocated per frame
  const flipPose: FlipPose = { angle: 0, lift: 0, swapped: false };
  let flipT = -1;
  let pendingPlate: { name: string; role: string; color: string } | null = null;
  let packed = false;
  // Seconds into each thing's pop (-1 = not popping).
  const pop = { nameplate: -1, touch: -1 };

  const chair = new Chair(kit);
  group.add(chair.group);

  // personal touch and the kit of small things, by slot (rebuilt only when the slot changes).
  let touch: { group: Group; steam: Sprite[]; dispose: () => void } | null = null;
  let clutter: { group: Group; blades: Mesh | null } | null = null;
  let clutterShown = true;
  let slotNow = -1;
  const setSlot = (index: number): void => {
    if (index === slotNow) return;
    slotNow = index;
    touch?.dispose();
    touch = buildTouch(kit, index);
    touch.group.position.set(SPOT.touch.x, DESK_TOP_Y, SPOT.touch.z);
    group.add(touch.group);
    if (clutter) {
      clutter.group.removeFromParent();
      disposeObject(clutter.group);
    }
    clutter = buildDeskClutter(index);
    clutter.group.visible = clutterShown;
    group.add(clutter.group);
    // a desk moved to another slot while it is still packed (the room was rebuilt during a hire)
    // stays packed
    if (packed && pop.touch < 0) {
      touch.group.visible = false;
      touch.group.scale.setScalar(0.001);
      clutter.group.scale.setScalar(0.001);
    }
  };
  setSlot(slotIndex);

  let lampLevel = -1;
  return {
    group,
    monitor,
    info,
    cues,
    chair,
    papers,
    pageFlip,
    button,
    plunger,
    lampLocal,
    setNameplate(name, role, color, flip = false) {
      if (flip && !packed) {
        // the new name goes on when the plate faces away (half way round), so the swap is never
        // seen
        pendingPlate = { name, role, color };
        flipT = 0;
        return;
      }
      if (flipT >= 0) {
        flipT = -1;
        plateMesh.rotation.z = PLATE_TILT;
        plateMesh.position.y = PLATE_Y;
      }
      pendingPlate = null;
      drawNameplate(plate.canvas, name, role, color);
      (plate.texture as CanvasTexture).needsUpdate = true;
    },
    setPacked(on) {
      packed = on;
      pop.nameplate = -1;
      pop.touch = -1;
      const s = on ? 0.001 : 1;
      plateMesh.visible = !on;
      plateMesh.scale.setScalar(s);
      if (touch) {
        touch.group.visible = !on;
        touch.group.scale.setScalar(s);
      }
      if (clutter) clutter.group.scale.setScalar(s);
      monitor.setPowered(!on);
    },
    unpack(item, instant = false) {
      if (item === 'monitor') {
        if (instant) monitor.setPowered(true);
        else monitor.boot();
        return;
      }
      if (item === 'nameplate') {
        plateMesh.visible = true;
        pop.nameplate = instant ? -1 : 0;
        plateMesh.scale.setScalar(instant ? 1 : 0.001);
      } else {
        pop.touch = instant ? -1 : 0;
        const s = instant ? 1 : 0.001;
        if (touch) {
          touch.group.visible = true;
          touch.group.scale.setScalar(s);
        }
        if (clutter) clutter.group.scale.setScalar(s);
      }
      // both out: the desk is the agent's now (a rebuild of the slot no longer packs it away)
      if (plateMesh.visible && (!touch || touch.group.visible)) packed = false;
    },
    get settling() {
      return flipT >= 0 || pop.nameplate >= 0 || pop.touch >= 0 || monitor.booting;
    },
    setAccent(color) {
      matMaterial.color.set(color);
      chair.setAccent(color);
    },
    setSlot,
    setClutterVisible(visible) {
      if (visible === clutterShown) return false;
      clutterShown = visible;
      if (clutter) clutter.group.visible = visible;
      return true;
    },
    setLamp(level) {
      const l = Math.min(1, Math.max(0, level));
      if (Math.abs(l - lampLevel) < 0.002) return;
      lampLevel = l;
      cues.setAmbientLamp(l);
    },
    ambient(dt, t, motion = 'full') {
      info.update(dt);
      cues.update(dt, t, motion);
      monitor.tickPower(dt);
      if (flipT >= 0) {
        flipT += dt;
        const k = flipT / NAMEPLATE_FLIP_SECONDS;
        nameplateFlip(k, flipPose);
        plateMesh.rotation.z = PLATE_TILT - flipPose.angle;
        plateMesh.position.y = PLATE_Y + flipPose.lift;
        if (flipPose.swapped && pendingPlate) {
          drawNameplate(plate.canvas, pendingPlate.name, pendingPlate.role, pendingPlate.color);
          (plate.texture as CanvasTexture).needsUpdate = true;
          pendingPlate = null;
        }
        if (k >= 1) {
          flipT = -1;
          plateMesh.rotation.z = PLATE_TILT;
          plateMesh.position.y = PLATE_Y;
        }
      }
      if (pop.nameplate >= 0) {
        pop.nameplate += dt;
        const k = pop.nameplate / UNPACK_POP_SECONDS;
        plateMesh.scale.setScalar(k >= 1 ? 1 : Math.max(0.001, popScale(k)));
        if (k >= 1) pop.nameplate = -1;
      }
      if (pop.touch >= 0) {
        pop.touch += dt;
        const k = pop.touch / UNPACK_POP_SECONDS;
        const s = k >= 1 ? 1 : Math.max(0.001, popScale(k));
        touch?.group.scale.setScalar(s);
        clutter?.group.scale.setScalar(s);
        if (k >= 1) pop.touch = -1;
      }
      // the desk fan turns slowly while motion is allowed (and stands still otherwise)
      const blades = clutter?.blades;
      if (blades && clutterShown && motion === 'full') {
        blades.rotation.x = (t * 5.2) % (Math.PI * 2);
        blades.updateMatrix();
      }
      if (!touch) return;
      touch.steam.forEach((s, i) => {
        const k = (t * 0.45 + i * 0.5) % 1;
        s.position.y = 0.1 + k * 0.22;
        s.position.x = Math.sin(t * 1.6 + i * 2) * 0.012;
        s.scale.setScalar(0.04 + k * 0.07);
        (s.material as SpriteMaterial).opacity = 0.5 * Math.sin(k * Math.PI);
      });
    },
    dispose() {
      touch?.dispose();
      if (clutter) disposeObject(clutter.group);
      cues.dispose();
      info.dispose();
      monitor.dispose();
      plate.texture.dispose();
      plateFront.dispose();
      matMaterial.dispose();
      lampDiscMaterial.dispose();
      lampDisc.geometry.dispose();
      disposeObject(group);
    },
  };
}

let puffTexture: CanvasTexture | null = null;

function buildTouch(
  kit: EnvironmentKit | null,
  index: number,
): { group: Group; steam: Sprite[]; dispose: () => void } {
  const group = new Group();
  const steam: Sprite[] = [];
  const owned: { dispose(): void }[] = [];
  const kind = ((index % 8) + 8) % 8;

  const model = (defId: string, fallback: () => void, yaw = 0): void => {
    const placed = kit?.make(defId) ?? null;
    if (placed) {
      placed.group.rotation.y = yaw;
      group.add(placed.group);
    } else fallback();
  };
  const addSteam = (y: number): void => {
    puffTexture ??= makePuffTexture();
    for (let i = 0; i < 2; i++) {
      const s = new Sprite(
        new SpriteMaterial({ map: puffTexture, transparent: true, opacity: 0, depthWrite: false }),
      );
      s.position.y = y;
      s.userData.noAO = true;
      group.add(s);
      steam.push(s);
      owned.push(s.material);
    }
  };

  switch (kind) {
    case 0:
      model('plantSmall1', () => ball(group, 0.07, SURFACE.leafLight, 0, 0.1, 0), Math.PI * 0.25);
      break;
    case 1: {
      cyl(group, 0.055, 0.05, 0.09, SURFACE.paper, 0, 0.045, 0);
      cyl(group, 0.048, 0.048, 0.01, '#8A5A3B', 0, 0.085, 0);
      const handle = new Mesh(
        sharedGeometry('mug-handle', () => new TorusGeometry(0.03, 0.009, 6, 12)),
        flat(SURFACE.paper),
      );
      handle.position.set(0.058, 0.048, 0);
      group.add(handle);
      addSteam(0.1);
      break;
    }
    case 2: {
      const frame = new Group();
      frame.rotation.y = Math.PI / 2 + 0.15;
      frame.rotation.x = -0.15;
      box(frame, 0.16, 0.2, 0.02, SURFACE.deskDark, 0, 0.1, 0);
      const photoTex = makeArtTexture(0);
      owned.push(photoTex);
      const photo = new Mesh(
        sharedGeometry('photo-plane', () => new PlaneGeometry(0.13, 0.17)),
        new MeshBasicMaterial({ map: photoTex }),
      );
      owned.push(photo.material as MeshBasicMaterial);
      photo.position.set(0, 0.1, 0.0115);
      frame.add(photo);
      group.add(frame);
      break;
    }
    case 3:
      for (let i = 0; i < 3; i++) {
        const note = box(
          group,
          0.1,
          0.012 + i * 0.012,
          0.1,
          i === 1 ? '#FFD0DC' : SURFACE.sticky,
          i * 0.012,
          0.006 + i * 0.006,
          i * -0.014,
        );
        note.rotation.y = 0.2 - i * 0.18;
      }
      break;
    case 4:
      model('plantSmall2', () => ball(group, 0.06, SURFACE.leafDark, 0, 0.1, 0));
      break;
    case 5:
      cyl(group, 0.07, 0.04, 0.05, SURFACE.paper, 0, 0.03, 0);
      cyl(group, 0.09, 0.09, 0.01, SURFACE.paper, 0, 0.005, 0);
      cyl(group, 0.058, 0.058, 0.008, '#C98A5A', 0, 0.052, 0);
      addSteam(0.07);
      break;
    case 6: {
      cyl(group, 0.05, 0.045, 0.1, SURFACE.filingCabinet, 0, 0.05, 0);
      const colors = ['#E5484D', '#F5A623', '#3FA7D6', '#3DB87A'];
      colors.forEach((c, i) => {
        const pencil = box(
          group,
          0.012,
          0.15,
          0.012,
          c,
          Math.sin(i * 1.6) * 0.02,
          0.15,
          Math.cos(i * 1.6) * 0.02,
        );
        pencil.rotation.z = (i - 1.5) * 0.12;
      });
      break;
    }
    default:
      model('books', () => box(group, 0.15, 0.1, 0.1, '#E7A59A', 0, 0.05, 0), Math.PI * 0.1);
  }
  return {
    group,
    steam,
    dispose() {
      group.removeFromParent();
      for (const o of owned) o.dispose();
      disposeObject(group);
    },
  };
}

/** How brightly the globe glows from inside at full night (emissive, over its own map) */
const GLOBE_GLOW = 0.42;

export class Globe {
  readonly group = new Group();
  private readonly sphere: Mesh;
  private speed = 0.1;
  private target = 0.1;
  private extra = 0;
  private readonly map = makeGlobeTexture();

  constructor() {
    cyl(this.group, 0.2, 0.24, 0.04, SURFACE.deskDark, 0, 0.02, 0);
    cyl(this.group, 0.03, 0.04, 0.5, SURFACE.deskDark, 0, 0.27, 0, 8);
    const tilt = new Group();
    tilt.position.y = 0.72;
    tilt.rotation.z = 0.4;
    this.group.add(tilt);
    const skin = toonMaterial('#FFFFFF', { map: this.map, unique: true });
    // an illuminated globe
    skin.emissiveMap = this.map;
    skin.emissive.setRGB(0, 0, 0);
    this.sphere = new Mesh(new SphereGeometry(0.27, 24, 16), skin);
    this.sphere.castShadow = true;
    tilt.add(this.sphere);
    const ring = new Mesh(new TorusGeometry(0.3, 0.012, 6, 24), flat('#E8C547'));
    ring.rotation.y = Math.PI / 2;
    tilt.add(ring);
    cyl(tilt, 0.012, 0.012, 0.74, '#E8C547', 0, 0, 0, 6);
    addOutline(this.sphere, PROP_OUTLINE);
  }

  setPosition(x: number, z: number): void {
    this.group.position.set(x, 0, z);
  }

  setSpinning(on: boolean): void {
    this.target = on ? 1.1 : 0.1;
  }

  setLamp(level: number): void {
    const k = GLOBE_GLOW * Math.min(1, Math.max(0, level));
    (this.sphere.material as MeshToonMaterial).emissive.setRGB(k, k * 0.92, k * 0.78);
  }

  /** A click: spin it up (with reduced motion, turn it a quarter and stop) */
  kick(reduced: boolean): void {
    if (reduced) this.sphere.rotation.y += GLOBE.quarter;
    else this.extra = globeKick(this.extra);
  }

  get kicked(): boolean {
    return !globeSettled(this.extra);
  }

  update(dt: number): void {
    this.speed += (this.target - this.speed) * Math.min(1, dt * 2);
    this.extra = globeSettled(this.extra) ? 0 : decay(this.extra, dt, GLOBE.friction);
    this.sphere.rotation.y += (this.speed + this.extra) * dt;
  }

  dispose(): void {
    this.map.dispose();
    (this.sphere.material as Material).dispose();
    this.sphere.geometry.dispose();
    this.group.removeFromParent();
  }
}
