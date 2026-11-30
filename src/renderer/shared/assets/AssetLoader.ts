import { RepeatWrapping, SRGBColorSpace, TextureLoader, type Object3D, type Texture } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { AssetKind, Manifest, ManifestEntry } from '@shared/assets/manifest';

export const ASSET_ORIGIN = 'crew-asset://';
export const MANIFEST_URL = `${ASSET_ORIGIN}manifest.json`;

export function assetUrl(path: string): string {
  return ASSET_ORIGIN + path.split('/').map(encodeURIComponent).join('/');
}

export interface AssetLoaderDeps {
  fetchJson(url: string): Promise<unknown>;
  loadGltf(url: string): Promise<GLTF>;
  loadTexture(url: string): Promise<Texture>;
  warn(message: string): void;
}

function defaultDeps(): AssetLoaderDeps {
  let gltfLoader: GLTFLoader | null = null;
  let textureLoader: TextureLoader | null = null;
  return {
    fetchJson: async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    },
    loadGltf: (url) => {
      if (!gltfLoader) {
        gltfLoader = new GLTFLoader();
        gltfLoader.setMeshoptDecoder(MeshoptDecoder);
      }
      return gltfLoader.loadAsync(url);
    },
    loadTexture: (url) => {
      textureLoader ??= new TextureLoader().setCrossOrigin('anonymous');
      return textureLoader.loadAsync(url);
    },
    warn: (message) => console.warn(message),
  };
}

export interface TextureOptions {
  srgb?: boolean;
  repeat?: boolean;
  anisotropy?: number;
}

export class AssetLoader {
  private readonly deps: AssetLoaderDeps;
  private manifestPromise: Promise<Manifest | null> | null = null;
  private resolved: Manifest | null = null;
  private readonly gltfs = new Map<string, Promise<GLTF | null>>();
  private readonly textures = new Map<string, Promise<Texture | null>>();
  private readonly warned = new Set<string>();

  constructor(deps: Partial<AssetLoaderDeps> = {}) {
    this.deps = { ...defaultDeps(), ...deps };
  }

  private fail(id: string, reason: string): null {
    if (!this.warned.has(id)) {
      this.warned.add(id);
      this.deps.warn(`[crew] asset "${id}" unavailable (${reason}); using the fallback`);
    }
    return null;
  }

  // The manifest, fetched once. Null if it could not be read or looks wrong.
  manifest(): Promise<Manifest | null> {
    this.manifestPromise ??= this.deps
      .fetchJson(MANIFEST_URL)
      .then((data) => {
        const manifest = data as Manifest | null;
        if (!manifest || !Array.isArray(manifest.entries)) throw new Error('not a manifest');
        this.resolved = manifest;
        return manifest;
      })
      .catch((error: unknown) => {
        this.fail('manifest.json', error instanceof Error ? error.message : String(error));
        return null;
      });
    return this.manifestPromise;
  }

  async entry(id: string, kind?: AssetKind): Promise<ManifestEntry | null> {
    const manifest = await this.manifest();
    if (!manifest) return this.fail(id, 'no manifest');
    const entry = manifest.entries.find((e) => e.id === id);
    if (!entry) return this.fail(id, 'not in the manifest');
    if (entry.status !== 'ok') return this.fail(id, 'marked as needed');
    if (kind && entry.kind !== kind) return this.fail(id, `is a ${entry.kind}, not a ${kind}`);
    return entry;
  }

  // synchronous check, valid after the manifest has loaded (false before that).
  has(id: string): boolean {
    return this.resolved?.entries.some((e) => e.id === id && e.status === 'ok') ?? false;
  }

  async urlFor(id: string): Promise<string | null> {
    const entry = await this.entry(id);
    return entry ? assetUrl(entry.path) : null;
  }

  async audioUrl(id: string): Promise<string | null> {
    const entry = await this.entry(id);
    if (!entry) return null;
    if (entry.kind !== 'music' && entry.kind !== 'sfx') {
      return this.fail(id, `is a ${entry.kind}, not audio`);
    }
    return assetUrl(entry.path);
  }

  /** the parsed glTF, loaded once and shared. Null if unavailable. */
  loadGltf(id: string): Promise<GLTF | null> {
    let promise = this.gltfs.get(id);
    if (!promise) {
      promise = this.entry(id).then(async (entry) => {
        if (!entry) return null;
        try {
          return await this.deps.loadGltf(assetUrl(entry.path));
        } catch (error) {
          return this.fail(id, error instanceof Error ? error.message : String(error));
        }
      });
      this.gltfs.set(id, promise);
    }
    return promise;
  }

  async instance(id: string): Promise<Object3D | null> {
    const gltf = await this.loadGltf(id);
    return gltf ? cloneSkinned(gltf.scene) : null;
  }

  async clips(id: string): Promise<GLTF['animations']> {
    return (await this.loadGltf(id))?.animations ?? [];
  }

  loadTexture(id: string, options: TextureOptions = {}): Promise<Texture | null> {
    const srgb = options.srgb ?? true;
    const repeat = options.repeat ?? true;
    const anisotropy = options.anisotropy ?? 4;
    const key = `${id}|${srgb ? 's' : 'l'}|${repeat ? 'r' : 'c'}|${anisotropy}`;
    let promise = this.textures.get(key);
    if (!promise) {
      promise = this.entry(id, 'texture').then(async (entry) => {
        if (!entry) return null;
        try {
          const texture = await this.deps.loadTexture(assetUrl(entry.path));
          if (srgb) texture.colorSpace = SRGBColorSpace;
          texture.anisotropy = anisotropy;
          if (repeat) {
            texture.wrapS = RepeatWrapping;
            texture.wrapT = RepeatWrapping;
          }
          texture.needsUpdate = true;
          return texture;
        } catch (error) {
          return this.fail(id, error instanceof Error ? error.message : String(error));
        }
      });
      this.textures.set(key, promise);
    }
    return promise;
  }
}

export const assetLoader = new AssetLoader();
