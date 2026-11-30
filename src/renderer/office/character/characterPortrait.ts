// Small face portraits of the roster characters, for every round face in the app

import {
  AmbientLight,
  Box3,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  type SkinnedMesh,
} from 'three';
import type { CharacterDef } from '@shared/character';
import type { CharacterRig } from './CharacterRig';
import { portraitFraming, retryOnce, type PortraitSubject } from './portraitFraming';
import { characterRegistry, type CharacterRegistry } from './registry';
import { HEAD_BONE_FRACTION } from './scale';
import { createPortraitStore, definitionSignature } from './portraitStore';

const SIZE = 128;
const BODY_TEXTURE = 256;

const nextFrame = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => resolve()));
const RETRY_DELAY_MS = 400;
export const FAILURE_COOLDOWN_MS = 20_000;

export const portraitKey = (characterId: string, variant = 0): string =>
  `${characterId}#${variant}`;

const store = createPortraitStore(
  (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })(),
);
const urls = new Map<string, string>(store.entries());
const unverified = new Set<string>(urls.keys());
const failedAt = new Map<string, number>();
const waiting = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();

let renderer: WebGLRenderer | null = null;
let queue: Promise<unknown> = Promise.resolve();

const notify = (): void => {
  for (const l of listeners) l();
};

export const portraitUrl = (characterId: string | null | undefined, variant = 0): string | null =>
  characterId ? (urls.get(portraitKey(characterId, variant)) ?? null) : null;

// True once a draw failed twice and the cool-down has not passed: the face shows a letter for this
// character.
export const portraitFailed = (characterId: string | null | undefined, variant = 0): boolean => {
  const at = characterId ? failedAt.get(portraitKey(characterId, variant)) : undefined;
  return at !== undefined && Date.now() - at < FAILURE_COOLDOWN_MS;
};

export function forgetPortrait(characterId: string): void {
  const prefix = `${characterId}#`;
  store.removePrefix(prefix);
  for (const key of [...urls.keys()]) if (key.startsWith(prefix)) urls.delete(key);
  for (const key of [...unverified]) if (key.startsWith(prefix)) unverified.delete(key);
  for (const key of [...failedAt.keys()]) if (key.startsWith(prefix)) failedAt.delete(key);
  notify();
}

export function subscribePortraits(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function ensureRenderer(): WebGLRenderer {
  if (!renderer) {
    const gl = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    gl.setPixelRatio(1);
    gl.setSize(SIZE, SIZE, false);
    gl.setClearColor(0x000000, 0);
    // A lost context (a GPU reset, too many contexts in the window) would fail every later draw
    gl.domElement.addEventListener('webglcontextlost', () => dropRenderer());
    renderer = gl;
  }
  return renderer;
}

function dropRenderer(): void {
  const gl = renderer;
  renderer = null;
  try {
    gl?.dispose();
  } catch {
    // already gone
  }
}

const _v = new Vector3();
const _box = new Box3();

export function measureSubject(rig: CharacterRig): PortraitSubject {
  rig.root.updateMatrixWorld(true);
  // The highest point of the model (hair, ears).
  rig.root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (mesh.isSkinnedMesh) {
      mesh.skeleton.update();
      mesh.computeBoundingBox();
    }
  });
  const top = _box.setFromObject(rig.root).max.y;
  if (rig.animal) {
    // The nose: the mouth anchor the model's builder stored on the head.
    const nose = rig.carryPoint?.('mouth', _v) ?? null;
    const anchor: [number, number, number] = nose
      ? [nose.x, nose.y, nose.z]
      : [0, rig.height * 0.78, rig.height * 0.4];
    // An animal's height IS its head top (AnimalRig); the box would include a tail held up over the
    // head.
    return { kind: 'animal', anchor, top: rig.height, height: rig.height };
  }
  const bone = rig.getBone('head');
  if (bone) bone.getWorldPosition(_v);
  else _v.set(0, rig.height * HEAD_BONE_FRACTION, 0);
  return { kind: 'person', anchor: [_v.x, _v.y, _v.z], top, height: rig.height };
}

async function draw(
  registry: CharacterRegistry,
  characterId: string,
  def: CharacterDef | null,
): Promise<string | null> {
  const t0 = performance.now();
  const loaded = await registry.loadRig(characterId, {
    maxTextureSize: BODY_TEXTURE,
    detailTextureSize: 512,
  });
  if (!loaded) return null;
  const t1 = performance.now();
  try {
    const rig = loaded.rig;
    const scene = new Scene();
    scene.add(new HemisphereLight(0xfff4e0, 0x8a7a6a, 1.4), new AmbientLight(0xffffff, 0.5));
    const sun = new DirectionalLight(0xffffff, 1.3);
    sun.position.set(1.5, 3, 4);
    scene.add(sun, rig.root);
    // the cat's tail stands up behind its head and reads as an antenna from the front: leave it out
    // of a face
    if (rig.animal)
      rig.root.traverse((o) => {
        if (/^tail/i.test(o.name)) o.scale.setScalar(0.001);
      });
    const frame = portraitFraming(measureSubject(rig), def?.portrait);
    const camera = new PerspectiveCamera(frame.fov, 1, 0.02, 20);
    camera.position.set(...frame.position);
    camera.lookAt(...frame.target);
    const gl = ensureRenderer();
    // Link the shaders without stalling the page (the GPU compiles in parallel)
    try {
      await gl.compileAsync(scene, camera);
    } catch {
      // an old context: the render below compiles in line
    }
    await nextFrame();
    const t2 = performance.now();
    gl.render(scene, camera);
    const t3 = performance.now();
    const url = gl.domElement.toDataURL('image/png');
    performance.measure(`crew:portrait:${characterId}`, {
      start: t0,
      end: performance.now(),
      detail: { load: t1 - t0, setup: t2 - t1, render: t3 - t2, encode: performance.now() - t3 },
    });
    return url;
  } finally {
    loaded.rig.dispose();
  }
}

export function requestPortrait(
  characterId: string,
  registry: CharacterRegistry = characterRegistry,
  variant = 0,
): Promise<string | null> {
  const key = portraitKey(characterId, variant);
  const known = urls.get(key);
  if (known) {
    return Promise.resolve(known);
  }
  if (portraitFailed(characterId, variant)) return Promise.resolve(null);
  const pending = waiting.get(key);
  if (pending) return pending;
  const job = drawQueued(key, characterId, registry);
  waiting.set(key, job);
  job.then(
    () => waiting.delete(key),
    () => waiting.delete(key),
  );
  return job;
}

function drawQueued(
  key: string,
  characterId: string,
  registry: CharacterRegistry,
): Promise<string | null> {
  const job = queue.then(async () => {
    const url = await retryOnce(
      async () => {
        await registry.loadRoster();
        return draw(registry, characterId, registry.get(characterId)?.def ?? null);
      },
      RETRY_DELAY_MS,
      undefined,
      (error) => {
        console.warn('[crew] could not draw a portrait for', characterId, error);
        dropRenderer();
      },
    );
    if (url) {
      urls.set(key, url);
      unverified.delete(key);
      const def = registry.get(characterId)?.def;
      store.set(key, url, def ? definitionSignature(def) : undefined);
      failedAt.delete(key);
    } else failedAt.set(key, Date.now());
    notify();
    return url;
  });
  queue = job.catch(() => undefined);
  return job;
}

export function verifyPortrait(
  characterId: string,
  registry: CharacterRegistry = characterRegistry,
): void {
  const key = portraitKey(characterId);
  if (!unverified.has(key)) return;
  const def = registry.get(characterId)?.def;
  if (!def) return;
  unverified.delete(key);
  const signature = definitionSignature(def);
  const kept = store.signature(key);
  if (kept === null) store.stamp(key, signature);
  else if (kept !== signature) {
    forgetPortrait(characterId);
    void requestPortrait(characterId, registry);
  }
}
