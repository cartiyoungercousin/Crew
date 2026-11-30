// When build mode may open: never between two houses
import { describe, expect, it, vi } from 'vitest';
import { HouseController } from './HouseController';

function controller(more: Record<string, unknown> = {}) {
  const enter = vi.fn(() => true);
  const c = Object.assign(Object.create(HouseController.prototype), {
    world: { focus: 0 },
    player: { mode: 'map', beginBuild: () => 0, endBuild: () => undefined },
    view: {},
    build: { isActive: false, enter },
    upgradeRun: null,
    pendingUpgrade: null,
    pendingMove: null,
    state: { panel: false, chat: false },
    listeners: new Set(),
    visible: true,
    friends: null,
    ...more,
  }) as HouseController;
  return { c, enter };
}

describe('B', () => {
  it('opens build mode', () => {
    const { c, enter } = controller();
    c.enterBuild();
    expect(enter).toHaveBeenCalled();
  });

  it('waits while an upgrade is bought and its house is built (the draft would be the old house’s)', () => {
    const { c, enter } = controller({ pendingUpgrade: { tier: 'house' } });
    c.enterBuild();
    expect(enter).not.toHaveBeenCalled();
  });
});
