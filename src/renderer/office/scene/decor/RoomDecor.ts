import {
  BufferGeometry,
  CircleGeometry,
  Color,
  Group,
  Material,
  Matrix4,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  RingGeometry,
  type Object3D,
  type Raycaster,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { itemOf, type OfficeItem } from '@shared/roomStyle/shop';
import type { PlacedDecor } from '@shared/roomStyle/style';
import type { RoomTheme } from '@shared/roomStyle/themes';
import { itemFloorRect, type DecorSpot, type WallBox } from '../decorSlots';
import type { OfficeLayout } from '../deskLayout';
import {
  NAV_PAD,
  placeWorld,
  resolveArrangement,
  shellBoxes,
  type Arrangement,
  type PlaceWorld,
  type Resolution,
  type Resolved,
} from '../freePlace';
import type { Rect } from '../navGrid';
import type { EnvironmentKit } from '../environment';
import type { Footprint, Pool } from '../style/lightPlan';
import { toFloat32Attributes } from '../room';
import { toonGradient } from '../style/toon';
import { buildItem, castsShadow, placeInSlot, type BuiltItem } from './decorItems';
import { ItemThumbs } from './itemThumbs';
import type { ItemMotion } from './items';
import { PlacementOverlay, type OutlineSpec } from './PlacementOverlay';

export const SHADOW_BUDGET = 8;
// The edit has been quiet this long: merge across items.
const SETTLE_AFTER_MS = 700;
// Fewer mergeable meshes than this are not worth a merge.
const SETTLE_MIN_MESHES = 6;
const GHOST_CACHE = 8;
const MARKER_COLOR = '#E0906A';
const HOVER_COLOR = '#F4D9B8';
const GHOST_OK = new Color('#7BC49A');
const GHOST_NO = new Color('#D9675B');
const GHOST_TINT = 0.45;
const GHOST_GLIDE = 26;
// A jump farther than this (metres) is not glided over (another wall, another desk): the ghost is
// simply there.
const GHOST_JUMP = 3;
const LAND_FROM = 0.12;
const LAND_FOR = 0.2;
// The radius (m) of the warm pool a lit piece on a desk, a shelf or a table throws on its surface.
const SURFACE_POOL = 0.4;

export interface DecorStats {
  items: number;
  meshes: number;
  triangles: number;
  casters: number;
  /** true while the items are merged across each other */
  settled: boolean;
}

export interface GhostSpec {
  item: string;
  variant: string | null;
  spot: DecorSpot;
  ok: boolean;
}

/** What the Decorate tab marks in the room */
export interface MarkerSpec {
  visible: boolean;
  selected: string | null;
  // The placed piece under the pointer (a faint ring, "you can pick this up").
  hover?: string | null;
  guides?: 'floor' | 'wall' | null;
}

interface Placed {
  key: string;
  look: string;
  pose: string;
  y: number;
  built: BuiltItem;
}

const poseKey = (s: DecorSpot): string => `${s.x}|${s.z}|${s.y}|${s.yaw}|${s.wall ?? ''}`;

export interface DecorLightPlan {
  footprints: Footprint[];
  pools: Pool[];
}

const toMotion = (m: ItemMotion | boolean): ItemMotion =>
  m === true ? 'still' : m === false ? 'full' : m;

export class RoomDecor {
  readonly group = new Group();
  private kit: EnvironmentKit | null = null;
  private layout: OfficeLayout | null = null;
  /** what a placement is checked against in this layout (built once per layout) */
  private worldOf: PlaceWorld | null = null;
  private resolution: Resolution | null = null;
  private theme: RoomTheme | null = null;
  private readonly placed = new Map<string, Placed>();
  // The places of the pieces shown, by key.
  private readonly resolved = new Map<string, Resolved>();
  private readonly settled = new Group();
  private settledOn = false;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private wanted: Record<string, PlacedDecor> = {};
  private level = 1;
  private casters = 0;
  private lifted: ReadonlySet<string> = new Set();

  private ghost: { key: string; pose: string; group: Group; to: { x: number; y: number; z: number; yaw: number } } | null = null;
  private landing: { key: string; age: number; y: number } | null = null;
  private lastT: number | null = null;
  private readonly ghostCache = new Map<string, { group: Group; materials: Material[]; base: Color[] }>();
  private readonly markerGroup = new Group();
  private markerSpec: MarkerSpec = { visible: false, selected: null };
  readonly overlay = new PlacementOverlay();
  private readonly highlight: Mesh;
  private readonly highlightRing: Mesh;
  private readonly hoverRing: Mesh;
  private pulse = 0;
  private readonly movers: ((t: number, motion: ItemMotion) => void)[] = [];
  private lastMotion: ItemMotion = 'full';

  /** The one toon material every plain-coloured mesh of the merged decor shares */
  private vertexToon: MeshToonMaterial | null = null;

  readonly thumbs = new ItemThumbs(() => this.kit);

  onChange: (() => void) | null = null;
  onVisual: (() => void) | null = null;
  private visual(): void {
    (this.onVisual ?? this.onChange)?.();
  }
  onLights: (() => void) | null = null;
  // How long the last apply() and the last merge took (ms): the performance probe and the tests
  // read them.
  lastApplyMs = 0;
  lastSettleMs = 0;

  constructor() {
    this.group.name = 'RoomDecor';
    this.settled.name = 'DecorSettled';
    this.markerGroup.name = 'DecorMarkers';
    this.group.add(this.settled, this.markerGroup, this.overlay.group);
    this.overlay.onVisual = () => this.visual();
    const fill = new MeshBasicMaterial({
      color: MARKER_COLOR,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      toneMapped: false,
    });
    const line = (color: string, opacity: number): MeshBasicMaterial =>
      new MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        toneMapped: false,
      });
    this.highlight = new Mesh(new CircleGeometry(1, 40), fill);
    this.highlightRing = new Mesh(new RingGeometry(0.9, 1, 48), line(MARKER_COLOR, 0.9));
    this.hoverRing = new Mesh(new RingGeometry(0.92, 1, 48), line(HOVER_COLOR, 0.85));
    for (const m of [this.highlight, this.highlightRing, this.hoverRing]) {
      m.visible = false;
      m.renderOrder = 6;
      m.userData.noAO = true;
      m.userData.keep = true;
      this.markerGroup.add(m);
    }
  }

  setKit(kit: EnvironmentKit | null): void {
    this.kit = kit;
    this.rebuildAll();
  }

  setLayout(layout: OfficeLayout): void {
    this.layout = layout;
    this.worldOf = placeWorld(layout);
    this.resolution = null;
    this.resolved.clear();
    this.wanted = {};
    this.lifted = new Set();
    this.clearAll();
    this.overlay.setWorld(this.worldOf);
    this.setMarkers(this.markerSpec);
    this.onLights?.();
  }

  get world(): PlaceWorld | null {
    return this.worldOf;
  }

  get arrangement(): Arrangement | null {
    return this.resolution?.arrangement ?? null;
  }

  get hidden(): Resolution['hidden'] {
    return this.resolution?.hidden ?? [];
  }

  // Where a placed piece stands (null when it is not shown).
  placeOf(key: string): Resolved | null {
    return this.resolved.get(key) ?? null;
  }

  /** The theme the room wears */
  setTheme(theme: RoomTheme): void {
    this.theme = theme;
  }

  wallShell(): (WallBox & { wall: 'z0' | 'x0' })[] {
    return this.layout && this.theme ? shellBoxes(this.layout, this.theme) : [];
  }

  bounds(): Rect | null {
    let r: Rect | null = null;
    for (const key of this.placed.keys()) {
      const s = this.resolved.get(key)?.spot;
      if (!s) continue;
      const rect: Rect =
        s.rect ??
        (s.kind === 'wall'
          ? s.wall === 'z0'
            ? { minX: s.x - 0.65, maxX: s.x + 0.65, minZ: 0, maxZ: 0.4 }
            : { minX: 0, maxX: 0.4, minZ: s.z - 0.65, maxZ: s.z + 0.65 }
          : { minX: s.x - 0.3, maxX: s.x + 0.3, minZ: s.z - 0.3, maxZ: s.z + 0.3 });
      r = r
        ? {
            minX: Math.min(r.minX, rect.minX),
            maxX: Math.max(r.maxX, rect.maxX),
            minZ: Math.min(r.minZ, rect.minZ),
            maxZ: Math.max(r.maxZ, rect.maxZ),
          }
        : { ...rect };
    }
    return r;
  }

  surfacePieces(): { x: number; y: number; z: number }[] {
    const out: { x: number; y: number; z: number }[] = [];
    for (const key of this.placed.keys()) {
      const s = this.resolved.get(key)?.spot;
      if (s?.kind === 'surface') out.push({ x: s.x, y: s.y, z: s.z });
    }
    return out;
  }

  floorRects(): Rect[] {
    const out: Rect[] = [];
    for (const key of this.placed.keys()) {
      const s = this.resolved.get(key)?.spot;
      if (s?.rect && s.kind === 'floor')
        out.push({ minX: s.rect.minX - NAV_PAD, maxX: s.rect.maxX + NAV_PAD, minZ: s.rect.minZ - NAV_PAD, maxZ: s.rect.maxZ + NAV_PAD });
    }
    return out;
  }

  apply(decor: Record<string, PlacedDecor>, level: number): void {
    const t0 = performance.now();
    this.wanted = decor;
    this.level = level;
    let changed = false;
    const shown = new Set<string>();
    this.resolution = this.worldOf ? resolveArrangement(this.worldOf, decor, level) : null;
    this.resolved.clear();
    for (const r of this.resolution?.shown ?? []) {
      this.resolved.set(r.key, r);
      const { key: pieceKey, item, d, spot } = r;
      shown.add(pieceKey);
      const look = `${d.item}|${d.variant ?? ''}`;
      const pose = poseKey(spot);
      const had = this.placed.get(pieceKey);
      if (had?.look === look) {
        // the same piece: a new place (or the piece under it moved) is only a move
        if (had.pose !== pose) {
          had.pose = pose;
          had.y = spot.y;
          placeInSlot(had.built.group, spot, { y: spot.y });
          if (this.landing?.key === pieceKey) this.landing = null;
          changed = true;
        }
        continue;
      }
      this.remove(pieceKey);
      const built = buildItem(this.kit, item, d.variant, spot, {
        cast: castsShadow(item) && this.casters < SHADOW_BUDGET,
        y: spot.y,
      });
      if (!built) continue;
      built.group.userData.slotId = pieceKey;
      this.casters += built.casters;
      this.placed.set(pieceKey, { key: pieceKey, look, pose, y: spot.y, built });
      if (built.animate) this.movers.push(built.animate);
      this.group.add(built.group);
      if (this.lifted.has(pieceKey)) built.group.visible = false;
      changed = true;
    }
    for (const key of [...this.placed.keys()]) {
      if (shown.has(key)) continue;
      this.remove(key);
      changed = true;
    }
    if (changed) {
      this.unsettle();
      this.onChange?.();
      this.onLights?.();
      this.lastApplyMs = performance.now() - t0;
    }
    // the rings follow the pieces
    if (this.markerSpec.visible && (this.markerSpec.selected !== null || this.markerSpec.hover)) this.setMarkers(this.markerSpec);
  }

  private remove(slotId: string): void {
    const had = this.placed.get(slotId);
    if (!had) return;
    if (this.landing?.key === slotId) this.landing = null;
    this.placed.delete(slotId);
    this.casters = Math.max(0, this.casters - had.built.casters);
    if (had.built.animate) {
      const at = this.movers.indexOf(had.built.animate);
      if (at >= 0) this.movers.splice(at, 1);
    }
    this.group.remove(had.built.group);
    disposeOwn(had.built.group);
  }

  private rebuildAll(): void {
    this.clearAll();
    this.apply(this.wanted, this.level);
    this.setMarkers(this.markerSpec);
  }

  private clearAll(): void {
    for (const id of [...this.placed.keys()]) this.remove(id);
    this.dropSettled();
    this.clearGhost();
    for (const { group, materials } of this.ghostCache.values()) {
      disposeOwn(group);
      for (const m of materials) m.dispose();
    }
    this.ghostCache.clear();
    this.casters = 0;
  }

  lightPlan(): DecorLightPlan {
    const footprints: Footprint[] = [];
    const pools: Pool[] = [];
    for (const [slotId, p] of this.placed) {
      const spot = this.resolved.get(slotId)?.spot;
      const item = this.resolved.get(slotId)?.item ?? null;
      if (!spot || !item || this.lifted.has(slotId)) continue;
      // a lamp on a desk, a shelf or a table warms the surface it stands on
      if (spot.kind === 'surface' && item.light && p.built.group.visible) {
        pools.push({ x: spot.x, y: p.y + 0.014, z: spot.z, rx: SURFACE_POOL, rz: SURFACE_POOL, yaw: 0, strength: 0.65 });
        continue;
      }
      if (!item.size || spot.kind !== 'floor') continue;
      // (the pose carries the turn: the footprint is the item's size at the pose's yaw)
      const rect = itemFloorRect(spot, item.size);
      const hx = (rect.maxX - rect.minX) / 2;
      const hz = (rect.maxZ - rect.minZ) / 2;
      const x = (rect.minX + rect.maxX) / 2;
      const z = (rect.minZ + rect.maxZ) / 2;
      if (item.height >= 0.25) {
        const round = item.round === true || item.role === 'plant' || item.role === 'lamp';
        footprints.push({
          x,
          z,
          hx,
          hz,
          yaw: 0,
          round: round ? Math.min(hx, hz) : Math.min(0.08, hx, hz),
          strength: Math.min(0.55, 0.22 + item.height * 0.18),
        });
      }
      const pool = item.light?.pool;
      if (pool && p.built.group.visible)
        pools.push({ x, y: 0.024, z, rx: pool, rz: pool, yaw: 0, strength: 0.9 });
    }
    return { footprints, pools };
  }

  pickPlaced(raycaster: Raycaster): string | null {
    let best: { slotId: string; distance: number } | null = null;
    for (const [slotId, p] of this.placed) {
      if (!p.built.group.visible) continue;
      p.built.group.updateMatrixWorld(true);
      // (the piece's own meshes stay in the room even while the merged one is drawn
      const first = raycaster.intersectObject(p.built.group, true)[0];
      if (first && (!best || first.distance < best.distance))
        best = { slotId, distance: first.distance };
    }
    return best?.slotId ?? null;
  }

  // An edit: show the per-item meshes again, and merge later when the edit has been quiet for a
  // moment
  private unsettle(): void {
    if (this.settleTimer !== null) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    this.dropSettled();
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null;
      this.settle();
    }, SETTLE_AFTER_MS);
  }

  private dropSettled(): void {
    if (!this.settledOn) return;
    for (const mesh of [...this.settled.children]) {
      (mesh as Mesh).geometry.dispose();
      this.settled.remove(mesh);
    }
    for (const { built } of this.placed.values()) {
      for (const child of built.group.children) {
        if (child.userData.settledHidden) {
          child.visible = true;
          delete child.userData.settledHidden;
        }
      }
    }
    this.settledOn = false;
  }

  // Merge every item's meshes into one mesh per material (the per-item meshes are hidden, not
  // thrown away)
  private settle(): void {
    if (this.settledOn) return;
    const t0 = performance.now();
    interface Bucket {
      material: Material;
      cast: boolean;
      receive: boolean;
      geometries: BufferGeometry[];
      sources: Object3D[];
    }
    const buckets = new Map<string, Bucket>();
    let count = 0;
    const m4 = new Matrix4();
    for (const [slotId, { built }] of this.placed) {
      // the piece in the user's hand is out of the room for now: it stays out of the merge too
      if (this.lifted.has(slotId)) continue;
      built.group.updateMatrix();
      for (const child of built.group.children) {
        const mesh = child as Mesh;
        // only the meshes mergeStatic made (direct children): the see-through and moving ones stay
        // as they are
        if (!mesh.isMesh || mesh.name !== 'merged' || mesh.userData.keep) continue;
        const material = mesh.material as Material;
        if (Array.isArray(material) || material.transparent) continue;
        // A plain toon colour (no texture) joins the one shared vertex-coloured material
        const toon = material as MeshToonMaterial;
        const plain = toon.isMeshToonMaterial === true && !toon.map && !toon.vertexColors;
        const key = plain
          ? `vertex|${mesh.castShadow}|${mesh.receiveShadow}`
          : `${material.uuid}|${mesh.castShadow}|${mesh.receiveShadow}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = {
            material: plain ? this.vertexMaterial() : material,
            cast: mesh.castShadow,
            receive: mesh.receiveShadow,
            geometries: [],
            sources: [],
          };
          buckets.set(key, bucket);
        }
        const g = mesh.geometry.clone();
        const needsUv = !!(material as { map?: unknown }).map;
        for (const name of Object.keys(g.attributes))
          if (name !== 'position' && name !== 'normal' && !(needsUv && name === 'uv'))
            g.deleteAttribute(name);
        toFloat32Attributes(g);
        if (plain) {
          const c = toon.color;
          const n = g.getAttribute('position').count;
          const colors = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) {
            colors[i * 3] = c.r;
            colors[i * 3 + 1] = c.g;
            colors[i * 3 + 2] = c.b;
          }
          g.setAttribute('color', new Float32BufferAttribute(colors, 3));
        }
        g.applyMatrix4(m4.multiplyMatrices(built.group.matrix, mesh.matrix));
        bucket.geometries.push(g);
        bucket.sources.push(mesh);
        count++;
      }
    }
    if (count < SETTLE_MIN_MESHES) {
      for (const b of buckets.values()) for (const g of b.geometries) g.dispose();
      return;
    }
    for (const b of buckets.values()) {
      const merged = mergeGeometries(b.geometries, false);
      for (const g of b.geometries) g.dispose();
      if (!merged) continue;
      const mesh = new Mesh(merged, b.material);
      mesh.castShadow = b.cast;
      mesh.receiveShadow = b.receive;
      mesh.name = 'decor-merged';
      mesh.matrixAutoUpdate = false;
      this.settled.add(mesh);
      for (const source of b.sources) {
        source.visible = false;
        source.userData.settledHidden = true;
      }
    }
    this.settledOn = true;
    this.lastSettleMs = performance.now() - t0;
    this.onChange?.();
  }

  private vertexMaterial(): MeshToonMaterial {
    this.vertexToon ??= new MeshToonMaterial({ gradientMap: toonGradient(), vertexColors: true });
    return this.vertexToon;
  }

  settleNow(): void {
    if (this.settleTimer !== null) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    this.settle();
  }

  setLifted(slotIds: readonly string[]): void {
    const next = new Set(slotIds);
    if (next.size === this.lifted.size && [...next].every((id) => this.lifted.has(id))) return;
    const before = this.lifted;
    this.lifted = next;
    this.unsettle();
    for (const id of before) {
      const p = this.placed.get(id);
      if (p && !next.has(id)) p.built.group.visible = true;
    }
    for (const id of next) {
      const p = this.placed.get(id);
      if (p) p.built.group.visible = false;
    }
    this.onChange?.();
    this.onLights?.();
  }

  setGhost(spec: GhostSpec | null): void {
    if (!spec) {
      this.clearGhost();
      return;
    }
    const spot = spec.spot;
    const item = itemOf(spec.item);
    if (!item) {
      this.clearGhost();
      return;
    }
    const key = `${spec.item}|${spec.variant ?? ''}|${spot.kind}`;
    const pose = `${poseKey(spot)}|${spec.ok}`;
    if (this.ghost?.key === key && this.ghost.pose === pose) return;
    const same = this.ghost?.key === key;
    if (!same) this.clearGhost();
    // (the outline is the user's first answer: it is drawn even while the model is still arriving)
    this.overlay.setOutline(this.outlineOf(spot), spec.ok);
    let entry = this.ghostCache.get(key);
    if (!entry) {
      const built = buildItem(this.kit, item, spec.variant, spot, { cast: false, y: spot.y });
      if (!built) return;
      const materials: Material[] = [];
      const base: Color[] = [];
      built.group.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        const clone = (m.material as Material).clone();
        clone.transparent = true;
        clone.opacity = 0.7;
        clone.depthWrite = false;
        m.material = clone;
        m.castShadow = false;
        materials.push(clone);
        const own = (clone as unknown as { color?: Color }).color;
        base.push(own ? own.clone() : new Color());
      });
      if (this.ghostCache.size >= GHOST_CACHE) {
        const oldest = this.ghostCache.keys().next().value;
        const old = oldest !== undefined ? this.ghostCache.get(oldest) : undefined;
        if (oldest !== undefined && old) {
          disposeOwn(old.group);
          for (const m of old.materials) m.dispose();
          this.ghostCache.delete(oldest);
        }
      }
      entry = { group: built.group, materials, base };
      this.ghostCache.set(key, entry);
    }
    this.tintGhost(entry, spec.ok);
    const g = entry.group;
    const from = same && this.lastMotion !== 'still' ? { x: g.position.x, y: g.position.y, z: g.position.z, yaw: g.rotation.y } : null;
    placeInSlot(g, spot, { y: spot.y });
    const to = { x: g.position.x, y: g.position.y, z: g.position.z, yaw: g.rotation.y };
    // the outline is where the piece will stand; the piece itself glides after it (update)
    if (from && Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) < GHOST_JUMP) {
      g.position.set(from.x, from.y, from.z);
      g.rotation.y = to.yaw - shortTurn(to.yaw - from.yaw);
    }
    if (!g.parent) this.group.add(g);
    this.ghost = { key, pose, group: g, to };
    this.visual();
  }

  land(key: string): void {
    const p = this.placed.get(key);
    if (!p || this.lastMotion === 'still') return;
    this.landing = { key, age: 0, y: p.built.group.position.y };
    p.built.group.position.y += LAND_FROM;
    this.visual();
  }

  private glide(dt: number): void {
    const g = this.ghost;
    if (g) {
      const k = this.lastMotion === 'still' ? 1 : 1 - Math.exp(-dt * GHOST_GLIDE);
      const { position, rotation } = g.group;
      position.x += (g.to.x - position.x) * k;
      position.y += (g.to.y - position.y) * k;
      position.z += (g.to.z - position.z) * k;
      rotation.y += (g.to.yaw - rotation.y) * k;
    }
    const l = this.landing;
    if (l) {
      const p = this.placed.get(l.key);
      l.age += dt;
      const left = this.lastMotion === 'still' ? 0 : Math.max(0, 1 - l.age / LAND_FOR);
      if (p) p.built.group.position.y = l.y + LAND_FROM * left * left;
      if (left === 0) this.landing = null;
    }
  }

  private tintGhost(entry: { materials: Material[]; base: Color[] }, ok: boolean): void {
    const tint = ok ? GHOST_OK : GHOST_NO;
    entry.materials.forEach((m, i) => {
      const c = (m as unknown as { color?: Color }).color;
      const b = entry.base[i];
      if (c && b) c.copy(b).lerp(tint, GHOST_TINT);
    });
  }

  /** The outline under (or behind) a pose */
  private outlineOf(spot: DecorSpot): OutlineSpec {
    if (spot.kind === 'wall') {
      const z0 = spot.wall === 'z0';
      return {
        cx: z0 ? spot.x : 0.05,
        cy: spot.y,
        cz: z0 ? 0.05 : spot.z,
        ax: z0 ? [1, 0, 0] : [0, 0, 1],
        bx: [0, 1, 0],
        ha: spot.bounds.w / 2,
        hb: spot.bounds.h / 2,
      };
    }
    const c = Math.cos(spot.yaw);
    const s = Math.sin(spot.yaw);
    const y = spot.kind === 'floor' ? 0.038 : spot.kind === 'rug' ? 0.052 : spot.y + 0.014;
    // (the piece's own x axis in the room is (cos, -sin), its z axis (sin, cos)
    return { cx: spot.x, cy: y, cz: spot.z, ax: [c, 0, -s], bx: [s, 0, c], ha: spot.bounds.w / 2, hb: spot.bounds.d / 2 };
  }

  private clearGhost(): void {
    this.overlay.setOutline(null, true);
    if (!this.ghost) return;
    this.group.remove(this.ghost.group);
    this.ghost = null;
    this.visual();
  }

  setMarkers(spec: MarkerSpec): void {
    this.markerSpec = spec;
    const at = (id: string | null | undefined): DecorSpot | null =>
      spec.visible && id ? (this.resolved.get(id)?.spot ?? null) : null;
    const spot = at(spec.selected);
    this.highlight.visible = this.highlightRing.visible = spot !== null;
    if (spot) {
      this.placeMarker(this.highlight, spot, 1.6, this.pieceRadius(spot));
      this.placeMarker(this.highlightRing, spot, 1.6, this.pieceRadius(spot));
    }
    const hover = at(spec.hover);
    this.hoverRing.visible = hover !== null && hover.id !== spec.selected;
    if (hover) this.placeMarker(this.hoverRing, hover, 1.25, this.pieceRadius(hover));
    const guides = spec.visible ? (spec.guides ?? null) : null;
    this.overlay.setGuides(guides === 'floor', guides === 'wall', guides === 'wall' ? this.wallShell() : []);
    this.visual();
  }

  private isHighlight(o: Object3D): boolean {
    return o === this.highlight || o === this.highlightRing || o === this.hoverRing;
  }

  private pieceRadius(spot: DecorSpot): number {
    const item: OfficeItem | null = this.resolved.get(spot.id)?.item ?? null;
    if (spot.kind === 'wall') return Math.min(1.0, Math.max(0.2, spot.bounds.w * 0.5));
    const s = item?.size ?? { w: spot.bounds.w, d: spot.bounds.d };
    return Math.min(1.4, Math.max(0.14, Math.max(s.w, s.d) * 0.55));
  }

  private placeMarker(mesh: Mesh, spot: DecorSpot, scale: number, radius: number): void {
    mesh.scale.setScalar(radius * scale * (spot.kind === 'wall' ? 1.1 : 1));
    mesh.rotation.set(0, 0, 0);
    if (spot.kind === 'wall') {
      mesh.rotation.y = spot.yaw;
      mesh.position.set(spot.wall === 'z0' ? spot.x : 0.05, spot.y, spot.wall === 'z0' ? 0.05 : spot.z);
    } else {
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(spot.x, spot.kind === 'surface' ? spot.y + 0.015 : 0.04, spot.z);
    }
  }


  update(t: number, motion: ItemMotion | boolean): void {
    const m = toMotion(motion);
    if (m !== 'still' || this.lastMotion !== 'still') {
      for (const move of this.movers) move(t, m);
    }
    this.lastMotion = m;
    const dt = this.lastT === null ? 0 : Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    if (this.ghost || this.landing) this.glide(dt);
    if (this.highlight.visible) {
      this.pulse = m === 'still' ? 0.6 : 0.5 + 0.5 * Math.sin(t * 3.2);
      (this.highlight.material as MeshBasicMaterial).opacity = 0.16 + 0.2 * this.pulse;
    }
    if (this.ghost) {
      const k = m === 'still' ? 0.7 : 0.66 + 0.06 * Math.sin(t * 3);
      const entry = this.ghostCache.get(this.ghost.key);
      if (entry) for (const mat of entry.materials) mat.opacity = k;
    }
  }

  /** True while something moves that wants frames (animated pieces, a marker pulse, a ghost) */
  get animating(): boolean {
    return this.movers.length > 0 || this.highlight.visible || this.ghost !== null || this.landing !== null;
  }

  stats(): DecorStats {
    let meshes = 0;
    let triangles = 0;
    let casters = 0;
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh || !m.visible) return;
      let p: Object3D | null = m;
      while (p && p !== this.group) {
        if (!p.visible) return;
        p = p.parent;
      }
      if (this.isHighlight(m)) return;
      if (m.parent === this.markerGroup || isUnder(m, this.overlay.group)) return;
      if (this.ghost && isUnder(m, this.ghost.group)) return;
      meshes++;
      if (m.castShadow) casters++;
      const g = m.geometry;
      triangles += (g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3;
    });
    return {
      items: this.placed.size,
      meshes,
      triangles: Math.round(triangles),
      casters,
      settled: this.settledOn,
    };
  }

  dispose(): void {
    if (this.settleTimer !== null) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    for (const id of [...this.placed.keys()]) this.remove(id);
    this.dropSettled();
    this.clearGhost();
    for (const { group, materials } of this.ghostCache.values()) {
      disposeOwn(group);
      for (const m of materials) m.dispose();
    }
    this.ghostCache.clear();
    this.vertexToon?.dispose();
    this.vertexToon = null;
    this.thumbs.dispose();
    this.overlay.dispose();
    for (const child of [...this.markerGroup.children]) {
      const mesh = child as Mesh;
      mesh.geometry.dispose();
      (mesh.material as Material).dispose();
    }
    this.group.removeFromParent();
  }
}

function shortTurn(a: number): number {
  const full = Math.PI * 2;
  return ((((a + Math.PI) % full) + full) % full) - Math.PI;
}

function isUnder(o: Object3D, root: Object3D): boolean {
  for (let p: Object3D | null = o; p; p = p.parent) if (p === root) return true;
  return false;
}

/** Free the GPU buffers this item made itself (its merged geometries) */
function disposeOwn(root: Object3D): void {
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && m.name === 'merged') m.geometry.dispose();
  });
}
