import { describe, expect, it, vi } from 'vitest';
import { blueprints, lookup, starterLayout } from '../player/collisionFixture.testutil';
import { HouseWorld } from './HouseWorld';
import { buildPlan } from './plan';

function world() {
  const layout = starterLayout(blueprints.house);
  const w = Object.assign(Object.create(HouseWorld.prototype), {
    player: null,
    focus: 'all',
    levels: new Map(),
    elevators: [],
    furnKeys: new Map(),
    terrain: { setPit: () => undefined },
    deps: { catalog: lookup },
    data: { blueprint: blueprints.house, layout },
    plan: buildPlan({ blueprint: blueprints.house, layout, catalog: lookup }),
    onChange: vi.fn(),
    onFurniture: vi.fn(),
  }) as HouseWorld;
  return { w, layout };
}

describe('the house world', () => {
  it('a doorway, a stair and a floor change the picture, not the rooms', () => {
    const { w } = world();
    for (const view of [
      { level: 0, outside: true },
      { level: 0, outside: false },
      { level: 0, outside: false, nearWell: true },
      { level: 1, outside: false, nearWell: true },
      null,
    ])
      w.setPlayerView(view);
    expect(w.onChange).toHaveBeenCalled();
    expect(w.onFurniture).not.toHaveBeenCalled();
  });

  it('a piece moved in build mode takes what stands on it along', () => {
    const { w, layout } = world();
    const replaced = vi.fn();
    (w as unknown as { levels: Map<number, unknown> }).levels.set(0, {
      level: 0,
      furn: { replaceItems: replaced },
    });
    w.setDraftLayout(layout);
    vi.mocked(w.onFurniture!).mockClear();
    const moved = structuredClone(layout);
    const sofa = moved.rooms.find((r) => r.roomId === 'living')!.items[0]!;
    sofa.x += 0.25;
    expect(w.setDraftLayout(moved)).toBe(true);
    expect(w.onFurniture).toHaveBeenCalledTimes(1);
    expect(w.setDraftLayout(moved)).toBe(false);
    expect(w.onFurniture).toHaveBeenCalledTimes(1);
  });
});
