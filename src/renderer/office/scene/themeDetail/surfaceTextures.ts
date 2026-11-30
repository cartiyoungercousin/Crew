import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  UnsignedByteType,
  type Texture,
} from 'three';
import { paintFloor, type FloorSpec } from './floorSurfaces';
import type { Pixels } from './pixels';
import {
  paintPanelling,
  paintWall,
  type PanelSpec,
  type WallSpec,
  type WallTile,
} from './wallSurfaces';

// How many unused textures are kept for the next time (each is a few hundred kilobytes with its
// mips)
const KEEP_UNUSED = 8;
const ANISOTROPY = 8;

export function textureFromPixels(p: Pixels): DataTexture {
  const stride = p.w * 4;
  const flipped = new Uint8Array(p.data.length);
  for (let y = 0; y < p.h; y++)
    flipped.set(p.data.subarray((p.h - 1 - y) * stride, (p.h - y) * stride), y * stride);
  const t = new DataTexture(flipped, p.w, p.h, RGBAFormat, UnsignedByteType);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = ANISOTROPY;
  // the cache frees it (a room that is rebuilt must not free the texture the next room is already
  // using
  t.userData.crewKeep = true;
  t.needsUpdate = true;
  return t;
}

interface Entry {
  texture: DataTexture;
  refs: number;
  tileW: number;
  tileH: number;
}

const entries = new Map<string, Entry>();
const byTexture = new Map<string, string>();
const unused: string[] = [];

function acquire(key: string, make: () => { pixels: Pixels; tileW: number; tileH: number }): Entry {
  let e = entries.get(key);
  if (!e) {
    const m = make();
    e = { texture: textureFromPixels(m.pixels), refs: 0, tileW: m.tileW, tileH: m.tileH };
    entries.set(key, e);
    byTexture.set(e.texture.uuid, key);
  }
  const at = unused.indexOf(key);
  if (at >= 0) unused.splice(at, 1);
  e.refs++;
  return e;
}

// Give a texture back (it stays cached for a while). Anything this module did not make is ignored.
export function releaseSurface(texture: Texture | null | undefined): void {
  if (!texture) return;
  const key = byTexture.get(texture.uuid);
  const e = key ? entries.get(key) : undefined;
  if (!key || !e) return;
  e.refs = Math.max(0, e.refs - 1);
  if (e.refs > 0) return;
  unused.push(key);
  while (unused.length > KEEP_UNUSED) {
    const old = unused.shift();
    const dead = old ? entries.get(old) : undefined;
    if (!old || !dead || dead.refs > 0) continue;
    dead.texture.dispose();
    byTexture.delete(dead.texture.uuid);
    entries.delete(old);
  }
}

export function disposeSurfaceTextures(): void {
  for (const e of entries.values()) e.texture.dispose();
  entries.clear();
  byTexture.clear();
  unused.length = 0;
}

export function surfaceCacheStats(): { cached: number; inUse: number } {
  let inUse = 0;
  for (const e of entries.values()) if (e.refs > 0) inUse++;
  return { cached: entries.size, inUse };
}

export interface FloorTexture {
  texture: DataTexture;
  metres: number;
}

export function acquireFloor(spec: FloorSpec, seed: string): FloorTexture {
  const e = acquire(`floor|${seed}|${JSON.stringify(spec)}`, () => ({
    pixels: paintFloor(spec, seed),
    tileW: spec.metres,
    tileH: spec.metres,
  }));
  return { texture: e.texture, metres: spec.metres };
}

export interface WallTexture {
  texture: DataTexture;
  tileW: number;
  tileH: number;
}

export function acquireWall(spec: WallSpec, seed: string): WallTexture {
  const e = acquire(`wall|${seed}|${JSON.stringify(spec)}`, () => paintWall(spec, seed));
  return { texture: e.texture, tileW: e.tileW, tileH: e.tileH };
}

export function acquirePanelling(spec: PanelSpec, seed: string): WallTexture {
  const e = acquire(`panel|${seed}|${JSON.stringify(spec)}`, (): WallTile =>
    paintPanelling(spec, seed),
  );
  return { texture: e.texture, tileW: e.tileW, tileH: e.tileH };
}
