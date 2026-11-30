import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Group, Vector3 } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { validateCharacterDef, type CharacterDef } from '@shared/character';
import { analyzeModel } from '@shared/customCharacter/analyze';
import { buildCustomDef } from '@shared/customCharacter/buildDef';
import { parseGlb as parseContainer } from '@shared/customCharacter/gltfContainer';
import { createMini } from '../../../overlay/scene/mini';
import { createVrmMini, type VrmMiniAgent } from '../../../overlay/scene/vrmMini';
import { AnimalRig } from '../animal/AnimalRig';
import { GlbHumanRig, parseGlb } from '../GlbHumanRig';
import type { CharacterHost } from '../registry';

// desk mode (the overlay window) builds a mini of the agent's character through createVrmMini

const ROSTER = resolve(import.meta.dirname, '../../../../../assets/characters');

beforeAll(() => {
  // the placeholder's textures draw on canvases: one that accepts every call, no DOM needed
  const context = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) => {
      if (key in target) return target[key];
      if (key === 'measureText') return () => ({ width: 10 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') {
        return () => ({ addColorStop: () => undefined });
      }
      return () => undefined;
    },
    set: (target, key: string, value) => {
      target[key] = value;
      return true;
    },
  });
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  });
});

function customDef(roster: string, id: string): CharacterDef {
  const buffer = readFileSync(resolve(ROSTER, roster, `${roster}.glb`));
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const analysis = analyzeModel(parseContainer(bytes), `${roster} mine.glb`, bytes.length);
  const json = buildCustomDef(analysis, {
    id,
    name: 'Mine',
    credit: '',
    original: `${roster} mine.glb`,
    importedAt: '2026-11-18T00:00:00.000Z',
    fileBytes: bytes.length,
  });
  const checked = validateCharacterDef(json, id);
  if (!checked.ok) throw new Error(checked.errors.join('; '));
  return checked.def;
}

function registryFor(roster: string, def: CharacterDef): CharacterHost {
  const buffer = readFileSync(resolve(ROSTER, roster, `${roster}.glb`));
  const data = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
  return {
    get: (id: string) => (id === def.id ? { def, source: 'user' } : null),
    loadRig: async (id: string, options: { size?: number } = {}) => {
      if (id !== def.id) return null;
      const gltf = await parseGlb(data.slice(0));
      const rig =
        def.rig === 'quadruped'
          ? new AnimalRig(gltf, { def, size: options.size })
          : new GlbHumanRig(gltf, { def, size: options.size });
      return { rig, stats: {} };
    },
    clips: { forRig: () => null, load: () => Promise.resolve() },
  } as unknown as CharacterHost;
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 5));
};
const isLoaded = (mini: unknown): boolean => (mini as { loaded: boolean }).loaded;

describe('desk minis of characters the owner brought in', () => {
  it('a custom person becomes a chibi mini as tall as the placeholder, and walks, sits and types without a bad number', async () => {
    const def = customDef('maya', 'my-mini-person-0001');
    const agent: VrmMiniAgent = { id: 'a1', name: 'Scout', color: '#4f8cff', characterId: def.id };
    const mini = createVrmMini(agent, { registry: registryFor('maya', def), random: () => 0.5 });
    const parent = new Group();
    parent.add(mini.object3d);
    await settle();
    expect(isLoaded(mini)).toBe(true);
    expect(mini.height).toBeCloseTo(createMini(agent).height);
    mini.setState('editing', 'Editing');
    mini.setMotion({ gait: 'walk', speed: 1, facing: Math.PI / 2 });
    for (let i = 0; i < 20; i++) mini.update(1 / 30);
    mini.setPose?.({ id: 'sit_type', t: 0.5 });
    mini.setMotion({ gait: 'stand', speed: 0, facing: null });
    for (let i = 0; i < 20; i++) mini.update(1 / 30);
    const hand = mini.attachPoint?.('handR') ?? null;
    expect(hand).not.toBeNull();
    const at = hand?.getWorldPosition(new Vector3());
    expect(at && [at.x, at.y, at.z].every(Number.isFinite)).toBe(true);
    // exactly one character under the mini (the placeholder was swapped out)
    expect(mini.object3d.children.filter((c) => /Mini/.test(c.name))).toHaveLength(1);
    mini.dispose();
    expect(mini.object3d.parent).toBeNull();
  });

  it('a custom animal becomes an animal mini on its own animator', async () => {
    const def = customDef('cat', 'my-mini-animal-0001');
    const agent: VrmMiniAgent = { id: 'a2', name: 'Pixel', color: '#e8c547', characterId: def.id };
    const mini = createVrmMini(agent, { registry: registryFor('cat', def), random: () => 0.5 });
    await settle();
    expect(isLoaded(mini)).toBe(true);
    mini.setState('thinking', 'Thinking');
    mini.setMotion({ gait: 'walk', speed: 1, facing: 0 });
    for (let i = 0; i < 30; i++) mini.update(1 / 30);
    mini.playGesture?.('wave');
    for (let i = 0; i < 30; i++) mini.update(1 / 30);
    const mouth = mini.attachPoint?.('handR') ?? null;
    const at = mouth?.getWorldPosition(new Vector3());
    expect(at && [at.x, at.y, at.z].every(Number.isFinite)).toBe(true);
    mini.dispose();
  });
});
