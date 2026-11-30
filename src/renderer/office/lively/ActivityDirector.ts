// the lively office's director

import type { AgentState, VisualState } from '@shared/agent';
import { needsOwner } from '@shared/animationReactions';
import type { CharacterActor } from '../character/CharacterActor';
import type { DeskSlot, OfficeLayout } from '../scene/deskLayout';
import type { NavGrid } from '../scene/navGrid';
import type { SharedPlace, SpotAllocator } from '../scene/spots';
import {
  ACTIVITY_BY_ID,
  TRIP_PLACES,
  type ActivityDef,
  type ActivityId,
  type Step,
  type TripPlace,
} from './activityCatalog';
import type { RunSpec } from './activityPlayback';
import {
  ActivityScheduler,
  isWorking,
  maxAway,
  seededRandom,
  type LivelyActorInfo,
  type LivelyPlan,
  type LivelySnapshot,
} from './activityScheduler';
import { usableCounts } from './activitySpots';
import './activityClips';

// What the director needs from a character (the real actor, or a fake in tests).
export type LivelyActor = Pick<
  CharacterActor,
  | 'agentId'
  | 'isShown'
  | 'isAnimal'
  | 'visualNow'
  | 'stateAgeSeconds'
  | 'onTrip'
  | 'placeNow'
  | 'distanceToSeat'
  | 'lifeBusy'
  | 'activityNow'
  | 'activityPhase'
  | 'subagentCount'
  | 'canStartActivity'
  | 'startActivity'
  | 'takeActivityEnd'
  | 'endActivitySoon'
  | 'cancelActivity'
  | 'setActivityFace'
  | 'floor'
  | 'boneOf'
  | 'livelyOn'
>;

export interface ActivityEnv {
  actors: ReadonlyMap<string, LivelyActor>;
  slotOf(agentId: string): DeskSlot | null;
  agent(agentId: string): AgentState | undefined;
  layout(): OfficeLayout;
  /** the live nav grid (the decor's floor pieces included), or null before the first room exists */
  grid(): NavGrid | null;
  spots(): Pick<SpotAllocator, 'spotsOf' | 'firstFree' | 'occupied'>;
  reducedMotion(): boolean;
  focus(): boolean;
  watched(): boolean;
  // The room itself is changing (the intro, a rebuild pending).
  stageBusy(): boolean;
  trafficBusy(): boolean;
  /** Local hour of the day (the scene's own clock, which a dev override can set) */
  hour(): number;
  onScreen?(x: number, z: number): boolean;
  random?(): number;
}

const POLL_EVERY = 1;
const REST_RESETS_BUSY = 6;
const PLACES_RECHECK_S = 30;
const AWAY_DISTANCE = 0.8;
// The lounge's coffee stool is slot index -3 (loungeSlot
const LOUNGE_COFFEE_SLOT = -3;

interface Clock {
  busyFor: number;
  idleFor: number;
}

interface Running {
  activity: ActivityId;
  partnerId: string | null;
  kind: 'desk' | 'trip';
  startedAt: number;
}

const swapChat = (steps: readonly Step[]): Step[] =>
  steps.map((s) => ({
    ...s,
    ref:
      s.ref === 'proc:act.chatTalk'
        ? 'proc:act.chatListen'
        : s.ref === 'proc:act.chatListen'
          ? 'proc:act.chatTalk'
          : s.ref,
  }));

export class ActivityDirector {
  readonly scheduler: ActivityScheduler;
  private clock = 0;
  private nextPoll = 0;
  private readonly clocks = new Map<string, Clock>();
  private readonly running = new Map<string, Running>();
  private places: Record<TripPlace, number> | null = null;
  private placesKey = '';
  private placesAt = -Infinity;
  private enabled = false;
  private readonly rng: () => number;
  readonly log: string[] = [];
  private readonly counts = new Map<ActivityId, number>();
  private maxAwaySeen = 0;
  private started = 0;
  private refused = 0;

  constructor(
    private readonly env: ActivityEnv,
    scheduler?: ActivityScheduler,
  ) {
    this.rng = env.random ?? seededRandom((Math.random() * 2 ** 32) >>> 0);
    this.scheduler = scheduler ?? new ActivityScheduler(this.rng);
  }

  get time(): number {
    return this.clock;
  }

  // Something the director started is on stage (the office must keep drawing at full rate).
  get active(): boolean {
    return this.running.size > 0;
  }

  get away(): number {
    let n = 0;
    for (const r of this.running.values()) if (r.kind === 'trip') n++;
    return n;
  }

  update(dt: number): void {
    this.clock += dt;
    const enabled = this.isEnabled();
    if (enabled !== this.enabled) {
      this.enabled = enabled;
      this.note(enabled ? 'on' : 'off (everything running goes home)');
    }
    // the switch is read by every actor each frame: a desk activity ends and a trip heads home the
    // moment it is off
    for (const actor of this.env.actors.values()) actor.livelyOn = enabled;
    if (this.clock < this.nextPoll) return;
    const step = Math.max(POLL_EVERY, this.clock - (this.nextPoll - POLL_EVERY));
    this.nextPoll = this.clock + POLL_EVERY;
    this.poll(step);
  }

  private isEnabled(): boolean {
    return (
      !this.env.reducedMotion() && !this.env.focus() && this.env.watched() && !this.env.stageBusy()
    );
  }

  private poll(dt: number): void {
    this.updateClocks(dt);
    this.collectEnds();
    this.faceChats();
    const snapshot = this.snapshot(this.env.trafficBusy());
    for (const plan of this.scheduler.tick(snapshot, this.clock)) this.start(plan);
    this.maxAwaySeen = Math.max(this.maxAwaySeen, this.away);
  }

  private updateClocks(dt: number): void {
    const seen = new Set<string>();
    for (const [id, actor] of this.env.actors) {
      seen.add(id);
      let c = this.clocks.get(id);
      if (!c) {
        c = { busyFor: 0, idleFor: 0 };
        this.clocks.set(id, c);
      }
      const v: VisualState = actor.visualNow;
      if (isWorking(v) || v === 'web') {
        c.busyFor += dt;
        c.idleFor = 0;
      } else if (v === 'idle' || v === 'done') {
        c.idleFor += dt;
        if (c.idleFor >= REST_RESETS_BUSY) c.busyFor = 0;
      } else if (v === 'error' || v === 'blocked') {
        c.busyFor = 0;
        c.idleFor = 0;
      }
    }
    for (const id of this.clocks.keys()) if (!seen.has(id)) this.clocks.delete(id);
  }

  /** What ended since the last look */
  private collectEnds(): void {
    for (const [id, run] of [...this.running]) {
      const actor = this.env.actors.get(id);
      const end = actor?.takeActivityEnd() ?? null;
      if (!actor) {
        this.running.delete(id);
        continue;
      }
      if (!end && actor.lifeBusy) continue;
      this.running.delete(id);
      if (run.kind === 'trip') this.scheduler.finished(id, this.clock);
      if (run.partnerId) {
        const partner = this.env.actors.get(run.partnerId);
        if (partner && partner.activityNow === run.activity) partner.endActivitySoon();
      }
      this.note(`${end?.cut ? 'cut' : 'end'} ${run.activity} ${id}`);
    }
  }

  /** the two characters of a chat face each other once both stand at the counter */
  private faceChats(): void {
    const done = new Set<string>();
    for (const [id, run] of this.running) {
      if (run.activity !== 'chat' || !run.partnerId || done.has(id)) continue;
      const a = this.env.actors.get(id);
      const b = this.env.actors.get(run.partnerId);
      done.add(id);
      done.add(run.partnerId);
      if (!a || !b) continue;
      if (a.activityPhase === 'do' && b.activityPhase === 'do') {
        const fa = { x: 0, z: 0, yaw: 0 };
        const fb = { x: 0, z: 0, yaw: 0 };
        a.floor(fa);
        b.floor(fb);
        a.setActivityFace(Math.atan2(fb.x - fa.x, fb.z - fa.z));
        b.setActivityFace(Math.atan2(fa.x - fb.x, fa.z - fb.z));
      } else {
        a.setActivityFace(null);
        b.setActivityFace(null);
      }
    }
  }

  snapshot(trafficBusy = false): LivelySnapshot {
    const actors: LivelyActorInfo[] = [];
    for (const [id, actor] of this.env.actors) {
      const slot = this.env.slotOf(id);
      const hasDesk = slot !== null && slot.index >= 0;
      const agent = this.env.agent(id);
      const clock = this.clocks.get(id) ?? { busyFor: 0, idleFor: 0 };
      actors.push({
        id,
        body: actor.isAnimal ? 'animal' : 'person',
        hasHands: !actor.isAnimal && actor.boneOf('rightHand') !== null,
        visual: actor.visualNow,
        stateFor: actor.stateAgeSeconds,
        busyFor: clock.busyFor,
        idleFor: clock.idleFor,
        free: hasDesk && actor.isShown && actor.canStartActivity('desk'),
        // away from the desk for ANY reason counts toward the cap
        away:
          actor.onTrip ||
          (hasDesk && (actor.placeNow !== 'desk' || actor.distanceToSeat() > AWAY_DISTANCE)),
        doing: actor.lifeBusy && !actor.onTrip,
        needsYou: (agent ? needsOwner(agent) : false) || actor.visualNow === 'needs_approval',
        helpers: actor.subagentCount,
      });
    }
    return {
      actors,
      places: this.placeCounts(),
      reducedMotion: this.env.reducedMotion(),
      focus: this.env.focus(),
      watched: this.env.watched(),
      stageBusy: this.env.stageBusy(),
      trafficBusy,
      hour: this.env.hour(),
    };
  }

  // How many spots a newcomer could take at each trip place right now (0 = closed in this room, or
  // full)
  private placeCounts(): Record<TripPlace, number> {
    const layout = this.env.layout();
    const grid = this.env.grid();
    const spots = this.env.spots();
    const out = {} as Record<TripPlace, number>;
    if (!grid) {
      for (const p of TRIP_PLACES) out[p] = 0;
      return out;
    }
    const key = `${layout.width}x${layout.depth}:${layout.slots.length}:${grid.obstacles.length}`;
    if (!this.places || key !== this.placesKey || this.clock - this.placesAt > PLACES_RECHECK_S) {
      this.places = usableCounts(layout, grid, spots);
      this.placesKey = key;
      this.placesAt = this.clock;
    }
    let coffeeSeatTaken = false;
    for (const id of this.env.actors.keys())
      if (this.env.slotOf(id)?.index === LOUNGE_COFFEE_SLOT) coffeeSeatTaken = true;
    for (const place of TRIP_PLACES) {
      const usable = this.places[place];
      const first = spots.firstFree(place as SharedPlace);
      const left = first < usable ? usable - spots.occupied(place as SharedPlace) : 0;
      const spot = spots.spotsOf(place as SharedPlace)[0];
      const seen = !this.env.onScreen || !spot || this.env.onScreen(spot.x, spot.z);
      out[place] = (place === 'coffee' && coffeeSeatTaken) || !seen ? 0 : Math.max(0, left);
    }
    return out;
  }

  private specFor(def: ActivityDef, listener = false): RunSpec {
    return {
      activity: def.id,
      kind: def.kind,
      steps: listener ? swapChat(def.steps) : def.steps,
      place: def.kind === 'trip' && def.place ? (def.place as SharedPlace) : null,
      gaze: def.gaze ?? null,
    };
  }

  private start(plan: LivelyPlan): boolean {
    const def = ACTIVITY_BY_ID.get(plan.activity);
    const actor = this.env.actors.get(plan.actorId);
    if (!def || !actor) return false;
    const partner = plan.partnerId ? this.env.actors.get(plan.partnerId) : undefined;
    if (def.pair) {
      // both must be able to go, or neither goes
      if (!partner || !actor.canStartActivity('trip') || !partner.canStartActivity('trip')) {
        this.refused++;
        return false;
      }
    }
    const ok = actor.startActivity({ ...this.specFor(def), partnerId: plan.partnerId });
    if (!ok) {
      this.refused++;
      return false;
    }
    this.running.set(plan.actorId, {
      activity: def.id,
      partnerId: plan.partnerId ?? null,
      kind: def.kind,
      startedAt: this.clock,
    });
    if (def.pair && partner) {
      if (partner.startActivity({ ...this.specFor(def, true), partnerId: plan.actorId })) {
        this.running.set(partner.agentId, {
          activity: def.id,
          partnerId: plan.actorId,
          kind: def.kind,
          startedAt: this.clock,
        });
      } else {
        actor.endActivitySoon();
      }
    }
    this.started++;
    this.counts.set(def.id, (this.counts.get(def.id) ?? 0) + 1);
    this.note(`start ${def.id} ${plan.actorId}${plan.partnerId ? ' + ' + plan.partnerId : ''}`);
    return true;
  }

  run(activity: ActivityId, agentId?: string, partnerId?: string): string {
    const def = ACTIVITY_BY_ID.get(activity);
    if (!def) return `no activity ${activity}`;
    this.enabled = true;
    for (const actor of this.env.actors.values()) actor.livelyOn = true;
    const ids = agentId ? [agentId] : [...this.env.actors.keys()];
    for (const id of ids) {
      const actor = this.env.actors.get(id);
      if (!actor || (def.body === 'animal') !== actor.isAnimal) continue;
      if (!actor.canStartActivity(def.kind)) continue;
      const other = def.pair
        ? [...this.env.actors.values()].find(
            (b) =>
              b.agentId !== id &&
              b.isAnimal === actor.isAnimal &&
              (partnerId ? b.agentId === partnerId : true) &&
              b.canStartActivity('trip'),
          )
        : undefined;
      if (def.pair && !other) continue;
      if (this.start({ activity, actorId: id, partnerId: other?.agentId }))
        return `started ${activity} ${id}`;
    }
    return 'no character fits';
  }

  tryRun(activity: ActivityId): boolean {
    if (!this.isEnabled()) return false;
    const def = ACTIVITY_BY_ID.get(activity);
    if (!def) return false;
    // the one who has been resting the longest goes first (somebody in the middle of work only when
    // nobody rests)
    const rested = (id: string): number => this.clocks.get(id)?.idleFor ?? 0;
    const order = [...this.env.actors].sort(([a], [b]) => rested(b) - rested(a));
    for (const [id, actor] of order) {
      if ((def.body === 'animal') !== actor.isAnimal || !actor.livelyOn) continue;
      if (!actor.canStartActivity(def.kind)) continue;
      if (this.start({ activity, actorId: id })) return true;
    }
    return false;
  }

  reset(): void {
    for (const id of [...this.running.keys()]) this.env.actors.get(id)?.cancelActivity();
    this.running.clear();
    this.scheduler.reset();
    this.clocks.clear();
    this.places = null;
  }

  /** The agent was removed */
  forget(agentId: string): void {
    this.running.delete(agentId);
    this.clocks.delete(agentId);
    this.scheduler.forget(agentId);
  }

  stats(): {
    started: number;
    refused: number;
    counts: Record<string, number>;
    maxAway: number;
    capAway: number;
    away: number;
    running: string[];
    enabled: boolean;
  } {
    return {
      started: this.started,
      refused: this.refused,
      counts: Object.fromEntries(this.counts),
      maxAway: this.maxAwaySeen,
      capAway: maxAway(this.env.actors.size),
      away: this.away,
      running: [...this.running].map(([id, r]) => `${id}:${r.activity}`),
      enabled: this.enabled,
    };
  }

  dispose(): void {
    this.reset();
  }

  private note(text: string): void {
    this.log.push(`${this.clock.toFixed(1)} ${text}`);
    if (this.log.length > 60) this.log.shift();
  }
}
