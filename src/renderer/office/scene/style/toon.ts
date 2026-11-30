import {
  BufferAttribute,
  Color,
  DataTexture,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  NearestFilter,
  RedFormat,
  UnsignedByteType,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { KENNEY_METAL, LAMP_COLOR, SURFACE } from '../../../shared/theme/sceneTokens';

export const TOON_BANDS = [150, 150, 215, 255] as const;

let gradient: DataTexture | null = null;

export function toonGradient(): DataTexture {
  if (!gradient) {
    const data = new Uint8Array(TOON_BANDS);
    gradient = new DataTexture(data, TOON_BANDS.length, 1, RedFormat, UnsignedByteType);
    gradient.minFilter = NearestFilter;
    gradient.magFilter = NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

export const KENNEY_TOKENS: Readonly<Record<string, string>> = {
  wood: SURFACE.deskTop,
  woodDark: SURFACE.deskDark,
  metal: KENNEY_METAL.metal,
  metalMedium: KENNEY_METAL.metalMedium,
  metalDark: KENNEY_METAL.metalDark,
  carpet: SURFACE.chairFabric,
  carpetDarker: '#7690AC',
  carpetWhite: SURFACE.paper,
  carpetBlue: SURFACE.chairFabric,
  plant: SURFACE.leafLight,
  lamp: '#FFE3AE',
  glass: '#CFE9F7',
  _defaultMat: SURFACE.wallA,
};

const SNAP_TARGETS: readonly string[] = [
  ...new Set([
    ...Object.values(KENNEY_TOKENS),
    SURFACE.floorTint,
    SURFACE.leafDark,
    SURFACE.terracotta,
    SURFACE.filingCabinet,
    SURFACE.rugMain,
    SURFACE.rugBorder,
    SURFACE.wainscot,
  ]),
];

function distance(a: Color, b: Color): number {
  return (a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2;
}

export function snapKenney(name: string, color: Color): string {
  const named = KENNEY_TOKENS[name];
  if (named) return named;
  let best = SNAP_TARGETS[0] ?? SURFACE.neutral;
  let bestDistance = Infinity;
  const probe = new Color();
  for (const hex of SNAP_TARGETS) {
    const d = distance(color, probe.set(hex));
    if (d < bestDistance) {
      bestDistance = d;
      best = hex;
    }
  }
  return best;
}

const cache = new Map<string, MeshToonMaterial>();
const shared = new WeakSet<Material>();

export interface ToonOptions {
  map?: Texture | null;
  // Needs its own instance (a colour that will change at runtime).
  unique?: boolean;
  /** The geometry carries baked vertex colours (ambient occlusion): multiply them in */
  vertexColors?: boolean;
}

export function toonMaterial(color: string | number, options: ToonOptions = {}): MeshToonMaterial {
  const key = `${typeof color === 'number' ? color.toString(16) : color}|${options.map?.uuid ?? ''}${options.vertexColors ? '|v' : ''}`;
  if (!options.unique) {
    const hit = cache.get(key);
    if (hit) return hit;
  }
  const material = new MeshToonMaterial({
    color: new Color(color),
    gradientMap: toonGradient(),
    map: options.map ?? null,
    vertexColors: options.vertexColors ?? false,
  });
  if (!options.unique) {
    cache.set(key, material);
    shared.add(material);
  }
  return material;
}

export function isSharedMaterial(material: Material): boolean {
  return shared.has(material);
}

export function disposeToon(): void {
  for (const m of cache.values()) m.dispose();
  cache.clear();
  gradient?.dispose();
  gradient = null;
  for (const m of emissiveCache.values()) m.dispose();
  emissiveCache.clear();
  for (const g of glowing.values()) g.material.dispose();
  glowing.clear();
}

const emissiveCache = new Map<string, MeshBasicMaterial>();

// A material that ignores lighting and tone mapping, with `level` > 1 so it blooms. Shared by key.
export function emissiveMaterial(key: string, color: string, level: number): MeshBasicMaterial {
  const hit = emissiveCache.get(key);
  if (hit) return hit;
  const m = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(level) });
  m.toneMapped = false;
  emissiveCache.set(key, m);
  shared.add(m);
  return m;
}

const LAMP_BASE = 1.0;
const LAMP_PEAK = 1.18;

export function lampShadeMaterial(): MeshBasicMaterial {
  return emissiveMaterial('lampShade', LAMP_COLOR, LAMP_BASE);
}

export function setLampGlow(level: number): void {
  const k = Math.min(1, Math.max(0, level));
  lampLevel = k;
  const m = lampShadeMaterial();
  m.color.set('#FFE3AE').multiplyScalar(LAMP_BASE + (LAMP_PEAK - LAMP_BASE) * k);
  for (const g of glowing.values()) paintGlow(g);
}

interface Glowing {
  material: MeshBasicMaterial;
  color: Color;
  day: number;
  night: number;
}
const glowing = new Map<string, Glowing>();
let lampLevel = 0;
let decorOverride: number | null = null;

function paintGlow(g: Glowing): void {
  const level = decorOverride ?? lampLevel;
  g.material.color.copy(g.color).multiplyScalar(g.day + (g.night - g.day) * level);
}

export function setDecorGlowOverride(level: number | null): void {
  decorOverride = level === null ? null : Math.min(1, Math.max(0, level));
  for (const g of glowing.values()) paintGlow(g);
}

export function glowMaterial(
  key: string,
  color: string,
  day = 0.92,
  night = 1.35,
): MeshBasicMaterial {
  const id = `${key}|${color}`;
  const hit = glowing.get(id);
  if (hit) return hit.material;
  const material = new MeshBasicMaterial({ color: new Color(color) });
  material.toneMapped = false;
  shared.add(material);
  const g: Glowing = { material, color: new Color(color), day, night };
  glowing.set(id, g);
  paintGlow(g);
  return material;
}

export interface ToonifyOptions {
  materials?: Record<string, string>;
  emissive?: readonly string[];
  /** Material names that get their own (unshared) material, so this copy can recolour them */
  uniqueNames?: readonly string[];
  paint?: { names: readonly string[] | null; map: Texture; tint: string };
  keepTextures?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

export function toonify(root: Object3D, options: ToonifyOptions = {}): number {
  let count = 0;
  const castShadow = options.castShadow ?? true;
  const receiveShadow = options.receiveShadow ?? true;
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || mesh.userData.isOutline) return;
    const convert = (source: Material): Material => {
      const name = source.name;
      const base = (source as { color?: Color }).color ?? new Color(SURFACE.neutral);
      if (options.emissive?.includes(name)) return lampShadeMaterial();
      const texture = (source as { map?: Texture | null }).map;
      if (options.keepTextures && texture && !options.materials?.[name]) {
        return toonMaterial('#ffffff', {
          map: texture,
          vertexColors: !!mesh.geometry.getAttribute('color'),
        });
      }
      const hex = options.materials?.[name] ?? snapKenney(name, base);
      const painted = options.paint && (options.paint.names?.includes(name) ?? true);
      if (painted && options.paint) {
        return toonMaterial(options.paint.tint, { map: options.paint.map });
      }
      const unique = options.uniqueNames?.includes(name) ?? false;
      const material = toonMaterial(hex, { unique });
      if (unique) material.name = name;
      return material;
    };
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(convert)
      : convert(mesh.material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    count++;
  });
  return count;
}

export function boxMapUv(
  geometry: BufferGeometry,
  scale: readonly [number, number, number],
  metersPerRepeat: number,
): void {
  if (geometry.userData.crewBoxUv) return;
  const pos = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!pos) return;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * scale[0];
    const y = pos.getY(i) * scale[1];
    const z = pos.getZ(i) * scale[2];
    const nx = Math.abs(normal?.getX(i) ?? 0);
    const ny = Math.abs(normal?.getY(i) ?? 1);
    const nz = Math.abs(normal?.getZ(i) ?? 0);
    let u: number;
    let v: number;
    if (ny >= nx && ny >= nz) {
      u = x;
      v = z;
    } else if (nx >= nz) {
      u = z;
      v = y;
    } else {
      u = x;
      v = y;
    }
    uv[i * 2] = u / metersPerRepeat;
    uv[i * 2 + 1] = v / metersPerRepeat;
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.userData.crewBoxUv = true;
}
