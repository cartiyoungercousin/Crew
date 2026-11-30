import { describe, expect, it } from 'vitest';
import { Group, Vector3 } from 'three';
import type { AgentState, VisualState } from '@shared/agent';
import type { AnimState } from '@shared/character';
import type { Crowd } from '../scene/crowd';
import type { SpotAllocator } from '../scene/spots';
import type { Placement } from '../scene/deskLayout';
import type { UnpackItem } from '../scene/furniture';
import { DOOR_SPOT } from '../character/entrance';
import { MomentDirector, type GhostActor, type MomentDesk, type MomentEnv } from './MomentDirector';
import { DEPARTURE_SETTLE_MS, MAX_DEPARTURES } from './momentPlan';

class FakeDesk implements MomentDesk {
  readonly group = new Group();
  packed = false;
  packCalls: boolean[] = [];
  unpacked: UnpackItem[] = [];
  setPacked(packed: boolean): void {
    this.packed = packed;
    this.packCalls.push(packed);
  }
  unpack(item: UnpackItem): void {
    this.unpacked.push(item);
  }
}

const crowdA = { name: 'A' } as unknown as Crowd;
const crowdB = { name: 'B' } as unknown as Crowd;
const spots = {} as SpotAllocator;

class FakeActor implements GhostActor {
  isShown = true;
  walkingIn = false;
  moving = false;
  taskActive = false;
  isAnimal = false;
  rigHeight = 1.3;
  handoffStyle: string | null = 'hands';
  facingYaw = 0;
  readonly headWorld: Vector3;
  displayedVisual: VisualState = 'idle';
  readonly deskHandle = new FakeDesk();
  strollIn = false;
  isRetired = false;
  crowd: Crowd = crowdA;
  ghostId: string | null = null;
  joins = 0;
  disposed = false;
  carrying = false;
  scale = 1;
  glances = 0;
  nods = 0;
  cues: AnimState[] = [];
  goal: Placement | null = null;
  faced: number | null = null;

  constructor(
    readonly agentId: string,
    public x = 4,
    public z = 4,
  ) {
    this.headWorld = new Vector3(x, 1.2, z);
  }
  hasCarryPoint(): boolean {
    return true;
  }
  floor(out: { x: number; z: number; yaw: number }): void {
    out.x = this.x;
    out.z = this.z;
    out.yaw = this.facingYaw;
  }
  boxAnchor(out: Vector3): Vector3 {
    return out.set(this.x, 0.9, this.z);
  }
  carryAnchor(out: Vector3): Vector3 {
    return out.set(this.x, 0.5, this.z);
  }
  backUses = 0;
  backAnchor(out: Vector3): Vector3 {
    this.backUses++;
    return out.set(this.x, 0.45, this.z);
  }
  shoulderUses = 0;
  shoulderAnchor(out: Vector3): Vector3 {
    this.shoulderUses++;
    return out.set(this.x - 0.15, 1.05, this.z);
  }
  setCarrying(on: boolean): void {
    this.carrying = on;
  }
  glanceAt(): void {
    this.glances++;
  }
  nod(): void {
    this.nods++;
  }
  cue(state: AnimState): void {
    this.cues.push(state);
  }
  retire(ghostId: string): void {
    this.isRetired = true;
    this.ghostId = ghostId;
  }
  rejoin(crowd: Crowd): void {
    this.crowd = crowd;
    this.joins++;
  }
  taskGoTo(target: Placement): void {
    this.goal = target;
    this.moving = true;
  }
  taskFace(yaw: number | null): void {
    this.faced = yaw;
  }
  setMomentPose(scale: number): void {
    this.scale = scale;
  }
  update(dt: number): void {
    if (!this.goal || !this.moving) return;
    const dx = this.goal.x - this.x;
    const dz = this.goal.z - this.z;
    const d = Math.hypot(dx, dz);
    const step = 2 * dt;
    if (d <= step) {
      this.x = this.goal.x;
      this.z = this.goal.z;
      this.moving = false;
    } else {
      this.x += (dx / d) * step;
      this.z += (dz / d) * step;
    }
  }
  dispose(): void {
    this.disposed = true;
  }
}

function agent(id: string, patch: Partial<AgentState['config']> = {}, visual: VisualState = 'idle'): AgentState {
  return { config: { id, name: id, ...patch }, visual } as unknown as AgentState;
}

function setup(opts: { reduced?: boolean; focus?: boolean; restored?: string[] | null } = {}) {
  let now = 1000;
  const actors = new Map<string, FakeActor>();
  const sounds: string[] = [];
  const parent = new Group();
  const env: MomentEnv = {
    parent,
    actor: (id) => actors.get(id) ?? null,
    actors: () => actors.values(),
    door: () => ({ x: 1.31, w: 0.9 }),
    reducedMotion: () => opts.reduced ?? false,
    focus: () => opts.focus ?? false,
    stageBusy: () => false,
    inIntro: () => false,
    sound: (event) => sounds.push(event),
    nowMs: () => now,
  };
  const director = new MomentDirector(env);
  // null: the first snapshot has not arrived yet (the test starts it)
  if (opts.restored !== null) director.start(opts.restored ?? []);
  const run = (seconds: number, dt = 0.05): void => {
    for (let t = 0; t < seconds; t += dt) {
      now += dt * 1000;
      for (const a of actors.values()) a.update(dt);
      director.update(dt);
    }
  };
  return {
    director,
    actors,
    sounds,
    parent,
    run,
    advance: (ms: number) => (now += ms),
    drop(actor: FakeActor): boolean {
      actors.delete(actor.agentId);
      const kept = director.takeDeparture(actor);
      if (!kept) actor.dispose();
      return kept;
    },
  };
}

describe('MomentDirector: departures (a removed agent waves and walks out)', () => {
  it('turns a freshly removed agent into a ghost that walks to the door and cleans itself up', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = new FakeActor('a');
    s.director.noteRemoved('a');
    expect(s.drop(a)).toBe(true);
    expect(a.isRetired).toBe(true);
    expect(a.ghostId).toMatch(/^departing:a:/);
    expect(a.disposed).toBe(false);
    s.director.attach(crowdB, spots);
    expect(a.crowd).toBe(crowdB);
    s.run(1.5);
    expect(a.cues).toContain('wave');
    s.run(1.5);
    expect(a.goal).toEqual(DOOR_SPOT);
    // the box rides on the shoulder (readable from behind), the arms swing free
    expect(a.carrying).toBe(false);
    expect(a.shoulderUses).toBeGreaterThan(0);
    const box = s.parent.children.find((c) => c.name === 'MomentBox');
    expect(box?.visible).toBe(true);
    expect(box!.position.y).toBeGreaterThan(1.05);
    s.run(12);
    expect(a.disposed).toBe(true);
    expect(s.director.describe().ghosts).toEqual([]);
    expect(s.director.active).toBe(false);
    expect(s.sounds).toContain('handoffPaper');
  });

  it('a departing animal wears its bundle on its back (readable from behind), not in its mouth', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const pug = new FakeActor('pug');
    pug.isAnimal = true;
    pug.handoffStyle = 'mouth';
    s.director.noteRemoved('pug');
    expect(s.drop(pug)).toBe(true);
    s.director.attach(crowdB, spots);
    s.run(3);
    expect(s.director.describe().ghosts[0]?.prop?.kind).toBe('bindle');
    expect(pug.backUses).toBeGreaterThan(0);
    expect(pug.shoulderUses).toBe(0);
    expect(pug.carrying).toBe(false);
  });

  it('never makes a ghost right after launch (settling), with reduced motion, or for an agent that only left the room', () => {
    const early = setup();
    early.director.noteRemoved('a');
    expect(early.drop(new FakeActor('a'))).toBe(false);

    const reduced = setup({ reduced: true });
    reduced.advance(DEPARTURE_SETTLE_MS + 10);
    reduced.director.noteRemoved('a');
    const r = new FakeActor('a');
    expect(reduced.drop(r)).toBe(false);
    expect(r.disposed).toBe(true);

    const moved = setup();
    moved.advance(DEPARTURE_SETTLE_MS + 10);
    expect(moved.drop(new FakeActor('b'))).toBe(false);
  });

  it('a removal noticed long before the actor is dropped is not a departure any more', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    s.director.noteRemoved('a');
    s.advance(10_000);
    expect(s.drop(new FakeActor('a'))).toBe(false);
  });

  it('an actor that was not on screen just goes', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    s.director.noteRemoved('a');
    const a = new FakeActor('a');
    a.isShown = false;
    expect(s.drop(a)).toBe(false);
  });

  it('bulk removal: at most the cap walk out, staggered; the rest go at once', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const all = ['a', 'b', 'c', 'd', 'e'].map((id, i) => new FakeActor(id, 3 + i, 5));
    for (const a of all) s.director.noteRemoved(a.agentId);
    const kept = all.map((a) => s.drop(a));
    expect(kept.filter(Boolean)).toHaveLength(MAX_DEPARTURES);
    expect(all.filter((a) => a.disposed)).toHaveLength(all.length - MAX_DEPARTURES);
    s.director.attach(crowdB, spots);
    s.run(0.2);
    const phases = s.director.describe().ghosts.map((g) => g.phase);
    expect(phases[0]).toBe('wave');
    expect(phases[1]).toBe('hold'); // staggered: the second one starts a beat later
    s.run(20);
    expect(all.every((a) => a.disposed)).toBe(true);
    expect(s.director.describe().pooled.boxes).toBeLessThanOrEqual(MAX_DEPARTURES);
  });

  it('a room rebuild mid-walk moves the ghost into the new crowd', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = new FakeActor('a');
    s.director.noteRemoved('a');
    s.drop(a);
    s.director.attach(crowdA, spots);
    s.run(0.5);
    s.director.attach(crowdA, spots);
    expect(a.joins).toBe(1); // same crowd: nothing to do
    s.director.attach(crowdB, spots);
    expect(a.joins).toBe(2);
    expect(a.crowd).toBe(crowdB);
  });

  it('the same id coming back mid-walk sends the ghost straight through the door', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = new FakeActor('a');
    s.director.noteRemoved('a');
    s.drop(a);
    s.director.attach(crowdA, spots);
    s.run(0.6);
    s.director.actorCreated('a');
    expect(s.director.describe().ghosts[0]?.phase).toBe('out');
    s.run(1);
    expect(a.disposed).toBe(true);
  });

  it('a room switch or disposal mid-animation disposes every ghost and returns the props', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = new FakeActor('a');
    const b = new FakeActor('b');
    s.director.noteRemoved('a');
    s.director.noteRemoved('b');
    s.drop(a);
    s.drop(b);
    s.director.attach(crowdA, spots);
    s.run(2.5);
    s.director.roomChanged();
    expect(a.disposed).toBe(true);
    expect(s.director.describe().ghosts).toEqual([]);
    s.director.dispose();
    expect(b.disposed).toBe(true);
    expect(s.parent.children.filter((c) => c.name.startsWith('Moment'))).toEqual([]);
  });
});

describe('MomentDirector: hires (walk in with a box and unpack)', () => {
  function hire(s: ReturnType<typeof setup>, id: string): FakeActor {
    const a = new FakeActor(id, 6, 6);
    a.isShown = false;
    s.actors.set(id, a);
    s.director.observe(agent(id));
    s.director.attach(crowdA, spots);
    return a;
  }

  it('packs the new desk, carries the box in, and unpacks the nameplate, the things and the monitor in order', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = hire(s, 'n');
    expect(a.deskHandle.packed).toBe(true);
    expect(a.strollIn).toBe(true);
    s.run(0.3);
    a.isShown = true;
    a.walkingIn = true;
    s.run(0.3);
    expect(a.carrying).toBe(true);
    expect(s.director.describe().hires[0]).toMatchObject({ phase: 'carryIn', style: 'boxHands' });
    a.walkingIn = false;
    s.run(3.5);
    expect(a.deskHandle.unpacked).toEqual(['nameplate', 'touch', 'monitor']);
    expect(a.carrying).toBe(false);
    expect(s.director.describe().hires).toEqual([]);
    expect(s.sounds).toEqual(expect.arrayContaining(['handoffPaper', 'subagentPop']));
  });

  it('coworkers nearby glance over at the welcome (the nearest nods); Focus mode keeps it quiet', () => {
    for (const focus of [false, true]) {
      const s = setup({ focus });
      s.advance(DEPARTURE_SETTLE_MS + 10);
      const near = new FakeActor('near', 6.5, 6);
      const far = new FakeActor('far', 30, 30);
      s.actors.set('near', near);
      s.actors.set('far', far);
      const a = hire(s, 'n');
      a.isShown = true;
      a.walkingIn = true;
      s.run(0.2);
      a.walkingIn = false;
      s.run(3.5);
      expect(near.glances).toBe(focus ? 0 : 1);
      expect(near.nods).toBe(focus ? 0 : 1);
      expect(far.glances).toBe(0);
    }
  });

  it('never greets agents restored at launch (the first snapshot): their desks are never packed', () => {
    const s = setup({ restored: null });
    const early = new FakeActor('early');
    const old = new FakeActor('old');
    for (const a of [early, old]) {
      a.isShown = false;
      a.walkingIn = true; // the staggered launch walk-in
      s.actors.set(a.agentId, a);
    }
    s.director.observe(agent('early')); // an event before the snapshot was in
    s.director.start(['old', 'early']);
    s.director.observe(agent('old'));
    s.director.attach(crowdA, spots);
    s.advance(60_000);
    s.director.observe(agent('old'));
    s.director.observe(agent('early'));
    s.director.attach(crowdA, spots);
    s.run(2);
    expect(old.deskHandle.packCalls).toEqual([]);
    expect(early.deskHandle.packCalls).toEqual([]);
    expect(s.director.describe().hires).toEqual([]);
  });

  it('greets a hire made seconds after launch (no time window: only the snapshot counts as restored)', () => {
    const s = setup({ restored: null });
    s.director.start(['old']);
    s.advance(500); // the user hires right away
    const a = new FakeActor('maya', 6, 6);
    a.isShown = false;
    s.actors.set('maya', a);
    s.director.observe(agent('maya'));
    s.director.attach(crowdA, spots);
    expect(a.deskHandle.packed).toBe(true);
    expect(s.director.describe().hires).toHaveLength(1);
  });

  it('nothing is a hire before the first snapshot arrives', () => {
    const s = setup({ restored: null });
    const a = new FakeActor('x');
    a.isShown = false;
    s.actors.set('x', a);
    s.director.observe(agent('x'));
    s.director.attach(crowdA, spots);
    expect(a.deskHandle.packCalls).toEqual([]);
  });

  it("never greets a friend's agent or a helper", () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    s.actors.set('f', new FakeActor('f'));
    s.director.observe(agent('f', { remote: { login: 'x' } } as never));
    s.director.observe(agent('h', { helper: { leadId: 'l' } } as never));
    s.director.attach(crowdA, spots);
    expect(s.director.describe().pending).toEqual([]);
    expect(s.director.describe().hires).toEqual([]);
  });

  it('reduced motion: no packing, no box (the desk is simply there)', () => {
    const s = setup({ reduced: true });
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = hire(s, 'n');
    expect(a.deskHandle.packCalls).toEqual([]);
    expect(s.director.describe().hires).toEqual([]);
  });

  it('a character that pops in instead of walking in leaves its desk unpacked', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = hire(s, 'n');
    a.isShown = true; // shown without walking in
    s.run(0.2);
    expect(a.deskHandle.packed).toBe(false);
    expect(s.director.describe().hires).toEqual([]);
  });

  it('a hire removed mid-moment unpacks its desk and returns the box', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = hire(s, 'n');
    a.isShown = true;
    a.walkingIn = true;
    s.run(0.3);
    s.actors.delete('n');
    s.run(0.1);
    expect(a.deskHandle.packed).toBe(false);
    expect(a.carrying).toBe(false);
    expect(s.director.describe().hires).toEqual([]);
  });

  it('a room switch mid-hire leaves the desk unpacked', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = hire(s, 'n');
    s.director.roomChanged();
    expect(a.deskHandle.packed).toBe(false);
    expect(s.director.describe().hires).toEqual([]);
  });

  it('the very first hire makes its room (the room changes as it arrives): its moment still plays', () => {
    const s = setup();
    const a = new FakeActor('first', 6, 6);
    a.isShown = false;
    s.director.observe(agent('first')); // no actor yet: the office is about to switch to the new room
    s.director.roomChanged();
    s.actors.set('first', a);
    s.director.attach(crowdA, spots);
    expect(a.deskHandle.packed).toBe(true);
    expect(s.director.describe().hires).toHaveLength(1);
  });

  it('animals carry a bindle, not a box', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = hire(s, 'pug');
    a.isAnimal = true;
    a.handoffStyle = 'mouth';
    a.isShown = true;
    a.walkingIn = true;
    s.run(0.2);
    expect(s.director.describe().hires[0]?.style).toBe('bindleMouth');
    expect(a.carrying).toBe(false); // no arms: the carry layer stays off
    expect(s.director.describe().pooled).toMatchObject({ boxes: 0, bindles: 1 });
  });

  it('bulk hires: the moments past the cap just walk in', () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const all = ['a', 'b', 'c', 'd', 'e'].map((id) => hire(s, id));
    expect(all.filter((a) => a.deskHandle.packed)).toHaveLength(3);
    expect(s.director.describe().hires.length).toBe(3);
  });

  it("a new hire's first finished task gets one more puff", () => {
    const s = setup();
    s.advance(DEPARTURE_SETTLE_MS + 10);
    const a = hire(s, 'n');
    a.isShown = true;
    a.walkingIn = true;
    s.run(0.2);
    a.walkingIn = false;
    s.run(3.5);
    const before = s.director.describe().pooled.puffs;
    s.run(2); // the welcome puff ends
    s.director.observe(agent('n', {}, 'thinking'));
    s.director.observe(agent('n', {}, 'done'));
    expect(s.director.active).toBe(true);
    expect(s.director.describe().pooled.puffs).toBeGreaterThanOrEqual(before);
  });
});
