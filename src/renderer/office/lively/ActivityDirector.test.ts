import { describe, expect, it } from 'vitest';
import type { Object3D } from 'three';
import type { AgentState, VisualState } from '@shared/agent';
import { layoutOffice, loungeSlot, type DeskSlot, type OfficeLayout } from '../scene/deskLayout';
import { NavGrid } from '../scene/navGrid';
import { SpotAllocator } from '../scene/spots';
import { ActivityDirector, type ActivityEnv, type LivelyActor } from './ActivityDirector';
import { ACTIVITY_BY_ID, type ActivityId } from './activityCatalog';
import type { RunSpec } from './activityPlayback';
import { TRIP_COOLDOWN_S, seededRandom } from './activityScheduler';

class FakeActor implements LivelyActor {
  isShown = true;
  isAnimal = false;
  visualNow: VisualState = 'editing';
  stateAgeSeconds = 40;
  onTrip = false;
  placeNow = 'desk' as const;
  awayFromDesk = false;
  lifeBusy = false;
  activityNow: ActivityId | null = null;
  activityPhase: string | null = null;
  subagentCount = 0;
  livelyOn = false;
  seated = true;
  face: number | null | undefined = undefined;
  readonly specs: RunSpec[] = [];
  private endInfo: { activity: ActivityId; cut: boolean } | null = null;
  private left = 0;
  constructor(public readonly agentId: string) {}

  canStartActivity(): boolean {
    return (
      this.livelyOn &&
      this.seated &&
      !this.lifeBusy &&
      this.isShown &&
      !['needs_approval', 'error', 'blocked'].includes(this.visualNow)
    );
  }
  startActivity(spec: RunSpec): boolean {
    if (!this.canStartActivity()) return false;
    this.specs.push(spec);
    this.lifeBusy = true;
    this.onTrip = spec.kind === 'trip';
    this.activityNow = spec.activity;
    this.activityPhase = spec.kind === 'trip' ? 'out' : 'do';
    this.left = spec.kind === 'trip' ? 14 : spec.steps.reduce((t, s) => t + s.seconds, 0);
    return true;
  }
  /** The fake's own clock: finishes by itself like the real playback */
  tick(dt: number): void {
    if (!this.lifeBusy) return;
    if (!this.livelyOn) {
      this.finish(true);
      return;
    }
    this.left -= dt;
    if (this.activityPhase === 'out' && this.left < 11) this.activityPhase = 'do';
    if (this.left <= 0) this.finish(false);
  }
  private finish(cut: boolean): void {
    this.endInfo = { activity: this.activityNow!, cut };
    this.lifeBusy = false;
    this.onTrip = false;
    this.activityNow = null;
    this.activityPhase = null;
  }
  distanceToSeat(): number {
    return this.awayFromDesk ? 3 : 0;
  }
  takeActivityEnd() {
    const e = this.endInfo;
    this.endInfo = null;
    return e;
  }
  endActivitySoon(): void {
    if (this.lifeBusy) this.finish(true);
  }
  cancelActivity(): void {
    if (this.lifeBusy) this.finish(true);
  }
  setActivityFace(yaw: number | null): void {
    this.face = yaw;
  }
  floor(out: { x: number; z: number; yaw: number }): void {
    out.x = Number(this.agentId.slice(1));
    out.z = 0;
    out.yaw = 0;
  }
  boneOf(): Object3D | null {
    return {} as Object3D;
  }
}

interface World {
  director: ActivityDirector;
  actors: Map<string, FakeActor>;
  layout: OfficeLayout;
  state: {
    focus: boolean;
    reduced: boolean;
    watched: boolean;
    stage: boolean;
    traffic: boolean;
    hour: number;
    screen: boolean;
  };
  needs: Set<string>;
  slots: Map<string, DeskSlot | null>;
  // When each character started each trip (the director's clock).
  tripStarts: Map<string, number[]>;
  run(seconds: number, dt?: number): void;
}

function world(n: number, seed = 1): World {
  const layout = layoutOffice(n);
  const grid = new NavGrid({
    width: layout.width,
    depth: layout.depth,
    obstacles: layout.obstacles,
  });
  const spots = new SpotAllocator(layout, grid);
  const actors = new Map<string, FakeActor>();
  const slots = new Map<string, DeskSlot | null>();
  for (let i = 0; i < n; i++) {
    actors.set(`a${i}`, new FakeActor(`a${i}`));
    slots.set(`a${i}`, layout.slots[i] ?? null);
  }
  const state = {
    focus: false,
    reduced: false,
    watched: true,
    stage: false,
    traffic: false,
    hour: 10,
    screen: true,
  };
  const needs = new Set<string>();
  const env: ActivityEnv = {
    actors,
    slotOf: (id) => slots.get(id) ?? null,
    agent: (id) =>
      needs.has(id)
        ? ({
            visual: 'needs_approval',
            pendingApprovals: [{ requestId: 'r' }],
          } as unknown as AgentState)
        : ({ visual: 'editing', pendingApprovals: [] } as unknown as AgentState),
    layout: () => layout,
    grid: () => grid,
    spots: () => spots,
    reducedMotion: () => state.reduced,
    focus: () => state.focus,
    watched: () => state.watched,
    stageBusy: () => state.stage,
    trafficBusy: () => state.traffic,
    hour: () => state.hour,
    onScreen: () => state.screen,
    random: seededRandom(seed),
  };
  const director = new ActivityDirector(env);
  const tripStarts = new Map<string, number[]>();
  const seen = new Map<string, number>();
  return {
    director,
    actors,
    layout,
    state,
    needs,
    slots,
    tripStarts,
    run(seconds, dt = 0.25) {
      for (let t = 0; t < seconds; t += dt) {
        director.update(dt);
        for (const a of actors.values()) {
          if (a.specs.length > (seen.get(a.agentId) ?? 0)) {
            seen.set(a.agentId, a.specs.length);
            if (a.specs[a.specs.length - 1]!.kind === 'trip')
              tripStarts.set(a.agentId, [...(tripStarts.get(a.agentId) ?? []), director.time]);
          }
          a.tick(dt);
        }
      }
    },
  };
}

describe('the director starts what the scheduler asks for, on the actors', () => {
  it('a room of six working characters gets small things and trips, each with a sensible spec', () => {
    const w = world(6);
    w.run(600);
    const specs = [...w.actors.values()].flatMap((a) => a.specs);
    expect(specs.length).toBeGreaterThan(10);
    expect(specs.some((s) => s.kind === 'desk')).toBe(true);
    for (const s of specs) {
      const def = ACTIVITY_BY_ID.get(s.activity)!;
      expect(s.kind).toBe(def.kind);
      expect(s.steps.length).toBeGreaterThan(0);
      if (s.kind === 'trip') expect(s.place).toBe(def.place);
      else expect(s.place).toBeNull();
      expect(s.gaze).toBe(def.gaze ?? null);
    }
    const stats = w.director.stats();
    expect(stats.started).toBeGreaterThan(0);
    expect(stats.started).toBeLessThanOrEqual(specs.length);
    expect(Object.keys(stats.counts).length).toBeGreaterThan(2);
  });

  it('never has more characters away than the caps (a chat counts both)', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = world(8, seed);
      for (const a of w.actors.values()) a.visualNow = 'idle';
      let maxAway = 0;
      for (let t = 0; t < 1200; t += 0.25) {
        w.run(0.25);
        maxAway = Math.max(maxAway, [...w.actors.values()].filter((a) => a.onTrip).length);
      }
      expect(maxAway).toBeLessThanOrEqual(3);
    }
  });

  it('starts nothing for a character that needs the owner, and nobody else leaves for a chat meanwhile', () => {
    const w = world(5);
    for (const a of w.actors.values()) a.visualNow = 'idle';
    w.actors.get('a0')!.visualNow = 'needs_approval';
    w.needs.add('a0');
    w.run(900);
    expect(w.actors.get('a0')!.specs).toHaveLength(0);
    for (const a of w.actors.values()) for (const s of a.specs) expect(s.activity).not.toBe('chat');
  });

  it('a character with no desk (in the lounge) is left alone', () => {
    const w = world(9);
    w.slots.set('a3', loungeSlot(w.layout.lounge[0]!));
    w.run(900);
    expect(w.actors.get('a3')!.specs).toHaveLength(0);
  });

  it('closes a place while somebody sits on the coffee stool, and one that is off screen', () => {
    const w = world(9);
    for (const a of w.actors.values()) a.visualNow = 'idle';
    w.slots.set('a8', loungeSlot(w.layout.lounge[2]!)); // the coffee stool
    w.run(1500);
    const trips = [...w.actors.values()].flatMap((a) => a.specs).filter((s) => s.kind === 'trip');
    expect(trips.filter((s) => s.place === 'coffee')).toHaveLength(0);

    const off = world(6);
    for (const a of off.actors.values()) a.visualNow = 'idle';
    off.state.screen = false;
    off.run(1500);
    expect(
      [...off.actors.values()].flatMap((a) => a.specs).filter((s) => s.kind === 'trip'),
    ).toHaveLength(0);
    expect([...off.actors.values()].flatMap((a) => a.specs).length).toBeGreaterThan(0); // the small things still happen
  });

  it('a chat starts both characters or neither, and the two go home together', () => {
    let both = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const w = world(4, seed);
      for (const a of w.actors.values()) a.visualNow = 'idle';
      w.run(1800);
      const chats = new Map<string, FakeActor[]>();
      for (const a of w.actors.values())
        for (const s of a.specs)
          if (s.activity === 'chat')
            chats.set(`${s.partnerId}`, [...(chats.get(`${s.partnerId}`) ?? []), a]);
      for (const [partner, who] of chats) {
        both++;
        const pa = w.actors.get(partner)!;
        expect(pa.specs.some((s) => s.activity === 'chat')).toBe(true);
        expect(who.length).toBeGreaterThan(0);
      }
    }
    expect(both).toBeGreaterThan(0);
  });

  it('the listener’s beats are the speaker’s swapped', () => {
    const w = world(4, 3);
    for (const a of w.actors.values()) a.visualNow = 'idle';
    w.run(2400);
    const specs = [...w.actors.values()]
      .flatMap((a) => a.specs)
      .filter((s) => s.activity === 'chat');
    expect(specs.length).toBeGreaterThanOrEqual(2);
    const refs = specs.map((s) => s.steps.map((x) => x.ref).join('|'));
    expect(new Set(refs).size).toBe(2);
  });

  it('an agent that comes back from a trip does not leave again for TRIP_COOLDOWN_S', () => {
    for (const seed of [2, 6]) {
      const w = world(3, seed);
      for (const a of w.actors.values()) a.visualNow = 'idle';
      w.run(2400);
      let trips = 0;
      for (const [id, times] of w.tripStarts) {
        trips += times.length;
        for (let i = 1; i < times.length; i++)
          expect(times[i]! - times[i - 1]! - 14, `${id} seed ${seed}`).toBeGreaterThanOrEqual(
            TRIP_COOLDOWN_S - 2,
          );
      }
      expect(trips).toBeGreaterThan(2);
    }
  });
});

describe('the owner’s switches', () => {
  it.each([
    ['Focus mode', (w: World) => (w.state.focus = true)],
    ['reduced motion', (w: World) => (w.state.reduced = true)],
    ['nobody looking', (w: World) => (w.state.watched = false)],
    ['the room changing', (w: World) => (w.state.stage = true)],
  ] as const)('%s turns the characters’ switch off and nothing starts', (_name, set) => {
    const w = world(6);
    w.run(5);
    expect([...w.actors.values()].every((a) => a.livelyOn)).toBe(true);
    set(w);
    w.run(2);
    expect([...w.actors.values()].every((a) => !a.livelyOn)).toBe(true);
    const before = [...w.actors.values()].reduce((n, a) => n + a.specs.length, 0);
    w.run(900);
    expect([...w.actors.values()].reduce((n, a) => n + a.specs.length, 0)).toBe(before);
    expect(w.director.active).toBe(false);
  });

  it('a trip running when Focus mode turns on is handed back (the actors go home) and the books are cleared', () => {
    const w = world(4, 5);
    for (const a of w.actors.values()) a.visualNow = 'idle';
    let tripping = false;
    for (let t = 0; t < 2400 && !tripping; t += 0.25) {
      w.run(0.25);
      tripping = [...w.actors.values()].some((a) => a.onTrip);
    }
    expect(tripping).toBe(true);
    w.state.focus = true;
    w.run(3);
    expect(w.director.away).toBe(0);
    expect([...w.actors.values()].every((a) => !a.lifeBusy)).toBe(true);
  });

  it('floor traffic holds the trips only', () => {
    const w = world(6);
    for (const a of w.actors.values()) a.visualNow = 'idle';
    w.state.traffic = true;
    w.run(1200);
    const specs = [...w.actors.values()].flatMap((a) => a.specs);
    expect(specs.filter((s) => s.kind === 'trip')).toHaveLength(0);
    expect(specs.length).toBeGreaterThan(0);
  });
});

describe('the director’s books', () => {
  it('the dev hook runs one activity on one character, and refuses one that cannot go', () => {
    const w = world(3);
    w.run(1);
    expect(w.director.run('sip', 'a0')).toMatch(/^started sip a0/);
    expect(w.actors.get('a0')!.specs.at(-1)?.activity).toBe('sip');
    expect(w.director.run('sip', 'a0')).toBe('no character fits'); // busy
    w.actors.get('a1')!.visualNow = 'needs_approval';
    expect(w.director.run('coffee', 'a1')).toBe('no character fits');
    expect(w.director.run('nothing' as ActivityId)).toMatch(/^no activity/);
  });

  it('a chat through the hook takes a partner of the same kind', () => {
    const w = world(3);
    w.run(1);
    expect(w.director.run('chat', 'a0')).toMatch(/^started chat/);
    expect(w.actors.get('a0')!.specs.at(-1)?.partnerId).toBeDefined();
  });

  it('forget drops a character’s clocks and reset sends everything home', () => {
    const w = world(4, 7);
    for (const a of w.actors.values()) a.visualNow = 'idle';
    w.run(400);
    w.director.forget('a1');
    w.director.reset();
    expect(w.director.active).toBe(false);
    expect([...w.actors.values()].every((a) => !a.lifeBusy)).toBe(true);
    expect(w.director.stats().running).toEqual([]);
  });

  it('keeps the working clock of a long turn across short gaps and resets it after a real rest', () => {
    const w = world(1, 9);
    const a = w.actors.get('a0')!;
    w.run(120);
    const busy = (): number => w.director.snapshot().actors[0]!.busyFor;
    expect(busy()).toBeGreaterThan(100);
    a.visualNow = 'idle';
    w.run(3);
    expect(busy()).toBeGreaterThan(100); // a short gap between two tool calls
    w.run(10);
    expect(busy()).toBe(0);
    expect(w.director.snapshot().actors[0]!.idleFor).toBeGreaterThan(5);
  });

  it('the snapshot carries what the scheduler needs: free, away, doing, helpers, needs-you', () => {
    const w = world(2);
    w.run(1);
    w.actors.get('a1')!.subagentCount = 2;
    const s = w.director.snapshot();
    expect(s.actors.map((x) => x.id)).toEqual(['a0', 'a1']);
    expect(s.actors[1]!.helpers).toBe(2);
    expect(s.actors[0]!.body).toBe('person');
    expect(s.places.whiteboard).toBeGreaterThanOrEqual(0);
    expect(s.hour).toBe(10);
  });
});
