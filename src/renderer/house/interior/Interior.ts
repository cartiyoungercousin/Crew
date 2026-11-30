// The lived-in layer of Crew House's rooms at run time

import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  PlaneGeometry,
  SphereGeometry,
  type Material,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { doorsOf, roomsOf, windowsOf } from '@shared/home/blueprint';
import { toonGradient } from '../../office/scene/style/toon';
import type { HouseWorld } from '../world/HouseWorld';
import { levelY } from '../world/plan';
import { darkness } from '../lighting/HouseLighting';
import {
  MAX_STAGE,
  PLANT_CARE_KEY,
  parseCareBook,
  plantLook,
  plantStatus,
  water as waterPlant,
  type CareBook,
} from '../toys/plantCare';
import { ATLAS_COLS, ATLAS_ROWS, ArtAtlas, PAINTINGS, PHOTO_CELLS } from './artAtlas';
import {
  dressRooms,
  isLamp,
  type DressItem,
  type DressOpening,
  type DressPiece,
  type DressRoom,
} from './dressPlan';
import { buildPiece, colored, intoCell, type Part } from './pieces';
import { RecordSound } from './recordSound';

const LAMP_KEY = 'crew.' + 'houseLamps';
const LAMP_ON = new Color('#EED1A0');
const LAMP_OFF = new Color('#E9DCC6');
const LAMP_NEEDS = new Color('#FF9B85');

export type DeskState = 'work' | 'needs' | 'seated';

export interface InteriorFrame {
  night: number;
  player: { x: number; y: number; z: number; level: number } | null;
  desks: ReadonlyMap<string, DeskState>;
  reduced: boolean;
}

export interface PlantTarget {
  uid: string;
  name: string;
  level: number;
  // world metres: the soil (where the water goes) and the top of the leaves.
  x: number;
  y: number;
  z: number;
  top: number;
  radius: number;
  status: string;
}

interface Lamp {
  piece: DressPiece;
  glow: Mesh;
  mat: MeshBasicMaterial;
  pool: Mesh;
  poolMat: MeshBasicMaterial;
  level: number;
  manual: boolean | null;
  k: number;
}

interface PlantView {
  uid: string;
  name: string;
  level: number;
  x: number;
  z: number;
  y: number;
  height: number;
  radius: number;
  /** The potted plant's leaves (they scale), or a catalog plant's crown of new leaves */
  foliage: Object3D | null;
  crown: Object3D | null;
}

export interface WallPiece {
  roomId: string;
  level: number;
  x: number;
  z: number;
  yaw: number;
  width: number;
}

interface LevelSet {
  level: number;
  group: Group;
}

let poolTexture: CanvasTexture | null = null;
function poolTex(): CanvasTexture {
  if (poolTexture) return poolTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  // (additive over a cream floor
  grad.addColorStop(0, 'rgba(255,206,140,0.55)');
  grad.addColorStop(0.45, 'rgba(255,196,128,0.2)');
  grad.addColorStop(1, 'rgba(255,190,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  poolTexture = new CanvasTexture(c);
  return poolTexture;
}

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private window: it lasts the session
  }
}

function readLamps(): Record<string, boolean> {
  const v = readJson(LAMP_KEY);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, boolean> = {};
  for (const [k, b] of Object.entries(v as Record<string, unknown>))
    if (typeof b === 'boolean' && k.length < 100) out[k] = b;
  return out;
}

// Merge parts (already placed in the piece frame) under a piece's transform into one geometry.
function placed(parts: Part[], piece: DressPiece, baseY: number): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  for (const p of parts) {
    const g = p.geo;
    g.rotateY(piece.yaw);
    g.translate(piece.x, baseY + piece.y, piece.z);
    out.push(g);
  }
  return out;
}

export class Interior {
  readonly group = new Group();
  private readonly atlas = new ArtAtlas();
  private readonly sound = new RecordSound();
  private levels: LevelSet[] = [];
  private lamps: Lamp[] = [];
  private plants: PlantView[] = [];
  private pieces: DressPiece[] = [];
  private hands: { hour: Mesh; minute: Mesh }[] = [];
  private spin: Mesh | null = null;
  private recordAt: { x: number; y: number; z: number; level: number } | null = null;
  private care: CareBook = parseCareBook(
    (() => {
      try {
        return window.localStorage.getItem(PLANT_CARE_KEY);
      } catch {
        return null;
      }
    })(),
  );
  private switches = readLamps();
  private readonly solidMat: MeshToonMaterial;
  private readonly artMat: MeshToonMaterial;
  private photos: string[] = [];
  private wallPieces: readonly WallPiece[] = [];
  private world: HouseWorld | null = null;
  private clock = 0;
  private lastSecond = -1;
  built = 0;

  constructor() {
    this.group.name = 'Interior';
    this.solidMat = new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
    this.artMat = new MeshToonMaterial({ map: this.atlas.texture, gradientMap: toonGradient() });
  }

  // Dress the house the world just built (after every home change: a save, an upgrade, an
  // expansion).
  rebuild(world: HouseWorld, wallPieces: readonly WallPiece[] = this.wallPieces): void {
    this.clear();
    this.world = world;
    this.wallPieces = wallPieces;
    const data = world.data;
    const plan = world.plan;
    if (!data || !plan) return;
    const bp = data.blueprint;
    const ex = data.layout.expansions;
    const rooms: DressRoom[] = [];
    const openings: DressOpening[] = [];
    for (const level of plan.levels) {
      for (const r of roomsOf(bp, ex, level))
        rooms.push({ id: r.id, name: r.name, kind: r.kind, level, rect: r.rect });
      for (const d of doorsOf(bp, ex, level))
        openings.push({
          level,
          axis: d.axis,
          at: d.at,
          center: d.center,
          width: d.width,
          kind: 'door',
        });
      for (const w of windowsOf(bp, level))
        openings.push({
          level,
          axis: w.axis,
          at: w.at,
          center: w.center,
          width: w.width,
          kind: 'window',
        });
    }
    const items: DressItem[] = plan.items.map((p) => ({
      uid: p.item.uid,
      itemId: p.cat.id,
      category: p.cat.category,
      roomId: p.item.roomId,
      level: p.level,
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      w: p.cat.footprint?.w ?? 0.4,
      d: p.cat.footprint?.d ?? 0.4,
      dx: p.cat.footprint?.dx ?? 0,
      dz: p.cat.footprint?.dz ?? 0,
      height: p.cat.height,
      placeOn: p.cat.placeOn,
      work: !!p.cat.workSpot,
    }));
    // things the house hangs on its walls itself (the board): the pictures keep clear of them
    for (const w of wallPieces)
      items.push({
        uid: `wall-${w.roomId}-${w.level}`,
        itemId: 'boardScreen',
        category: 'decor',
        roomId: w.roomId,
        level: w.level,
        x: w.x,
        z: w.z,
        yaw: w.yaw,
        w: w.width,
        d: 0.1,
        dx: 0,
        dz: 0,
        height: 2,
        placeOn: 'wall',
        work: false,
      });
    this.pieces = dressRooms(rooms, items, openings);

    // the catalog plants: waterable, with a crown of new leaves as they grow
    for (const p of plan.items) {
      if (p.cat.category !== 'plant' || p.cat.placeOn === 'wall') continue;
      if (!roomsOf(bp, ex, p.level).some((r) => r.id === p.item.roomId)) continue;
      const kindOf = roomsOf(bp, ex, p.level).find((r) => r.id === p.item.roomId)?.kind;
      if (kindOf === 'yard' || kindOf === 'pool' || kindOf === 'terrace') continue;
      this.plants.push({
        uid: p.item.uid,
        name: p.cat.name,
        level: p.level,
        x: p.x,
        z: p.z,
        y: p.y,
        height: Math.max(0.3, p.cat.height),
        radius: Math.max(0.25, Math.min(p.cat.footprint?.w ?? 0.4, p.cat.footprint?.d ?? 0.4) / 2),
        foliage: null,
        crown: null,
      });
    }

    const photoArt = this.photoArtIds();
    for (const level of plan.levels) {
      const root = world.levelRoot(level);
      if (!root) continue;
      const group = new Group();
      group.name = `Interior${level}`;
      root.add(group);
      this.levels.push({ level, group });
      const baseY = levelY(level);
      const solids: BufferGeometry[] = [];
      const arts: BufferGeometry[] = [];
      for (const piece of this.pieces) {
        if (piece.level !== level) continue;
        const parts = buildPiece(piece);
        const by = (role: Part['role']): Part[] => parts.filter((p) => p.role === role);
        for (const g of placed(by('solid'), piece, baseY))
          solids.push(colored(g, parts.find((p) => p.geo === g)?.color ?? '#ffffff'));
        if (piece.kind === 'art') {
          const cell = photoArt.get(piece.id) ?? piece.variant % PAINTINGS;
          for (const p of by('art')) intoCell(p.geo, cell, ATLAS_COLS, ATLAS_ROWS);
          arts.push(...placed(by('art'), piece, baseY));
        }
        if (isLamp(piece.kind)) this.addLamp(group, piece, by('glow'), baseY);
        if (piece.kind === 'plantPot') {
          const fol = new Mesh(
            mergeGeometries(by('foliage').map((p) => colored(p.geo, p.color))) ??
              new BufferGeometry(),
            this.solidMat,
          );
          fol.position.set(piece.x, baseY + piece.y, piece.z);
          fol.rotation.y = piece.yaw;
          group.add(fol);
          this.plants.push({
            uid: piece.id,
            name: 'Potted plant',
            level,
            x: piece.x,
            z: piece.z,
            y: baseY,
            height: 1.0,
            radius: 0.28,
            foliage: fol,
            crown: null,
          });
        }
        if (piece.kind === 'clock') {
          const mk = (role: Part['role']): Mesh => {
            const part = by(role)[0] as Part;
            const m = new Mesh(colored(part.geo, part.color), this.solidMat);
            m.position.set(piece.x, baseY + piece.y, piece.z);
            m.rotation.y = piece.yaw;
            m.rotation.order = 'YXZ';
            group.add(m);
            return m;
          };
          this.hands.push({ hour: mk('hourHand'), minute: mk('minuteHand') });
        }
        if (piece.kind === 'record') {
          const geos = by('spin').map((p) => colored(p.geo, p.color));
          // the platter spins about its own centre: move the parts so the centre is the origin
          for (const g of geos) g.translate(0.04, 0, 0);
          const m = new Mesh(mergeGeometries(geos) ?? new BufferGeometry(), this.solidMat);
          const c = Math.cos(piece.yaw);
          const s = Math.sin(piece.yaw);
          m.position.set(piece.x + -0.04 * c, baseY + piece.y, piece.z - -0.04 * s);
          m.rotation.y = piece.yaw;
          group.add(m);
          this.spin = m;
          this.recordAt = { x: piece.x, y: baseY + piece.y, z: piece.z, level };
        }
      }
      if (solids.length > 0) {
        const merged = mergeGeometries(solids);
        if (merged) {
          const mesh = new Mesh(merged, this.solidMat);
          mesh.name = 'InteriorClutter';
          mesh.receiveShadow = true;
          group.add(mesh);
        }
      }
      if (arts.length > 0) {
        const merged = mergeGeometries(arts);
        if (merged) {
          const mesh = new Mesh(merged, this.artMat);
          mesh.name = 'InteriorArt';
          group.add(mesh);
        }
      }
    }
    // the crowns of the catalog plants
    for (const p of this.plants) {
      if (p.foliage) continue;
      const set = this.levels.find((l) => l.level === p.level);
      if (!set) continue;
      const crown = this.makeCrown(p);
      set.group.add(crown);
      p.crown = crown;
    }
    this.applyCare(Date.now());
    this.built++;
  }

  private makeCrown(p: PlantView): Object3D {
    const g = new Group();
    const greens = ['#8DC27A', '#9ED48A', '#78B36E'];
    const geos: BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const leaf = new SphereGeometry(0.09, 8, 6);
      leaf.scale(1, 0.45, 1.6);
      leaf.rotateY(-a);
      leaf.rotateZ(0.5);
      leaf.translate(Math.cos(a) * p.radius * 0.55, 0, Math.sin(a) * p.radius * 0.55);
      geos.push(colored(leaf, greens[i % 3] as string));
    }
    const mesh = new Mesh(mergeGeometries(geos) ?? new BufferGeometry(), this.solidMat);
    g.add(mesh);
    g.position.set(p.x, p.y + p.height * 0.92, p.z);
    g.visible = false;
    return g;
  }

  private addLamp(group: Group, piece: DressPiece, glow: Part[], baseY: number): void {
    const mat = new MeshBasicMaterial({ color: LAMP_OFF.clone() });
    const geo = mergeGeometries(
      placed(glow, piece, baseY).map((g) => {
        g.deleteAttribute('uv');
        return g;
      }),
    );
    const mesh = new Mesh(geo ?? new BufferGeometry(), mat);
    mesh.userData.noAO = true;
    group.add(mesh);
    const floor = piece.kind === 'floorLamp';
    const r = floor ? 1.15 : 0.5;
    const poolMat = new MeshBasicMaterial({
      map: poolTex(),
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      opacity: 0,
      toneMapped: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const pool = new Mesh(new PlaneGeometry(r * 2, r * 2), poolMat);
    pool.rotation.x = -Math.PI / 2;
    const c = Math.cos(piece.yaw);
    const s = Math.sin(piece.yaw);
    // a desk lamp's light falls in front of its head
    const fx = floor ? 0 : 0.18 * s;
    const fz = floor ? 0 : 0.18 * c;
    pool.position.set(piece.x + fx, baseY + piece.y + (floor ? 0.012 : 0.004), piece.z + fz);
    pool.renderOrder = 4;
    pool.userData.noAO = true;
    group.add(pool);
    this.lamps.push({
      piece,
      glow: mesh,
      mat,
      pool,
      poolMat,
      level: piece.level,
      manual: floor ? (this.switches[piece.id] ?? null) : null,
      k: 0,
    });
  }

  private photoArtIds(): Map<string, number> {
    const out = new Map<string, number>();
    const fallbacks: number[] = [];
    const arts = this.pieces.filter((p) => p.kind === 'art');
    for (const p of arts.slice(0, PHOTO_CELLS.length)) {
      out.set(p.id, PHOTO_CELLS[fallbacks.length] as number);
      fallbacks.push(p.variant % PAINTINGS);
    }
    this.atlas.setFallbacks(fallbacks);
    return out;
  }

  /** the user's newest photos (data URLs, newest first): they hang in the first frames */
  setPhotos(urls: readonly string[]): void {
    this.photos = [...urls];
    void this.atlas.setPhotos(urls);
  }

  /** Crosshair targets on a floor (lamps, the record player), world metres */
  targets(
    level: number,
    feet: { x: number; z: number },
  ): {
    id: string;
    kind: 'lamp' | 'record';
    label: string;
    x: number;
    z: number;
    y0: number;
    y1: number;
    r: number;
  }[] {
    const world = this.world;
    if (!world) return [];
    const out: ReturnType<Interior['targets']> = [];
    for (const l of this.lamps) {
      if (l.level !== level || l.piece.kind !== 'floorLamp') continue;
      const w = world.toWorld(l.piece.x, l.piece.z);
      if (Math.hypot(w.x - feet.x, w.z - feet.z) > 3.5) continue;
      const on = this.lampOn(l);
      out.push({
        id: `lamp:${l.piece.id}`,
        kind: 'lamp',
        label: on ? 'Turn off the lamp' : 'Turn on the lamp',
        x: w.x,
        z: w.z,
        y0: levelY(level),
        y1: levelY(level) + 1.7,
        r: 0.28,
      });
    }
    if (this.recordAt && this.recordAt.level === level) {
      const w = world.toWorld(this.recordAt.x, this.recordAt.z);
      if (Math.hypot(w.x - feet.x, w.z - feet.z) < 3.5)
        out.push({
          id: 'record',
          kind: 'record',
          label: this.sound.playing ? 'Stop the record' : 'Play a record',
          x: w.x,
          z: w.z,
          y0: this.recordAt.y - 0.1,
          y1: this.recordAt.y + 0.35,
          r: 0.3,
        });
    }
    return out;
  }

  // E on a target from targets(). Returns what happened, for the sound.
  interact(id: string): 'lamp-on' | 'lamp-off' | 'record-on' | 'record-off' | null {
    if (id === 'record') {
      if (this.sound.playing) {
        this.sound.stop();
        return 'record-off';
      }
      this.sound.start();
      return 'record-on';
    }
    if (id.startsWith('lamp:')) {
      const l = this.lamps.find((x) => `lamp:${x.piece.id}` === id);
      if (!l) return null;
      const next = !this.lampOn(l);
      l.manual = next;
      this.switches[l.piece.id] = next;
      writeJson(LAMP_KEY, this.switches);
      return next ? 'lamp-on' : 'lamp-off';
    }
    return null;
  }

  // The floor lamps switched on, on this floor and the ones next to it (world metres, at the shade)
  litLamps(level: number): { x: number; y: number; z: number }[] {
    const world = this.world;
    if (!world) return [];
    return this.lamps
      .filter((l) => l.piece.kind === 'floorLamp' && Math.abs(l.level - level) <= 1 && l.k > 0.5)
      .map((l) => {
        const w = world.toWorld(l.piece.x, l.piece.z);
        return { x: w.x, y: levelY(l.level) + 1.45, z: w.z };
      });
  }

  get recordPlaying(): boolean {
    return this.sound.playing;
  }

  private night = 0;
  private desks: ReadonlyMap<string, DeskState> = new Map();

  private lampOn(l: Lamp): boolean {
    if (l.piece.kind === 'floorLamp') return l.manual ?? this.night > 0.45;
    const st = l.piece.host ? this.desks.get(l.piece.host) : undefined;
    return st === 'work' || st === 'needs' || (st === 'seated' && this.night > 0.45);
  }

  /** the plants a watering can could reach from here (world metres), nearest first */
  plantsNear(level: number, x: number, z: number, reach = 3): PlantTarget[] {
    const world = this.world;
    if (!world) return [];
    const now = Date.now();
    return this.plants
      .filter((p) => p.level === level)
      .map((p) => {
        const w = world.toWorld(p.x, p.z);
        return {
          uid: p.uid,
          name: p.name,
          level: p.level,
          x: w.x,
          y: p.y + Math.min(0.45, p.height * 0.4),
          z: w.z,
          top: p.y + p.height,
          radius: p.radius,
          status: plantStatus(this.care[p.uid], now),
        };
      })
      .filter((p) => Math.hypot(p.x - x, p.z - z) <= reach)
      .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  }

  water(uid: string): { kind: 'damp' } | { kind: 'watered'; grew: boolean; stage: number } {
    const now = Date.now();
    const r = waterPlant(this.care[uid], now);
    if (r.kind === 'damp') return { kind: 'damp' };
    this.care[uid] = r.care;
    try {
      window.localStorage.setItem(PLANT_CARE_KEY, JSON.stringify(this.care));
    } catch {
      // the session remembers
    }
    this.applyCare(now);
    this.bounce.set(uid, 0);
    return { kind: 'watered', grew: r.grew, stage: r.care.stage };
  }

  private readonly bounce = new Map<string, number>();

  private applyCare(now: number): void {
    for (const p of this.plants) {
      const care = this.care[p.uid];
      const look = plantLook(care, now);
      if (p.foliage) {
        p.foliage.scale.set(look.grow, look.grow * look.droop, look.grow);
        p.foliage.userData.grow = look.grow;
        p.foliage.userData.droop = look.droop;
      }
      if (p.crown) {
        const stage = care?.stage ?? 0;
        p.crown.visible = stage > 0;
        const k = 0.6 + (0.4 * stage) / MAX_STAGE;
        p.crown.scale.set(k, k * look.droop, k);
      }
    }
  }

  update(dt: number, f: InteriorFrame): void {
    const world = this.world;
    if (!world || this.levels.length === 0) return;
    this.clock += dt;
    this.night = f.night;
    this.desks = f.desks;
    for (const set of this.levels) set.group.visible = world.levelShown(set.level);
    for (const l of this.lamps) {
      if (!world.levelShown(l.level)) continue;
      const on = this.lampOn(l);
      const needs = l.piece.host ? this.desks.get(l.piece.host) === 'needs' : false;
      l.k += ((on ? 1 : 0) - l.k) * Math.min(1, dt * 6);
      const pulse = needs && !f.reduced ? 0.75 + 0.25 * Math.sin(this.clock * 3.2) : 1;
      // a pool shows at night; by day and at the golden hour the room is bright already, so it is
      // only a hint
      const dark = darkness(f.night);
      l.mat.color.copy(LAMP_OFF).lerp(needs ? LAMP_NEEDS : LAMP_ON, l.k * pulse);
      // after dark a lit shade glows a little (a soft warm bloom, never by day)
      if (!needs) l.mat.color.multiplyScalar(1 + 0.6 * dark * l.k);
      const strength = l.piece.kind === 'floorLamp' ? 0.2 + 0.6 * dark : 0.35 + 0.5 * dark;
      l.poolMat.opacity = l.k * strength * pulse;
      l.pool.visible = l.k > 0.01;
      if (needs) l.poolMat.color.set('#FFC2B5');
      else l.poolMat.color.set('#FFFFFF');
    }
    // the clocks keep real time (once a second)
    const now = new Date();
    const sec = now.getSeconds();
    if (sec !== this.lastSecond) {
      this.lastSecond = sec;
      const m = now.getMinutes() + sec / 60;
      const h = (now.getHours() % 12) + m / 60;
      for (const hand of this.hands) {
        hand.hour.rotation.z = -(h / 12) * Math.PI * 2;
        hand.minute.rotation.z = -(m / 60) * Math.PI * 2;
      }
    }
    // the record turns while it plays (33 1/3 rpm), and the music fades with distance and floors
    if (this.spin && this.sound.playing && !f.reduced) this.spin.rotation.y += dt * 3.49;
    if (this.sound.playing && this.recordAt) {
      let k = 0;
      if (f.player) {
        const w = world.toWorld(this.recordAt.x, this.recordAt.z);
        const d = Math.hypot(w.x - f.player.x, w.z - f.player.z);
        k = Math.max(0, 1 - d / 14) * (f.player.level === this.recordAt.level ? 1 : 0.35);
      }
      this.sound.setNearness(k);
    }
    // a watered plant gives a little happy bounce
    for (const [uid, t] of this.bounce) {
      const p = this.plants.find((q) => q.uid === uid);
      const obj = p?.foliage ?? p?.crown;
      const nt = t + dt;
      if (!obj || nt > 0.8 || f.reduced) {
        this.bounce.delete(uid);
        if (obj) this.applyCare(Date.now());
        continue;
      }
      this.bounce.set(uid, nt);
      const base = (obj.userData.grow as number | undefined) ?? obj.scale.x;
      const b = 1 + Math.sin(nt * 14) * 0.06 * (1 - nt / 0.8);
      obj.scale.set(
        base * (2 - b),
        base * b * ((obj.userData.droop as number) ?? 1),
        base * (2 - b),
      );
    }
  }

  describe(): Record<string, unknown> {
    const kinds: Record<string, number> = {};
    for (const p of this.pieces) kinds[p.kind] = (kinds[p.kind] ?? 0) + 1;
    return {
      pieces: this.pieces.length,
      kinds,
      lamps: this.lamps.map((l) => ({
        id: l.piece.id,
        on: this.lampOn(l),
        k: Math.round(l.k * 100) / 100,
      })),
      plants: this.plants.length,
      record: this.sound.playing,
      photos: this.photos.length,
    };
  }

  private clear(): void {
    for (const set of this.levels) {
      set.group.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        const mat = m.material as Material;
        if (mat !== this.solidMat && mat !== this.artMat) mat.dispose();
      });
      set.group.removeFromParent();
    }
    this.levels = [];
    this.lamps = [];
    this.plants = [];
    this.hands = [];
    this.spin = null;
    this.recordAt = null;
  }

  dispose(): void {
    this.clear();
    this.sound.dispose();
    this.atlas.dispose();
    this.solidMat.dispose();
    this.artMat.dispose();
    this.group.removeFromParent();
  }
}
