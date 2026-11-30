import {
  BoxGeometry,
  Color,
  CanvasTexture,
  DataTexture,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Path,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Texture,
  Vector3,
  Float32BufferAttribute,
  MeshToonMaterial,
  SRGBColorSpace,
  type BufferAttribute,
  type BufferGeometry,
  type InterleavedBufferAttribute,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RoomTheme, ThemeId } from '@shared/roomStyle/themes';
import { POD_TABLE_LAMP, rotateY, type FurnitureItem, type FurnitureKind, type OfficeLayout } from './deskLayout';
import type { EnvironmentKit, PlacedModel } from './environment';
import { THEME } from './furnitureDefs';
import { WALL_HEIGHT, WALL_THICKNESS } from './layout';
import { BeanJar } from './BeanJar';
import { addOutline, PROP_OUTLINE } from './style/outline';
import { glowMaterial, toonMaterial } from './style/toon';
import { SURFACE } from '../../shared/theme/sceneTokens';
import { ball, box, cyl, disposeObject, flat } from './furniture';
import {
  DOOR_HEIGHT,
  WAINSCOT_HEIGHT,
  WINDOW_WIDTH,
  WINDOW_Y0,
  WINDOW_Y1,
  wallOpenings,
  wallRuns,
} from './wallTrim';
import { clockFaceMaterial } from './clockFace';
import { floorMetres, makeFloorPattern, makeWallTexture } from './themePaint';
import { makeParquetPanels } from './floorPanels';
import { ThemeDetail, type DetailLevel } from './themeDetail/ThemeDetail';
import { doormatTexture, rugWeaveTexture } from './decor/fabric';
import { dressCoatRack } from './decor/coatRack';
import { buildWallFixtures } from './decor/wallFixtures';
import { GlassSheen } from './decor/glassSheen';
import type { Glow } from './themeDetail/parts';
import {
  makeArtTexture,
  makeClockTexture,
  makeCorkTexture,
  updateCorkTexture,
  makeFloorTexture,
  makeSignTexture,
  makeWhiteboardTexture,
  type SignIcon,
} from './textures';

export { WINDOW_Y0, WINDOW_Y1, WINDOW_WIDTH };
const JAR_OFFSET = { x: 0.05, z: -0.04 };
const POD_RUG_SHADES = [
  { h: -0.04, s: 1.0, l: -0.07 },
  { h: 0.045, s: 0.85, l: 0.04 },
] as const;
const AREA_RUG = {
  corner: 0.14,
  border: 0.17,
  stripe: 0.065,
  height: 0.014,
  metresPerRepeat: 1.2,
} as const;
const RUG_BORDER = { l: -0.085, s: 1.08 } as const;
type PodRugShade = (typeof POD_RUG_SHADES)[number];
const DARK_AREA_RUG = { from: 0.5, to: 0.36, mix: 0.5, desat: 0.45 } as const;
export const GUARD_MAT = {
  w: 0.7,
  h: 0.012,
  d: 0.42,
  colour: '#FFFFFF',
  fringe: 0.035,
  tassels: 9,
  fringeColour: '#F1E8D6',
} as const;

let white: DataTexture | null = null;
function whiteTexture(): DataTexture {
  if (!white) {
    white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.colorSpace = SRGBColorSpace;
    white.userData.crewKeep = true;
    white.needsUpdate = true;
  }
  return white;
}

function wallUvGeometry(
  source: BufferGeometry,
  at: Vector3,
  along: 'x' | 'z',
  length: number,
): BufferGeometry {
  const g = source.clone();
  const position = g.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const a = (along === 'x' ? position.getX(i) + at.x : position.getZ(i) + at.z) / length;
    const v = (position.getY(i) + at.y) / WALL_HEIGHT;
    uv[i * 2] = a;
    uv[i * 2 + 1] = v;
  }
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return g;
}

export interface UtilityTarget {
  id: string;
  kind: FurnitureKind;
  label: string;
  object: Object3D;
}

export class Room {
  readonly group = new Group();
  /** Inbox, review desk, whiteboard, filing cabinet, coffee machine, guard post */
  readonly utilities: UtilityTarget[] = [];
  whiteboardFace: Mesh | null = null;
  private corkMap: CanvasTexture | null = null;
  private corkNotesNow: readonly string[] | null = null;
  private corkTagNow: string | null = null;

  private readonly sway: {
    node: Object3D;
    phase: number;
    baseX: number;
    baseZ: number;
    root: Object3D;
    extra: number;
  }[] = [];
  private clockExtra = 0;
  private brewFx: { steam: Mesh[]; coffee: Mesh; base: Vector3 } | null = null;
  private readonly clockHands: { hour: Object3D; minute: Object3D } | null;
  private lastClockMinute = -1;
  private coffee: { liquid: Mesh; top: number } | null = null;
  private beanJar: BeanJar | null = null;
  private readonly textures: Texture[] = [];

  private readonly mats = {
    wallA: toonMaterial(SURFACE.wallA, { map: whiteTexture(), unique: true }),
    wallB: toonMaterial(SURFACE.wallB, { map: whiteTexture(), unique: true }),
    wainscot: toonMaterial(SURFACE.wainscot, { unique: true }),
    floorEdge: toonMaterial(SURFACE.floorEdge, { unique: true }),
    floorTop: null as MeshToonMaterial | null,
    // the two rugs of the room (the round one under the globe, the long one under the inbox)
    rugBody: null as MeshToonMaterial | null,
    rugStripe: toonMaterial('#F6EBD8', { unique: true }),
  };
  private floorTexture: Texture | null = null;
  private readonly podRugs: { mat: MeshToonMaterial; shade: PodRugShade }[] = [];
  /** The fields of the area rugs */
  private readonly areaFields: { mat: MeshToonMaterial; shade: PodRugShade | null }[] = [];
  private readonly floorTone = new Color(THEME.floor.tint);
  private readonly rugBorders: { mat: MeshToonMaterial; of: MeshToonMaterial }[] = [];
  private murals: { a: Texture | null; b: Texture | null } = { a: null, b: null };
  private themeId: ThemeId | null = null;
  private readonly detail: ThemeDetail;
  private readonly sheen: GlassSheen;

  constructor(
    readonly layout: OfficeLayout,
    private readonly kit: EnvironmentKit | null,
    glass: MeshBasicMaterial,
  ) {
    this.group.name = 'Room';
    this.sheen = new GlassSheen(layout.windows);
    this.buildFloor();
    this.buildWalls(glass);
    this.buildWainscot();

    let clock: { hour: Object3D; minute: Object3D } | null = null;
    for (const item of layout.furniture) {
      switch (item.kind) {
        case 'rug':
          this.buildRug(item);
          break;
        case 'whiteboard':
          this.buildWhiteboard(item);
          break;
        case 'filingCabinet':
          this.buildFilingCabinet(item);
          break;
        case 'inbox':
          this.buildTable(item, 'INBOX', SURFACE.inboxSign, '#5A3A00', 'tray', 'inbox');
          break;
        case 'reviewDesk':
          this.buildTable(item, 'REVIEW', SURFACE.reviewSign, '#1E4A38', 'check', 'review');
          break;
        case 'plant':
          this.buildPlant(item);
          break;
        case 'shelf':
          this.buildShelf(item);
          break;
        case 'coffeeCounter':
          this.buildCoffeeCounter(item);
          break;
        case 'coffeeStool':
          this.place('coffeeStool', item, 0);
          break;
        case 'sofa':
          if (item.id.startsWith('pillow')) this.buildPillow(item);
          else this.place('sofa', item, 0);
          break;
        case 'coffeeTable':
          this.buildCoffeeTable(item);
          break;
        case 'beanbag':
          this.place('beanbag', item, 0);
          break;
        case 'windowSeat':
          this.place('benchCushion', item, 0);
          break;
        case 'box':
          this.place('box', item, 0.4);
          break;
        case 'coatRack':
          {
            const rack = this.place('coatRack', item, 0);
            if (rack) dressCoatRack(rack.group, this.group);
          }
          break;
        case 'floorLamp':
          this.place('floorLamp', item, Math.PI * 0.25);
          break;
        case 'bin':
          this.place('bin', item, 0);
          break;
        case 'guardPost':
          this.buildGuardPost(item, 'guard');
          break;
        case 'corkboard':
          this.buildCorkboard(item);
          break;
        case 'clock':
          clock = this.buildClock(item);
          break;
        case 'wallArt':
          this.buildArt(item);
          break;
        case 'mailSlot':
          this.buildMailSlot(item);
          break;
        case 'globe':
          break; // a Globe object, so it can spin
      }
    }
    this.clockHands = clock;
    this.buildGuardMat();
    // the switch, thermostat and outlets on the walls
    const fixtures = buildWallFixtures(layout);
    if (fixtures) this.group.add(fixtures);
    if (this.sheen.mesh) this.group.add(this.sheen.mesh);

    mergeStatic(this.group);
    this.detail = new ThemeDetail(layout, this.mats);
    this.group.add(this.detail.group);
    // Everything that does not animate is frozen. The sway nodes and clock hands keep updating.
    this.group.updateMatrixWorld(true);
    const live = new Set<Object3D>();
    for (const s of this.sway) live.add(s.node);
    if (clock) {
      live.add(clock.hour);
      live.add(clock.minute);
    }
    this.group.traverse((o) => {
      if (!live.has(o)) o.matrixAutoUpdate = false;
    });
  }

  update(t: number, now: Date, reducedMotion: boolean): void {
    for (const s of this.sway) {
      if (reducedMotion && s.extra === 0) continue;
      const a = reducedMotion
        ? 0
        : Math.sin((t / 4) * Math.PI * 2 + s.phase) * ((1.5 * Math.PI) / 180);
      s.node.rotation.set(s.baseX + a + s.extra, 0, s.baseZ + a * 0.7 + s.extra * 0.8);
    }
    this.beanJar?.update(t, reducedMotion);
    const minute = now.getHours() * 60 + now.getMinutes();
    if (this.clockHands && (minute !== this.lastClockMinute || this.clockExtra !== 0)) {
      this.lastClockMinute = this.clockExtra !== 0 ? -1 : minute;
      this.clockHands.minute.rotation.z = -(now.getMinutes() / 60) * Math.PI * 2 - this.clockExtra;
      this.clockHands.hour.rotation.z =
        -(((now.getHours() % 12) + now.getMinutes() / 60) / 12) * Math.PI * 2 -
        this.clockExtra / 12;
    }
  }

  // lean the plant that holds this object (a mesh somewhere in it) by this extra angle, or let it
  // go with 0.
  rustle(object: Object3D, angle: number): boolean {
    for (const s of this.sway) {
      let inside = false;
      for (let o: Object3D | null = object; o; o = o.parent)
        if (o === s.root) {
          inside = true;
          break;
        }
      if (inside) {
        s.extra = angle;
        return true;
      }
    }
    return false;
  }

  whirlClock(offset: number): void {
    this.clockExtra = offset;
  }

  get hasClock(): boolean {
    return this.clockHands !== null;
  }

  brew(steam: number, fill: number, t: number): void {
    const fx = this.brewFx;
    if (!fx) return;
    fx.coffee.visible = fill > 0.02;
    fx.coffee.scale.setScalar(0.4 + 0.6 * fill);
    fx.steam.forEach((puff, i) => {
      if (steam <= 0.01) {
        puff.visible = false;
        return;
      }
      const phase = (t * 0.45 + i / fx.steam.length) % 1;
      puff.visible = true;
      puff.position.set(
        fx.base.x + Math.sin(t * 1.6 + i * 2.1) * 0.025 * phase,
        fx.base.y + phase * 0.4,
        fx.base.z,
      );
      puff.scale.setScalar((0.45 + phase * 0.9) * (0.5 + 0.5 * steam));
      (puff.material as MeshBasicMaterial).opacity = Math.sin(phase * Math.PI) * 0.55 * steam;
    });
  }

  setBeanFill(fill: number): void {
    this.beanJar?.setFill(fill);
  }

  pulseBeanJar(strength?: number): void {
    this.beanJar?.pulse(strength);
  }

  get beanJarGlowing(): boolean {
    return this.beanJar?.animating ?? false;
  }

  beanJarMouth(out: Vector3): boolean {
    if (!this.beanJar) return false;
    this.beanJar.mouthWorld(out);
    return true;
  }

  get beansInJar(): number {
    return this.beanJar?.beansShown ?? 0;
  }

  setTheme(theme: RoomTheme): void {
    if (this.themeId === theme.id) return;
    this.themeId = theme.id;
    // the detail paints the surfaces it draws itself and builds the shell; the room paints the rest
    // as it always did
    const done = this.detail.setTheme(theme);
    if (done.wallA) this.dropMural('a');
    else this.paintWall('a', this.mats.wallA, theme.wallA, this.layout.depth);
    if (done.wallB) this.dropMural('b');
    else this.paintWall('b', this.mats.wallB, theme.wallB, this.layout.width);
    this.mats.wainscot.color.set(theme.wainscot);
    this.mats.floorEdge.color.set(theme.floor.edge);
    this.floorTone.set(theme.floor.color);
    this.mats.rugBody?.color.set(theme.rug.body);
    if (this.mats.rugBody) this.tintPodRugs(this.mats.rugBody.color);
    this.mats.rugStripe.color.set(theme.rug.stripe);
    if (done.floor) this.dropFloor();
    else this.paintFloor(theme.floor);
  }

  get outline(): ThemeDetail['outline'] {
    return this.detail.outline;
  }

  setDetailLevel(level: DetailLevel): void {
    this.detail.setDetail(level);
  }

  setLampLevel(level: number): void {
    this.detail.setLamp(level);
    this.sheen.setLamp(level);
  }

  get themeGlows(): readonly Glow[] {
    return this.detail.glows;
  }

  private dropMural(which: 'a' | 'b'): void {
    this.murals[which]?.dispose();
    this.murals[which] = null;
  }

  private dropFloor(): void {
    this.floorTexture?.dispose();
    this.floorTexture = null;
  }

  private paintWall(
    which: 'a' | 'b',
    mat: MeshToonMaterial,
    look: RoomTheme['wallA'],
    length: number,
  ): void {
    const tex = makeWallTexture(look, length, WALL_HEIGHT, which);
    this.murals[which]?.dispose();
    this.murals[which] = tex;
    mat.map = tex ?? whiteTexture();
    // a mural carries its own colours; a plain wall is its colour
    mat.color.set(tex ? '#FFFFFF' : look.color);
    mat.needsUpdate = true;
  }

  private paintFloor(look: RoomTheme['floor']): void {
    const mat = this.mats.floorTop;
    if (!mat) return;
    const { width: W, depth: D } = this.layout;
    let tex: Texture;
    let color = look.color;
    if (look.pattern === 'parquet') {
      const painted = this.kit?.paint(THEME.floor.texture) ?? null;
      if (painted) {
        tex = makeParquetPanels(painted, 'floor');
        tex.repeat.set(W / THEME.floor.metersPerRepeat, D / THEME.floor.metersPerRepeat);
      } else {
        tex = makeFloorTexture();
        tex.repeat.set(W / 4, D / 4);
        color = '#FFFFFF';
      }
    } else {
      const pattern = makeFloorPattern(look) ?? makeFloorTexture();
      const metres = floorMetres(look);
      pattern.repeat.set(W / metres, D / metres);
      tex = pattern;
      color = '#FFFFFF';
    }
    this.floorTexture?.dispose();
    this.floorTexture = tex;
    mat.map = tex;
    mat.color.set(color);
    mat.needsUpdate = true;
  }

  /** how full the coffee pot looks (0 = empty, 1 = full): the pot shows the user's usage */
  setCoffeeLevel(level: number): void {
    if (!this.coffee) return;
    const k = Math.min(1, Math.max(0.05, level));
    this.coffee.liquid.scale.y = k;
    this.coffee.liquid.position.y = this.coffee.top * (0.5 * k) - this.coffee.top * 0.0;
  }

  dispose(): void {
    this.detail.dispose();
    this.sheen.dispose();
    this.beanJar?.dispose();
    this.beanJar = null;
    for (const t of this.textures) t.dispose();
    this.murals.a?.dispose();
    this.murals.b?.dispose();
    this.floorTexture?.dispose();
    disposeObject(this.group);
    this.group.removeFromParent();
  }

  private buildFloor(): void {
    const { width: W, depth: D } = this.layout;
    const side = this.mats.floorEdge;
    const painted = this.kit?.paint(THEME.floor.texture) ?? null;
    let top: MeshToonMaterial;
    if (painted) {
      const tex = makeParquetPanels(painted, 'floor');
      tex.repeat.set(W / THEME.floor.metersPerRepeat, D / THEME.floor.metersPerRepeat);
      this.floorTexture = tex;
      top = toonMaterial(THEME.floor.tint, { map: tex, unique: true });
    } else {
      const tex = makeFloorTexture();
      tex.repeat.set(W / 4, D / 4);
      this.floorTexture = tex;
      top = toonMaterial('#FFFFFF', { map: tex, unique: true });
    }
    this.mats.floorTop = top;
    const slab = box(
      this.group,
      W,
      0.2,
      D,
      [side, side, top, side, side, side],
      W / 2,
      -0.1,
      D / 2,
    );
    slab.castShadow = false;
    slab.userData.keep = true;
  }

  private wallBox(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    color: string | Material,
    wall: 'x0' | 'z0' | null = null,
  ): void {
    if (x1 - x0 <= 1e-4 || y1 - y0 <= 1e-4 || z1 - z0 <= 1e-4) return;
    const m = box(
      this.group,
      x1 - x0,
      y1 - y0,
      z1 - z0,
      color,
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      (z0 + z1) / 2,
    );
    m.castShadow = false; // walls never cast: the key light comes through them
    // a wall box gets UVs over the WHOLE wall (u along it, v up it)
    if (wall) {
      const length = wall === 'z0' ? this.layout.width : this.layout.depth;
      m.geometry = wallUvGeometry(m.geometry, m.position, wall === 'z0' ? 'x' : 'z', length);
    }
  }

  private buildWalls(glass: MeshBasicMaterial): void {
    const { width: W, depth: D, windows, door } = this.layout;
    const t = WALL_THICKNESS;
    const h = WALL_HEIGHT;
    glass.side = DoubleSide;

    const holesA = [
      ...windows.map((zc) => ({
        from: zc - WINDOW_WIDTH / 2,
        to: zc + WINDOW_WIDTH / 2,
        y0: WINDOW_Y0,
        y1: WINDOW_Y1,
      })),
      ...wallOpenings(this.layout, 'x0').map((o) => ({ ...o, y0: 0, y1: DOOR_HEIGHT })),
    ].sort((a, b) => a.from - b.from);
    let z = -t;
    for (const hole of holesA) {
      this.wallBox(-t, 0, 0, h, z, hole.from, this.mats.wallA, 'x0');
      if (hole.y0 > 0) this.wallBox(-t, 0, 0, hole.y0, hole.from, hole.to, this.mats.wallA, 'x0');
      this.wallBox(-t, 0, hole.y1, h, hole.from, hole.to, this.mats.wallA, 'x0');
      z = hole.to;
    }
    for (const zc of windows) this.buildWindow(zc, glass);
    this.wallBox(-t, 0, 0, h, z, D, this.mats.wallA, 'x0');

    // z = 0 wall, with the door gap and the side doors the room has.
    const holesB = wallOpenings(this.layout, 'z0');
    let x = -t;
    for (const hole of holesB) {
      this.wallBox(x, hole.from, 0, h, -t, 0, this.mats.wallB, 'z0');
      this.wallBox(hole.from, hole.to, DOOR_HEIGHT, h, -t, 0, this.mats.wallB, 'z0');
      x = hole.to;
    }
    this.wallBox(x, W, 0, h, -t, 0, this.mats.wallB, 'z0');
    this.buildDoor(door.x);
    // (the cap along the top of both walls, the skirting, the rails and the casings are the theme's
  }

  private buildWindow(zc: number, glass: MeshBasicMaterial): void {
    const w = WINDOW_WIDTH;
    const y0 = WINDOW_Y0;
    const y1 = WINDOW_Y1;
    const pane = new Mesh(new PlaneGeometry(w, y1 - y0), glass);
    pane.rotation.y = Math.PI / 2;
    pane.position.set(-0.03, (y0 + y1) / 2, zc);
    pane.userData.keep = true;
    pane.userData.noAO = true;
    this.group.add(pane);
    const plant = this.kit?.make('smallPlant') ?? null;
    if (plant) {
      plant.group.position.set(0.1, y0, zc + w * 0.28);
      this.group.add(plant.group);
    } else {
      ball(this.group, 0.07, SURFACE.leafLight, 0.1, y0 + 0.1, zc + w * 0.28);
    }
  }

  private buildDoor(x: number): void {
    const t = WALL_THICKNESS;
    const door = this.kit?.make('door') ?? null;
    if (door) {
      door.group.position.set(x, 0, -t / 2);
      this.group.add(door.group);
    } else {
      box(this.group, this.layout.door.w, DOOR_HEIGHT, 0.06, '#E7C9A0', x, DOOR_HEIGHT / 2, -t / 2);
    }
    // Door mat inside.
    box(this.group, 0.8, 0.012, 0.42, '#C9B093', x, 0.006, 0.3).castShadow = false;
  }

  private buildWainscot(): void {
    const { width: W, depth: D } = this.layout;
    const tile = (alongX: boolean, from: number, to: number): void => {
      const len = to - from;
      if (len < 0.05) return;
      const count = Math.max(1, Math.round(len / 0.75));
      const step = len / count;
      for (let i = 0; i < count; i++) {
        const c = from + (i + 0.5) * step;
        const placed = this.kit?.make('wainscot') ?? null;
        if (placed) {
          // the tile's own material is swapped for the room's panelling material, so a theme can
          // recolour it
          placed.group.traverse((o) => {
            const mesh = o as Mesh;
            if (mesh.isMesh) mesh.material = this.mats.wainscot;
          });
          // Stretch each tile to fill its slot exactly.
          placed.group.scale.set(step / 0.75, 1, 1);
          if (alongX) placed.group.position.set(c, 0, 0.03);
          else {
            placed.group.rotation.y = Math.PI / 2;
            placed.group.position.set(0.03, 0, c);
          }
          this.group.add(placed.group);
        } else if (alongX) {
          box(
            this.group,
            step,
            WAINSCOT_HEIGHT,
            0.05,
            this.mats.wainscot,
            c,
            WAINSCOT_HEIGHT / 2,
            0.025,
          );
        } else {
          box(
            this.group,
            0.05,
            WAINSCOT_HEIGHT,
            step,
            this.mats.wainscot,
            0.025,
            WAINSCOT_HEIGHT / 2,
            c,
          );
        }
      }
    };
    for (const run of wallRuns(0.05, W, wallOpenings(this.layout, 'z0'), 0))
      tile(true, run.from, run.to);
    for (const run of wallRuns(0.05, D, wallOpenings(this.layout, 'x0'), 0))
      tile(false, run.from, run.to);
    // (the rails, the skirting and the door casings are the theme's
  }

  // Put a def's model at an item's position (with the item's yaw plus `extraYaw`).
  private place(role: string, item: FurnitureItem, extraYaw: number, lift = 0): PlacedModel | null {
    const placed = this.kit?.make(role) ?? null;
    if (!placed) return null;
    placed.group.position.set(item.position.x, lift, item.position.z);
    placed.group.rotation.y = item.yaw + extraYaw;
    if (item.scale !== 1) placed.group.scale.setScalar(item.scale);
    this.group.add(placed.group);
    return placed;
  }

  private utility(id: string, kind: FurnitureKind, label: string, object: Object3D): void {
    object.userData.keep = true;
    object.userData.utility = id;
    this.utilities.push({ id, kind, label, object });
  }

  private dressRug(root: Object3D, pod: number | null = null): void {
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const own = mesh.material as MeshToonMaterial;
      if (own.map) {
        this.mats.rugBody ??= toonMaterial(own.color.getHex(), { map: rugWeaveTexture(), unique: true });
        mesh.material = pod !== null ? this.podRugMaterial(pod) : this.mats.rugBody;
      } else mesh.material = this.mats.rugStripe;
    });
  }

  private tintPodRugs(body: Color): void {
    const hsl = { h: 0, s: 0, l: 0 };
    for (const r of this.podRugs) {
      body.getHSL(hsl);
      r.mat.color.setHSL(
        (hsl.h + r.shade.h + 1) % 1,
        Math.min(1, hsl.s * r.shade.s),
        Math.min(0.92, Math.max(0.08, hsl.l + r.shade.l)),
      );
    }
    const floor = { h: 0, s: 0, l: 0 };
    this.floorTone.getHSL(floor);
    for (const f of this.areaFields) {
      body.getHSL(hsl);
      let { h, s, l } = hsl;
      if (f.shade) {
        h = (h + f.shade.h + 1) % 1;
        s = Math.min(1, s * f.shade.s);
        l = Math.min(0.92, Math.max(0.08, l + f.shade.l));
      }
      // (judged on the room's rug, so the pods of one room are lifted alike and keep their shades
      // apart)
      const dark = (DARK_AREA_RUG.from - hsl.l) / (DARK_AREA_RUG.from - DARK_AREA_RUG.to);
      const t = Math.min(1, Math.max(0, dark));
      const k = t * t * (3 - 2 * t);
      l += (floor.l - l) * DARK_AREA_RUG.mix * k;
      s *= 1 - DARK_AREA_RUG.desat * k;
      f.mat.color.setHSL(h, s, l);
    }
    for (const b of this.rugBorders) {
      b.of.color.getHSL(hsl);
      b.mat.color.setHSL(
        hsl.h,
        Math.min(1, hsl.s * RUG_BORDER.s),
        Math.max(0.05, hsl.l + RUG_BORDER.l),
      );
    }
  }

  private rugBodyMaterial(): MeshToonMaterial {
    this.mats.rugBody ??= toonMaterial(SURFACE.rugMain, { map: rugWeaveTexture(), unique: true });
    return this.mats.rugBody;
  }

  private podRugMaterial(pod: number): MeshToonMaterial {
    const body = this.rugBodyMaterial();
    const shade = POD_RUG_SHADES[(pod - 1) % POD_RUG_SHADES.length] ?? POD_RUG_SHADES[0];
    const mat = toonMaterial(body.color.getHex(), { map: rugWeaveTexture(), unique: true });
    this.podRugs.push({ mat, shade });
    this.tintPodRugs(body.color);
    return mat;
  }

  private buildRug(item: FurnitureItem): void {
    const podMatch = /^pod-rug-(\d+)$/.exec(item.id);
    const pod = podMatch ? Number(podMatch[1]) : null;
    if (item.extent) {
      this.buildAreaRug(item, pod);
      return;
    }
    const placed = this.place(item.variant === 1 ? 'mailRug' : 'rug', item, 0);
    if (placed) {
      this.dressRug(placed.group, pod);
      return;
    }
    if (item.variant === 1) return; // the mail rug has no placeholder
    const r = item.radius ?? 1.7;
    const rug = cyl(
      this.group,
      r,
      r,
      0.012,
      SURFACE.rugMain,
      item.position.x,
      0.006,
      item.position.z,
      40,
    );
    cyl(
      this.group,
      r - 0.2,
      r - 0.2,
      0.014,
      SURFACE.rugBorder,
      item.position.x,
      0.007,
      item.position.z,
      40,
    );
    rug.castShadow = false;
  }

  private buildAreaRug(item: FurnitureItem, pod: number | null): void {
    const { w, d } = item.extent ?? { w: 2, d: 2 };
    const body = new ExtrudeGeometry(roundedRect(w, d, AREA_RUG.corner), {
      depth: AREA_RUG.height,
      bevelEnabled: false,
      curveSegments: 10,
    });
    body.clearGroups();
    // (the weave repeats every 1.2 m, like on the round rugs)
    const uv = body.getAttribute('uv');
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, uv.getX(i) / AREA_RUG.metresPerRepeat, uv.getY(i) / AREA_RUG.metresPerRepeat);
    body.rotateX(-Math.PI / 2);
    const shade = pod !== null ? (POD_RUG_SHADES[(pod - 1) % POD_RUG_SHADES.length] ?? null) : null;
    const field = toonMaterial(SURFACE.rugMain, { map: rugWeaveTexture(), unique: true });
    this.areaFields.push({ mat: field, shade });
    const rug = new Mesh(body, field);
    rug.position.set(item.position.x, 0, item.position.z);
    rug.castShadow = false;
    rug.receiveShadow = true;
    this.group.add(rug);

    // the border and the stripe inside it: two flat bands just over the top
    const edge = toonMaterial(field.color.getHex(), { map: rugWeaveTexture(), unique: true });
    this.rugBorders.push({ mat: edge, of: field });
    this.tintPodRugs(this.rugBodyMaterial().color);
    const band = (from: number, to: number, material: Material, lift: number): void => {
      const ring = roundedRect(w - 2 * from, d - 2 * from, Math.max(0.04, AREA_RUG.corner - from));
      ring.holes.push(
        roundedRect(w - 2 * to, d - 2 * to, Math.max(0.03, AREA_RUG.corner - to), true),
      );
      const g = new ShapeGeometry(ring, 10);
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, uv.getX(i) / AREA_RUG.metresPerRepeat, uv.getY(i) / AREA_RUG.metresPerRepeat);
      g.rotateX(-Math.PI / 2);
      const mesh = new Mesh(g, material);
      mesh.position.set(item.position.x, AREA_RUG.height + lift, item.position.z);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    band(0, AREA_RUG.border, edge, 0.001);
    band(AREA_RUG.border, AREA_RUG.border + AREA_RUG.stripe, this.mats.rugStripe, 0.0015);
  }

  private buildWhiteboard(item: FurnitureItem): void {
    const board = new Group();
    board.position.set(item.position.x, 1.5, item.position.z);
    box(board, 2.3, 1.2, 0.04, SURFACE.neutral, 0, 0, 0);
    const map = makeWhiteboardTexture();
    this.textures.push(map);
    const face = new Mesh(
      new PlaneGeometry(2.14, 1.04),
      toonMaterial('#FFFFFF', { map, unique: true }),
    );
    face.position.z = 0.022;
    face.userData.keep = true;
    board.add(face);
    box(board, 2.0, 0.04, 0.08, SURFACE.neutral, 0, -0.64, 0.04);
    box(board, 0.1, 0.03, 0.03, '#E5484D', -0.5, -0.61, 0.07);
    box(board, 0.1, 0.03, 0.03, '#3FA7D6', -0.35, -0.61, 0.07);
    addOutline(board, PROP_OUTLINE);
    this.group.add(board);
    this.whiteboardFace = face;
    this.utility('whiteboard', 'whiteboard', 'Whiteboard', board);
  }

  private buildFilingCabinet(item: FurnitureItem): void {
    const placed = this.place('filingCabinet', item, 0);
    let top = 0.95;
    if (placed) {
      this.utility('filing-cabinet', 'filingCabinet', 'Filing cabinet', placed.group);
      top = placed.size.y;
    } else {
      const cab = new Group();
      cab.position.set(item.position.x, 0, item.position.z);
      box(cab, 0.8, 0.95, 0.55, SURFACE.filingCabinet, 0, 0.475, 0);
      for (let i = 0; i < 3; i++) {
        const y = 0.17 + i * 0.29;
        box(cab, 0.7, 0.25, 0.02, '#C2D2E3', 0, y, 0.28);
        box(cab, 0.2, 0.03, 0.03, SURFACE.neutral, 0, y + 0.04, 0.3);
      }
      this.group.add(cab);
      this.utility('filing-cabinet', 'filingCabinet', 'Filing cabinet', cab);
    }
    // A little SHARED sign standing on top.
    this.sign(
      'SHARED',
      SURFACE.paper,
      '#3A4A60',
      null,
      item.position.x,
      top + 0.14,
      item.position.z + 0.05,
      0.42,
      0.16,
    );
  }

  private sign(
    text: string,
    bg: string,
    fg: string,
    icon: SignIcon,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    parent: Object3D = this.group,
  ): Mesh {
    const tex = makeSignTexture(text, bg, fg, icon);
    this.textures.push(tex);
    const plate = new Group();
    plate.position.set(x, y, z);
    box(plate, w + 0.03, h + 0.03, 0.02, SURFACE.deskDark, 0, 0, 0);
    const face = new Mesh(
      new PlaneGeometry(w, h),
      toonMaterial('#FFFFFF', { map: tex, unique: true }),
    );
    face.position.z = 0.0115;
    face.userData.keep = true;
    plate.add(face);
    parent.add(plate);
    return face;
  }

  private buildTable(
    item: FurnitureItem,
    text: string,
    signColor: string,
    ink: string,
    icon: SignIcon,
    id: string,
  ): void {
    const role = item.kind === 'reviewDesk' ? 'reviewDesk' : 'inbox';
    const placed = this.place(role, item, 0);
    const top = placed ? placed.size.y : 0.5;
    const holder = new Group();
    holder.position.set(item.position.x, top, item.position.z);
    // Tray with paper (inbox) or accent folders (review)
    const tray = new Group();
    tray.position.set(-0.25, 0, 0.0);
    box(tray, 0.36, 0.03, 0.26, '#B7A99A', 0, 0.015, 0);
    box(tray, 0.36, 0.06, 0.02, '#B7A99A', 0, 0.05, 0.12);
    box(tray, 0.36, 0.06, 0.02, '#B7A99A', 0, 0.05, -0.12);
    box(tray, 0.02, 0.06, 0.26, '#B7A99A', 0.17, 0.05, 0);
    box(tray, 0.02, 0.06, 0.26, '#B7A99A', -0.17, 0.05, 0);
    if (id === 'inbox') {
      for (let i = 0; i < 4; i++) {
        const e = box(
          tray,
          0.28,
          0.012,
          0.2,
          i % 2 ? SURFACE.paper : SURFACE.sticky,
          0,
          0.04 + i * 0.013,
          0,
        );
        e.rotation.y = (i - 1.5) * 0.12;
      }
    } else {
      const accents = ['#F28B82', '#74B9E8', '#7CC9A2', '#E8C547'];
      accents.slice(0, 3).forEach((c, i) => {
        const f = box(tray, 0.26, 0.012, 0.19, c, 0, 0.04 + i * 0.014, 0);
        f.rotation.y = (i - 1) * 0.18;
      });
    }
    holder.add(tray);
    box(holder, 0.14, 0.04, 0.1, SURFACE.paper, 0.22, 0.02, 0.12).rotation.y = 0.4;
    box(holder, 0.14, 0.04, 0.1, SURFACE.sticky, 0.32, 0.02, -0.1).rotation.y = -0.3;
    // Sign on two small posts at the back edge.
    for (const dx of [-0.16, 0.4]) box(holder, 0.03, 0.2, 0.025, SURFACE.deskDark, dx, 0.1, -0.28);
    this.sign(text, signColor, ink, icon, 0.12, 0.27, -0.28, 0.66, 0.25, holder);
    addOutline(tray, PROP_OUTLINE);
    this.group.add(holder);
    let tableObject: Object3D | null = placed ? placed.group : null;
    if (!placed) {
      // Placeholder table.
      const table = new Group();
      tableObject = table;
      table.position.set(item.position.x, 0, item.position.z);
      box(table, 1.2, 0.05, 0.75, SURFACE.deskTop, 0, 0.475, 0);
      for (const [dx, dz] of [
        [-0.55, -0.32],
        [0.55, -0.32],
        [-0.55, 0.32],
        [0.55, 0.32],
      ] as const) {
        box(table, 0.06, 0.45, 0.06, SURFACE.deskDark, dx, 0.225, dz);
      }
      this.group.add(table);
    }
    const label = text === 'INBOX' ? 'Inbox' : 'Review desk';
    this.utility(id, item.kind, label, holder);
    // The table itself is part of the target, so clicking anywhere on it works (not only the tray).
    if (tableObject) this.utility(id, item.kind, label, tableObject);
  }

  private buildPlant(item: FurnitureItem): void {
    const placed = this.place('plant', item, item.variant ? item.variant * 1.1 : 0);
    if (placed) {
      const leaves = placed.root.getObjectByName('plant');
      if (leaves) {
        leaves.userData.keep = true;
        this.sway.push({
          node: leaves,
          phase: (item.variant ?? 0) * 2.1,
          baseX: leaves.rotation.x,
          baseZ: leaves.rotation.z,
          root: placed.group,
          extra: 0,
        });
        this.utility('plant', item.kind, 'Plant', placed.group);
        // The leaves node must not be merged away; mark its meshes too
        leaves.traverse((o) => {
          o.userData.keep = true;
        });
      }
      return;
    }
    const plant = new Group();
    plant.position.set(item.position.x, 0, item.position.z);
    plant.scale.setScalar(item.scale);
    cyl(plant, 0.2, 0.15, 0.3, SURFACE.terracotta, 0, 0.15, 0, 12);
    cyl(plant, 0.18, 0.18, 0.03, '#6B4A33', 0, 0.3, 0, 12);
    const leaves = new Group();
    leaves.userData.keep = true;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const leaf = ball(
        leaves,
        0.12,
        i % 2 ? SURFACE.leafDark : SURFACE.leafLight,
        Math.cos(a) * 0.12,
        0.5,
        Math.sin(a) * 0.12,
      );
      leaf.scale.set(0.8, 1.9, 0.8);
      leaf.userData.keep = true;
    }
    plant.add(leaves);
    this.group.add(plant);
    this.sway.push({
      node: leaves,
      phase: (item.variant ?? 0) * 2.1,
      baseX: 0,
      baseZ: 0,
      root: plant,
      extra: 0,
    });
    this.utility('plant', item.kind, 'Plant', plant);
  }

  // Low shelf with a few things on it.
  private buildShelf(item: FurnitureItem): void {
    const placed = this.place('shelf', item, 0);
    const top = placed ? placed.size.y : 0.8;
    const at = (dx: number, dz: number): { x: number; z: number } => {
      const c = Math.cos(item.yaw);
      const s = Math.sin(item.yaw);
      return { x: item.position.x + dx * c + dz * s, z: item.position.z - dx * s + dz * c };
    };
    if (!placed) {
      const shelf = new Group();
      shelf.position.set(item.position.x, 0, item.position.z);
      shelf.rotation.y = item.yaw;
      box(shelf, 0.8, 0.04, 0.5, SURFACE.deskTop, 0, 0.78, 0);
      box(shelf, 0.8, 0.04, 0.5, SURFACE.deskTop, 0, 0.4, 0);
      box(shelf, 0.04, 0.8, 0.5, SURFACE.deskDark, -0.38, 0.4, 0);
      box(shelf, 0.04, 0.8, 0.5, SURFACE.deskDark, 0.38, 0.4, 0);
      this.group.add(shelf);
    }
    const onTop = (role: string, dx: number, dz: number, yaw: number): void => {
      const m = this.kit?.make(role) ?? null;
      if (!m) return;
      const p = at(dx, dz);
      m.group.position.set(p.x, top, p.z);
      m.group.rotation.y = item.yaw + yaw;
      this.group.add(m.group);
    };
    if (item.id === 'shelf-cabinet') {
      // The shelf by the filing cabinet: three binders, a radio
      onTop('radio', -0.15, 0.0, 0);
      const binders = ['#DCD6CC', '#DCD6CC', '#DCD6CC'];
      binders.forEach((c, i) => {
        const p = at(0.12 + i * 0.07, 0.0);
        box(this.group, 0.055, 0.2, 0.17, c, p.x, top + 0.1, p.z);
      });
    } else if (item.id.startsWith('arm-shelf-')) {
      // The low bookcase capping a pod's arm
      const binders = ['#DCD6CC', '#C9D6E3', '#DCD6CC'];
      binders.forEach((c, i) => {
        const p = at(-0.1 + i * 0.07, 0.1);
        const b = box(this.group, 0.055, 0.2, 0.17, c, p.x, top + 0.1, p.z);
        b.rotation.y = item.yaw;
      });
    } else {
      // The shelf under the window: books and a plant.
      onTop('books', 0.0, -0.05, 0.3);
      onTop('smallPlant', 0.0, 0.18, 0);
    }
  }

  private buildPillow(item: FurnitureItem): void {
    const placed = this.kit?.make('pillow') ?? null;
    if (!placed) return;
    placed.group.position.set(item.position.x, item.y ?? 0.36, item.position.z);
    // Leaning back against the sofa, a little turned
    placed.group.rotation.set(-0.35, item.yaw + (item.variant === 1 ? 0.25 : -0.3), 0);
    this.group.add(placed.group);
  }

  private buildCoffeeTable(item: FurnitureItem): void {
    const placed = this.place('coffeeTable', item, 0);
    const top = placed ? placed.size.y : 0.36;
    // (what stands on it is placed in the table's own frame, so it stays on the top however the
    // table is turned)
    const on = (dx: number, dz: number): { x: number; z: number } => {
      const r = rotateY(dx, dz, item.yaw);
      return { x: item.position.x + r.x, z: item.position.z + r.z };
    };
    const mug = on(-0.2, 0.05);
    cyl(this.group, 0.05, 0.045, 0.08, SURFACE.paper, mug.x, top + 0.04, mug.z, 10);
    const books = this.kit?.make('books') ?? null;
    if (books) {
      const at = on(0.15, -0.02);
      books.group.position.set(at.x, top, at.z);
      books.group.rotation.y = 0.5 + item.yaw;
      this.group.add(books.group);
    }
    // a pod's table carries the pod's lamp
    if (item.id.startsWith('pod-table-')) {
      const lamp = on(POD_TABLE_LAMP.x, POD_TABLE_LAMP.z);
      this.buildPodLamp(lamp.x, top, lamp.z);
    }
  }

  private buildPodLamp(x: number, y: number, z: number): void {
    cyl(this.group, 0.055, 0.07, 0.03, '#8A5A3B', x, y + 0.015, z, 16);
    cyl(this.group, 0.012, 0.012, 0.2, '#C9A45A', x, y + 0.13, z, 8);
    const shade = cyl(this.group, 0.075, 0.115, 0.14, '#FFE3AE', x, y + 0.29, z, 18);
    shade.material = glowMaterial('podLamp', '#FFD9A0', 0.95, 1.7);
    shade.castShadow = false;
  }

  private buildCoffeeCounter(item: FurnitureItem): void {
    const counter = this.place('coffeeCounter', item, 0);
    const top = counter ? counter.size.y : 0.85;
    const machine = this.kit?.make('coffeeMachine') ?? null;
    const mx = item.position.x - 0.25;
    if (machine) {
      machine.group.position.set(mx, top, item.position.z);
      this.group.add(machine.group);
      this.utility('coffee-machine', 'coffeeCounter', 'Coffee pot', machine.group);
      // The pot: a small glass jug with the coffee inside; its level is the user's usage.
      const pot = machine.anchors.pot;
      const spec = (pot?.userData.box ?? { w: 0.07, h: 0.055 }) as { w: number; h: number };
      const jug = new Mesh(
        new CylinderGeometry(spec.w * 0.5, spec.w * 0.42, spec.h, 12),
        toonMaterial('#CFE9F7', { unique: true }),
      );
      (jug.material as Material).transparent = true;
      (jug.material as Material).opacity = 0.55;
      const liquid = new Mesh(
        new CylinderGeometry(spec.w * 0.44, spec.w * 0.38, spec.h * 0.9, 12),
        toonMaterial('#8A5A3B', { unique: true }),
      );
      jug.position.y = spec.h / 2;
      liquid.position.y = spec.h * 0.45;
      jug.userData.keep = true;
      liquid.userData.keep = true;
      (pot ?? machine.root).add(jug);
      (pot ?? machine.root).add(liquid);
      this.coffee = { liquid, top: spec.h * 0.9 };
    } else {
      cyl(this.group, 0.09, 0.11, 0.3, '#C7BFB2', mx, top + 0.15, item.position.z, 10);
    }
    if (counter) this.utility('coffee-counter', 'coffeeCounter', 'Coffee corner', counter.group);
    // A mug beside the machine
    const mugX = item.position.x + 0.2;
    const mugZ = item.position.z + 0.05;
    cyl(this.group, 0.05, 0.045, 0.08, SURFACE.paper, mugX, top + 0.04, mugZ, 10);
    this.buildBrewFx(mugX, top + 0.082, mugZ);
    // The jar of Beans between the two: a click opens the Wallet (the app maps the 'bean-jar'
    // utility).
    const jar = new BeanJar();
    jar.group.position.set(item.position.x + JAR_OFFSET.x, top, item.position.z + JAR_OFFSET.z);
    this.group.add(jar.group);
    this.beanJar = jar;
    this.utility('bean-jar', 'coffeeCounter', 'Bean jar', jar.group);
  }

  private buildBrewFx(x: number, y: number, z: number): void {
    const coffee = cyl(this.group, 0.044, 0.044, 0.006, '#6B452D', x, y - 0.002, z, 12);
    coffee.visible = false;
    coffee.castShadow = false;
    coffee.userData.keep = true;
    const steam: Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const puff = new Mesh(
        new SphereGeometry(0.03, 8, 6),
        new MeshBasicMaterial({
          color: '#FFFFFF',
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      puff.visible = false;
      puff.userData.keep = true;
      puff.userData.noAO = true;
      this.group.add(puff);
      steam.push(puff);
    }
    this.brewFx = { steam, coffee, base: new Vector3(x, y + 0.04, z) };
  }

  private buildGuardPost(item: FurnitureItem, id: string): void {
    const podium = new Group();
    podium.position.set(item.position.x, 0, item.position.z);
    box(podium, 0.34, 0.5, 0.26, SURFACE.guardPost, 0, 0.25, 0);
    box(podium, 0.4, 0.04, 0.32, '#B9C1F2', 0, 0.52, 0);
    const tex = makeSignTexture('', SURFACE.guardPost, '#FFFFFF', 'shield');
    this.textures.push(tex);
    const face = new Mesh(
      new PlaneGeometry(0.26, 0.26 * (96 / 256) * 2.2),
      toonMaterial('#FFFFFF', { map: tex, unique: true }),
    );
    face.position.set(0, 0.28, 0.1315);
    face.userData.keep = true;
    podium.add(face);
    addOutline(podium, PROP_OUTLINE);
    this.group.add(podium);
    this.utility(id, item.kind, 'Guard post', podium);
  }

  private buildGuardMat(): void {
    const g = this.layout.waypoints.guard;
    const mat = box(
      this.group,
      GUARD_MAT.w,
      GUARD_MAT.h,
      GUARD_MAT.d,
      toonMaterial(GUARD_MAT.colour, { map: doormatTexture() }),
      g.x,
      GUARD_MAT.h / 2,
      g.z,
    );
    mat.castShadow = false;
    for (const side of [-1, 1]) {
      for (let i = 0; i < GUARD_MAT.tassels; i++) {
        const z = g.z - GUARD_MAT.d / 2 + ((i + 0.5) / GUARD_MAT.tassels) * GUARD_MAT.d;
        const len = GUARD_MAT.fringe * (0.8 + 0.4 * (((i * 7 + (side + 1) * 3) % 5) / 4));
        const t = box(this.group, len, 0.004, 0.01, GUARD_MAT.fringeColour, g.x + side * (GUARD_MAT.w / 2 + len / 2), 0.002, z);
        t.rotation.y = ((i % 3) - 1) * 0.12;
        t.castShadow = false;
      }
    }
  }

  private buildCorkboard(item: FurnitureItem): void {
    const board = new Group();
    board.position.set(item.position.x, item.y ?? 1.5, item.position.z);
    box(board, 1.08, 0.76, 0.05, SURFACE.deskDark, 0, 0, 0.0);
    const map = makeCorkTexture();
    this.corkMap = map;
    this.textures.push(map);
    const face = new Mesh(
      new PlaneGeometry(0.98, 0.66),
      toonMaterial('#FFFFFF', { map, unique: true }),
    );
    face.position.z = 0.0265;
    face.userData.keep = true;
    board.add(face);
    this.group.add(board);
    // The room's notes: clicking the board opens them (B9).
    this.utility('corkboard', 'corkboard', 'Pinned notes', board);
  }

  // draw the room's pinned notes on the corkboard (null = the sample notes it starts with).
  setCorkNotes(notes: readonly string[] | null): void {
    this.corkNotesNow = notes;
    if (this.corkMap) updateCorkTexture(this.corkMap, notes, this.corkTagNow);
  }

  setCorkTag(tag: string | null): void {
    this.corkTagNow = tag;
    if (this.corkMap) updateCorkTexture(this.corkMap, this.corkNotesNow, tag);
  }

  private buildClock(item: FurnitureItem): { hour: Object3D; minute: Object3D } {
    const clock = new Group();
    clock.position.set(item.position.x, item.y ?? 2.4, item.position.z + 0.03);
    const rim = new Mesh(new CylinderGeometry(0.21, 0.21, 0.05, 28), flat(SURFACE.deskDark));
    rim.rotation.x = Math.PI / 2;
    rim.castShadow = true;
    clock.add(rim);
    const map = makeClockTexture();
    this.textures.push(map);
    // the dial is round on a transparent square: clockFaceMaterial cuts the corners out (without it
    // they are black)
    const face = new Mesh(new PlaneGeometry(0.36, 0.36), clockFaceMaterial(map));
    face.position.z = 0.0265;
    face.userData.keep = true;
    clock.add(face);
    const mkHand = (len: number, width: number): Object3D => {
      const pivot = new Object3D();
      pivot.position.z = 0.032;
      const bar = new Mesh(new BoxGeometry(width, len, 0.008), flat('#4A3B32'));
      bar.position.y = len / 2 - 0.02;
      bar.userData.keep = true;
      pivot.add(bar);
      clock.add(pivot);
      return pivot;
    };
    const hour = mkHand(0.1, 0.014);
    const minute = mkHand(0.15, 0.01);
    addOutline(rim, PROP_OUTLINE);
    this.group.add(clock);
    this.utility('clock', item.kind, 'Wall clock', clock);
    return { hour, minute };
  }

  private buildMailSlot(item: FurnitureItem): void {
    const plate = new Group();
    plate.position.set(item.position.x, item.y ?? 1.1, item.position.z);
    box(plate, 0.4, 0.17, 0.035, '#C9A24B', 0, 0, 0.0175);
    const slot = box(plate, 0.3, 0.032, 0.02, '#2A2420', 0, 0, 0.038);
    slot.castShadow = false;
    box(plate, 0.34, 0.012, 0.012, '#E5C97A', 0, 0.062, 0.04);
    const tex = makeSignTexture('MAIL', SURFACE.inboxSign, '#5A3A00');
    this.textures.push(tex);
    const sign = new Mesh(
      new PlaneGeometry(0.26, 0.26 * (96 / 256)),
      toonMaterial('#FFFFFF', { map: tex, unique: true }),
    );
    sign.position.set(0, 0.17, 0.0365);
    sign.userData.keep = true;
    plate.add(sign);
    addOutline(plate, PROP_OUTLINE);
    this.group.add(plate);
  }

  private buildArt(item: FurnitureItem): void {
    const frame = new Group();
    const w = 0.3;
    const h = 0.38;
    frame.position.set(item.position.x, item.y ?? 1.5, item.position.z);
    frame.rotation.y = item.yaw;
    box(
      frame,
      w + 0.05,
      h + 0.05,
      0.03,
      item.variant === 1 ? SURFACE.trim : SURFACE.deskDark,
      0,
      0,
      0.015,
    );
    const map = makeArtTexture(item.variant ?? 0);
    this.textures.push(map);
    const art = new Mesh(new PlaneGeometry(w, h), toonMaterial('#FFFFFF', { map, unique: true }));
    art.position.z = 0.032;
    art.userData.keep = true;
    frame.add(art);
    this.group.add(frame);
  }
}

export function toFloat32Attributes(g: BufferGeometry): void {
  for (const name of Object.keys(g.attributes)) {
    const a = g.getAttribute(name) as BufferAttribute | InterleavedBufferAttribute;
    if (
      a.array instanceof Float32Array &&
      !(a as InterleavedBufferAttribute).isInterleavedBufferAttribute
    )
      continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) {
      out[i * a.itemSize] = a.getX(i);
      if (a.itemSize > 1) out[i * a.itemSize + 1] = a.getY(i);
      if (a.itemSize > 2) out[i * a.itemSize + 2] = a.getZ(i);
      if (a.itemSize > 3) out[i * a.itemSize + 3] = a.getW(i);
    }
    g.setAttribute(name, new Float32BufferAttribute(out, a.itemSize));
  }
}

export function mergeStatic(root: Object3D): void {
  root.updateMatrixWorld(true);
  const buckets = new Map<
    string,
    {
      material: Material;
      cast: boolean;
      receive: boolean;
      geometries: BufferGeometry[];
      meshes: Mesh[];
    }
  >();

  const keepsAncestor = (o: Object3D): boolean => {
    for (let p: Object3D | null = o; p && p !== root; p = p.parent)
      if (p.userData.keep) return true;
    return false;
  };

  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || mesh.userData.isOutline || mesh.userData.hasOutline) return;
    if (Array.isArray(mesh.material) || keepsAncestor(mesh)) return;
    const position = mesh.geometry.getAttribute('position');
    const normal = mesh.geometry.getAttribute('normal');
    if (!position || !normal || mesh.geometry.groups.length > 1) return;
    const material = mesh.material;
    const needsUv = !!(material as { map?: Texture | null }).map;
    if (needsUv && !mesh.geometry.getAttribute('uv')) return;

    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && !(needsUv && name === 'uv'))
        g.deleteAttribute(name);
    }
    g.groups = [];
    toFloat32Attributes(g);
    g.applyMatrix4(mesh.matrixWorld);
    const key = `${material.uuid}|${mesh.castShadow}|${mesh.receiveShadow}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material,
        cast: mesh.castShadow,
        receive: mesh.receiveShadow,
        geometries: [],
        meshes: [],
      };
      buckets.set(key, bucket);
    }
    bucket.geometries.push(g);
    bucket.meshes.push(mesh);
  });

  for (const bucket of buckets.values()) {
    if (bucket.geometries.length === 0) continue;
    const merged = mergeGeometries(bucket.geometries, false);
    for (const g of bucket.geometries) g.dispose();
    if (!merged) continue;
    const mesh = new Mesh(merged, bucket.material);
    mesh.castShadow = bucket.cast;
    mesh.receiveShadow = bucket.receive;
    mesh.name = 'merged';
    root.add(mesh);
    for (const original of bucket.meshes) original.removeFromParent();
  }
}

function roundedRect(w: number, d: number, r: number, hole = false): Shape {
  const x0 = -w / 2;
  const y0 = -d / 2;
  const k = Math.min(r, w / 2, d / 2);
  const s = hole ? (new Path() as unknown as Shape) : new Shape();
  if (!hole) {
    s.moveTo(x0 + k, y0);
    s.lineTo(x0 + w - k, y0);
    s.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + k);
    s.lineTo(x0 + w, y0 + d - k);
    s.quadraticCurveTo(x0 + w, y0 + d, x0 + w - k, y0 + d);
    s.lineTo(x0 + k, y0 + d);
    s.quadraticCurveTo(x0, y0 + d, x0, y0 + d - k);
    s.lineTo(x0, y0 + k);
    s.quadraticCurveTo(x0, y0, x0 + k, y0);
  } else {
    s.moveTo(x0 + k, y0);
    s.quadraticCurveTo(x0, y0, x0, y0 + k);
    s.lineTo(x0, y0 + d - k);
    s.quadraticCurveTo(x0, y0 + d, x0 + k, y0 + d);
    s.lineTo(x0 + w - k, y0 + d);
    s.quadraticCurveTo(x0 + w, y0 + d, x0 + w, y0 + d - k);
    s.lineTo(x0 + w, y0 + k);
    s.quadraticCurveTo(x0 + w, y0, x0 + w - k, y0);
    s.lineTo(x0 + k, y0);
  }
  return s;
}
