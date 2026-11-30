import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Box3, Group, Matrix4, Mesh, Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { validateCharacterDef, type CharacterDef } from '@shared/character';
import { loadAnimalRig } from './animal/animalGaitCheck.testutil';
import {
  accessoryBone,
  attachAccessory,
  buildAccessory,
  dressRig,
  measureHead,
  placementTrusted,
  type HeadMetrics,
} from './accessories';
import type { CharacterRig } from './CharacterRig';
import { GlbHumanRig, parseGlb } from './GlbHumanRig';
import { ACCESSORY_KINDS, ACCESSORY_SLOT, PERSONALITY, type AccessorySpec } from './personality';

const CHARACTERS = resolve(import.meta.dirname, '../../../../assets/characters');
const PEOPLE = ['theo', 'maya', 'jonah', 'priya', 'gus', 'mei'] as const;
const ANIMALS = ['pug', 'cat', 'dog'] as const;
const ANIME = ['shibu', 'vivi', 'vita', 'victoria', 'fumiriya', 'shino'] as const;

function loadDef(id: string): CharacterDef {
  const json = JSON.parse(
    readFileSync(resolve(CHARACTERS, id, `${id}.char.json`), 'utf8'),
  ) as unknown;
  const result = validateCharacterDef(json, id);
  if (!result.ok) throw new Error(`${id}: ${result.errors.join('; ')}`);
  return result.def;
}

async function personRig(id: string): Promise<GlbHumanRig> {
  const buf = readFileSync(resolve(CHARACTERS, id, `${id}.glb`));
  const gltf = await parseGlb(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
  );
  return new GlbHumanRig(gltf, { def: loadDef(id) });
}

function box(group: Object3D): Box3 {
  return new Box3().setFromObject(group);
}

function meshesOf(group: Object3D): Mesh[] {
  const out: Mesh[] = [];
  group.traverse((o) => {
    if ((o as Mesh).isMesh) out.push(o as Mesh);
  });
  return out;
}

function finiteGeometry(group: Object3D): void {
  const meshes = meshesOf(group);
  expect(meshes.length).toBeGreaterThan(0);
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position');
    expect(pos.count).toBeGreaterThan(8);
    for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i]!)).toBe(true);
  }
}

// What measureHead reads off a VRoid head (numbers taken from the live app: front, back, crown, eye
// line, neck)
const ANIME_HEADS: Record<(typeof ANIME)[number], Partial<HeadMetrics>> = {
  shibu: {
    jointY: 1.388,
    top: 1.638,
    halfW: 0.1,
    skullW: 0.085,
    eyeY: 1.45,
    front: 0.116,
    back: -0.136,
  },
  vivi: {
    jointY: 1.192,
    top: 1.421,
    halfW: 0.115,
    skullW: 0.082,
    eyeY: 1.249,
    front: 0.111,
    back: -0.115,
  },
  vita: {
    jointY: 1.466,
    top: 1.721,
    halfW: 0.11,
    skullW: 0.088,
    eyeY: 1.531,
    front: 0.13,
    back: -0.152,
  },
  victoria: {
    jointY: 1.497,
    top: 1.752,
    halfW: 0.105,
    skullW: 0.09,
    eyeY: 1.561,
    front: 0.119,
    back: -0.134,
  },
  fumiriya: {
    jointY: 1.672,
    top: 1.909,
    halfW: 0.1,
    skullW: 0.085,
    eyeY: 1.732,
    front: 0.141,
    back: -0.158,
  },
  shino: {
    jointY: 1.417,
    top: 1.664,
    halfW: 0.1,
    skullW: 0.085,
    eyeY: 1.481,
    front: 0.115,
    back: -0.127,
  },
};

function animeMetrics(id: (typeof ANIME)[number]): HeadMetrics {
  const m = ANIME_HEADS[id];
  const jointY = m.jointY!;
  return {
    jointY,
    top: m.top!,
    bottom: jointY,
    halfW: m.halfW!,
    skullW: m.skullW!,
    front: m.front!,
    back: m.back!,
    centerZ: (m.front! + m.back!) / 2,
    eyeY: m.eyeY!,
    eyeX: 0.03,
    faceZ: 0.09,
    earY: m.eyeY! - 0.01,
    neck: { x: 0, y: jointY - 0.03, z: -0.01, rx: 0.045, rz: 0.045, length: 0.07, tilt: 0 },
    chest: { y: jointY - 0.2, z: 0.12 },
  };
}

/** A rig made of bones only: the slot and the follow-the-bone checks do not need a model */
function fakeRig(animal = false): CharacterRig & { bones: Record<string, Object3D> } {
  const root = new Group();
  const names = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'];
  const bones: Record<string, Object3D> = {};
  let parent: Object3D = root;
  names.forEach((n, i) => {
    const bone = new Object3D();
    bone.name = n;
    bone.position.set(0, i === 0 ? 0.9 : 0.12, 0);
    parent.add(bone);
    bones[n] = bone;
    parent = bone;
  });
  root.updateMatrixWorld(true);
  const rig = {
    root,
    height: 1.4,
    scale: 1,
    flipXZ: false,
    animal,
    bones,
    getBone: (name: string) => bones[name] ?? null,
    setBlink: () => undefined,
    update: () => undefined,
    dispose: () => undefined,
  };
  return rig as unknown as CharacterRig & { bones: Record<string, Object3D> };
}

describe('every accessory kind builds', () => {
  const metrics = animeMetrics('shibu');
  it.each(ACCESSORY_KINDS)(
    '%s: finite geometry that stays close to the head it was built for',
    (kind) => {
      const spec: AccessorySpec = {
        kind,
        colors: { main: '#cc6644', trim: '#fff1e0', accent: '#2ec4b6' },
      };
      const { group, toon } = buildAccessory(spec, metrics);
      finiteGeometry(group);
      const b = box(group);
      const size = b.getSize(new Vector3());
      // nothing bigger than a head and a half in any direction, and nothing a pinhead
      for (const v of [size.x, size.y, size.z]) {
        expect(v).toBeGreaterThan(0.004);
        expect(v).toBeLessThan(0.4);
      }
      // it is where its slot says: on the head, round the neck, or on the chest
      const c = b.getCenter(new Vector3());
      const slot = ACCESSORY_SLOT[kind];
      if (slot === 'head') {
        expect(c.y).toBeGreaterThan(metrics.jointY);
        expect(c.y).toBeLessThan(metrics.top + 0.05);
      } else if (slot === 'neck') {
        expect(Math.abs(c.y - metrics.neck.y)).toBeLessThan(0.12);
      } else {
        expect(c.y).toBeLessThan(metrics.neck.y);
        expect(c.y).toBeGreaterThan(metrics.neck.y - 0.35);
      }
      // symmetric about the middle of the face unless it is a one-sided thing (a bow, a pencil)
      if (!['bow', 'pencil', 'scarf', 'aliceBand'].includes(kind))
        expect(Math.abs(c.x)).toBeLessThan(0.02);
      // one mesh per colour, and the toon pass made a surface and an outline material for each
      expect(meshesOf(group).length).toBeLessThanOrEqual(3);
      expect(toon.surfaces.length).toBe(meshesOf(group).length);
      expect(toon.outlines.length).toBeGreaterThan(0);
    },
  );
});

describe('the anime characters (a VRoid head, measured numbers)', () => {
  it.each(ANIME)('%s: the accessory sits on the head the numbers describe', (id) => {
    const m = animeMetrics(id);
    const { group } = buildAccessory(PERSONALITY[id]!.accessory, m);
    finiteGeometry(group);
    const b = box(group);
    expect(b.max.y).toBeLessThan(m.top + 0.07);
    expect(b.min.y).toBeGreaterThan(m.jointY - 0.05);
    // never in front of the face
    expect(b.max.z).toBeLessThan(m.front + 0.14);
  });

  it.each(ANIME)('%s: it is worn on the head bone and follows it rigidly', (id) => {
    const rig = fakeRig();
    const handle = attachAccessory(rig, PERSONALITY[id]!.accessory, animeMetrics(id));
    expect(handle).not.toBeNull();
    const head = rig.getBone('head')!;
    expect(handle!.group.parent).toBe(head);
    // where the accessory sits relative to the bone is the same whatever the bone does
    const relative = (): Matrix4 => {
      rig.root.updateMatrixWorld(true);
      return head.matrixWorld.clone().invert().multiply(handle!.group.matrixWorld);
    };
    const before = relative();
    head.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.5);
    head.position.y += 0.05;
    const after = relative();
    for (let i = 0; i < 16; i++) expect(after.elements[i]).toBeCloseTo(before.elements[i]!, 6);
    // and it really moved in the world
    const world0 = handle!.group.getWorldPosition(new Vector3());
    head.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), -0.5);
    rig.root.updateMatrixWorld(true);
    expect(handle!.group.getWorldPosition(new Vector3()).distanceTo(world0)).toBeGreaterThan(0.001);
    handle!.dispose();
  });
});

describe('the people (real Universal Base Character rigs)', () => {
  it.each(PEOPLE)(
    '%s: the head is measured from the model, and is a believable one',
    async (id) => {
      const rig = await personRig(id);
      try {
        const m = measureHead(rig);
        expect(m, id).not.toBeNull();
        expect(m!.top).toBeGreaterThan(m!.jointY + 0.12);
        expect(m!.top - m!.jointY).toBeLessThan(0.4);
        expect(m!.halfW).toBeGreaterThan(0.05);
        expect(m!.halfW).toBeLessThan(0.14);
        expect(m!.skullW).toBeLessThanOrEqual(m!.halfW + 1e-9);
        expect(m!.front).toBeGreaterThan(0.06);
        expect(m!.back).toBeLessThan(-0.05);
        expect(m!.eyeY).toBeGreaterThan(m!.jointY);
        expect(m!.eyeY).toBeLessThan(m!.top);
        expect(m!.faceZ).toBeGreaterThan(0.04);
        expect(m!.neck.y).toBeLessThan(m!.jointY);
        expect(m!.neck.rx).toBeGreaterThan(0.02);
        expect(m!.chest, 'a person has a chest').not.toBeNull();
      } finally {
        rig.dispose();
      }
    },
  );

  it.each(PEOPLE)('%s: the accessory is on the right bone, finite, and follows it', async (id) => {
    const rig = await personRig(id);
    const spec = PERSONALITY[id]!.accessory;
    const handle = dressRig(rig, id);
    expect(handle, id).not.toBeNull();
    expect(handle!.kind).toBe(spec.kind);
    const bone = accessoryBone(rig, ACCESSORY_SLOT[spec.kind]);
    expect(bone).not.toBeNull();
    expect(handle!.group.parent).toBe(bone);
    finiteGeometry(handle!.group);
    // in the rig's own frame the accessory is where the measured head is
    rig.root.updateMatrixWorld(true);
    const m = handle!.metrics;
    const inFrame = new Box3();
    for (const mesh of meshesOf(handle!.group)) {
      mesh.updateWorldMatrix(true, false);
      const g = mesh.geometry;
      g.computeBoundingBox();
      inFrame.union(g.boundingBox!.clone().applyMatrix4(mesh.matrixWorld));
    }
    inFrame.applyMatrix4(rig.root.matrixWorld.clone().invert());
    const slot = ACCESSORY_SLOT[spec.kind];
    if (slot === 'head') {
      expect(inFrame.max.y).toBeGreaterThan(m.eyeY - 0.03);
      expect(inFrame.max.y).toBeLessThan(m.top + 0.08);
      expect(inFrame.min.y).toBeGreaterThan(m.jointY - 0.03);
    } else if (slot === 'neck') {
      expect(inFrame.getCenter(new Vector3()).y).toBeLessThan(m.jointY);
      expect(inFrame.getCenter(new Vector3()).y).toBeGreaterThan(m.neck.y - 0.12);
    } else {
      expect(inFrame.min.y).toBeLessThan(m.neck.y);
      expect(inFrame.max.y).toBeGreaterThan(m.chest!.y - 0.15);
    }
    // it moves with the bone: its place relative to the bone never changes
    const relative = (): Matrix4 => {
      rig.root.updateMatrixWorld(true);
      return bone!.matrixWorld.clone().invert().multiply(handle!.group.matrixWorld);
    };
    const before = relative();
    bone!.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 0.6);
    const after = relative();
    for (let i = 0; i < 16; i++) expect(after.elements[i]).toBeCloseTo(before.elements[i]!, 6);
    rig.dispose();
  });

  it.each(PEOPLE)(
    '%s: disposing the rig takes the accessory with it, geometry and materials',
    async (id) => {
      const rig = await personRig(id);
      const handle = dressRig(rig, id)!;
      const meshes = meshesOf(handle.group);
      let disposed = 0;
      for (const mesh of meshes) mesh.geometry.addEventListener('dispose', () => disposed++);
      const bone = handle.group.parent;
      expect(bone).not.toBeNull();
      rig.dispose();
      expect(handle.group.parent).toBeNull();
      expect(disposed).toBe(meshes.length);
      expect(() => handle.dispose()).not.toThrow();
    },
  );
});

describe('the animals (real rigs)', () => {
  const TRUSTED = ['cat'] as const;

  it('every animal is trusted; the ones with a neck are dressed', async () => {
    for (const id of ANIMALS) {
      const rig = await loadAnimalRig(id);
      try {
        const m = measureHead(rig)!;
        expect(placementTrusted(rig, m), id).toBe(true);
        expect(dressRig(rig, id) !== null, id).toBe(id === 'cat');
      } finally {
        rig.dispose();
      }
    }
  });

  it.each(TRUSTED)(
    '%s: a collar-type accessory on the head or neck, sized to the animal',
    async (id) => {
      const rig = await loadAnimalRig(id);
      try {
        const m = measureHead(rig);
        expect(m, id).not.toBeNull();
        const handle = dressRig(rig, id);
        expect(handle, id).not.toBeNull();
        expect(['neck', 'head']).toContain(handle!.slot);
        finiteGeometry(handle!.group);
        // a collar the size of the room (an odd skeleton scale) would be a bug
        expect(m!.neck.rx).toBeLessThan(0.14 * rig.height * 1.4);
        expect(m!.neck.rz).toBeLessThan(0.14 * rig.height * 1.4);
        const b = new Box3();
        for (const mesh of meshesOf(handle!.group)) {
          mesh.updateWorldMatrix(true, false);
          mesh.geometry.computeBoundingBox();
          b.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld));
        }
        const size = b.getSize(new Vector3());
        for (const v of [size.x, size.y, size.z]) {
          expect(v).toBeGreaterThan(0.01);
          expect(v).toBeLessThan(rig.height * 0.9);
        }
      } finally {
        rig.dispose();
      }
    },
  );

  it('a skeleton with no neck (dog, pug) wears no collar; one with a neck (cat) wears it on the neck bone', async () => {
    for (const [id, wears] of [
      ['pug', false],
      ['dog', false],
      ['cat', true],
    ] as const) {
      const rig = await loadAnimalRig(id);
      try {
        const handle = dressRig(rig, id);
        if (!wears) {
          expect(handle, id).toBeNull();
          continue;
        }
        expect(handle!.slot, id).toBe('neck');
        expect(handle!.group.parent, id).toBe(rig.bones.get('neck')?.node);
      } finally {
        rig.dispose();
      }
    }
  });

  it.each(TRUSTED)('%s: the accessory is freed with the rig', async (id) => {
    const rig = await loadAnimalRig(id);
    const handle = dressRig(rig, id)!;
    const meshes = meshesOf(handle.group);
    let disposed = 0;
    for (const mesh of meshes) mesh.geometry.addEventListener('dispose', () => disposed++);
    rig.dispose();
    expect(disposed).toBe(meshes.length);
    expect(handle.group.parent).toBeNull();
  });
});

describe('what has no accessory', () => {
  it('a character that is not on the roster, and a rig with no head', () => {
    const rig = fakeRig();
    expect(dressRig(rig, 'my-own-character-1a2b')).toBeNull();
    const headless = fakeRig();
    headless.bones.head!.removeFromParent();
    const gone = {
      ...headless,
      getBone: (n: string) => (n === 'head' ? null : (headless.bones[n] ?? null)),
    } as unknown as CharacterRig;
    expect(attachAccessory(gone, PERSONALITY.theo!.accessory)).toBeNull();
  });
});

describe('zero-AI: the personality code only draws', () => {
  const files = [
    'personality.ts',
    'accessories.ts',
    'quirkClips.ts',
    'quirkProps.ts',
    'animal/animalQuirks.ts',
  ];
  it.each(files)('%s makes no call to main, no network request and no model call', (file) => {
    const text = readFileSync(resolve(import.meta.dirname, file), 'utf8');
    expect(text).not.toMatch(
      /window\.crew|ipcRenderer|\bfetch\(|XMLHttpRequest|WebSocket|sendMessage|startTurn|child_process/,
    );
    expect(text).not.toMatch(/anthropic|openai|claude-|api[_-]?key/i);
  });
});
