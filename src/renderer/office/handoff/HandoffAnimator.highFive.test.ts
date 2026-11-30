import { describe, expect, it, vi } from 'vitest';
import { Group, Vector3 } from 'three';
import type { Handoff } from '@shared/handoff';
import { HandoffAnimator, type AnimatorEnv } from './HandoffAnimator';

// The folder prop and the dust draw on a canvas; here they are bare objects with the calls the
// animator makes.
vi.mock('../character/folder', () => ({
  FolderProp: class {
    group = new Group();
    setScale(): void {}
    setOpacity(): void {}
    setOpen(): void {}
    dispose(): void {}
  },
}));
vi.mock('../scene/dust', () => ({
  DustTrail: class {
    emit(): void {}
    burst(): void {}
    update(): void {}
    dispose(): void {}
  },
}));

const handoff = (over: Partial<Handoff> = {}): Handoff => ({
  id: 'h1',
  kind: 'owner',
  from: 'a',
  to: 'b',
  title: 'Docs',
  color: '#fff',
  status: 'carrying',
  createdAt: Date.now(),
  toTray: false,
  ...over,
});

function fakeActor(clock: { t: number }) {
  const log: { at: number; what: string }[] = [];
  const state = { task: false };
  const note = (what: string) => log.push({ at: clock.t, what });
  const actor = {
    get taskActive() {
      return state.task;
    },
    moving: false,
    running: false,
    beginTask: () => {
      state.task = true;
      note('begin');
    },
    endTask: () => {
      state.task = false;
      note('end');
    },
    taskGoTo: () => note('go'),
    taskFace: () => undefined,
    setCarrying: (on: boolean) => note(on ? 'carry' : 'drop'),
    nod: () => note('nod'),
    cue: () => undefined,
    carryAnchor: (out: Vector3) => out.set(0, 1, 0),
    distanceToSeat: () => 0,
    floor: (out: { x: number; z: number; yaw: number }) => {
      out.x = 0;
      out.z = 0;
      out.yaw = 0;
    },
  };
  return { actor, log, at: (what: string) => log.find((l) => l.what === what)?.at ?? null };
}

function rig(options: { ask?: boolean; commit?: boolean; avatarCarries?: boolean } = {}) {
  const clock = { t: 0 };
  const a = fakeActor(clock);
  const b = fakeActor(clock);
  const avatar = fakeActor(clock);
  const asked: boolean[] = [];
  const arrived: number[] = [];
  const slot = {
    seat: { x: 0, z: 0, yaw: 0 },
    approach: { x: 1, z: 0, yaw: 0 },
    center: { x: 0.2, z: 0 },
  };
  const env: AnimatorEnv = {
    scene: new Group(),
    actors: new Map([
      ['a', a.actor],
      ['b', b.actor],
    ]) as unknown as AnimatorEnv['actors'],
    carrierFor: options.avatarCarries ? () => avatar.actor as never : undefined,
    trays: new Map(),
    slotOf: () => slot as never,
    isBusy: () => false,
    arrived: () => arrived.push(clock.t),
    highFive:
      options.ask === undefined
        ? undefined
        : (_carrier, _receiver, commit) => {
            asked.push(commit);
            return commit ? (options.commit ?? true) : options.ask!;
          },
  };
  const animator = new HandoffAnimator(env);
  animator.handleHandoffs([handoff()]);
  const run = (seconds: number) => {
    for (let i = 0; i < seconds / 0.05; i++) {
      clock.t += 0.05;
      animator.update(0.05);
    }
  };
  return { animator, a, b, avatar, asked, arrived, run };
}

describe('HandoffAnimator: the high-five after a hand-over', () => {
  it('without the hook nothing changes: the carrier walks home when the folder is delivered', () => {
    const r = rig();
    r.run(9);
    expect(r.asked).toEqual([]);
    expect(r.a.at('end')).not.toBeNull();
    expect(r.b.at('end')).not.toBeNull();
    expect(r.arrived).toHaveLength(1);
  });

  it('with a high-five: asked once before and committed once at the hand-over; the carrier and the receiver stay for it', () => {
    const plain = rig();
    plain.run(9);
    const hf = rig({ ask: true });
    hf.run(9);
    expect(hf.asked).toEqual([false, true]);
    // both stay on their feet about a second longer than without it..
    expect(hf.a.at('end')! - plain.a.at('end')!).toBeGreaterThan(1);
    expect(hf.a.at('end')! - plain.a.at('end')!).toBeLessThan(2.2);
    expect(hf.b.at('end')! - plain.b.at('end')!).toBeGreaterThan(0.5);
    // ...and both are released by the time the folder is open and the turn starts
    expect(hf.b.at('end')!).toBeLessThanOrEqual(hf.arrived[0]! + 0.05);
    expect(hf.a.at('end')!).toBeLessThanOrEqual(hf.arrived[0]! + 2);
  });

  it('never delays the receiver turn: the folder is delivered at the same moment with or without the high-five', () => {
    const plain = rig();
    plain.run(9);
    const hf = rig({ ask: true });
    hf.run(9);
    expect(hf.arrived).toHaveLength(1);
    expect(Math.abs(hf.arrived[0]! - plain.arrived[0]!)).toBeLessThan(0.11);
  });

  it('when the director says no up front, nobody waits and the commit is never asked', () => {
    const plain = rig();
    plain.run(9);
    const r = rig({ ask: false });
    r.run(9);
    expect(r.asked).toEqual([false]);
    expect(r.a.at('end')).toBe(plain.a.at('end'));
  });

  it('when the commit is refused after all, the carrier goes home at once and the receiver sits at once', () => {
    const plain = rig();
    plain.run(9);
    const r = rig({ ask: true, commit: false });
    r.run(9);
    expect(r.asked).toEqual([false, true]);
    expect(r.a.at('end')! - plain.a.at('end')!).toBeLessThan(1.1);
    expect(r.b.at('end')! - plain.b.at('end')!).toBeLessThan(0.5);
  });

  it('the owner avatar carrying a folder for the owner does not high-five', () => {
    const r = rig({ ask: true, avatarCarries: true });
    r.run(9);
    expect(r.asked).toEqual([]);
  });

  it('a cancelled handoff releases both characters even while they wait for the high-five', () => {
    const r = rig({ ask: true });
    r.run(2);
    r.animator.handleHandoffs([handoff({ status: 'cancelled' })]);
    expect(r.a.actor.taskActive).toBe(false);
    expect(r.b.actor.taskActive).toBe(false);
  });
});
