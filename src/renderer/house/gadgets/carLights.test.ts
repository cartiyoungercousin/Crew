// The car's lights while its driver looks at the map (Tab)
import { Group } from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeBehavior, type GadgetEnv } from './behaviors';
import { Gadgets, type GadgetFrame } from './Gadgets';

// (the exhaust's soft dot is drawn on a canvas)
beforeAll(() => {
  const ink = {
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    fillRect: () => undefined,
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ink }) });
});
afterAll(() => vi.unstubAllGlobals());

function car() {
  const play = vi.fn();
  const env = { sfx: { play, loop: () => undefined } } as unknown as GadgetEnv;
  const beh = makeBehavior(
    {
      kind: 'vehicle',
      itemId: 'carSedan',
      variantSwatch: '#fff',
      w: 2,
      d: 4,
      height: 1.4,
      uid: 'car',
    },
    env,
    null,
  );
  const plan = { x: 5, y: 0, z: 5, yaw: 0, level: 0, cat: { id: 'carSedan' }, item: {} };
  const g = Object.assign(Object.create(Gadgets.prototype), {
    world: { lot: { yaw: 0 }, toWorld: (x: number, z: number) => ({ x, z }) },
    entries: new Map([['car', { uid: 'car', plan, holder: new Group(), beh }]]),
    occupant: null,
    waiting: null,
    seated: false,
    t: 0,
    visible: true,
  }) as Gadgets;
  const frame = (driving: boolean): void =>
    g.update(1 / 60, {
      player: driving ? { x: 4.6, y: 0, z: 5, level: 0, mode: 'drive' } : null,
      night: 1,
      reduced: true,
    } as GadgetFrame);
  const lights = (): unknown => beh.state().lights;
  g.use('gadget:car');
  frame(true);
  expect(g.occupied('car')).toBe(true);
  beh.key?.('l');
  expect(lights()).toBe(true);
  return { g, beh, play, frame, lights };
}

describe('the headlights', () => {
  it('stay on while the map is up and when the drive goes on', () => {
    const { g, play, frame, lights } = car();
    play.mockClear();
    frame(false);
    frame(false);
    expect(lights()).toBe(true);
    expect(g.occupied('car')).toBe(false);
    g.use('gadget:car');
    frame(true);
    expect(lights()).toBe(true);
    // the door does not slam and the engine is not started again for a look at the map
    expect(play).not.toHaveBeenCalled();
  });

  it('go off when the driver gets out, from the map too', () => {
    const a = car();
    a.g.leaveCar('car');
    expect(a.lights()).toBe(false);
    const b = car();
    b.frame(false);
    b.g.leaveCar('car');
    expect(b.lights()).toBe(false);
  });
});
