import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateCharacterDef } from '../character';
import { analyzeModel } from './analyze';
import { parseBoneName, prettyName, wordsOf } from './boneNames';
import {
  applyCustomPatch,
  buildCustomDef,
  cleanName,
  makeCharacterId,
  speciesFor,
} from './buildDef';
import {
  decodeDataUri,
  imageBytesInBin,
  isSafeRelativeUri,
  looksLikeGltfText,
  packGltf,
  parseGlb,
  replaceImageData,
  sniffImage,
  writeGlb,
  type GltfJson,
} from './gltfContainer';
import { inspectModel } from './gltfModel';
import { mapHumanoid, mapVrmHumanoid, REQUIRED_HUMAN_BONES } from './humanoidMap';
import { ModelError } from './modelError';
import { mapQuadruped, pickClips } from './quadrupedMap';
import {
  ASSETS,
  animalBones,
  NAMERS,
  personBones,
  readRoster,
  renameNodes,
  skeletonGltf,
} from './fixtures.testutil';

describe('glTF container', () => {
  it('reads a real .glb and round-trips through writeGlb', () => {
    const { parts } = readRoster('maya');
    expect(parts.json.nodes?.length).toBeGreaterThan(50);
    const again = parseGlb(writeGlb(parts.json, parts.bin));
    expect(again.json.nodes?.length).toBe(parts.json.nodes?.length);
    expect(again.bin?.length).toBe(parts.bin?.length);
  });

  it('refuses what is not a model, in words the owner can use', () => {
    expect(() => parseGlb(new Uint8Array(40))).toThrowError(/not a 3D model/);
    expect(() =>
      parseGlb(new TextEncoder().encode('hello world, I am a text file, hi')),
    ).toThrowError(ModelError);
    const good = readRoster('maya').bytes;
    expect(() => parseGlb(good.subarray(0, 200))).toThrowError(/cut off/);
    const old = new Uint8Array(good.subarray(0, 30));
    new DataView(old.buffer).setUint32(4, 1, true);
    expect(() => parseGlb(old)).toThrowError(/glTF 1.0/);
  });

  it('refuses a damaged JSON chunk and a JSON chunk that is not glTF 2', () => {
    const bad = writeGlb({ asset: { version: '2.0' } }, null);
    const text = new TextDecoder().decode(bad);
    const broken = new TextEncoder().encode(text.replace('"version":"2.0"}', '"version":"2.0"'));
    expect(() => parseGlb(broken)).toThrowError(ModelError);
    expect(() => parseGlb(writeGlb({ asset: { version: '1.0' } }, null))).toThrowError(/1.0/);
    expect(() => parseGlb(writeGlb({}, null))).toThrowError(/not a 3D model/);
  });

  it('knows glTF text from binary', () => {
    expect(looksLikeGltfText(new TextEncoder().encode('  {"asset":{}}'))).toBe(true);
    expect(looksLikeGltfText(readRoster('maya').bytes)).toBe(false);
  });

  it('sniffs image sizes from headers without decoding', () => {
    const png = new Uint8Array(33);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const dv = new DataView(png.buffer);
    dv.setUint32(16, 4096);
    dv.setUint32(20, 2048);
    png[25] = 6;
    expect(sniffImage(png)).toEqual({ mime: 'image/png', width: 4096, height: 2048, alpha: true });
    const jpg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x04, 0x00, 0x08, 0x00, 3, 0, 0, 0,
      0,
    ]);
    expect(sniffImage(jpg)).toMatchObject({ mime: 'image/jpeg', width: 2048, height: 1024 });
    expect(sniffImage(new Uint8Array(40))).toBeNull();
  });

  it('packs a .gltf with data and external files into one .glb, and refuses paths that leave its folder', () => {
    const png = new Uint8Array(40);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    new DataView(png.buffer).setUint32(16, 64);
    new DataView(png.buffer).setUint32(20, 64);
    const json: GltfJson = {
      asset: { version: '2.0' },
      buffers: [
        { byteLength: 8, uri: 'mesh.bin' },
        { byteLength: 4, uri: 'data:application/octet-stream;base64,AAECAw==' },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 8 },
        { buffer: 1, byteOffset: 0, byteLength: 4 },
      ],
      images: [{ uri: 'tex/skin.png' }],
    };
    const files: Record<string, Uint8Array> = {
      'mesh.bin': new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
      'tex/skin.png': png,
    };
    const glb = packGltf(json, (uri) => files[uri] ?? null);
    const parsed = parseGlb(glb);
    expect(parsed.json.buffers).toEqual([{ byteLength: parsed.bin!.length }]);
    expect(parsed.json.images?.[0]).toMatchObject({ mimeType: 'image/png' });
    expect(parsed.json.images?.[0]?.uri).toBeUndefined();
    expect(imageBytesInBin(parsed.json, parsed.bin, 0)?.length).toBe(40);
    // the second buffer's view moved past the first buffer
    expect(parsed.json.bufferViews?.[1]?.byteOffset).toBe(8);
    expect(Array.from(parsed.bin!.subarray(8, 12))).toEqual([0, 1, 2, 3]);

    for (const bad of [
      '../secret.bin',
      '/etc/passwd',
      'C:/x.bin',
      'file:///x.bin',
      'a\\b.bin',
      'http://x/y.png',
    ]) {
      expect(
        () =>
          packGltf({ ...json, buffers: [{ byteLength: 8, uri: bad }] }, () => new Uint8Array(8)),
        bad,
      ).toThrowError(/outside its own folder/);
    }
    expect(() => packGltf(json, () => null)).toThrowError(/not next to it/);
    expect(decodeDataUri('data:text/plain,hello%20world')?.bytes.length).toBe(11);
    expect(isSafeRelativeUri('textures/a b.png')).toBe(true);
    expect(isSafeRelativeUri('textures/%2e%2e/a.png')).toBe(false);
    expect(isSafeRelativeUri('')).toBe(false);
  });
});

describe('bone names', () => {
  it('reads the side and the part out of every rig family\u2019s habits', () => {
    const cases: [string, string, 'left' | 'right' | null][] = [
      ['mixamorig:LeftUpLeg', 'upleg', 'left'],
      ['upperarm_r', 'upperarm', 'right'],
      ['DEF-upper_arm.L', 'upperarm', 'left'],
      ['lShldrBend', 'shldr', 'left'],
      ['Bip01 R Thigh', 'thigh', 'right'],
      ['CC_Base_L_Forearm', 'forearm', 'left'],
      ['J_Bip_R_UpperArm', 'upperarm', 'right'],
      ['LeftHandIndex1', 'handindex', 'left'],
      ['Hips', 'hips', null],
      ['spine.002', 'spine', null],
    ];
    for (const [raw, base, side] of cases) {
      const p = parseBoneName(raw);
      expect([p.base, p.side], raw).toEqual([base, side]);
    }
    expect(parseBoneName('forearm_twist_01_l').extra).toBe(true);
    expect(parseBoneName('mixamorig:HeadTop_End').extra).toBe(true);
    expect(parseBoneName('ik_hand_gun').extra).toBe(true);
    expect(wordsOf('LeftHandIndex1')).toEqual(['left', 'hand', 'index', '1']);
  });

  it('makes readable names out of file names and safe ids out of names', () => {
    expect(prettyName('my_cool-model_v2.glb')).toBe('My cool model v2');
    expect(prettyName('12345.vrm')).toBe('My character');
    expect(cleanName('  Ada\u0000   Lovelace  ')).toBe('Ada Lovelace');
    expect(cleanName('x'.repeat(100)).length).toBe(40);
    const id = makeCharacterId('Zo\u00eb the Great!', () => 0.5);
    expect(id).toBe('my-zoe-the-great-7fff');
    expect(
      validateCharacterDef(
        { schema: 1, id, name: 'x', model: `${id}.glb`, kind: 'glb', rig: 'universal' },
        id,
      ).ok,
    ).toBe(true);
    expect(makeCharacterId('\u3042\u3044\u3046', () => 0)).toBe('my-character-0000');
    expect(speciesFor('Fluffy Kitten')).toBe('cat');
    expect(speciesFor('Rex the dog')).toBe('pug');
  });
});

const ROSTER_PEOPLE = ['maya', 'theo', 'priya', 'gus', 'mei', 'jonah'] as const;

/** The universal skeleton's names for the bones the humanoid needs (what the roster pipeline maps) */
const UNIVERSAL: Record<string, string> = {
  hips: 'pelvis',
  spine: 'spine_01',
  chest: 'spine_02',
  upperChest: 'spine_03',
  neck: 'neck_01',
  head: 'Head',
  leftShoulder: 'clavicle_l',
  leftUpperArm: 'upperarm_l',
  leftLowerArm: 'lowerarm_l',
  leftHand: 'hand_l',
  leftUpperLeg: 'thigh_l',
  leftLowerLeg: 'calf_l',
  leftFoot: 'foot_l',
  leftToes: 'ball_l',
  rightShoulder: 'clavicle_r',
  rightUpperArm: 'upperarm_r',
  rightLowerArm: 'lowerarm_r',
  rightHand: 'hand_r',
  rightUpperLeg: 'thigh_r',
  rightLowerLeg: 'calf_r',
  rightFoot: 'foot_r',
  rightToes: 'ball_r',
  leftIndexProximal: 'index_01_l',
  leftIndexDistal: 'index_03_l',
  rightLittleIntermediate: 'pinky_02_r',
  leftThumbMetacarpal: 'thumb_01_l',
  leftThumbProximal: 'thumb_02_l',
  leftThumbDistal: 'thumb_03_l',
};

describe('finding the person in a skeleton', () => {
  it.each(ROSTER_PEOPLE)(
    'maps the roster person %s (named like the Unreal mannequin) the way the roster pipeline does',
    (id) => {
      const model = inspectModel(readRoster(id).parts);
      const map = mapHumanoid(model);
      expect(map.ok, map.missing.join()).toBe(true);
      expect(map.method).toBe('names');
      const nameOf = (bone: string): string => model.nodes[map.bones[bone] as number]!.name;
      for (const [bone, name] of Object.entries(UNIVERSAL)) expect(nameOf(bone), bone).toBe(name);
      expect(map.turn).toBe(0); // the roster faces +Z
      expect(map.swappedSides).toBe(false);
      expect(map.fingerCount).toBe(30);
      // unmapped bones are reported, not hidden: the root is the one joint no humanoid bone names
      expect(map.unmapped).toContain('root');
      expect(map.armAngle).not.toBeNull();
    },
  );

  const bones = personBones();
  for (const family of Object.keys(NAMERS)) {
    it(`maps a person whose bones are named like ${family} to the same bones as the reference`, () => {
      const reference = mapHumanoid(inspectModel(skeletonGltf(bones, (k) => k)));
      // The reference uses camel-case keys as names (leftUpperArm...), which the heuristics also
      // read.
      expect(reference.ok, reference.missing.join()).toBe(true);
      const parts = skeletonGltf(bones, NAMERS[family] as (key: string) => string);
      const model = inspectModel(parts);
      const map = mapHumanoid(model);
      expect(map.ok, `${family} missing ${map.missing.join()}`).toBe(true);
      const expectBone = (bone: string, key: string): void => {
        expect(model.nodes[map.bones[bone] as number]?.world, `${family} ${bone}`).toEqual(
          inspectModel(skeletonGltf(bones, (k) => k)).nodes[bones.findIndex((b) => b.key === key)]!
            .world,
        );
      };
      for (const bone of REQUIRED_HUMAN_BONES) expectBone(bone, bone);
      expectBone('leftToes', 'leftToes');
      expectBone('rightIndexIntermediate', 'rightIndex2');
      expect(map.turn).toBe(0);
      expect(map.swappedSides).toBe(false);
    });
  }

  it('reads the arms in an A-pose and a model that faces the other way', () => {
    const faced = mapHumanoid(
      inspectModel(
        skeletonGltf(personBones(), NAMERS.mixamo as (k: string) => string, { turn: 180 }),
      ),
    );
    expect(faced.ok).toBe(true);
    expect(faced.turn).toBe(180);
    const sideways = mapHumanoid(
      inspectModel(
        skeletonGltf(personBones(), NAMERS.mixamo as (k: string) => string, { turn: 90 }),
      ),
    );
    expect(sideways.turn).toBe(270);
    expect(
      mapHumanoid(inspectModel(skeletonGltf(personBones(), NAMERS.mixamo as (k: string) => string)))
        .armAngle,
    ).toBe(0);
  });

  it('notices a file where left and right are named the wrong way round and swaps them', () => {
    const map = mapHumanoid(
      inspectModel(
        skeletonGltf(personBones(), NAMERS.mixamo as (k: string) => string, { mirrorNames: true }),
      ),
    );
    expect(map.ok).toBe(true);
    expect(map.swappedSides).toBe(true);
    // after the swap the "left" arm is the one on +X again
    const model = inspectModel(
      skeletonGltf(personBones(), NAMERS.mixamo as (k: string) => string, { mirrorNames: true }),
    );
    expect(model.nodes[map.bones.leftUpperArm as number]!.world[0]).toBeGreaterThan(0);
    expect(model.nodes[map.bones.rightUpperArm as number]!.world[0]).toBeLessThan(0);
  });

  it('builds the forearm and thigh from the shape when only the hand and foot have names', () => {
    const opaque = new Map<string, string>();
    const parts = skeletonGltf(personBones(), (k) => {
      if (/(UpperArm|LowerArm|UpperLeg|LowerLeg|Shoulder)$/.test(k)) {
        if (!opaque.has(k)) opaque.set(k, `Bone.${String(opaque.size).padStart(3, '0')}`);
        return opaque.get(k) as string;
      }
      return k;
    });
    const map = mapHumanoid(inspectModel(parts));
    expect(map.ok, map.missing.join()).toBe(true);
    expect(map.method).toBe('names+shape');
  });

  it('says which bones are missing when it cannot find a person', () => {
    const noLegs = personBones().filter((b) => !/Leg|Foot|Toes/.test(b.key));
    const map = mapHumanoid(inspectModel(skeletonGltf(noLegs, (k) => k)));
    expect(map.ok).toBe(false);
    expect(map.missing).toEqual(expect.arrayContaining(['leftUpperLeg', 'rightFoot']));
  });

  it('flags skirts and dresses by name and takes the skirt colour', () => {
    const parts = skeletonGltf(personBones(), (k) => k);
    parts.json.materials = [
      { name: 'Body' },
      { name: 'Skirt', pbrMetallicRoughness: { baseColorFactor: [0.2, 0.05, 0.05, 1] } },
    ];
    const map = mapHumanoid(inspectModel(parts));
    expect(map.skirted).toBe(true);
    expect(map.skirtColor).toMatch(/^#[0-9a-f]{6}$/);
    const headdress = skeletonGltf(personBones(), (k) => (k === 'headTop' ? 'Headdress' : k));
    expect(mapHumanoid(inspectModel(headdress)).skirted).toBe(false);
  });
});

describe('VRM files', () => {
  it('reads the humanoid table and the licence of a real VRM 0.x', () => {
    const { parts } = readRoster('fumiriya', 'vrm');
    const model = inspectModel(parts);
    expect(model.vrm?.version).toBe('0');
    const map = mapVrmHumanoid(model);
    expect(map.ok).toBe(true);
    expect(map.bones.hips).toBeDefined();
    expect(map.bones.leftThumbMetacarpal).toBeDefined();
    expect(model.hints.licence.length + model.hints.author.length).toBeGreaterThan(0);
  });

  it('reads a VRM 1.0 table and meta', () => {
    const parts = skeletonGltf(personBones(), (k) => k);
    const idx = (key: string): number => personBones().findIndex((b) => b.key === key);
    parts.json.extensionsUsed = ['VRMC_vrm'];
    parts.json.extensions = {
      VRMC_vrm: {
        specVersion: '1.0',
        meta: {
          name: 'Nova',
          authors: ['Sam'],
          licenseUrl: 'https://vrm.dev/licenses/1.0/',
          commercialUsage: 'personalNonProfit',
        },
        humanoid: { humanBones: { hips: { node: idx('hips') }, head: { node: idx('head') } } },
      },
    };
    const model = inspectModel(parts);
    expect(model.vrm).toMatchObject({ version: '1', title: 'Nova', author: 'Sam' });
    const map = mapVrmHumanoid(model);
    expect(map.ok).toBe(false); // the table lacks the arms and legs: refused with the list
    expect(map.missing).toContain('leftHand');
    expect(() => analyzeModel(parts, 'nova.vrm', 1000)).toThrowError(
      /could not find the bones of a person/,
    );
  });
});

describe('finding the animal in a skeleton', () => {
  it.each(['pug', 'cat', 'dog'] as const)(
    'maps the roster animal %s with its own names, and faces it the way its builder said',
    (id) => {
      const { parts } = readRoster(id);
      const model = inspectModel(parts);
      // Crew's own animals are not people
      expect(mapHumanoid(model).ok).toBe(false);
      const map = mapQuadruped(model);
      expect(map.ok, map.why).toBe(true);
      for (const leg of ['FL', 'FR', 'BL', 'BR']) {
        expect(map.bones[`leg${leg}_upper`], `${id} ${leg}`).toBeDefined();
        expect(map.bones[`leg${leg}_lower`], `${id} ${leg}`).toBeDefined();
      }
      expect(model.nodes[map.bones.head as number]!.name).toBe('head');
      expect(model.nodes[map.bones.hips as number]!.name).toBe('hips');
      expect(map.exact).toBe(true);
      const extras = model.crew as { faceYaw: number } | null;
      expect(map.faceYaw).toBe(extras!.faceYaw);
      expect(Object.keys(map.clips).length).toBeGreaterThan(0);
    },
  );

  it('picks the file\u2019s own clips by role', () => {
    expect(
      pickClips([
        { name: 'Armature|Idle', duration: 2 },
        { name: 'Idle_To_Sit', duration: 1 },
        { name: 'Walk', duration: 1 },
        { name: 'Gallop', duration: 1 },
        { name: 'Pose', duration: 0.01 },
      ]),
    ).toEqual({
      idle: 'Armature|Idle',
      walk: 'Walk',
      run: 'Gallop',
      sit: 'Idle_To_Sit',
    });
  });

  for (const naming of ['bones', 'plain'] as const) {
    it(`finds the four legs, the head, the tail and the way it faces in a generic dog (${naming} names)`, () => {
      const { bones, names } = animalBones({ naming });
      const mapped = skeletonGltf(bones, (k) => names[k] as string);
      const model = inspectModel(mapped);
      expect(mapHumanoid(model).ok).toBe(false);
      const map = mapQuadruped(model);
      expect(map.ok, map.why).toBe(true);
      const round = (v: readonly number[]): number[] => v.map((x) => Math.round(x * 1e6) / 1e6);
      const world = (bone: string): number[] =>
        round(model.nodes[map.bones[bone] as number]!.world);
      const at = (key: string): number[] => round(bones.find((b) => b.key === key)!.at);
      // left is +X when the dog faces +Z
      expect(world('legFL_upper')).toEqual(at('fUpperL'));
      expect(world('legFR_upper')).toEqual(at('fUpperR'));
      expect(world('legBL_upper')).toEqual(at('bUpperL'));
      expect(world('legBR_lower')).toEqual(at('bLowerR'));
      expect(world('legFL_girdle')).toEqual(at('fCollarL'));
      expect(world('legBL_paw')).toEqual(at('bPawL'));
      expect(world('head')).toEqual(at('head'));
      expect(map.faceYaw).toBe(0);
      expect(map.bones.legBL_girdle).toBeUndefined(); // the back legs have no collar bone
      expect(Object.values(map.bones)).not.toContain(bones.findIndex((b) => b.key === 'ikFL')); // control bones are never body bones
      if (naming === 'bones') {
        expect(world('tail1')).toEqual(at('tail1'));
        expect(world('tail3')).toEqual(at('tail3'));
      }
    });
  }

  it('turns the animal to face +Z when the file faces +X or -Z', () => {
    const { bones, names } = animalBones();
    const east = mapQuadruped(
      inspectModel(skeletonGltf(bones, (k) => names[k] as string, { turn: 90 })),
    );
    expect(east.faceYaw).toBe(-90);
    const south = mapQuadruped(
      inspectModel(skeletonGltf(bones, (k) => names[k] as string, { turn: 180 })),
    );
    expect(Math.abs(south.faceYaw)).toBe(180);
  });

  it('refuses a skeleton with fewer than four legs', () => {
    const { bones, names } = animalBones();
    const threeLegged = bones.filter(
      (b) =>
        !b.key.startsWith('bLowerR') &&
        !b.key.startsWith('bPawR') &&
        !b.key.startsWith('bToeR') &&
        b.key !== 'bUpperR',
    );
    const map = mapQuadruped(inspectModel(skeletonGltf(threeLegged, (k) => names[k] as string)));
    expect(map.ok).toBe(false);
  });
});

describe('analysing a file', () => {
  const people = (
    name = 'cool person.glb',
  ): { parts: ReturnType<typeof skeletonGltf>; name: string } => ({
    parts: skeletonGltf(personBones(), NAMERS.mixamo as (k: string) => string),
    name,
  });

  it('turns a person into a definition that validates, in the People group, out of the random pool', () => {
    const { parts, name } = people();
    const analysis = analyzeModel(parts, name, 5000);
    expect(analysis.kind).toBe('humanoid');
    expect(analysis.name).toBe('Cool person');
    const json = buildCustomDef(analysis, {
      id: 'my-cool-person-1a2b',
      name: analysis.name,
      credit: 'CC0 by me',
      original: name,
      importedAt: '2026-11-18T00:00:00.000Z',
      fileBytes: 5000,
    });
    const checked = validateCharacterDef(json, 'my-cool-person-1a2b');
    expect(checked.ok, checked.ok ? '' : checked.errors.join('; ')).toBe(true);
    if (!checked.ok) return;
    expect(checked.def).toMatchObject({
      kind: 'glb',
      rig: 'universal',
      group: 'people',
      inRandomPool: false,
      model: 'my-cool-person-1a2b.glb',
      presentation: 'neutral',
    });
    expect(checked.def.custom).toMatchObject({
      source: 'custom',
      credit: 'CC0 by me',
      turn: 0,
      swapSides: false,
      original: 'cool person.glb',
    });
    expect(Object.keys(checked.def.custom!.bones)).toEqual(
      expect.arrayContaining([...REQUIRED_HUMAN_BONES]),
    );
    expect(checked.def.signatures.length).toBe(2);
  });

  it('turns an animal into a definition that covers every state and has a procedural gait when the file has no clips', () => {
    const { bones, names } = animalBones();
    const analysis = analyzeModel(
      skeletonGltf(bones, (k) => names[k] as string),
      'rex the dog.glb',
      9000,
    );
    expect(analysis.kind).toBe('animal');
    expect(analysis.warnings.join(' ')).toMatch(/No walking animation/);
    const json = buildCustomDef(analysis, {
      id: 'my-rex-0001',
      name: analysis.name,
      credit: '',
      original: 'rex the dog.glb',
      importedAt: '2026-11-18T00:00:00.000Z',
      fileBytes: 9000,
    });
    const checked = validateCharacterDef(json, 'my-rex-0001');
    expect(checked.ok, checked.ok ? '' : checked.errors.join('; ')).toBe(true);
    if (!checked.ok) return;
    expect(checked.def).toMatchObject({
      kind: 'glb',
      rig: 'quadruped',
      group: 'animals',
      animalSeat: 'chair',
      scale: 0.5,
    });
    for (const state of [
      'idle',
      'walk',
      'run',
      'sit',
      'type',
      'celebrate',
      'carry',
      'entrance',
      'exit',
    ] as const) {
      expect(checked.def.animations[state].length, state).toBeGreaterThan(0);
    }
    // the animal's own bones are stored, never the three the failed person map found
    expect(analysis.humanoid).toBeNull();
    expect(Object.keys(checked.def.custom!.bones)).toEqual(
      expect.arrayContaining([
        'head',
        'hips',
        'legFL_upper',
        'legFR_lower',
        'legBL_paw',
        'legBR_upper',
      ]),
    );
    expect(checked.def.animations.walk.map((c) => c.ref)).toEqual(['proc:animal.gait']);
    expect(checked.def.animations.run.map((c) => c.ref)).toEqual(['proc:animal.gaitRun']);
    expect(checked.def.handoff.style).toBe('mouth');
  });

  it('uses the file\u2019s own walk clip when it has one', () => {
    const { bones, names } = animalBones();
    const parts = skeletonGltf(bones, (k) => names[k] as string);
    parts.json.accessors = [{ count: 3 }, { count: 2, max: [1.2] }];
    parts.json.animations = [
      { name: 'Idle', samplers: [{ input: 1, output: 1 }], channels: [] },
      { name: 'Walk', samplers: [{ input: 1, output: 1 }], channels: [] },
    ];
    const analysis = analyzeModel(parts, 'kitten.glb', 100);
    const json = buildCustomDef(analysis, {
      id: 'my-kitten-0002',
      name: 'Kitten',
      credit: '',
      original: 'kitten.glb',
      importedAt: '2026-11-18T00:00:00.000Z',
      fileBytes: 100,
    });
    const checked = validateCharacterDef(json, 'my-kitten-0002');
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.def.animations.walk.map((c) => c.ref)).toEqual(['clip:Walk']);
    expect(checked.def.animations.run.map((c) => c.ref)).toEqual(['clip:Walk']);
    expect(checked.def.custom?.clips).toEqual({ idle: 'Idle', walk: 'Walk' });
    expect(checked.def.custom?.species).toBe('cat');
    expect(checked.def.animalSeat).toBe('desk');
  });

  it('turns a real VRM into a definition in the Anime group with its licence as the credit', () => {
    const { parts, bytes } = readRoster('fumiriya', 'vrm');
    const analysis = analyzeModel(parts, 'fumiriya.vrm', bytes.length);
    expect(analysis.kind).toBe('vrm');
    expect(analysis.storedExt).toBe('vrm');
    expect(analysis.vrmVersion).toBe('0');
    const json = buildCustomDef(analysis, {
      id: 'my-fumi-0003',
      name: analysis.name,
      credit: analysis.credit,
      original: 'fumiriya.vrm',
      importedAt: '2026-11-18T00:00:00.000Z',
      fileBytes: bytes.length,
    });
    const checked = validateCharacterDef(json, 'my-fumi-0003');
    expect(checked.ok, checked.ok ? '' : checked.errors.join('; ')).toBe(true);
    if (!checked.ok) return;
    expect(checked.def).toMatchObject({
      kind: 'vrm',
      rig: 'vrm',
      group: 'anime',
      model: 'my-fumi-0003.vrm',
      inRandomPool: false,
    });
    expect(checked.def.custom?.bones).toEqual({}); // a VRM carries its own bone table
  });

  const expectCode = (fn: () => unknown, code: string, pattern: RegExp): void => {
    try {
      fn();
    } catch (error) {
      expect(error).toBeInstanceOf(ModelError);
      expect((error as ModelError).code).toBe(code);
      expect((error as ModelError).message).toMatch(pattern);
      return;
    }
    throw new Error(`expected a ${code} error`);
  };

  it('refuses a model with no skeleton, so it cannot walk', () => {
    const parts = skeletonGltf(personBones(), (k) => k);
    parts.json.skins = [];
    expectCode(
      () => analyzeModel(parts, 'statue.glb', 100),
      'no-skeleton',
      /no skeleton, so it can.t walk/,
    );
  });

  it('refuses a skeleton that is neither a person nor an animal, listing what is missing', () => {
    const blob = Array.from({ length: 12 }, (_, i) => ({
      key: `b${i}`,
      parent: i === 0 ? null : `b${i - 1}`,
      at: [0, i * 0.1, 0] as [number, number, number],
    }));
    expectCode(
      () =>
        analyzeModel(
          skeletonGltf(blob, (k) => k),
          'snake.glb',
          100,
        ),
      'not-humanoid',
      /missing:.*head/,
    );
  });

  it('refuses the wrong extension, oversized files, too many triangles, Draco, KTX2 and huge textures', () => {
    const { parts } = people();
    expectCode(() => analyzeModel(parts, 'x.fbx', 100), 'unsupported-format', /Blender/);
    expectCode(() => analyzeModel(parts, 'x.zip', 100), 'unsupported-format', /archive/);
    expectCode(
      () => analyzeModel(parts, 'x.glb', 61 * 1048576),
      'too-big',
      /61 MB; the limit is 60 MB/,
    );
    const heavy = skeletonGltf(personBones(), (k) => k);
    heavy.json.accessors = [{ count: 3_000_000 }];
    expectCode(
      () => analyzeModel(heavy, 'heavy.glb', 100),
      'too-detailed',
      /1000 k triangles; the limit is 300 k/,
    );
    const draco = skeletonGltf(personBones(), (k) => k);
    draco.json.extensionsUsed = ['KHR_draco_mesh_compression'];
    expectCode(() => analyzeModel(draco, 'd.glb', 100), 'draco', /Draco compression/);
    const ktx = skeletonGltf(personBones(), (k) => k);
    ktx.json.extensionsUsed = ['KHR_texture_basisu'];
    expectCode(() => analyzeModel(ktx, 'k.glb', 100), 'ktx2', /KTX2/);
    const huge = skeletonGltf(personBones(), (k) => k);
    const png = new Uint8Array(40);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    new DataView(png.buffer).setUint32(16, 32768);
    new DataView(png.buffer).setUint32(20, 32768);
    huge.json.images = [{ bufferView: 0, mimeType: 'image/png' }];
    huge.json.bufferViews = [{ buffer: 0, byteOffset: 0, byteLength: 40 }];
    huge.bin = png;
    expectCode(() => analyzeModel(huge, 'huge.glb', 100), 'huge-texture', /32768 pixels wide/);
  });

  it('plans to shrink textures bigger than 2048 and warns about heavy meshes', () => {
    const parts = skeletonGltf(personBones(), (k) => k);
    const png = new Uint8Array(40);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    new DataView(png.buffer).setUint32(16, 4096);
    new DataView(png.buffer).setUint32(20, 4096);
    png[25] = 2;
    parts.json.images = [{ bufferView: 0, mimeType: 'image/png' }];
    parts.json.bufferViews = [{ buffer: 0, byteOffset: 0, byteLength: 40 }];
    parts.bin = png;
    parts.json.accessors = [{ count: 150_000 * 3 }];
    const analysis = analyzeModel(parts, 'big.glb', 100);
    expect(analysis.shrink).toEqual([
      { image: 0, width: 4096, height: 4096, mime: 'image/png', alpha: false },
    ]);
    expect(analysis.warnings.join(' ')).toMatch(/1 big texture will be shrunk to 2048/);
    expect(analysis.warnings.join(' ')).toMatch(/150 k triangles is heavy/);
  });
});

describe('editing a stored definition', () => {
  const stored = (): Record<string, unknown> => {
    const analysis = analyzeModel(
      skeletonGltf(personBones(), NAMERS.mixamo as (k: string) => string),
      'p.glb',
      100,
    );
    return buildCustomDef(analysis, {
      id: 'my-p-0001',
      name: 'P',
      credit: '',
      original: 'p.glb',
      importedAt: '2026-11-18T00:00:00.000Z',
      fileBytes: 100,
    });
  };

  it('renames, resizes, turns, swaps and credits, and keeps the result valid', () => {
    const result = applyCustomPatch(
      stored(),
      {
        name: '  Pip   the Brave ',
        scale: 1.2,
        turn: 180,
        swapSides: true,
        credit: 'Made by Pip',
        presentation: 'feminine',
      },
      'my-p-0001',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.def).toMatchObject({
      name: 'Pip the Brave',
      scale: 1.2,
      presentation: 'feminine',
    });
    expect(result.def.custom).toMatchObject({ turn: 180, swapSides: true, credit: 'Made by Pip' });
  });

  it('refuses nonsense and anything that is not a custom character', () => {
    expect(applyCustomPatch(stored(), { scale: 'big' }, 'my-p-0001').ok).toBe(false);
    expect(applyCustomPatch(stored(), { scale: 50 }, 'my-p-0001').ok).toBe(false);
    expect(applyCustomPatch(stored(), { turn: 45 }, 'my-p-0001').ok).toBe(false);
    expect(applyCustomPatch(stored(), { name: '   ' }, 'my-p-0001').ok).toBe(false);
    expect(applyCustomPatch(stored(), { presentation: 'robot' }, 'my-p-0001').ok).toBe(false);
    expect(applyCustomPatch(stored(), null, 'my-p-0001').ok).toBe(false);
    const bundled = JSON.parse(
      readFileSync(resolve(ASSETS, 'maya', 'maya.char.json'), 'utf8'),
    ) as unknown;
    expect(applyCustomPatch(bundled, { name: 'Hacked' }, 'maya').ok).toBe(false); // a bundled character is never editable here
    expect(applyCustomPatch(stored(), { name: 'Ok' }, 'my-other-0002').ok).toBe(false); // the folder name must match
  });

  it('keeps no unknown keys from a patch', () => {
    const result = applyCustomPatch(
      stored(),
      { name: 'Ok', model: '../../evil.glb', id: 'other', bones: { hips: 3 } },
      'my-p-0001',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.def.model).toBe('my-p-0001.glb');
    expect(result.def.id).toBe('my-p-0001');
    expect(result.def.custom?.bones.hips).not.toBe(3);
  });
});

describe('the bundled roster is untouched by the custom block', () => {
  it('has no custom info on any shipped character', () => {
    for (const id of ['maya', 'pug', 'fumiriya']) {
      const json = JSON.parse(
        readFileSync(resolve(ASSETS, id, `${id}.char.json`), 'utf8'),
      ) as unknown;
      const checked = validateCharacterDef(json, id);
      expect(checked.ok).toBe(true);
      if (checked.ok) expect(checked.def.custom).toBeUndefined();
    }
  });

  it('rejects a malformed custom block with every problem named', () => {
    const base = JSON.parse(
      readFileSync(resolve(ASSETS, 'maya', 'maya.char.json'), 'utf8'),
    ) as Record<string, unknown>;
    const bad = {
      ...base,
      custom: {
        source: 'custom',
        turn: 45,
        bones: { 'bad key!': 1, hips: -3 },
        skirt: 'red',
        species: 'horse',
        faceYaw: 900,
      },
    };
    const checked = validateCharacterDef(bad, 'maya');
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    const text = checked.errors.join('\n');
    expect(text).toMatch(/custom.turn/);
    expect(text).toMatch(/custom.bones/);
    expect(text).toMatch(/custom.skirt/);
    expect(text).toMatch(/custom.species/);
    expect(text).toMatch(/custom.faceYaw/);
    expect(validateCharacterDef({ ...base, custom: 'yes' }, 'maya').ok).toBe(false);
  });
});

describe('renamed roster files (the heuristics on real geometry)', () => {
  it('finds the same legs in the real cat when every bone is renamed to something meaningless', () => {
    // (Crew's pug and dog rest folded on the floor
    for (const id of ['cat'] as const) {
      const { parts } = readRoster(id);
      const exact = mapQuadruped(inspectModel(parts));
      const model = inspectModel(
        renameNodes(parts, (name, i) => (/head/i.test(name) ? `Bone_${i}_Head` : `Bone_${i}`)),
      );
      const generic = mapQuadruped(model);
      expect(generic.ok, `${id}: ${generic.why}`).toBe(true);
      for (const leg of ['FL', 'FR', 'BL', 'BR']) {
        expect(generic.bones[`leg${leg}_lower`], `${id} ${leg}`).toBe(
          exact.bones[`leg${leg}_lower`],
        );
      }
      expect(Math.abs(generic.faceYaw - exact.faceYaw)).toBeLessThan(6);
    }
  });

  it('finds the same person in a roster file renamed like Mixamo', () => {
    const { parts } = readRoster('maya');
    const ual = inspectModel(parts);
    const original = mapHumanoid(ual);
    const toMixamo = (name: string): string => {
      const direct: Record<string, string> = {
        pelvis: 'Hips',
        spine_01: 'Spine',
        spine_02: 'Spine1',
        spine_03: 'Spine2',
        neck_01: 'Neck',
        Head: 'Head',
      };
      if (direct[name]) return `mixamorig:${direct[name]}`;
      const m = /^(clavicle|upperarm|lowerarm|hand|thigh|calf|foot|ball)_(l|r)$/.exec(name);
      if (m) {
        const part = {
          clavicle: 'Shoulder',
          upperarm: 'Arm',
          lowerarm: 'ForeArm',
          hand: 'Hand',
          thigh: 'UpLeg',
          calf: 'Leg',
          foot: 'Foot',
          ball: 'ToeBase',
        }[m[1] as string];
        return `mixamorig:${m[2] === 'l' ? 'Left' : 'Right'}${part}`;
      }
      return name;
    };
    const renamed = mapHumanoid(inspectModel(renameNodes(parts, toMixamo)));
    expect(renamed.ok).toBe(true);
    for (const bone of REQUIRED_HUMAN_BONES)
      expect(renamed.bones[bone], bone).toBe(original.bones[bone]);
  });
});

describe('swapping images for lighter ones', () => {
  const png = (size: number, fill: number): Uint8Array => {
    const out = new Uint8Array(40);
    out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    new DataView(out.buffer).setUint32(16, size);
    new DataView(out.buffer).setUint32(20, size);
    out.fill(fill, 26);
    return out;
  };

  it('rebuilds the binary chunk with the new picture and keeps every other buffer view intact', () => {
    const mesh = new Uint8Array(24).map((_, i) => i + 1);
    const big = png(4096, 7);
    const tail = new Uint8Array([9, 9, 9, 9, 9, 9]);
    const bin = new Uint8Array(24 + 40 + 6 + 2);
    bin.set(mesh, 0);
    bin.set(big, 24);
    bin.set(tail, 64);
    const json: GltfJson = {
      asset: { version: '2.0' },
      buffers: [{ byteLength: bin.length }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 24 },
        { buffer: 0, byteOffset: 24, byteLength: 40 },
        { buffer: 0, byteOffset: 64, byteLength: 6 },
      ],
      images: [{ bufferView: 1, mimeType: 'image/png' }],
    };
    const small = png(2048, 3);
    const next = replaceImageData(
      { json, bin },
      new Map([[0, { bytes: small, mime: 'image/jpeg' }]]),
    );
    expect(next.json.images?.[0]).toMatchObject({ mimeType: 'image/jpeg', bufferView: 1 });
    expect(next.json.buffers?.[0]?.byteLength).toBe(next.bin!.length);
    expect(next.bin!.length % 4).toBe(0);
    const view = (i: number): number[] => {
      const v = next.json.bufferViews![i]!;
      return Array.from(next.bin!.subarray(v.byteOffset, v.byteOffset! + v.byteLength));
    };
    expect(view(0)).toEqual(Array.from(mesh));
    expect(view(1)).toEqual(Array.from(small));
    expect(view(2)).toEqual(Array.from(tail));
    // every view starts on a 4-byte boundary (accessors need it)
    for (const v of next.json.bufferViews!) expect((v.byteOffset ?? 0) % 4).toBe(0);
    // the original is untouched, and the new file reads back as a container
    expect(json.bufferViews![1]!.byteLength).toBe(40);
    const again = parseGlb(writeGlb(next.json, next.bin));
    expect(imageBytesInBin(again.json, again.bin, 0)?.length).toBe(40);
    expect(sniffImage(imageBytesInBin(again.json, again.bin, 0)!)?.width).toBe(2048);
  });

  it('keeps a meshopt-compressed model working: the offsets inside the extension move with their bytes, and a fallback buffer is left alone', () => {
    const compressed = new Uint8Array(24).map((_, i) => 100 + i);
    const big = png(4096, 7);
    const bin = new Uint8Array(24 + 40);
    bin.set(compressed, 0);
    bin.set(big, 24);
    const json: GltfJson = {
      asset: { version: '2.0' },
      // buffer 0 is the binary chunk, buffer 1 is the data-less fallback glTF-Transform writes
      buffers: [
        { byteLength: bin.length },
        { byteLength: 80, extensions: { EXT_meshopt_compression: { fallback: true } } } as never,
      ],
      bufferViews: [
        {
          buffer: 1,
          byteOffset: 0,
          byteLength: 80,
          extensions: {
            EXT_meshopt_compression: {
              buffer: 0,
              byteOffset: 0,
              byteLength: 24,
              byteStride: 12,
              mode: 'ATTRIBUTES',
              count: 2,
            },
          },
        },
        { buffer: 0, byteOffset: 24, byteLength: 40 },
      ],
      images: [{ bufferView: 1, mimeType: 'image/png' }],
    };
    const small = png(2048, 3);
    const next = replaceImageData(
      { json, bin },
      new Map([[0, { bytes: small, mime: 'image/png' }]]),
    );
    const ext = next.json.bufferViews![0]!.extensions!.EXT_meshopt_compression as {
      buffer: number;
      byteOffset: number;
      byteLength: number;
      mode: string;
    };
    expect(next.json.bufferViews![0]).toMatchObject({ buffer: 1, byteOffset: 0, byteLength: 80 });
    expect(ext).toMatchObject({ buffer: 0, byteOffset: 0, byteLength: 24, mode: 'ATTRIBUTES' });
    expect(Array.from(next.bin!.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength))).toEqual(
      Array.from(compressed),
    );
    const image = next.json.bufferViews![1]!;
    expect(
      sniffImage(next.bin!.subarray(image.byteOffset!, image.byteOffset! + image.byteLength))
        ?.width,
    ).toBe(2048);
    expect(next.json.buffers![1]).toEqual(json.buffers![1]);
    expect(next.json.buffers![0]!.byteLength).toBe(next.bin!.length);
  });

  it('returns the model unchanged when it cannot rewrite it (no replacements, no binary, data in another buffer)', () => {
    const base = {
      json: {
        asset: { version: '2.0' },
        buffers: [{ byteLength: 4 }],
        bufferViews: [{ buffer: 0, byteLength: 4 }],
        images: [{ bufferView: 0, mimeType: 'image/png' }],
      } as GltfJson,
      bin: new Uint8Array(4),
    };
    const one = new Map([[0, { bytes: new Uint8Array(4), mime: 'image/png' as const }]]);
    expect(replaceImageData(base, new Map())).toBe(base);
    expect(replaceImageData({ json: base.json, bin: null }, one).bin).toBeNull();
    const two = {
      json: {
        ...base.json,
        buffers: [{ byteLength: 4 }, { byteLength: 4 }],
        bufferViews: [
          { buffer: 0, byteLength: 4 },
          { buffer: 1, byteLength: 4 },
        ],
      } as GltfJson,
      bin: base.bin,
    };
    expect(replaceImageData(two, one)).toBe(two);
    const outside = {
      json: {
        ...base.json,
        bufferViews: [{ buffer: 0, byteOffset: 2, byteLength: 40 }],
      } as GltfJson,
      bin: base.bin,
    };
    expect(replaceImageData(outside, one)).toBe(outside);
  });
});
