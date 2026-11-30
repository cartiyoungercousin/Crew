import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Box3, Vector3, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { validateCharacterDef, type CharacterDef } from '@shared/character';
import { analyzeModel } from '@shared/customCharacter/analyze';
import { buildCustomDef } from '@shared/customCharacter/buildDef';
import { parseGlb as parseContainer, writeGlb } from '@shared/customCharacter/gltfContainer';
import type { GlbParts } from '@shared/customCharacter/gltfContainer';
import { AnimalRig } from '../animal/AnimalRig';
import { AnimalAnimator } from '../animal/animalPlayer';
import { AnimationPlayer } from '../animationPlayer';
import { GlbHumanRig, parseGlb } from '../GlbHumanRig';

const ROSTER = resolve(import.meta.dirname, '../../../../../assets/characters');

function readParts(id: string): GlbParts {
  const buffer = readFileSync(resolve(ROSTER, id, `${id}.glb`));
  return parseContainer(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength));
}

// A copy of a model with everything in its scene turned about Y: a file that faces another way.
function turned(parts: GlbParts, degrees: number): GlbParts {
  const json = JSON.parse(JSON.stringify(parts.json)) as GlbParts['json'];
  const nodes = json.nodes ?? [];
  const scene = json.scenes?.[json.scene ?? 0];
  const roots = scene?.nodes ?? [];
  const half = (degrees * Math.PI) / 360;
  nodes.push({
    name: 'Turn',
    rotation: [0, Math.sin(half), 0, Math.cos(half)],
    children: [...roots],
  });
  if (scene) scene.nodes = [nodes.length - 1];
  return { json, bin: parts.bin };
}

function defFor(
  parts: GlbParts,
  fileName: string,
  id: string,
  patch: Record<string, unknown> = {},
): CharacterDef {
  const bytes = writeGlb(parts.json, parts.bin);
  const analysis = analyzeModel(parseContainer(bytes), fileName, bytes.length);
  const json = buildCustomDef(analysis, {
    id,
    name: 'Test',
    credit: '',
    original: fileName,
    importedAt: '2026-11-18T00:00:00.000Z',
    fileBytes: bytes.length,
  }) as Record<string, unknown> & { custom: Record<string, unknown> };
  json.custom = { ...json.custom, ...patch };
  const checked = validateCharacterDef(json, id);
  if (!checked.ok) throw new Error(checked.errors.join('; '));
  return checked.def;
}

async function personRig(parts: GlbParts, def: CharacterDef): Promise<GlbHumanRig> {
  const bytes = writeGlb(parts.json, parts.bin);
  const gltf = await parseGlb(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  );
  return new GlbHumanRig(gltf, { def });
}

const world = (node: Object3D | null): Vector3 => {
  if (!node) throw new Error('missing bone');
  node.updateWorldMatrix(true, false);
  return node.getWorldPosition(new Vector3());
};

describe('a person the owner brought in becomes a rig the office can drive', () => {
  it('stands on the floor under its origin, at the standard height, with every bone found by the importer', async () => {
    const parts = readParts('maya');
    const def = defFor(parts, 'maya custom.glb', 'my-maya-0001');
    const rig = await personRig(parts, def);
    rig.root.updateMatrixWorld(true);
    for (const bone of ['hips', 'head', 'leftHand', 'rightFoot', 'leftIndexProximal'] as const) {
      expect(rig.getBone(bone), bone).not.toBeNull();
    }
    const box = new Box3().setFromObject(rig.root, true);
    expect(box.min.y).toBeCloseTo(0, 2);
    expect(box.max.y).toBeGreaterThan(rig.height * 0.9);
    // the middle of the feet is over the origin
    const feet = world(rig.getBone('leftFoot'))
      .add(world(rig.getBone('rightFoot')))
      .multiplyScalar(0.5);
    expect(Math.hypot(feet.x, feet.z)).toBeLessThan(0.02);
    expect(rig.flipXZ).toBe(false);
    rig.dispose();
  });

  for (const degrees of [0, 90, 180, 270]) {
    it(`faces +Z with its left on +X whichever way the file faces (${degrees} degrees), and typing reaches forward`, async () => {
      const parts = turned(readParts('maya'), degrees);
      const def = defFor(parts, 'turned.glb', 'my-turned-0001');
      expect(def.custom?.turn).toBe((360 - degrees) % 360);
      const rig = await personRig(parts, def);
      rig.root.updateMatrixWorld(true);
      const left = world(rig.getBone('leftUpperLeg'));
      const right = world(rig.getBone('rightUpperLeg'));
      expect(left.x - right.x).toBeGreaterThan(0.05 * rig.scale);
      expect(Math.abs(left.z - right.z)).toBeLessThan(0.02 * rig.scale);
      // pose it typing: the hands come out in front of the hips (+Z)
      const player = new AnimationPlayer(rig);
      player.play('proc:type.fast', 0, 0);
      for (let i = 0; i < 10; i++) {
        player.update(0.05);
        rig.update(0.05);
      }
      rig.root.updateMatrixWorld(true);
      const hips = world(rig.getBone('hips'));
      expect(world(rig.getBone('leftHand')).z - hips.z, `left hand at ${degrees}`).toBeGreaterThan(
        0.05,
      );
      expect(
        world(rig.getBone('rightHand')).z - hips.z,
        `right hand at ${degrees}`,
      ).toBeGreaterThan(0.05);
      // and the sides are still the sides while posed
      expect(world(rig.getBone('leftHand')).x).toBeGreaterThan(world(rig.getBone('rightHand')).x);
      rig.dispose();
    });
  }

  it('the owner’s "Turn around" fix flips a model that was facing the right way, and swaps left and right on request', async () => {
    const parts = readParts('maya');
    const flipped = await personRig(parts, defFor(parts, 'm.glb', 'my-m-0001', { turn: 180 }));
    flipped.root.updateMatrixWorld(true);
    // facing backwards now: its left is on -X
    expect(world(flipped.getBone('leftUpperLeg')).x).toBeLessThan(
      world(flipped.getBone('rightUpperLeg')).x,
    );
    expect(flipped.flipXZ).toBe(true);
    const swapped = await personRig(
      parts,
      defFor(parts, 'm.glb', 'my-m-0002', { swapSides: true }),
    );
    swapped.root.updateMatrixWorld(true);
    expect(world(swapped.getBone('leftUpperLeg')).x).toBeLessThan(
      world(swapped.getBone('rightUpperLeg')).x,
    );
    flipped.dispose();
    swapped.dispose();
  });

  it('a skirt gets cloth over the thighs while seated and none standing', async () => {
    const parts = readParts('maya');
    const def = defFor(parts, 'm.glb', 'my-skirt-0001', { skirt: '#aa4455' });
    const rig = await personRig(parts, def);
    const cover = rig.root.getObjectByName('LapCover');
    expect(cover).toBeDefined();
    rig.setSeated(false);
    for (let i = 0; i < 12; i++) rig.update(0.05);
    expect(cover?.children.some((c) => c.visible)).toBe(false);
    rig.setSeated(true);
    for (let i = 0; i < 12; i++) rig.update(0.05);
    expect(cover?.children.some((c) => c.visible)).toBe(true);
    rig.dispose();
  });
});

describe('an animal the owner brought in becomes a rig the office can drive', () => {
  async function animalRig(def: CharacterDef): Promise<AnimalRig> {
    const buffer = readFileSync(resolve(ROSTER, 'cat', 'cat.glb'));
    const gltf = await parseGlb(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer,
    );
    return new AnimalRig(gltf, { def });
  }

  it('measures its own size, centre and facing and puts its feet on the floor, head forward', async () => {
    const parts = readParts('cat');
    const def = defFor(parts, 'my cat.glb', 'my-cat-0001');
    expect(def.custom?.species).toBe('cat');
    const rig = await animalRig(def);
    rig.root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(rig.root, true);
    expect(box.min.y).toBeCloseTo(0, 1);
    expect(box.max.y).toBeCloseTo(rig.height, 1);
    const head = rig.boneWorld('head', new Vector3());
    const hips = rig.boneWorld('hips', new Vector3());
    expect(head && hips && head.z - hips.z).toBeGreaterThan(0.1);
    expect(rig.stride?.walk).toBeGreaterThan(0.2);
    expect(rig.species).toBe('cat');
    // the file's own clips are known under the catalog's names
    expect(rig.clips.has('Walk')).toBe(true);
    rig.dispose();
  });

  it('walks with a procedural gait when the file has no walk clip, following the distance walked', async () => {
    const parts = readParts('cat');
    const base = defFor(parts, 'my cat.glb', 'my-cat-0002');
    const def = { ...base, custom: { ...base.custom!, clips: {} } } as CharacterDef;
    const rig = await animalRig(def);
    const animator = new AnimalAnimator(rig);
    animator.play('proc:animal.gait', 0, 0);
    expect([...rig.bones.keys()]).toContain('legFL_upper');
    const upper = rig.bones.get('legFL_upper')!.node;
    const angles: number[] = [];
    for (let step = 0; step < 24; step++) {
      animator.params.walkPhase += 0.2;
      animator.update(1 / 30);
      angles.push(upper.quaternion.angleTo(rig.bones.get('legFL_upper')!.restQuat));
    }
    expect(angles.every(Number.isFinite)).toBe(true);
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(0.2);
    for (const b of rig.bones.values())
      expect(b.node.quaternion.toArray().every(Number.isFinite)).toBe(true);
    rig.dispose();
  });
});
