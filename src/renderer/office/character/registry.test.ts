import { describe, expect, it, vi } from 'vitest';
import type { Manifest, ManifestEntry } from '@shared/assets/manifest';
import { BUDDY_IDS, buddyDefinitions } from '@shared/buddies';
import { CharacterRegistry, toRosterEntry, type RegistryDeps } from './registry';
import { BuddyRig } from './buddy/BuddyRig';

const entry = (id: string, extra: Partial<ManifestEntry> = {}): ManifestEntry => ({
  id: `characters/${id}/${id}`,
  path: `characters/${id}/${id}.vrm`,
  kind: 'character',
  title: id,
  sourceUrl: 'https://example.com',
  author: 'Someone',
  license: 'CC0-1.0',
  shippable: true,
  status: 'ok',
  ...extra,
});

const def = (id: string, extra: Record<string, unknown> = {}) => ({
  schema: 1,
  id,
  name: id.toUpperCase(),
  tagline: `${id} tagline`,
  model: `${id}.vrm`,
  accent: '#112233',
  ...extra,
});

function registry(
  entries: ManifestEntry[],
  files: Record<string, unknown>,
  user: { id: string; def: unknown }[] = [],
) {
  const warn = vi.fn();
  const manifest: Manifest = { version: 1, entries };
  const deps: RegistryDeps = {
    loader: { manifest: async () => manifest, loadGltf: async () => null },
    fetchJson: async (url) => {
      const key = decodeURIComponent(url.replace('crew-asset://', ''));
      if (!(key in files)) throw new Error('HTTP 404');
      return files[key];
    },
    listUserCharacters: async () => user,
    warn,
    builtIns: () => [],
  };
  return { reg: new CharacterRegistry(deps), warn };
}

describe('CharacterRegistry', () => {
  it('finds bundled characters from the manifest and reads each definition next to its model', async () => {
    const { reg } = registry(
      [entry('shino'), entry('vivi', { shippable: false, note: 'not cleared' })],
      {
        'characters/shino/shino.char.json': def('shino'),
        'characters/vivi/vivi.char.json': def('vivi'),
      },
    );
    await reg.load();
    const list = reg.list();
    expect(list.map((c) => c.def.id)).toEqual(['shino', 'vivi']);
    expect(list[0]).toMatchObject({
      source: 'bundled',
      shippable: true,
      modelUrl: 'crew-asset://characters/shino/shino.vrm',
    });
    expect(list[1]).toMatchObject({ shippable: false, note: 'not cleared' });
    expect(reg.get('vivi')?.def.name).toBe('VIVI');
    expect(reg.get('nobody')).toBeNull();
    expect(reg.get(null)).toBeNull();
  });

  it('ignores manifest entries that are not characters, are missing, or are not .vrm files', async () => {
    const { reg } = registry(
      [
        entry('ok'),
        entry('later', { status: 'needed' }),
        { ...entry('tex'), kind: 'texture' },
        { ...entry('weird'), path: 'characters/weird/weird.png' },
      ],
      { 'characters/ok/ok.char.json': def('ok') },
    );
    await reg.load();
    expect(reg.list().map((c) => c.def.id)).toEqual(['ok']);
  });

  it('skips a character whose definition is missing or invalid, with a warning, and keeps the rest', async () => {
    const { reg, warn } = registry([entry('good'), entry('nodef'), entry('bad')], {
      'characters/good/good.char.json': def('good'),
      'characters/bad/bad.char.json': def('bad', { scale: 99 }),
    });
    await reg.load();
    expect(reg.list().map((c) => c.def.id)).toEqual(['good']);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('adds the owner drop-ins after the bundled ones; a bundled id wins a clash; bad drop-ins are skipped', async () => {
    const { reg, warn } = registry(
      [entry('shino')],
      { 'characters/shino/shino.char.json': def('shino') },
      [
        { id: 'zed', def: def('zed') },
        { id: 'alpha', def: def('alpha') },
        { id: 'shino', def: def('shino', { name: 'Impostor' }) },
        { id: 'broken', def: { schema: 2 } },
      ],
    );
    await reg.load();
    expect(reg.list().map((c) => `${c.def.id}:${c.source}`)).toEqual([
      'shino:bundled',
      'alpha:user',
      'zed:user',
    ]);
    expect(reg.get('shino')?.def.name).toBe('SHINO');
    expect(reg.get('alpha')).toMatchObject({
      shippable: false,
      modelUrl: 'crew-asset://user/alpha/alpha.vrm',
    });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a new character joins the roster on refresh and listeners hear about it', async () => {
    const user: { id: string; def: unknown }[] = [];
    const { reg } = registry(
      [entry('shino')],
      { 'characters/shino/shino.char.json': def('shino') },
      user,
    );
    await reg.load();
    const heard = vi.fn();
    reg.subscribe(heard);
    user.push({ id: 'newbie', def: def('newbie') });
    await reg.refresh();
    expect(reg.list().map((c) => c.def.id)).toContain('newbie');
    expect(heard).toHaveBeenCalled();
  });

  it('lists the built-in buddies as bundled (no model file), never takes a buddy from a drop-in, and builds one in code', async () => {
    const warn = vi.fn();
    const reg = new CharacterRegistry({
      loader: { manifest: async () => ({ version: 1, entries: [entry('shino')] }), loadGltf: async () => null },
      fetchJson: async () => def('shino'),
      listUserCharacters: async () => [
        { id: 'sneaky', def: def('sneaky', { kind: 'proc', rig: 'buddy', model: 'buddy:toffee' }) },
      ],
      warn,
      builtIns: buddyDefinitions,
    });
    await reg.load();
    expect(reg.list().map((c) => `${c.def.id}:${c.source}`)).toEqual(
      ['shino', ...BUDDY_IDS].sort().map((id) => `${id}:bundled`),
    );
    expect(reg.get('sneaky')).toBeNull();
    expect(reg.get('toffee')).toMatchObject({ modelUrl: '', shippable: true });
    const loaded = await reg.loadRig('toffee');
    expect(loaded?.rig).toBeInstanceOf(BuddyRig);
    loaded?.rig.dispose();
  });

  it('does not load a model that is not a VRM character', async () => {
    const { reg } = registry([entry('robot')], {
      'characters/robot/robot.char.json': def('robot', { kind: 'glb', model: 'robot.glb' }),
    });
    await reg.load();
    expect(await reg.loadRig('robot')).toBeNull();
    expect(await reg.loadRig('nobody')).toBeNull();
  });

  it('describes a roster entry for the picker', async () => {
    const { reg } = registry([entry('shino')], {
      'characters/shino/shino.char.json': def('shino'),
    });
    await reg.load();
    expect(toRosterEntry(reg.get('shino')!)).toEqual({
      id: 'shino',
      name: 'SHINO',
      tagline: 'shino tagline',
      bio: '',
      group: 'anime',
      rig: 'vrm',
      accent: '#112233',
      source: 'bundled',
    });
  });
});
