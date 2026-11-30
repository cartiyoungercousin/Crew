// The laptop a working agent sets out in the house (Crew House C7)

import { Quaternion, Vector3, type Object3D } from 'three';
import type { Spot } from '@shared/house/spots';
import { wristTarget } from '../../shared/anim/grip';
import type { HouseActor } from './HouseActor';
import { PROP_GRIPS } from './grips';
import { laptop, type Prop } from './props';
import type { PlanItem } from '../world/plan';
import { levelY } from '../world/plan';

export interface LaptopHandle {
  dispose: () => void;
  keyboard: Vector3;
  prop: Prop;
}

export function propLaptopFor(
  _actor: unknown,
  root: Object3D,
  spot: Spot,
  host: PlanItem | undefined,
  seatHeight: number,
  /** Where the keys go on the desk (deskFit.ts): the laptop lies on the top in front of the agent */
  keys?: { x: number; z: number; y: number },
): LaptopHandle {
  const prop = laptop();
  const f = { x: Math.sin(spot.yaw), z: Math.cos(spot.yaw) };
  const onSofa = spot.kind === 'sofa';
  const floor = levelY(spot.level);
  const surface = keys
    ? floor + keys.y
    : onSofa
      ? floor + seatHeight + 0.22
      : floor + (host?.cat.height ?? 0.75);
  const reach = onSofa ? 0.3 : 0.42;
  const x = keys ? keys.x : spot.at.x + f.x * reach;
  const z = keys ? keys.z : spot.at.z + f.z * reach;
  prop.group.position.set(x, surface, z);
  // The laptop's screen is at its -z: turn it so the agent (behind it along -forward) faces the
  // keyboard side
  prop.group.rotation.y = spot.yaw + Math.PI;
  root.add(prop.group);
  const keyboard = new Vector3(x, surface + 0.02, z);
  let t = 0;
  const flicker = window.setInterval(() => {
    t++;
    prop.screen?.color.set(t % 7 === 0 ? '#DFF3FF' : t % 3 === 0 ? '#C8F7D8' : '#BFD6F2');
  }, 320);
  return {
    keyboard,
    prop,
    dispose: () => {
      window.clearInterval(flicker);
      prop.dispose();
    },
  };
}

const _p = new Vector3();
const _s = new Vector3();
const _q = new Quaternion();

export function reachKeys(
  actor: HouseActor,
  handle: LaptopHandle,
  time: number,
  typing: boolean,
): void {
  const group = handle.prop.group;
  group.updateWorldMatrix(true, false);
  group.getWorldQuaternion(_q);
  const grips = PROP_GRIPS.laptop;
  const targets: Parameters<HouseActor['reach']>[0] = { weight: 1 };
  for (const side of ['left', 'right'] as const) {
    const grip = grips[side];
    if (!grip) continue;
    const phase = side === 'left' ? 0 : 1.9;
    const tap = typing ? Math.max(0, Math.sin(time * 13 + phase)) : 0;
    const drift = typing ? Math.sin(time * 3.1 + phase) * 0.012 : 0;
    _p.set(grip.at[0] + drift, grip.at[1] + tap * 0.007, grip.at[2] + drift * 0.5);
    group.localToWorld(_p);
    if (!actor.armJoint(side, 'upper', _s)) continue;
    const wrist = wristTarget(_p, _s, undefined, new Vector3());
    const frame = {
      finger: new Vector3(grip.finger[0], grip.finger[1], grip.finger[2]).applyQuaternion(_q),
      back: new Vector3(grip.back[0], grip.back[1], grip.back[2]).applyQuaternion(_q),
    };
    if (side === 'left') {
      targets.left = wrist;
      targets.leftFrame = frame;
    } else {
      targets.right = wrist;
      targets.rightFrame = frame;
    }
  }
  actor.reach(targets);
  // The screen: its middle, a little above the base
  _p.set(0, 0.12, -0.14);
  group.localToWorld(_p);
  actor.setFocus(_p, 0.8);
}
