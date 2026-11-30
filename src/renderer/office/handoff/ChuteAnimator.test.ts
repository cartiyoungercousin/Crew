import { describe, expect, it, vi } from 'vitest';
import { Group, Vector3 } from 'three';
import type { Handoff, HandoffStatus } from '@shared/handoff';
import { ChuteAnimator, type ChuteEnv } from './ChuteAnimator';

// the folder prop draws on a canvas; here it is a bare group with the few calls the animator makes
vi.mock('../character/folder', () => ({
  FolderProp: class {
    group = new Group();
    disposed = false;
    setScale(): void {}
    setOpacity(): void {}
    setOpen(): void {}
    dispose(): void {
      this.disposed = true;
    }
  },
}));

const handoff = (over: Partial<Handoff> = {}): Handoff => ({
  id: 'h1',
  kind: 'workflow',
  from: 'a',
  to: 'b',
  title: 'Docs',
  color: '#fff',
  status: 'carrying',
  createdAt: 0,
  toTray: false,
  chute: { roomName: 'Docs' },
  ...over,
});

// A character that walks to wherever it is sent in one step and records what it was asked to do.
function fakeActor() {
  const log: string[] = [];
  const state = { task: false, moving: false };
  return {
    log,
    state,
    actor: {
      get taskActive() {
        return state.task;
      },
      get moving() {
        return state.moving;
      },
      running: false,
      beginTask: () => {
        state.task = true;
        log.push('begin');
      },
      endTask: () => {
        state.task = false;
        log.push('end');
      },
      taskGoTo: () => log.push('go'),
      taskFace: () => log.push('face'),
      setCarrying: (on: boolean) => log.push(on ? 'carry' : 'drop'),
      nod: () => log.push('nod'),
      cue: () => log.push('cue'),
      carryAnchor: (out: Vector3) => out.set(1, 1, 1),
      floor: (out: { x: number; z: number; yaw: number }) => {
        out.x = 0;
        out.z = 0;
        out.yaw = 0;
      },
    },
  };
}

function rig(opts: { sender?: boolean; receiver?: boolean; mail?: boolean } = {}) {
  const sender = fakeActor();
  const receiver = fakeActor();
  const arrived: string[] = [];
  const statuses = new Map<string, HandoffStatus>([['h1', 'carrying']]);
  const actors = new Map<string, unknown>();
  if (opts.sender) actors.set('a', sender.actor);
  if (opts.receiver) actors.set('b', receiver.actor);
  const env: ChuteEnv = {
    scene: new Group(),
    actors: actors as ChuteEnv['actors'],
    trays: new Map(),
    mail: () =>
      opts.mail === false
        ? null
        : { spot: { x: 0.4, z: 0.6, yaw: Math.PI }, point: new Vector3(0.4, 1.1, 0.05) },
    arrived: (id) => arrived.push(id),
    statusOf: (id) => statuses.get(id),
  };
  return { chute: new ChuteAnimator(env), sender, receiver, arrived, statuses };
}

const run = (chute: ChuteAnimator, seconds: number, onTick?: () => void) => {
  for (let t = 0; t < seconds; t += 0.05) {
    chute.update(0.05);
    onTick?.();
  }
};

describe('ChuteAnimator', () => {
  it('leaves a handoff inside one room to the ordinary animation', () => {
    const { chute, arrived } = rig({ sender: true, receiver: true });
    expect(chute.enqueue(handoff())).toBe(false);
    expect(arrived).toEqual([]);
  });

  it('acknowledges at once when neither character is in the room on show', () => {
    const { chute, arrived } = rig();
    expect(chute.enqueue(handoff())).toBe(true);
    expect(arrived).toEqual(['h1']);
    expect(chute.activeCount).toBe(0);
  });

  it('acknowledges at once when the room has no mail slot', () => {
    const { chute, arrived } = rig({ sender: true, mail: false });
    expect(chute.enqueue(handoff())).toBe(true);
    expect(arrived).toEqual(['h1']);
  });

  it('out: the sender picks the folder up, walks to the slot, posts it, and goes back; arrival is sent once', () => {
    const { chute, sender, arrived } = rig({ sender: true });
    chute.enqueue(handoff());
    run(chute, 1.2); // pickup, then it is sent to the slot
    expect(sender.log).toContain('go');
    expect(arrived).toEqual([]);
    run(chute, 6);
    expect(sender.log).toContain('face');
    expect(arrived).toEqual(['h1']);
    run(chute, 2);
    expect(sender.log.at(-1)).toBe('end'); // back to its desk
    expect(chute.activeCount).toBe(0);
    expect(arrived).toHaveLength(1);
  });

  it('in: the folder comes out of the slot and lands at the receiver, who nods without leaving its desk', () => {
    const { chute, receiver, arrived } = rig({ receiver: true });
    chute.enqueue(handoff());
    run(chute, 4);
    expect(receiver.log).toContain('nod');
    expect(receiver.log).not.toContain('begin');
    expect(arrived).toEqual(['h1']);
    expect(chute.activeCount).toBe(0);
  });

  it('a cancelled handoff stops without an arrival, and the carrier is released', () => {
    const { chute, sender, arrived, statuses } = rig({ sender: true });
    chute.enqueue(handoff());
    run(chute, 0.8);
    statuses.set('h1', 'cancelled');
    chute.cancel('h1');
    expect(arrived).toEqual([]);
    expect(sender.log.at(-1)).toBe('end');
    expect(chute.activeCount).toBe(0);
  });

  it('interrupt (the room is rebuilt) delivers the folder as far as it got', () => {
    const { chute, sender, arrived } = rig({ sender: true });
    chute.enqueue(handoff());
    run(chute, 0.8);
    chute.interrupt();
    expect(arrived).toEqual(['h1']);
    expect(sender.log.at(-1)).toBe('end');
  });

  it('a handoff main already settled before it could be played is just acknowledged', () => {
    const { chute, arrived, statuses } = rig({ sender: true });
    chute.enqueue(handoff());
    statuses.set('h1', 'started');
    run(chute, 0.2);
    expect(arrived).toEqual(['h1']);
    expect(chute.activeCount).toBe(0);
  });
});
