// The house is built again, or another one stands there, while vehicles are out

import { describe, expect, it } from 'vitest';
import { Group } from 'three';
import type { TierId } from '@shared/home/blueprint';
import type { HomeView } from '@shared/home/ipc';
import { blueprints, lookup } from '../player/collisionFixture.testutil';
import type { AgentRun } from '../gadgets/behaviors';
import type { CarPlace, GadgetPort } from '../gadgets/Gadgets';
import type { HouseWorld } from '../world/HouseWorld';
import { Driving } from './Driving';
import { drivingWorld } from './drivingFixture.testutil';

function rig() {
  const told = { place: null as CarPlace | null, run: null as AgentRun | null };
  const driving = new Driving({
    gadgets: () =>
      ({
        use: () => undefined,
        moveCar: (_: string, at: CarPlace | null) => void (told.place = at),
        agentCar: (_: string, run: AgentRun | null) => void (told.run = run),
      }) as unknown as GadgetPort,
    people: () => [],
    sound: () => undefined,
    shadowsChanged: () => undefined,
  });
  const build = (tier: TierId): string => {
    const f = drivingWorld(tier);
    const spot = f.spots.find((s) => s.size === 'bike')!;
    const world = {
      lot: { id: 'owner', origin: { x: f.frame.x, z: f.frame.z }, yaw: 0 },
      plan: {
        items: [
          {
            item: { uid: 'moped', itemId: 'moped', roomId: spot.roomId },
            cat: lookup('moped'),
            level: 0,
            x: spot.x,
            y: -0.3,
            z: spot.z,
            yaw: (spot.rot * Math.PI) / 180,
          },
        ],
      },
      lotRoot: new Group(),
      bollards: () => [],
      standaloneOf: () => null,
      toWorld: (x: number, z: number) => ({ x: x + f.frame.x, z: z + f.frame.z }),
      toLot: (x: number, z: number) => ({ x: x - f.frame.x, z: z - f.frame.z }),
    } as unknown as HouseWorld;
    const view = { blueprint: blueprints[tier], layout: { expansions: [] } };
    driving.detach();
    driving.attach(view as unknown as HomeView, world, f.plan, f.collision);
    return `${spot.x},${spot.z}`;
  };
  const out = (): void => {
    expect(driving.agentTake('moped')).toBe(true);
    driving.agentIdle('moped', true);
    const home = driving.agentCar('moped')!.home;
    expect(driving.devPlace('moped', home.x, -2, Math.PI / 2)).toBe(true);
    expect(told.place).not.toBeNull();
    expect(told.run).not.toBeNull();
  };
  return { driving, told, build, out };
}

describe('the house is built again while a vehicle is out', () => {
  it('another house: the lamps are back at its spot and the engine is off', () => {
    const { driving, told, build, out } = rig();
    const was = build('cabin');
    out();
    expect(build('cottage')).toBe(was);
    expect(driving.agentHas('moped')).toBe(false);
    expect(driving.agentCar('moped')?.away).toBe(false);
    expect(told).toEqual({ place: null, run: null });
  });

  it('the same house: the drive goes on', () => {
    const { driving, told, build, out } = rig();
    build('cottage');
    out();
    build('cottage');
    expect(driving.agentHas('moped')).toBe(true);
    expect(driving.agentCar('moped')?.away).toBe(true);
    expect(told.place).not.toBeNull();
    expect(told.run).not.toBeNull();
  });
});
