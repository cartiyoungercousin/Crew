import { describe, expect, it, vi } from 'vitest';
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Manifest, ManifestEntry } from '@shared/assets/manifest';
import { AssetLoader, MANIFEST_URL, assetUrl, type AssetLoaderDeps } from './AssetLoader';

const entry = (
  id: string,
  path: string,
  kind: ManifestEntry['kind'],
  status = 'ok',
): ManifestEntry => ({
  id,
  path,
  kind,
  title: id,
  sourceUrl: 'https://example.test',
  author: 'Tester',
  license: 'CC0-1.0',
  shippable: true,
  status: status as ManifestEntry['status'],
});

const manifest: Manifest = {
  version: 1,
  entries: [
    entry('audio/music/lofi-hip-hop-loop', 'audio/music/lofi-hip-hop-loop.mp3', 'music'),
    entry('audio/sfx/hover/tick 1', 'audio/sfx/hover/tick 1.ogg', 'sfx'),
    entry('textures/wood', 'textures/wood.jpg', 'texture'),
    entry('environment/desk/desk', 'environment/desk/desk.glb', 'model'),
    entry('environment/plant/plant', 'environment/plant/plant.glb', 'model', 'needed'),
    entry('environment/broken/broken', 'environment/broken/broken.glb', 'model'),
  ],
};

function fakeGltf(): GLTF {
  const scene = new Group();
  scene.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial()));
  return { scene, animations: [] } as unknown as GLTF;
}

function makeLoader(overrides: Partial<AssetLoaderDeps> = {}) {
  const deps = {
    fetchJson: vi.fn((url: string) => {
      if (url !== MANIFEST_URL) return Promise.reject(new Error(`unexpected ${url}`));
      return Promise.resolve(manifest);
    }),
    loadGltf: vi.fn((url: string) =>
      url.includes('broken') ? Promise.reject(new Error('bad glb')) : Promise.resolve(fakeGltf()),
    ),
    loadTexture: vi.fn(() => Promise.resolve(new Texture())),
    warn: vi.fn(),
    ...overrides,
  };
  return { loader: new AssetLoader(deps), deps };
}

describe('assetUrl', () => {
  it('prefixes the scheme and escapes each segment but not the slashes', () => {
    expect(assetUrl('manifest.json')).toBe('crew-asset://manifest.json');
    expect(assetUrl('audio/sfx/hover/tick 1.ogg')).toBe(
      'crew-asset://audio/sfx/hover/tick%201.ogg',
    );
    expect(assetUrl('a/b#c.ogg')).toBe('crew-asset://a/b%23c.ogg');
  });
});

describe('manifest and id resolution', () => {
  it('fetches the manifest once, from crew-asset://manifest.json', async () => {
    const { loader, deps } = makeLoader();
    expect(MANIFEST_URL).toBe('crew-asset://manifest.json');
    await Promise.all([
      loader.manifest(),
      loader.manifest(),
      loader.audioUrl('audio/music/lofi-hip-hop-loop'),
    ]);
    expect(deps.fetchJson).toHaveBeenCalledTimes(1);
  });

  it('turns ids into urls', async () => {
    const { loader } = makeLoader();
    expect(await loader.audioUrl('audio/music/lofi-hip-hop-loop')).toBe(
      'crew-asset://audio/music/lofi-hip-hop-loop.mp3',
    );
    expect(await loader.audioUrl('audio/sfx/hover/tick 1')).toBe(
      'crew-asset://audio/sfx/hover/tick%201.ogg',
    );
    expect(await loader.urlFor('textures/wood')).toBe('crew-asset://textures/wood.jpg');
  });

  it('has() is false before the manifest loads and right after', async () => {
    const { loader } = makeLoader();
    expect(loader.has('textures/wood')).toBe(false);
    await loader.manifest();
    expect(loader.has('textures/wood')).toBe(true);
    expect(loader.has('environment/plant/plant')).toBe(false);
    expect(loader.has('nope')).toBe(false);
  });
});

describe('fallback behaviour', () => {
  it('returns null for unknown ids, needed assets and wrong kinds, warning once per id', async () => {
    const { loader, deps } = makeLoader();
    expect(await loader.audioUrl('audio/music/missing')).toBeNull();
    expect(await loader.audioUrl('audio/music/missing')).toBeNull();
    expect(await loader.instance('environment/plant/plant')).toBeNull();
    expect(await loader.instance('environment/plant/plant')).toBeNull();
    expect(await loader.audioUrl('textures/wood')).toBeNull(); // not audio
    expect(await loader.loadTexture('environment/desk/desk')).toBeNull(); // not a texture
    expect(deps.warn).toHaveBeenCalledTimes(4);
    expect(deps.warn.mock.calls.map((c) => c[0]).join('\n')).toMatch(/audio\/music\/missing/);
  });

  it('returns null when the model fails to load, and does not retry', async () => {
    const { loader, deps } = makeLoader();
    expect(await loader.instance('environment/broken/broken')).toBeNull();
    expect(await loader.instance('environment/broken/broken')).toBeNull();
    expect(deps.loadGltf).toHaveBeenCalledTimes(1);
    expect(deps.warn).toHaveBeenCalledTimes(1);
  });

  it('returns null for everything when the manifest cannot be read (one warning for it)', async () => {
    const { loader, deps } = makeLoader({
      fetchJson: vi.fn(() => Promise.reject(new Error('HTTP 404'))),
    });
    expect(await loader.audioUrl('audio/music/lofi-hip-hop-loop')).toBeNull();
    expect(await loader.loadTexture('textures/wood')).toBeNull();
    expect(await loader.instance('environment/desk/desk')).toBeNull();
    const messages = deps.warn.mock.calls.map((c) => String(c[0]));
    expect(messages.filter((m) => m.includes('"manifest.json"'))).toHaveLength(1);
  });

  it('treats a malformed manifest like a missing one', async () => {
    const { loader } = makeLoader({ fetchJson: vi.fn(() => Promise.resolve({ nope: true })) });
    expect(await loader.manifest()).toBeNull();
    expect(await loader.audioUrl('audio/music/lofi-hip-hop-loop')).toBeNull();
  });
});

describe('caching and instancing', () => {
  it('loads a model once and hands out independent clones that share geometry', async () => {
    const { loader, deps } = makeLoader();
    const [a, b] = await Promise.all([
      loader.instance('environment/desk/desk'),
      loader.instance('environment/desk/desk'),
    ]);
    expect(deps.loadGltf).toHaveBeenCalledTimes(1);
    expect(deps.loadGltf).toHaveBeenCalledWith('crew-asset://environment/desk/desk.glb');
    expect(a).not.toBeNull();
    expect(a).not.toBe(b);
    const original = (await loader.loadGltf('environment/desk/desk'))!.scene;
    const meshA = a!.children[0] as Mesh;
    const meshO = original.children[0] as Mesh;
    expect(meshA).not.toBe(meshO);
    expect(meshA.geometry).toBe(meshO.geometry);
    expect(meshA.material).toBe(meshO.material);
    a!.position.set(5, 0, 0);
    expect(b!.position.x).toBe(0);
  });

  it('loads a texture once, sRGB and tiling by default', async () => {
    const { loader, deps } = makeLoader();
    const [a, b] = await Promise.all([
      loader.loadTexture('textures/wood'),
      loader.loadTexture('textures/wood'),
    ]);
    expect(a).not.toBeNull();
    expect(a).toBe(b);
    expect(deps.loadTexture).toHaveBeenCalledTimes(1);
    expect(deps.loadTexture).toHaveBeenCalledWith('crew-asset://textures/wood.jpg');
    expect(a!.colorSpace).toBe(SRGBColorSpace);
    expect(a!.wrapS).toBe(RepeatWrapping);
    expect(a!.anisotropy).toBe(4);
  });

  it('keeps separate textures for different options', async () => {
    const { loader, deps } = makeLoader();
    const colour = await loader.loadTexture('textures/wood');
    const data = await loader.loadTexture('textures/wood', {
      srgb: false,
      repeat: false,
      anisotropy: 1,
    });
    expect(data).not.toBe(colour);
    expect(deps.loadTexture).toHaveBeenCalledTimes(2);
    expect(data!.colorSpace).not.toBe(SRGBColorSpace);
    expect(data!.wrapS).not.toBe(RepeatWrapping);
  });

  it('returns no clips for a missing model', async () => {
    const { loader } = makeLoader();
    expect(await loader.clips('environment/plant/plant')).toEqual([]);
    expect(await loader.clips('environment/desk/desk')).toEqual([]);
  });
});
