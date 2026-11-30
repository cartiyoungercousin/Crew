import {
  BoxGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh as ThreeMesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  type BufferGeometry,
  type Material,
  Matrix4,
  type Mesh,
  type Object3D,
  type Texture,
  Vector3,
} from 'three';
import { assetLoader, assetUrl } from '../../shared/assets/AssetLoader';
import { toonGradient } from '../../office/scene/style/toon';
import { faceSlot } from './faceSlot';
import { evenPaint } from './evenPaint';
import { softenMortar } from './mortar';
import { warmRamp } from './warmRamp';
import { makePoolTexture, poolPeak, withPoolUv } from './poolFalloff';
import { liftParts } from './layerLift';
import { hasModule, lodCount } from './moduleIndex';
import type { Paint } from './plan';

const POOL_NAME = /^pool\d?$/;

export const PAINT_SLOTS = [
  'wallA',
  'wainA',
  'wallB',
  'wainB',
  'floorA',
  'floorB',
  'accent',
  'curtain',
  'curtainFold',
] as const;
export type PaintSlot = (typeof PAINT_SLOTS)[number];

export interface ModuleDef {
  materials?: Record<string, string>;
  alpha?: Record<string, number>;
  size?: { w: number; h: number; d: number };
  emissive?: string[];
  paint?: Record<string, string>;
  nodes?: string[];
  sockets?: {
    id: string;
    kind: string;
    x: number;
    y: number;
    z: number;
    dx?: number;
    dz?: number;
    accepts?: string[];
  }[];
  meta?: Record<string, unknown>;
  lists?: { path?: { x: number; y: number; z: number }[] };
  anchors?: Record<string, { x: number; y: number; z: number; yaw?: number; virtual?: boolean }>;
}

export const GLOW_GAIN = 0.4;
export const LIT_GLOW_GAIN = 0.35;
export function glowLevel(night: number): number {
  const k = Math.min(1, Math.max(0, night));
  return k * k;
}

export type PartRole = 'solid' | 'glass' | 'glow' | 'decal';

export interface ModulePart {
  name: string;
  geometry: BufferGeometry;
  material: Material;
  matrix: Matrix4;
  slot: PaintSlot | null;
  role: PartRole;
  base: Color;
  /** The names of the nodes above the mesh (the elevator's cab and doors are found by them) */
  path: string[];
}

export interface LoadedModule {
  key: string;
  def: ModuleDef | null;
  lods: ModulePart[][];
}

const GLASS_DAY = '#CFE9F7';
const GLASS_NIGHT = '#27315C';
const GLASS_NIGHT_OPACITY = 0.62;

const DECAL_RANK: Readonly<Record<string, number>> = {
  lawn: 1,
  patch: 1,
  mown: 1,
  lawnLight: 2,
  leafLight: 4,
  lawnDark: 3,
  leaf: 3,
  edge: 4,
  tuft: 5,
  line: 2,
  iron: 2,
  ironLight: 3,
  slot: 4,
};
export const PAVING_RANK = 10;
const PAVING_MODULES = new Set([
  'street/sidewalk100',
  'street/sidewalk200',
  'street/sidewalkArc15',
  'street/driveway3',
  'street/pathSlab100',
  'street/curbRamp3',
  'street/curbRampX',
  'villa/stepPaver',
]);
const DECAL_MODULES = new Set([
  'street/lawn8a',
  'street/lawn8b',
  'street/lawn8c',
  'street/cloverPatch',
  'street/wildflowerPatch',
  'street/mownLine4',
  'street/edgeStrip100',
  'street/edgeStrip200',
  'street/edgeCorner',
  'street/roadCrosswalk8',
  'street/manhole',
  'street/stormDrain',
]);

const LAWN_DECAL_GREENS = new Set(['patch', 'leaf', 'leafLight', 'tuft', 'edge']);

export class ModuleLibrary {
  private readonly modules = new Map<string, Promise<LoadedModule | null>>();
  private readonly ready = new Map<string, LoadedModule>();
  private readonly materials = new Map<string, Material>();
  private readonly ownedMaterials: Material[] = [];
  private readonly ownedGeometry: BufferGeometry[] = [];
  readonly glass: MeshBasicMaterial;
  /** One shared glowing material (the elevator's light panel, lamp shades) */
  readonly glow: MeshBasicMaterial;
  private readonly glows = new Map<string, MeshBasicMaterial>();
  private readonly decals = new Map<string, MeshBasicMaterial>();
  private nightLevel = 0;
  private poolMap: Texture | null = null;
  private disposed = false;

  constructor() {
    this.glass = new MeshBasicMaterial({
      color: GLASS_DAY,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      toneMapped: false,
      side: DoubleSide,
    });
    this.glow = new MeshBasicMaterial({ color: '#FFE3AE', toneMapped: false });
    this.glass.userData.shared = true;
    this.glow.userData.shared = true;
    this.ownedMaterials.push(this.glass, this.glow);
  }

  // 0 = day (cool pale glass), 1 = night (warm lit windows that bloom).
  setNight(night: number): void {
    const k = Math.min(1, Math.max(0, night));
    if (Math.abs(k - this.nightLevel) < 0.004 && k > 0 && k < 1) return;
    this.nightLevel = k;
    this.glass.color.set(GLASS_DAY).lerp(new Color(GLASS_NIGHT), k);
    this.glass.opacity = 0.34 + (GLASS_NIGHT_OPACITY - 0.34) * k;
    const g = glowLevel(k);
    this.glow.color.set('#FFE3AE').multiplyScalar(1 + GLOW_GAIN * g);
    for (const m of this.glows.values()) {
      const base = m.userData.glowBase as Color;
      const gain = (m.userData.glowGain as number | undefined) ?? GLOW_GAIN;
      m.color.copy(base).multiplyScalar(1 + gain * g);
    }
    for (const m of this.decals.values()) {
      if (!m.userData.nightOnly) continue;
      const alpha = m.userData.alpha as number;
      m.opacity = alpha * k;
      m.visible = k > 0.02;
    }
  }

  blink(timeS: number): void {
    const on = Math.sin(timeS * 3.1) > 0.35;
    for (const m of this.glows.values()) {
      if (!m.userData.blink) continue;
      const base = m.userData.glowBase as Color;
      m.color.copy(base).multiplyScalar(on ? 1 + 1.6 * Math.max(0.35, this.nightLevel) : 0.18);
    }
  }

  get(key: string): LoadedModule | null {
    return this.ready.get(key) ?? null;
  }

  private readonly placeholders = new Map<string, LoadedModule>();
  private placeholderMaterial: MeshToonMaterial | null = null;

  // A plain box standing in for a module the kit does not have (sized from the module table)
  placeholder(size: { w: number; h: number; d: number }): LoadedModule {
    const id = `${size.w}x${size.h}x${size.d}`;
    const hit = this.placeholders.get(id);
    if (hit) return hit;
    this.placeholderMaterial ??= new MeshToonMaterial({
      color: new Color('#E7B9A8'),
      gradientMap: toonGradient(),
    });
    this.placeholderMaterial.userData.base = this.placeholderMaterial.color.clone();
    const geometry = new BoxGeometry(size.w, size.h, size.d);
    geometry.translate(0, size.h / 2, 0);
    this.ownedGeometry.push(geometry);
    const loaded: LoadedModule = {
      key: `placeholder/${id}`,
      def: null,
      lods: [
        [
          {
            name: 'placeholder',
            geometry,
            material: this.placeholderMaterial,
            matrix: new Matrix4(),
            slot: null,
            role: 'solid',
            base: this.placeholderMaterial.color.clone(),
            path: [],
          },
        ],
      ],
    };
    this.placeholders.set(id, loaded);
    return loaded;
  }

  async ensure(keys: Iterable<string>, withLods = true): Promise<void> {
    await Promise.all(
      [...new Set(keys)].filter(hasModule).map((key) => {
        let p = this.modules.get(key);
        if (!p) {
          p = this.load(key, withLods);
          this.modules.set(key, p);
        }
        return p;
      }),
    );
  }

  private async load(key: string, withLods: boolean): Promise<LoadedModule | null> {
    const [def, lod0] = await Promise.all([
      this.loadDef(key),
      assetLoader.loadGltf(`architecture/${key}`),
    ]);
    if (this.disposed || !lod0) return null;
    const lods: ModulePart[][] = [this.parts(key, lod0.scene, def)];
    if (withLods) {
      for (let i = 1; i <= lodCount(key); i++) {
        const gltf = await assetLoader.loadGltf(`architecture/${key}.lod${i}`);
        if (this.disposed) return null;
        if (gltf) lods.push(this.parts(key, gltf.scene, def));
      }
    }
    const loaded: LoadedModule = { key, def, lods };
    this.ready.set(key, loaded);
    return loaded;
  }

  private async loadDef(key: string): Promise<ModuleDef | null> {
    try {
      const response = await fetch(assetUrl(`architecture/${key}.def.json`));
      if (!response.ok) return null;
      return (await response.json()) as ModuleDef;
    } catch {
      return null;
    }
  }

  /** The parts of a loaded glTF scene (its meshes with their transforms inside the module) */
  private parts(key: string, root: Object3D, def: ModuleDef | null): ModulePart[] {
    root.updateMatrixWorld(true);
    const out: ModulePart[] = [];
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!src) return;
      const names: string[] = [];
      for (let n: Object3D | null = mesh; n && n !== root; n = n.parent) names.unshift(n.name);
      const { material, slot, role } = this.materialFor(key, src, def);
      // the Tower's brick mortar is sub-pixel strips: soften them (mortar.ts)
      let geometry =
        key.startsWith('tower/') && src.name === 'trim'
          ? softenMortar(mesh.geometry, mesh.matrixWorld)
          : mesh.geometry;
      // a painted wall field is one even colour, over a door as beside it (evenPaint.ts)
      if (slot === 'wallA' || slot === 'wallB') {
        geometry = evenPaint(geometry);
        this.ownedGeometry.push(geometry);
      }
      // a light pool's sheets get planar UVs over the pool's diameter
      if (role === 'decal' && POOL_NAME.test(src.name) && def?.size) {
        geometry = withPoolUv(geometry, mesh.matrixWorld, Math.max(def.size.w, def.size.d) / 2);
        this.ownedGeometry.push(geometry);
      }
      out.push({
        name: src.name,
        geometry,
        material,
        matrix: mesh.matrixWorld.clone(),
        slot,
        role,
        base: ((src as Material & { color?: Color }).color ?? new Color('#ffffff')).clone(),
        path: names,
      });
    });
    // pieces laid flush over each other each stand out by their rank
    return this.sortFaces(
      liftParts(key, out, (g) => this.ownedGeometry.push(g)),
      def,
    );
  }

  private sortFaces(parts: ModulePart[], def: ModuleDef | null): ModulePart[] {
    if (!def?.paint) return parts;
    const painted = new Set(Object.keys(def.paint));
    const present = new Set(parts.map((p) => p.slot).filter((s): s is PaintSlot => s !== null));
    const centre = new Vector3();
    for (const p of parts) {
      if (!p.slot) continue;
      if (!p.geometry.boundingBox) p.geometry.computeBoundingBox();
      p.geometry.boundingBox?.getCenter(centre).applyMatrix4(p.matrix);
      const slot = faceSlot(p.slot, centre.z, painted, present);
      if (slot !== p.slot && slot) p.slot = slot as PaintSlot;
    }
    return parts;
  }

  private materialFor(
    key: string,
    src: Material,
    def: ModuleDef | null,
  ): { material: Material; slot: PaintSlot | null; role: PartRole } {
    const name = src.name;
    const alpha = def?.alpha?.[name];
    const glowing = def?.emissive?.includes(name) ?? name === 'glow';
    const base = (src as Material & { color?: Color }).color ?? new Color('#ffffff');
    // A window pane: the one shared translucent material, whose colour follows the time of day.
    if (glowing && name === 'glass' && alpha !== undefined && alpha < 1)
      return { material: this.glass, slot: null, role: 'glass' };
    // A flat alpha sheet: the warm pool a lamp throws (only at night) and the ink blob under a
    // building
    if (alpha !== undefined && alpha < 1 && /^(pool\d?|blob\d)$/.test(name))
      return {
        material: this.decalMaterial(name, base, alpha, def),
        slot: null,
        role: 'decal',
      };
    if (glowing || name === 'glassWarm')
      return { material: this.glowMaterial(name, base, alpha), slot: null, role: 'glow' };
    const slot =
      (PAINT_SLOTS as readonly string[]).includes(name) && def?.paint?.[name] !== undefined
        ? (name as PaintSlot)
        : null;
    const s = src as Material & {
      color?: Color;
      vertexColors?: boolean;
      transparent?: boolean;
      opacity?: number;
    };
    const decalRank = PAVING_MODULES.has(key)
      ? PAVING_RANK
      : DECAL_MODULES.has(key)
        ? (DECAL_RANK[name] ?? (name.startsWith('bloom') ? 6 : 3))
        : 0;
    // One material per LOOK, not per module
    const look = [
      name,
      slot ?? '',
      slot ? 'w' : (s.color?.getHexString() ?? 'f'),
      alpha ?? s.opacity ?? 1,
      s.side ?? 0,
      s.vertexColors ? 'v' : '',
      s.transparent ? 't' : '',
      decalRank,
    ].join('|');
    const id = look;
    const hit = this.materials.get(id);
    if (hit) return { material: hit, slot, role: 'solid' };
    const material = warmRamp(
      new MeshToonMaterial({
        color: slot ? new Color(1, 1, 1) : (s.color?.clone() ?? new Color('#ffffff')),
        gradientMap: toonGradient(),
        vertexColors: s.vertexColors ?? false,
        transparent: (s.transparent ?? false) || (alpha !== undefined && alpha < 1),
        opacity: alpha ?? s.opacity ?? 1,
        side: s.side,
      }),
    );
    material.name = name;
    // The lawn decals' greens (the patches, the clover and tufts, the edge strip) are drawn as lawn
    if (decalRank > 0 && decalRank < PAVING_RANK && LAWN_DECAL_GREENS.has(name))
      material.userData.grain = 'lawn';
    const rank = decalRank;
    if (rank > 0) {
      material.polygonOffset = true;
      material.polygonOffsetFactor = -rank;
      material.polygonOffsetUnits = -rank * 4;
    }
    material.userData.base = material.color.clone();
    this.materials.set(id, material);
    this.ownedMaterials.push(material);
    return { material, slot, role: 'solid' };
  }

  private glowMaterial(name: string, base: Color, alpha: number | undefined): MeshBasicMaterial {
    const id = `${name}|${base.getHexString()}|${alpha ?? 1}`;
    const hit = this.glows.get(id);
    if (hit) return hit;
    const translucent = alpha !== undefined && alpha < 1;
    const m = new MeshBasicMaterial({
      color: base.clone(),
      toneMapped: false,
      transparent: translucent,
      opacity: alpha ?? 1,
      depthWrite: !translucent,
    });
    m.name = name;
    m.userData.shared = true;
    m.userData.glowBase = base.clone();
    // the lit-window masks are layered flat colours: a gentler gain keeps their layers apart
    m.userData.glowGain = name.startsWith('lit') ? LIT_GLOW_GAIN : GLOW_GAIN;
    m.userData.blink = name === 'beacon';
    this.glows.set(id, m);
    this.ownedMaterials.push(m);
    m.color
      .copy(base)
      .multiplyScalar(1 + (m.userData.glowGain as number) * glowLevel(this.nightLevel));
    return m;
  }

  private decalMaterial(
    partName: string,
    base: Color,
    alphaIn: number,
    def: ModuleDef | null,
  ): MeshBasicMaterial {
    // a light pool is ONE material for all its sheets
    const pool = POOL_NAME.test(partName);
    const name = pool ? 'pool' : partName;
    const alpha = pool ? poolPeak(Object.values(def?.alpha ?? { pool: alphaIn })) : alphaIn;
    const id = `${name}|${base.getHexString()}|${alpha}`;
    const hit = this.decals.get(id);
    if (hit) return hit;
    const nightOnly = pool;
    if (pool) this.poolMap ??= makePoolTexture();
    const m = new MeshBasicMaterial({
      color: base.clone(),
      alphaMap: pool ? this.poolMap : null,
      transparent: true,
      opacity: nightOnly ? alpha * this.nightLevel : alpha,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -16,
      polygonOffsetUnits: -64,
    });
    m.name = name;
    m.visible = !nightOnly || this.nightLevel > 0.02;
    m.userData.shared = true;
    m.userData.alpha = alpha;
    m.userData.nightOnly = nightOnly;
    this.decals.set(id, m);
    this.ownedMaterials.push(m);
    return m;
  }

  standalone(key: string, filter?: (part: ModulePart) => boolean): Object3D | null {
    const loaded = this.ready.get(key);
    return loaded ? buildStandalone(loaded.lods[0] ?? [], filter) : null;
  }

  dispose(): void {
    this.disposed = true;
    for (const m of this.ownedMaterials) m.dispose();
    this.placeholderMaterial?.dispose();
    for (const g of this.ownedGeometry) g.dispose();
    this.poolMap?.dispose();
    this.ownedMaterials.length = 0;
    this.ownedGeometry.length = 0;
    this.placeholders.clear();
    this.materials.clear();
    this.glows.clear();
    this.decals.clear();
    this.modules.clear();
    this.ready.clear();
  }
}

export function buildStandalone(
  parts: readonly ModulePart[],
  filter?: (part: ModulePart) => boolean,
): Group {
  const group = new Group();
  for (const part of parts) {
    if (filter && !filter(part)) continue;
    const mesh = new ThreeMesh(part.geometry, part.material);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(part.matrix);
    mesh.castShadow = part.role === 'solid';
    mesh.receiveShadow = true;
    mesh.userData.part = part;
    group.add(mesh);
  }
  return group;
}

// The paint a part needs for an instance: its slot colour, or null.
export function slotColor(paint: Paint | undefined, slot: PaintSlot | null): string | null {
  if (!slot || !paint) return null;
  return paint[slot] ?? null;
}
