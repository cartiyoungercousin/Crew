import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PlaceholderRig } from '../../office/character/PlaceholderRig';
import type { CharacterHost } from '../../office/character/registry';
import type { VrmRig } from '../../office/character/VrmRig';
import { createMini } from './mini';
import {
  ATTACH_SLOTS,
  CHIBI_HEADS,
  RigMini,
  chibify,
  dropOutlines,
  PEOPLE_HEAD_SCALE,
  createVrmMini,
  loadVrmMiniRig,
  miniKindOf,
  planChibi,
  type VrmMiniAgent,
} from './vrmMini';

// The placeholder's face and nameplate textures draw on canvases
beforeAll(() => {
  const gradient = { addColorStop: () => undefined };
  const context = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) => {
      if (key in target) return target[key];
      if (key === 'measureText') return () => ({ width: 10 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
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

const agent: VrmMiniAgent = { id: 'a1', name: 'Scout', color: '#4f8cff', characterId: 'shino' };

const MEASURE = { hipJointY: 0.78, headY: 1.27, topAboveHead: 0.165 };

describe('planChibi', () => {
  it('aims at a 2.2-head figure by shortening the legs most', () => {
    const plan = planChibi(MEASURE);
    expect(plan.heads).toBeCloseTo(CHIBI_HEADS, 1);
    expect(plan.headScale).toBe(1.5);
    expect(plan.torsoScale).toBeLessThan(1);
    expect(plan.legScale).toBeLessThan(plan.torsoScale);
    expect(plan.legScale).toBeGreaterThan(0.25);
    // the figure is lowered by exactly what the legs lost, so the feet stay on the floor
    expect(plan.drop).toBeCloseTo(MEASURE.hipJointY * (1 - plan.legScale), 6);
    expect(plan.height).toBeLessThan(MEASURE.headY + MEASURE.topAboveHead);
  });

  it('a different head count changes the legs, not the head', () => {
    const tall = planChibi(MEASURE, { heads: 3 });
    const small = planChibi(MEASURE, { heads: 2 });
    expect(tall.legScale).toBeGreaterThan(small.legScale);
    expect(tall.headScale).toBe(small.headScale);
    expect(tall.heads).toBeCloseTo(3, 1);
  });

  it('never makes the legs shorter than a quarter, or longer than they were', () => {
    expect(planChibi(MEASURE, { heads: 0.5 }).legScale).toBe(0.25);
    expect(planChibi(MEASURE, { heads: 9 }).legScale).toBe(1);
  });
});

/** A VrmRig stand-in: a placeholder body whose bones answer as the raw humanoid bones */
function fakeVrmRig(): VrmRig {
  const body = new PlaceholderRig({ accent: '#ffffff', size: 1.15 });
  return Object.assign(body, {
    vrm: {
      scene: new Group(),
      humanoid: { getRawBoneNode: (name: string): Object3D | null => body.getBone(name as never) },
    },
  }) as unknown as VrmRig;
}

describe('chibify', () => {
  it('stands the figure exactly as tall as the placeholder mini and scales head, torso and legs', () => {
    const rig = fakeVrmRig();
    const plan = chibify(rig);
    expect(plan.height).toBeCloseTo(1.25, 6);
    expect(rig.getBone('head')?.scale.x).toBeCloseTo(1.5);
    expect(rig.getBone('leftUpperLeg')?.scale.y).toBeLessThan(1);
    expect(rig.getBone('leftUpperLeg')?.scale.y).toBeCloseTo(rig.getBone('rightUpperLeg')!.scale.y);
    expect(rig.getBone('spine')?.scale.y).toBeCloseTo(0.85);
  });
});

function registryOf(
  loadRig: CharacterHost['loadRig'],
  rigs: Record<string, 'universal' | 'quadruped'> = {},
): CharacterHost {
  return {
    loadRig,
    get: (id: string) => ({ def: { id, rig: rigs[id] ?? 'vrm' } }),
  } as unknown as CharacterHost;
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const isLoaded = (mini: unknown) => (mini as { loaded: boolean }).loaded;

describe('loadVrmMiniRig', () => {
  it('asks for the light version (192 px textures, no springs) and returns the chibi', async () => {
    let asked: unknown = null;
    const registry = registryOf((_id, options) => {
      asked = options;
      return Promise.resolve({ rig: fakeVrmRig() } as never);
    });
    const loaded = await loadVrmMiniRig(registry, 'shino');
    expect(loaded?.plan.height).toBeCloseTo(1.25);
    expect(asked).toMatchObject({ mini: true, maxTextureSize: 192, detailTextureSize: 96 });
  });

  it('shapes a person on the universal skeleton with the bigger head, and leaves animals to their own mini', async () => {
    const person = registryOf(() => Promise.resolve({ rig: fakeVrmRig() } as never), {
      maya: 'universal',
    });
    const maya = await loadVrmMiniRig(person, 'maya');
    expect(maya?.plan.headScale).toBe(PEOPLE_HEAD_SCALE);
    expect(maya?.rig.getBone('head')?.scale.x).toBeCloseTo(PEOPLE_HEAD_SCALE);
    // an explicit choice still wins
    expect((await loadVrmMiniRig(person, 'maya', { headScale: 1.2 }))?.plan.headScale).toBe(1.2);

    let asked = 0;
    const animals = registryOf(
      () => {
        asked += 1;
        return Promise.resolve(null);
      },
      { biscuit: 'quadruped' },
    );
    expect(await loadVrmMiniRig(animals, 'biscuit')).toBeNull();
    expect(asked).toBe(0); // the humanoid loader does not even ask for an animal
    expect(miniKindOf(animals, 'biscuit')).toBe('animal');
    expect(miniKindOf(animals, 'shino')).toBe('humanoid');
  });

  it('is null when the model cannot be loaded', async () => {
    expect(
      await loadVrmMiniRig(
        registryOf(() => Promise.resolve(null)),
        'shino',
      ),
    ).toBeNull();
  });
});

describe('createVrmMini (the Mini contract)', () => {
  it('returns at once with the placeholder chibi, and keeps it when the model fails', async () => {
    const mini = createVrmMini(agent, { registry: registryOf(() => Promise.resolve(null)) });
    expect(mini.object3d).toBeInstanceOf(Group);
    const placeholderHeight = createMini(agent).height;
    expect(mini.height).toBeCloseTo(placeholderHeight);
    mini.setState('editing', 'Editing');
    mini.setMotion({ gait: 'stand', speed: 0, facing: null });
    mini.update(0.1);
    await settle();
    mini.update(0.1);
    expect(mini.object3d.children.length).toBeGreaterThan(0);
    expect(isLoaded(mini)).toBe(false);
    mini.dispose();
    expect(mini.object3d.parent).toBeNull();
  });

  it('swaps in the VRM chibi when it arrives and keeps exactly one character under it', async () => {
    const mini = createVrmMini(agent, {
      registry: registryOf(() => Promise.resolve({ rig: fakeVrmRig() } as never)),
      random: () => 0.5,
    });
    const parent = new Group();
    parent.add(mini.object3d);
    mini.setState('needs_approval', 'Waiting');
    mini.setMotion({ gait: 'walk', speed: 1, facing: Math.PI / 2 });
    mini.setCarrying(true);
    await settle();
    await settle();
    expect(isLoaded(mini)).toBe(true);
    // exactly as tall as the placeholder, so the buddy keeps its size and held props keep theirs
    expect(mini.height).toBeCloseTo(createMini(agent).height);
    mini.update(0.05);
    expect(mini.object3d.children.filter((c) => /Mini/.test(c.name))).toHaveLength(1);
    mini.dispose();
    expect(mini.object3d.parent).toBeNull();
  });

  it('a model that arrives after dispose() is freed, not shown', async () => {
    let freed = false;
    const rig = fakeVrmRig();
    const dispose = rig.dispose.bind(rig);
    rig.dispose = () => {
      freed = true;
      dispose();
    };
    const mini = createVrmMini(agent, {
      registry: registryOf(() => Promise.resolve({ rig } as never)),
    });
    mini.dispose();
    await settle();
    await settle();
    expect(freed).toBe(true);
  });

  it('a subagent helper, or an agent with no roster character yet, keeps the placeholder', async () => {
    let loads = 0;
    const registry = registryOf(() => {
      loads++;
      return Promise.resolve(null);
    });
    createVrmMini({ ...agent, helper: true }, { registry });
    createVrmMini({ ...agent, characterId: null }, { registry });
    await settle();
    expect(loads).toBe(0);
  });
});

describe('RigMini (the buddy engine contract)', () => {
  const make = () =>
    new RigMini(agent, new PlaceholderRig({ accent: '#ff8800' }), { random: () => 0.5 });

  it('turns toward the way it walks, stands for the state, and nods', () => {
    const mini = make();
    mini.setMotion({ gait: 'walk', speed: 1, facing: Math.PI / 2 });
    for (let i = 0; i < 30; i++) mini.update(1 / 30);
    expect(mini.object3d.rotation.y).toBeGreaterThan(1);
    mini.setMotion({ gait: 'stand', speed: 0, facing: null });
    mini.nod();
    mini.update(0.1);
    expect(mini.height).toBeCloseTo(1.25);
    mini.dispose();
  });

  it('has every attach slot, each one inside the scene graph of the mini', () => {
    const mini = make();
    const root = new Group();
    root.add(mini.object3d);
    for (const slot of ATTACH_SLOTS) {
      const point = mini.attachPoint(slot);
      expect(point, slot).not.toBeNull();
      let top: Object3D | null = point;
      while (top?.parent) top = top.parent;
      expect(top, slot).toBe(root);
    }
    expect(mini.attachPoint('head')!.getWorldPosition(new Vector3()).y).toBeGreaterThan(1.2);
    mini.dispose();
  });

  it('an attach point keeps a prop at its own size and follows the hand when the arm moves', () => {
    const mini = make();
    const root = new Group();
    root.add(mini.object3d);
    mini.setPose({ id: 'stand', t: 0 });
    mini.update(0.05);
    const hand = mini.attachPoint('handR')!;
    const scale = hand.getWorldScale(new Vector3());
    expect(scale.x).toBeCloseTo(1, 2);
    expect(scale.y).toBeCloseTo(1, 2);
    const before = hand.getWorldPosition(new Vector3());
    mini.setPose({ id: 'cheer', t: 0.3 });
    for (let i = 0; i < 12; i++) mini.update(1 / 30);
    root.updateMatrixWorld(true);
    expect(hand.getWorldPosition(new Vector3()).distanceTo(before)).toBeGreaterThan(0.2);
    mini.dispose();
  });

  it('setPose, playGesture and setHeld change the pose on screen (the fingerprint)', () => {
    const mini = make();
    mini.update(0.05);
    const prints = new Set<number>();
    prints.add(mini.fingerprint);
    mini.setPose({ id: 'sit_kick', t: 0.4 });
    for (let i = 0; i < 20; i++) mini.update(1 / 30);
    prints.add(mini.fingerprint);
    mini.setPose({ id: 'stand', t: 0 });
    mini.playGesture('wave');
    for (let i = 0; i < 6; i++) mini.update(1 / 30);
    prints.add(mini.fingerprint);
    mini.setHeld(true);
    for (let i = 0; i < 20; i++) mini.update(1 / 30);
    prints.add(mini.fingerprint);
    expect(prints.size).toBe(4);
    mini.dispose();
  });

  it('a held-still standing mini has a steady fingerprint (the stage can skip frames)', () => {
    const mini = new RigMini(agent, new PlaceholderRig({ accent: '#ff8800' }), {
      random: () => 0.5,
    });
    mini.setMotion({ gait: 'stand', speed: 0, facing: 0, reduced: true });
    for (let i = 0; i < 120; i++) mini.update(1 / 30);
    const a = mini.fingerprint;
    mini.update(1 / 30);
    mini.update(1 / 30);
    // breathing moves a little, but not on every frame at a third of a pixel
    expect([a, mini.fingerprint].length).toBe(2);
    mini.dispose();
  });
});

describe('createVrmMini keeps held props across the swap', () => {
  it("moves a prop from the placeholder's hand to the VRM's hand", async () => {
    const mini = createVrmMini(agent, {
      registry: registryOf(() => Promise.resolve({ rig: fakeVrmRig() } as never)),
      random: () => 0.5,
    });
    const before = mini.attachPoint?.('handR');
    expect(before).toBeTruthy();
    const prop = new Object3D();
    before!.add(prop);
    await settle();
    await settle();
    expect(isLoaded(mini)).toBe(true);
    const after = mini.attachPoint?.('handR');
    expect(after).not.toBe(before);
    expect(prop.parent).toBe(after);
    mini.dispose();
  });
});

describe('dropOutlines', () => {
  const outlined = () => {
    const surface = new MeshBasicMaterial();
    const outline = Object.assign(new MeshBasicMaterial(), { isOutline: true });
    const geometry = new BoxGeometry();
    geometry.clearGroups();
    geometry.addGroup(0, 36, 0);
    geometry.addGroup(0, 36, 1);
    return { mesh: new Mesh(geometry, [surface, outline]), surface };
  };

  it('keeps the surface pass and drops the ink pass (one material, no groups)', () => {
    const { mesh, surface } = outlined();
    const root = new Group().add(mesh);
    expect(dropOutlines(root)).toBe(1);
    expect(mesh.material).toBe(surface);
    expect(mesh.geometry.groups).toEqual([]);
  });

  it('keeps several surface passes and remaps their groups', () => {
    const a = new MeshBasicMaterial();
    const b = new MeshBasicMaterial();
    const ink = Object.assign(new MeshBasicMaterial(), { isOutline: true });
    const geometry = new BoxGeometry();
    geometry.clearGroups();
    geometry.addGroup(0, 12, 0);
    geometry.addGroup(12, 24, 2);
    geometry.addGroup(0, 36, 1);
    const mesh = new Mesh(geometry, [a, ink, b]);
    expect(dropOutlines(new Group().add(mesh))).toBe(1);
    expect(mesh.material).toEqual([a, b]);
    expect(geometry.groups.map((g) => g.materialIndex)).toEqual([0, 1]);
  });

  it('leaves a mesh without an outline alone, and an empty scene', () => {
    const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    expect(dropOutlines(new Group().add(mesh))).toBe(0);
    expect(dropOutlines(new Group())).toBe(0);
  });
});
