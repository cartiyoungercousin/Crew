import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { validateCharacterDef } from '@shared/character';
import {
  imageBytesInBin,
  parseGlb,
  replaceImageData,
  sniffImage,
  writeGlb,
} from '@shared/customCharacter/gltfContainer';
import { analyzeModel } from '@shared/customCharacter/analyze';
import { CUSTOM_LIMITS } from '@shared/customCharacter/limits';
import { NAMERS, personBones, skeletonGltf } from '@shared/customCharacter/fixtures.testutil';
import { listUserCharacters } from '../characters';
import {
  importCharacter,
  isCharacterId,
  listCustomIds,
  readModelSource,
  removeCustomFolder,
  replaceCharacterModel,
  updateCustomCharacter,
} from './importer';

const ROSTER = resolve(import.meta.dirname, '../../../assets/characters');
const dir = mkdtempSync(join(tmpdir(), 'crew-custom-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let root: string;
let source: string;
let seq = 0;
beforeEach(() => {
  seq++;
  root = join(dir, `characters-${seq}`); // <userData>/characters
  source = join(dir, `downloads-${seq}`);
  mkdirSync(source, { recursive: true });
});

function download(id: string, ext: 'glb' | 'vrm', as = `${id}.${ext}`): string {
  const file = join(source, as);
  writeFileSync(file, readFileSync(join(ROSTER, id, `${id}.${ext}`)));
  return file;
}

function seedPerson(name = 'person.glb'): string {
  const parts = skeletonGltf(personBones(), NAMERS.mixamo as (k: string) => string);
  const file = join(source, name);
  writeFileSync(file, writeGlb(parts.json, parts.bin));
  return file;
}

describe('importing a character', () => {
  it('copies a VRM into the characters folder with a generated definition, and never keeps the original path', async () => {
    const file = download('fumiriya', 'vrm', 'My Anime Girl.vrm');
    const result = await importCharacter(root, file, {
      random: () => 0.25,
      now: () => new Date('2026-11-18T10:00:00Z'),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.id).toBe('my-my-anime-girl-3fff');
    expect(result.report).toMatchObject({ kind: 'vrm', vrmVersion: '0' });
    const folder = join(root, result.id);
    expect(readdirSync(folder).sort()).toEqual([`${result.id}.char.json`, `${result.id}.vrm`]);
    // a byte-for-byte copy
    expect(readFileSync(join(folder, `${result.id}.vrm`)).equals(readFileSync(file))).toBe(true);
    const def = JSON.parse(readFileSync(join(folder, `${result.id}.char.json`), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(JSON.stringify(def)).not.toContain(source); // no path to the original anywhere
    const checked = validateCharacterDef(def, result.id);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.def).toMatchObject({
      kind: 'vrm',
      group: 'anime',
      inRandomPool: false,
      name: '桜田 史利矢',
    }); // the model's own (Japanese) title
    expect(checked.def.custom).toMatchObject({
      source: 'custom',
      original: 'My Anime Girl.vrm',
      importedAt: '2026-11-18T10:00:00.000Z',
    });
    expect(checked.def.custom?.credit).not.toBe(''); // the VRM's own author and licence line
    // deleting the original changes nothing: the character lives in the folder
    rmSync(file);
    expect(existsSync(join(folder, `${result.id}.vrm`))).toBe(true);
  });

  it('imports a GLB person and a GLB animal, as if the owner had brought them', async () => {
    const person = await importCharacter(root, download('maya', 'glb', 'maya custom.glb'));
    expect(person).toMatchObject({ ok: true, report: { kind: 'humanoid', method: 'names' } });
    const animal = await importCharacter(root, download('pug', 'glb', 'rex.glb'));
    expect(animal.ok).toBe(true);
    if (!person.ok || !animal.ok) return;
    expect(animal.report.kind).toBe('animal');
    expect(readdirSync(root).sort()).toEqual([person.id, animal.id].sort());
    expect(listCustomIds(root).sort()).toEqual([person.id, animal.id].sort());
    // main's own lister (what the renderer's registry reads) sees both, and the model is the stored
    // GLB
    const listed = listUserCharacters(root);
    expect(listed.map((c) => c.id).sort()).toEqual([person.id, animal.id].sort());
    const animalDef = validateCharacterDef(listed.find((c) => c.id === animal.id)!.def, animal.id);
    expect(animalDef.ok && animalDef.def.rig).toBe('quadruped');
  });

  it('reads a .gltf with its files beside it and stores one .glb', async () => {
    const parts = skeletonGltf(personBones(), NAMERS.mixamo as (k: string) => string);
    const gltf = {
      ...parts.json,
      buffers: [{ byteLength: 12, uri: 'mesh.bin' }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 12 }],
    };
    mkdirSync(join(source, 'tex'), { recursive: true });
    writeFileSync(join(source, 'mesh.bin'), new Uint8Array(12));
    writeFileSync(join(source, 'hero.gltf'), JSON.stringify(gltf));
    const result = await importCharacter(root, join(source, 'hero.gltf'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const stored = parseGlb(
      new Uint8Array(readFileSync(join(root, result.id, `${result.id}.glb`))),
    );
    expect(stored.json.buffers?.[0]?.uri).toBeUndefined();
    expect(stored.bin?.length).toBe(12);
  });

  it('refuses a .gltf that points outside its folder or through a link, and leaves nothing behind', async () => {
    const parts = skeletonGltf(personBones(), NAMERS.mixamo as (k: string) => string);
    writeFileSync(join(dir, 'secret.bin'), new Uint8Array(12));
    for (const uri of ['../secret.bin', '..%2Fsecret.bin', '/etc/passwd', 'C:/Windows/win.ini']) {
      writeFileSync(
        join(source, 'evil.gltf'),
        JSON.stringify({ ...parts.json, buffers: [{ byteLength: 12, uri }] }),
      );
      const result = await importCharacter(root, join(source, 'evil.gltf'));
      expect(result.ok, uri).toBe(false);
      if (!result.ok) expect(result.code, uri).toBe('unsafe-path');
    }
    try {
      symlinkSync(join(dir, 'secret.bin'), join(source, 'link.bin'));
      writeFileSync(
        join(source, 'linked.gltf'),
        JSON.stringify({ ...parts.json, buffers: [{ byteLength: 12, uri: 'link.bin' }] }),
      );
      const result = await importCharacter(root, join(source, 'linked.gltf'));
      expect(result.ok).toBe(false);
    } catch {
      // symlinks need privileges on Windows: the rest of the test stands without it
    }
    writeFileSync(
      join(source, 'missing.gltf'),
      JSON.stringify({ ...parts.json, buffers: [{ byteLength: 12, uri: 'nope.bin' }] }),
    );
    const missing = await importCharacter(root, join(source, 'missing.gltf'));
    expect(missing).toMatchObject({ ok: false, code: 'external' });
    expect(existsSync(root) ? readdirSync(root) : []).toEqual([]);
  });

  it('says why a file cannot be a character and leaves no folder behind', async () => {
    const cases: [string, Uint8Array | string, string, RegExp][] = [
      ['photo.png', new Uint8Array(100), 'unsupported-format', /\.vrm \(VRoid Studio/],
      ['model.fbx', new Uint8Array(100), 'unsupported-format', /Blender/],
      [
        'broken.glb',
        new TextEncoder().encode('this is not a model at all, sorry'),
        'not-a-model',
        /not a 3D model/,
      ],
      [
        'cut.glb',
        readFileSync(join(ROSTER, 'maya', 'maya.glb')).subarray(0, 500),
        'truncated',
        /cut off/,
      ],
    ];
    for (const [name, content, code, message] of cases) {
      const file = join(source, name);
      writeFileSync(file, content);
      const result = await importCharacter(root, file);
      expect(result.ok, name).toBe(false);
      if (!result.ok) {
        expect(result.code, name).toBe(code);
        expect(result.error, name).toMatch(message);
      }
    }
    const statue = skeletonGltf(personBones(), (k) => k);
    statue.json.skins = [];
    const file = join(source, 'statue.glb');
    writeFileSync(file, writeGlb(statue.json, null));
    const result = await importCharacter(root, file);
    expect(result).toMatchObject({ ok: false, code: 'no-skeleton' });
    if (!result.ok)
      expect(result.error).toBe(
        'This file has no skeleton, so it can’t walk or sit. Try a VRM from VRoid Studio, or a rigged character from Mixamo.',
      );
    expect(await importCharacter(root, join(source, 'nowhere.glb'))).toMatchObject({
      ok: false,
      code: 'not-found',
    });
    expect(await importCharacter(root, source)).toMatchObject({ ok: false });
    expect(await importCharacter(root, '')).toMatchObject({ ok: false, code: 'bad-request' });
    expect(existsSync(root) ? readdirSync(root) : []).toEqual([]);
  });

  it('refuses a file over the size cap without reading it', async () => {
    const file = join(source, 'huge.glb');
    writeFileSync(file, Buffer.alloc(CUSTOM_LIMITS.maxFileBytes + 1024));
    const result = await importCharacter(root, file);
    expect(result).toMatchObject({ ok: false, code: 'too-big' });
    if (!result.ok) expect(result.error).toMatch(/61 MB; the limit is 60 MB/);
    await expect(readModelSource(file)).rejects.toThrow(/limit is 60 MB/);
  });

  it('stops at the limit of characters', async () => {
    mkdirSync(root, { recursive: true });
    for (let i = 0; i < CUSTOM_LIMITS.maxCharacters; i++) {
      const id = `my-seed-${String(i).padStart(4, '0')}`;
      mkdirSync(join(root, id));
      writeFileSync(
        join(root, id, `${id}.char.json`),
        JSON.stringify({ custom: { source: 'custom' } }),
      );
    }
    const result = await importCharacter(root, seedPerson());
    expect(result).toMatchObject({ ok: false, code: 'too-many' });
    expect(readdirSync(root).length).toBe(CUSTOM_LIMITS.maxCharacters);
  });

  it('never overwrites an existing character when two imports draw the same id', async () => {
    const draws = [0.1, 0.1, 0.2];
    const random = (): number => draws.shift() ?? 0.9;
    const first = await importCharacter(root, seedPerson(), { random });
    const second = await importCharacter(root, seedPerson(), { random });
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) expect(first.id).not.toBe(second.id);
  });
});

describe('editing, replacing and removing', () => {
  async function one(): Promise<string> {
    const result = await importCharacter(root, seedPerson());
    if (!result.ok) throw new Error(result.error);
    return result.id;
  }

  it('applies the owner\u2019s edits to the stored definition', async () => {
    const id = await one();
    const result = await updateCustomCharacter(root, id, {
      name: 'Pip',
      scale: 1.1,
      turn: 180,
      swapSides: true,
      credit: 'by me, CC0',
    });
    expect(result.ok).toBe(true);
    const stored = JSON.parse(readFileSync(join(root, id, `${id}.char.json`), 'utf8')) as {
      name: string;
      scale: number;
      custom: { turn: number; swapSides: boolean; credit: string };
    };
    expect(stored).toMatchObject({
      name: 'Pip',
      scale: 1.1,
      custom: { turn: 180, swapSides: true, credit: 'by me, CC0' },
    });
    expect(await updateCustomCharacter(root, id, { scale: 99 })).toMatchObject({ ok: false });
    expect(await updateCustomCharacter(root, 'my-nobody-0000', { name: 'x' })).toMatchObject({
      ok: false,
    });
    expect(await updateCustomCharacter(root, '../x', { name: 'x' })).toMatchObject({ ok: false });
  });

  it('swaps in a lighter model of the same character, and refuses a different one', async () => {
    const id = await one();
    const modelPath = join(root, id, `${id}.glb`);
    const original = new Uint8Array(readFileSync(modelPath));
    const lighter = writeGlb(parseGlb(original).json, null);
    expect((await replaceCharacterModel(root, id, lighter)).ok).toBe(true);
    expect(readFileSync(modelPath).length).toBe(lighter.length);
    // a different skeleton is not "the same character": refused, nothing changes
    const other = skeletonGltf(personBones().slice(0, 40), NAMERS.unreal as (k: string) => string);
    expect((await replaceCharacterModel(root, id, writeGlb(other.json, null))).ok).toBe(false);
    expect((await replaceCharacterModel(root, id, new Uint8Array(30))).ok).toBe(false);
    expect((await replaceCharacterModel(root, id, 'not bytes')).ok).toBe(false);
    expect(
      (await replaceCharacterModel(root, id, new Uint8Array(CUSTOM_LIMITS.maxFileBytes + 1))).ok,
    ).toBe(false);
    expect(readFileSync(modelPath).length).toBe(lighter.length);
  });

  it('removes only folders it made, and nothing outside the characters folder', async () => {
    const id = await one();
    // a folder the user dropped in by hand (no custom block) and a stray folder are not ours to
    // delete
    mkdirSync(join(root, 'handmade'));
    writeFileSync(
      join(root, 'handmade', 'handmade.char.json'),
      JSON.stringify({ schema: 1, id: 'handmade' }),
    );
    writeFileSync(join(dir, 'outside.txt'), 'keep me');
    expect(await removeCustomFolder(root, 'handmade')).toMatchObject({ ok: false });
    expect(await removeCustomFolder(root, '..')).toMatchObject({ ok: false });
    expect(await removeCustomFolder(root, '../outside.txt')).toMatchObject({ ok: false });
    expect(await removeCustomFolder(root, join(root, id))).toMatchObject({ ok: false });
    expect(existsSync(join(root, 'handmade'))).toBe(true);
    expect(existsSync(join(dir, 'outside.txt'))).toBe(true);
    expect(await removeCustomFolder(root, id)).toEqual({ ok: true });
    expect(existsSync(join(root, id))).toBe(false);
    expect(listCustomIds(root)).toEqual([]);
    expect(await removeCustomFolder(root, id)).toMatchObject({ ok: false }); // already gone
  });

  it('recognises character ids and nothing that could be a path', () => {
    for (const ok of ['my-ember-3fa9', 'theo', 'a_b-c1']) expect(isCharacterId(ok), ok).toBe(true);
    for (const bad of [
      '',
      '..',
      '../x',
      'a/b',
      'a\\b',
      'My-Ember',
      '-x',
      'x'.repeat(49),
      5,
      null,
      'a b',
    ])
      expect(isCharacterId(bad), String(bad)).toBe(false);
  });
});

describe('making big textures lighter on a real compressed model', () => {
  const header = (size: number): Uint8Array => {
    const out = new Uint8Array(64);
    out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    new DataView(out.buffer).setUint32(16, size);
    new DataView(out.buffer).setUint32(20, size);
    return out;
  };

  it('plans the shrink on import, and the lighter model keeps its compressed geometry byte for byte', async () => {
    const gus = parseGlb(new Uint8Array(readFileSync(join(ROSTER, 'gus', 'gus.glb'))));
    const bin = gus.bin!;
    const pad = (4 - (bin.length % 4)) % 4;
    const joined = new Uint8Array(bin.length + pad + 64);
    joined.set(bin, 0);
    joined.set(header(4096), bin.length + pad);
    const json = JSON.parse(JSON.stringify(gus.json)) as typeof gus.json;
    json.bufferViews!.push({ buffer: 0, byteOffset: bin.length + pad, byteLength: 64 });
    json.images = [{ bufferView: json.bufferViews!.length - 1, mimeType: 'image/png' }];
    json.buffers![0]!.byteLength = joined.length;
    const file = join(source, 'heavy gus.glb');
    writeFileSync(file, writeGlb(json, joined));

    const imported = await importCharacter(root, file);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.report.shrink).toEqual([
      { image: 0, width: 4096, height: 4096, mime: 'image/png', alpha: false },
    ]);

    // what the renderer does: smaller picture, same file
    const stored = parseGlb(
      new Uint8Array(readFileSync(join(root, imported.id, `${imported.id}.glb`))),
    );
    const lighter = replaceImageData(
      stored,
      new Map([[0, { bytes: header(2048), mime: 'image/png' as const }]]),
    );
    const result = await replaceCharacterModel(
      root,
      imported.id,
      writeGlb(lighter.json, lighter.bin),
    );
    expect(result.ok).toBe(true);

    const after = parseGlb(
      new Uint8Array(readFileSync(join(root, imported.id, `${imported.id}.glb`))),
    );
    expect(sniffImage(imageBytesInBin(after.json, after.bin, 0)!)?.width).toBe(2048);
    // every compressed range of the model is where its extension says, with the same bytes as
    // before
    type Ext = { buffer?: number; byteOffset?: number; byteLength: number };
    const range = (parts: typeof after, view: number): Uint8Array | null => {
      const v = parts.json.bufferViews![view]!;
      const ext = (v.extensions as { EXT_meshopt_compression?: Ext } | undefined)
        ?.EXT_meshopt_compression;
      const start =
        ext && ext.buffer === 0 ? (ext.byteOffset ?? 0) : v.buffer === 0 ? (v.byteOffset ?? 0) : -1;
      const length = ext && ext.buffer === 0 ? ext.byteLength : v.byteLength;
      return start < 0 ? null : parts.bin!.subarray(start, start + length);
    };
    const views = stored.json.bufferViews!.length - 1; // the picture is the last view
    for (let i = 0; i < views; i++) {
      const before = range(stored, i);
      const now = range(after, i);
      expect(now, `view ${i}`).not.toBeNull();
      expect(Buffer.from(now!).equals(Buffer.from(before!)), `view ${i}`).toBe(true);
    }
    const def = JSON.parse(
      readFileSync(join(root, imported.id, `${imported.id}.char.json`), 'utf8'),
    ) as { custom: { stats: { shrunk: number } } };
    expect(def.custom.stats.shrunk).toBe(1);
  });
});

describe('what the importer stores is what analysis said', () => {
  it('stores the bones the heuristics found, so the renderer builds the same rig', async () => {
    const result = await importCharacter(root, download('maya', 'glb'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const stored = parseGlb(
      new Uint8Array(readFileSync(join(root, result.id, `${result.id}.glb`))),
    );
    const analysis = analyzeModel(stored, 'x.glb', 1000);
    const def = validateCharacterDef(result.def, result.id);
    expect(def.ok && def.def.custom?.bones).toEqual(analysis.humanoid?.bones);
  });
});
