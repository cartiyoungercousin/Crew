// Build mode itself, with the real session and rules (only the scene is a stand-in)
import { Group } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadBlueprints } from '@shared/home/blueprints';
import { roomsOf } from '@shared/home/blueprint';
import type { HomeView } from '@shared/home/ipc';
import type { PlacedItem } from '@shared/home/layout';
import { BuildMode, type BuildHost } from './BuildMode';
import { BuildStore } from './BuildStore';
import { HOUSE_CATALOG } from '../data/houseCatalog';

const WALL_PAINT = HOUSE_CATALOG.find((i) => i.category === 'wall')!.id;

const bp = loadBlueprints().house;

function build(items: PlacedItem[]) {
  vi.stubGlobal('window', {
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    setTimeout: () => 0,
    clearTimeout: () => undefined,
  });
  const on = new Map<string, (e: unknown) => void>();
  const canvas = {
    style: {},
    clientWidth: 1000,
    clientHeight: 800,
    addEventListener: (type: string, fn: (e: unknown) => void) => on.set(type, fn),
    removeEventListener: () => undefined,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }),
  };
  const view = {
    tier: 'house',
    blueprint: bp,
    layout: {
      schema: 2,
      tier: 'house',
      expansions: [],
      revision: 1,
      rooms: roomsOf(bp, []).map((r) => ({
        roomId: r.id,
        floorMat: null,
        wallMat: null,
        items: items.filter((i) => i.roomId === r.id),
      })),
    },
    inventory: [],
    pins: {},
    comfort: { home: 0, rooms: {} },
  } as unknown as HomeView;
  const store = new BuildStore();
  const world = {
    plan: { items: [], voids: new Map(), indoor: new Map(), levels: [0, 1] },
    houseGroup: new Group(),
    dressingFixtures: () => [],
    setWallMode: () => undefined,
    setDraftLayout: () => undefined,
    worldRect: (r: unknown) => r,
    houseBox: () => ({ minX: 0, maxX: 40, minZ: 0, maxZ: 48 }),
    toLot: (x: number, z: number) => ({ x, z }),
    toWorld: (x: number, z: number) => ({ x, z }),
  };
  const host = {
    scene: {
      renderer: { domElement: canvas },
      reducedMotion: true,
      wake: () => undefined,
      setCamera: () => undefined,
      setFirstPersonCap: () => undefined,
      project: () => undefined,
    },
    store,
    world: () => world,
    director: () => null,
    furniture: () => null,
    view: () => view,
    floors: () => [{ level: 0, label: '0', name: 'Ground floor', note: '' }],
    setFocus: () => undefined,
    rebuild: async () => undefined,
    agents: () => [],
    leave: () => undefined,
  } as unknown as BuildHost & { leave: unknown };
  const mode = new BuildMode(host);
  expect(mode.enter(0)).toBe(true);
  // (one pixel is one centimetre of floor)
  (mode as unknown as { floorPoint: unknown }).floorPoint = (cx: number, cy: number) => ({
    x: cx / 100,
    z: cy / 100,
  });
  const left = vi.fn();
  host.leave = left;
  const at = (type: string, x: number, z: number): void =>
    on.get(type)?.({ button: 0, pointerId: 1, clientX: x * 100, clientY: z * 100 });
  return { mode, store, at, left };
}

afterEach(() => vi.unstubAllGlobals());

describe('leaving build mode after an undone paint', () => {
  it('says the picture changed: the walls were drawn from the draft, the board and the doors belong to the saved house', () => {
    const { mode, store, at, left } = build([]);
    store.set({ tool: 'paint', paint: WALL_PAINT });
    const living = roomsOf(bp, [], 0).find((r) => r.id === 'living')!.rect;
    at('pointerdown', (living.minX + living.maxX) / 2, (living.minZ + living.maxZ) / 2);
    expect(mode.session?.dirty).toBe(true);
    mode.undo('undo');
    expect(mode.session?.dirty).toBe(false);
    mode.requestLeave();
    expect(left).toHaveBeenCalledWith({ saved: false, changed: true });
  });
});

describe('dragging a piece in build mode', () => {
  it('lands where its ghost was when it was grabbed by its edge', () => {
    const living = roomsOf(bp, [], 0).find((r) => r.id === 'living')!;
    const mid = {
      x: Math.round((living.rect.minX + living.rect.maxX) / 2),
      z: Math.round((living.rect.minZ + living.rect.maxZ) / 2),
    };
    const sofa: PlacedItem = {
      uid: 'sofa-1',
      itemId: 'loungeSofa',
      roomId: 'living',
      x: mid.x,
      z: mid.z,
      rot: 0,
      variant: null,
    };
    const { mode, at } = build([sofa]);
    // grabbed 0.75 m to the side of its middle, moved half a metre, let go
    at('pointerdown', mid.x + 0.75, mid.z);
    at('pointermove', mid.x + 1.25, mid.z);
    const ghost = (mode as unknown as { lastGhost: { item: PlacedItem } }).lastGhost.item;
    expect(ghost.x).toBe(mid.x + 0.5);
    at('pointerup', mid.x + 1.25, mid.z);
    expect(mode.session?.item('sofa-1')).toMatchObject({ x: ghost.x, z: ghost.z });
    mode.dispose();
  });
});
