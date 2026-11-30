import { closeSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateCharacterDef, type CharacterDef } from '@shared/character';
import { UNIVERSAL_TO_VRM } from './GlbHumanRig';
import { portraitFraming, visibleHeight, type PortraitSubject } from './portraitFraming';
import { HEAD_BONE_FRACTION, STANDARD_CHARACTER_HEIGHT } from './scale';

const root = resolve(import.meta.dirname, '../../../../assets/characters');

interface Gltf {
  nodes?: { name?: string; extras?: { crew?: unknown } }[];
  extensions?: {
    VRM?: { humanoid?: { humanBones?: { bone: string; node: number }[] } };
    VRMC_vrm?: { humanoid?: { humanBones?: { head?: { node: number } } } };
  };
}

function gltfJson(file: string): Gltf {
  const fd = openSync(file, 'r');
  try {
    const head = Buffer.alloc(20);
    readSync(fd, head, 0, 20, 0);
    const length = head.readUInt32LE(12);
    const body = Buffer.alloc(length);
    readSync(fd, body, 0, length, 20);
    return JSON.parse(body.toString('utf8')) as Gltf;
  } finally {
    closeSync(fd);
  }
}

function roster(): { id: string; def: CharacterDef; model: string }[] {
  return readdirSync(root)
    .filter((name) => statSync(resolve(root, name)).isDirectory())
    .map((id) => {
      const json = JSON.parse(
        readFileSync(resolve(root, id, `${id}.char.json`), 'utf8'),
      ) as unknown;
      const result = validateCharacterDef(json, id);
      if (!result.ok) throw new Error(`${id}: ${result.errors.join('; ')}`);
      return { id, def: result.def, model: resolve(root, id, result.def.model) };
    });
}

function subjectFromFile(def: CharacterDef, model: string): PortraitSubject | null {
  const gltf = gltfJson(model);
  const height = STANDARD_CHARACTER_HEIGHT * def.scale;
  if (def.rig === 'vrm') {
    const v0 = gltf.extensions?.VRM?.humanoid?.humanBones?.find((b) => b.bone === 'head')?.node;
    const v1 = gltf.extensions?.VRMC_vrm?.humanoid?.humanBones?.head?.node;
    const node = v0 ?? v1;
    if (node === undefined || !gltf.nodes?.[node]) return null;
  } else if (def.rig === 'universal') {
    const names = (gltf.nodes ?? []).map((n) => n.name ?? '');
    const head = Object.entries(UNIVERSAL_TO_VRM).find(([, vrm]) => vrm === 'head')?.[0];
    if (!head || !names.includes(head)) return null;
  } else {
    const raw = (gltf.nodes ?? []).map((n) => n.extras?.crew).find((c) => c !== undefined);
    const crew = (typeof raw === 'string' ? JSON.parse(raw) : raw) as
      { anchors?: { nose?: number[]; headTop?: number } } | undefined;
    const nose = crew?.anchors?.nose;
    const top = crew?.anchors?.headTop;
    if (!nose || nose.length !== 3 || !nose.every(Number.isFinite) || !(top && top > 0))
      return null;
    // model units -> world units: the head top stands at the character's height
    const k = height / top;
    return { kind: 'animal', anchor: [0, nose[1]! * k, nose[2]! * k], top: height, height };
  }
  const anchorY = height * HEAD_BONE_FRACTION;
  return { kind: 'person', anchor: [0, anchorY, 0], top: anchorY + 0.14 * height, height };
}

describe('every roster entry has a resolvable portrait framing', () => {
  const entries = roster();

  it('finds the shipped characters', () => {
    expect(entries.length).toBeGreaterThanOrEqual(10);
  });

  it.each(entries.map((e) => [e.id, e] as const))(
    '%s: a head or nose anchor, and a camera on the head',
    (_id, entry) => {
      const subject = subjectFromFile(entry.def, entry.model);
      expect(subject, `${entry.id} has no head bone or nose anchor to frame`).not.toBeNull();
      const cam = portraitFraming(subject!, entry.def.portrait);
      expect(cam.position.every(Number.isFinite)).toBe(true);
      expect(cam.target.every(Number.isFinite)).toBe(true);
      // aimed at the head, not at the body: in the top part of the character
      expect(cam.target[1]).toBeGreaterThan(0.72 * subject!.height);
      expect(cam.target[1]).toBeLessThan(1.15 * subject!.height);
      // and close: the picture covers the head, not the whole character
      expect(visibleHeight(cam)).toBeLessThan(0.75 * subject!.height);
      expect(visibleHeight(cam)).toBeGreaterThan(0.1 * subject!.height);
      // the kind of subject follows the skeleton
      expect(subject!.kind).toBe(entry.def.rig === 'quadruped' ? 'animal' : 'person');
    },
  );
});
