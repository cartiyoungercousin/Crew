import { Object3D, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { CharacterRig } from './CharacterRig';
import { PEOPLE_HEAD_SCALE, CHIBI_HEADS } from './chibi';
import {
  ANIMAL_HELPER_SIZE,
  HELPER_HEIGHT,
  armChain,
  chibiOptionsFor,
  isChibiRig,
  loadHelperRig,
  rawBone,
} from './helperLoad';
import { PlaceholderRig } from './PlaceholderRig';
import type { CharacterHost } from './registry';
import { MINI_SCALE, STANDARD_CHARACTER_HEIGHT } from './scale';

function vrmLike(): PlaceholderRig & { vrm: unknown } {
  const rig = new PlaceholderRig({ accent: '#ff8800', outline: false });
  return Object.assign(rig, {
    vrm: {
      humanoid: { getRawBoneNode: (name: string) => rig.getBone(name as never) },
      scene: rig.root,
    },
  });
}

function host(def: object | null, rig: CharacterRig | null): CharacterHost & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    get: () => (def ? ({ def } as never) : null),
    loadRig: (...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve(rig ? ({ rig } as never) : null);
    },
    clips: {} as never,
  } as never;
}

describe('helper size and shaping options', () => {
  it('stands a little over half its parent: small, but readable as a person', () => {
    expect(HELPER_HEIGHT).toBeGreaterThan(STANDARD_CHARACTER_HEIGHT * 0.55);
    expect(HELPER_HEIGHT).toBeLessThan(STANDARD_CHARACTER_HEIGHT * 0.75);
    expect(ANIMAL_HELPER_SIZE).toBeLessThan(1);
    expect(ANIMAL_HELPER_SIZE).toBeGreaterThan(0.5);
  });

  it('gives an adult a bigger head scale than an anime character, and a round-headed look to both', () => {
    expect(chibiOptionsFor('universal').headScale).toBe(PEOPLE_HEAD_SCALE);
    expect(chibiOptionsFor('vrm').headScale).toBeUndefined();
    expect(chibiOptionsFor('universal').heads).toBeGreaterThan(CHIBI_HEADS);
  });
});

describe('rawBone and armChain', () => {
  it("finds a bone on the model's own skeleton, else on the rig", () => {
    const rig = vrmLike();
    expect(rawBone(rig, 'head')).toBe(rig.getBone('head'));
    const plain = new PlaceholderRig({ accent: '#ff8800', outline: false });
    expect(rawBone(plain, 'leftHand')).toBe(plain.getBone('leftHand'));
    expect(rawBone(plain, 'leftToes')).toBeNull();
  });

  it('builds a reach chain for each arm, or null when a bone is missing', () => {
    const rig = new PlaceholderRig({ accent: '#ff8800', outline: false });
    for (const side of ['left', 'right'] as const) {
      const chain = armChain(rig, side)!;
      expect(chain.upper).toBe(rig.getBone(`${side}UpperArm`));
      expect(chain.hand).toBe(rig.getBone(`${side}Hand`));
    }
    const headless = { getBone: () => null } as unknown as CharacterRig;
    expect(armChain(headless, 'left')).toBeNull();
  });

  it('knows which rigs the chibi shaping applies to', () => {
    expect(isChibiRig(vrmLike())).toBe(true);
    expect(isChibiRig(new PlaceholderRig({ accent: '#ff8800', outline: false }))).toBe(false);
    expect(isChibiRig({ vrm: {}, animal: true } as unknown as CharacterRig)).toBe(false);
  });
});

describe('loadHelperRig', () => {
  it('is null for a character the roster does not know, and when the model fails to load', async () => {
    expect(await loadHelperRig(host(null, null), 'nobody', { accent: '#ff8800' })).toBeNull();
    expect(
      await loadHelperRig(host({ rig: 'universal' }, null), 'maya', { accent: '#ff8800' }),
    ).toBeNull();
  });

  it("asks for a small, light copy in the parent's colour variant", async () => {
    const h = host({ rig: 'universal' }, new PlaceholderRig({ accent: '#ff8800', outline: false }));
    await loadHelperRig(h, 'maya', { accent: '#ff8800', variant: 2 });
    const [id, options] = h.calls[0] as [string, Record<string, unknown>];
    expect(id).toBe('maya');
    expect(options).toMatchObject({ mini: true, size: MINI_SCALE, variant: 2 });
    expect(options.maxTextureSize).toBeLessThanOrEqual(256);
  });

  it('frees a model it cannot shape (not a humanoid) and says so with null', async () => {
    const rig = new PlaceholderRig({ accent: '#ff8800', outline: false });
    const spy = vi.spyOn(rig, 'dispose');
    expect(
      await loadHelperRig(host({ rig: 'universal' }, rig), 'maya', { accent: '#ff8800' }),
    ).toBeNull();
    expect(spy).toHaveBeenCalled();
  });

  it('shapes a humanoid into a chibi that stands exactly as tall as a helper, and reports the new size', async () => {
    const rig = vrmLike();
    const out = await loadHelperRig(host({ rig: 'vrm' }, rig), 'shino', { accent: '#ff8800' });
    expect(out).toBe(rig);
    expect(rig.height).toBeCloseTo(HELPER_HEIGHT);
    // the rig's scale is what is on screen now (the animation player converts hip offsets with it)
    expect(rig.scale).toBeCloseTo(rig.root.scale.x);
    rig.root.updateMatrixWorld(true);
    // a chibi: the head sits low (short legs), and a big head scale was put on the raw head bone
    expect(rig.getBone('head')!.scale.x).toBeGreaterThan(1.2);
    expect(rig.getBone('head')!.getWorldPosition(new Vector3()).y).toBeLessThan(rig.height);
  });

  it('gives an animal helper a small copy of the animal itself, with no chibi shaping', async () => {
    const animal = Object.assign(new Object3D(), {}) as unknown as CharacterRig;
    const rig = {
      root: new Object3D(),
      height: 0.4,
      scale: 1,
      flipXZ: false,
      animal: true,
      getBone: () => null,
      setBlink: () => undefined,
      update: () => undefined,
      dispose: vi.fn(),
    } as unknown as CharacterRig;
    void animal;
    const h = host({ rig: 'quadruped' }, rig);
    const out = await loadHelperRig(h, 'cat', { accent: '#7cc9a2' });
    expect(out).toBe(rig);
    const [, options] = h.calls[0] as [string, Record<string, unknown>];
    expect(options.size).toBe(ANIMAL_HELPER_SIZE);
    expect(rig.height).toBe(0.4);
  });

  it('is null (and frees the model) when an animal id loads something that is not an animal', async () => {
    const rig = new PlaceholderRig({ accent: '#ff8800', outline: false });
    const spy = vi.spyOn(rig, 'dispose');
    expect(
      await loadHelperRig(host({ rig: 'quadruped' }, rig), 'cat', { accent: '#ff8800' }),
    ).toBeNull();
    expect(spy).toHaveBeenCalled();
  });
});
