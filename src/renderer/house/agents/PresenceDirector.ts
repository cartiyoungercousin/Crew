import { Frustum, Matrix4, Sphere, Vector3 } from 'three';
import {
  MAX_RENDERED_AGENTS,
  houseResidents,
  isExternalAgent,
  type AgentState,
} from '@shared/agent';
import { attentionOf } from '@shared/monitor';
import { isWorkingVisual, seatClassOf } from '@shared/seatPlan';
import {
  ACTIVITY_RULES,
  pickStation,
  sessionLength,
  shouldGiveUpWaiting,
  activityLabel,
  type ActivityAnchors,
  type ActivityKind,
  type StationCandidate,
} from '@shared/home/activities';
import { roomsOf, type Blueprint } from '@shared/home/blueprint';
import { roomLabel } from '@shared/home/roomNames';
import { capacityOfHome } from '@shared/home/capacity';
import {
  callHome,
  emptyHomeState,
  outPlaceOf,
  planHome,
  type HomeAgent,
  type HomeMove,
  type HomeState,
  type OutPlace,
} from '@shared/home/whoIsHome';
import { gridPoints, leanPoints, pickQueueSpot, type QueueSpot } from '@shared/home/queueSpots';
import { isFar, pickRendered, takesStep, type RenderCandidate } from '@shared/home/renderBudget';
import type { Rect } from '@shared/home/geometry';
import type { HomeView } from '@shared/home/ipc';
import type { PlacedItem } from '@shared/home/layout';
import { chooseSpot, planFor, type PresencePlan } from '@shared/house/presence';
import { crowdedSpots, sameSpot, spotsOf, type Spot } from '@shared/house/spots';
import {
  ConnectorGraph,
  buildFloorStack,
  furnitureByLevel,
  type FloorStack,
  type Trip,
  type TripLeg,
} from '@shared/nav/multiFloor';
import { agentStore } from '../../shared/agentStore';
import { FURNITURE_DEFS } from '../../office/scene/furnitureDefs';
import type { HouseController } from '../HouseController';
import type { HouseScene } from '../HouseScene';
import { catalogLookup } from '../data/houseCatalog';
import { placeHouseLabels, type LabelEntry } from '../labels/placeLabels';
import type { HouseWorld } from '../world/HouseWorld';
import { LOSE_RADIUS, noticeDecision, yieldPush, yieldSpeed } from '../player/awareness';
import { stationComfort } from '../build/comfortView';
import type { WorkSeatRef } from '../build/nameplates';
import type { BoardPlace } from '../board/boardRows';
import type { PlayerObstacle } from '../player/PlayerController';
import { levelY, type PlanItem } from '../world/plan';
import type { IdleAgent } from '../driving/agentTrips';
import { SHORT_ARMS } from '../driving/ridePoints';
import { HouseActor } from './HouseActor';
import { PresenceHold } from './presenceHold';
import type { Rider } from './rider';
import { freeThings, type Thing } from './things';
import { ItemFrame, startActivity, startSleep, startWatch, type Run, type RunEnv } from './runs';
import { seatAnchorsOf, worldStation, type WorldStation, sleepBlocked } from './stations';
import { WALK_SPEED, Walker, type LiftPort, type TripEnv, type Vec3 } from './trip';
import { propLaptopFor, reachKeys, type LaptopHandle } from './workProps';
import type { DeskSeat } from './deskFit';
import { workSeatFit } from './workSeat';

const EXTRA_APPROACH = 0.6;

type Target =
  | { kind: 'work'; spot: Spot }
  | { kind: 'sleep'; spot: Spot }
  | { kind: 'station'; spot: Spot; station: StationInfo }
  | { kind: 'queue'; q: QueueSpot }
  | { kind: 'ride'; rider: Rider }
  | { kind: 'thing'; thing: Thing }
  | { kind: 'stay' };

interface StationInfo {
  uid: string;
  item: PlanItem;
  kind: ActivityKind;
  world: WorldStation;
  spots: Spot[];
}

// Seconds somebody waits at the Castle's shut gate before the bridge is lowered for them.
const GATE_PATIENCE = 4;

interface AgentRec {
  id: string;
  actor: HouseActor;
  hold: PresenceHold;
  state: AgentState;
  idleSince: number;
  target: Target;
  /** The spot index this agent holds (null: none) */
  held: number | null;
  walker: Walker | null;
  run: Run | null;
  runKey: string;
  recent: ActivityKind[];
  sessionLeft: number;
  waitedAtStation: number;
  urgent: boolean;
  seated: boolean;
  plan: PresencePlan | null;
  lastPlanKey: string;
  label: string;
  laptop: LaptopHandle | null;
  arrived: boolean;
  gateWait: number;
  inWater: boolean;
  forced: boolean;
  // The user walking up to it (first person): looking, when it last greeted, the heading to go back
  // to.
  notice: { looking: boolean; lastGreetMs: number; homeYaw: number | null };
  // The key of the queue spot this agent waits at (null: none). A sofa seat is also held through
  // `held`.
  queueKey: string | null;
  leaving: {
    mode: 'walk' | 'fade';
    place: OutPlace;
    end: { x: number; z: number } | null;
    t: number;
  } | null;
  arriving: { t: number; mode: 'walk' | 'fade' } | null;
  outside: boolean;
  // Seconds of animation not yet stepped (a far agent steps every second frame).
  pendingDt: number;
  leaveNext: boolean;
}

const rand = (() => {
  let a = 0x9e3779b9;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();

// How often an idle agent takes one of the user's things instead of a station, and how long it
// stays (s)
const THING_SHARE = 0.3;
const THING_SECONDS = [40, 100] as const;
// Somebody in a car keeps their label (what they do for real) this far down the street (metres).
const RIDE_LABEL = 60;

const rideOf = (rec: AgentRec): Rider | null =>
  rec.target.kind === 'ride' && rec.target.rider.aboard ? rec.target.rider : null;

const INDOOR_SEEN_FROM = 7;

export class PresenceDirector {
  private readonly recs = new Map<string, AgentRec>();
  private readonly shared = new Map<string, unknown>();
  private spots: Spot[] = [];
  private stations = new Map<string, StationInfo>();
  private stack: FloorStack | null = null;
  private graph: ConnectorGraph | null = null;
  private view: HomeView | null = null;
  private blueprint: Blueprint | null = null;
  private visible = true;
  private frame = 0;
  private decideClock = 0;
  private unsub: (() => void)[] = [];
  private pinned = new Map<string, string>();
  private hovered: string | null = null;
  /** dev override of "how long idle" for the sleep rule (ms), by agent id */
  private idleOverride = new Map<string, number>();
  private readonly tmp = new Vector3();
  private readonly frustum = new Frustum();
  private readonly projView = new Matrix4();
  private readonly bounds = new Sphere();
  // The people walking in the house (the user, later friends): discs agents route round, in LOT
  // coordinates
  private obstacles: PlayerObstacle[] = [];
  // The user's eye (world metres) and whether the line to a point is clear; null outside first and
  // third person.
  private playerEye: { x: number; y: number; z: number; level: number } | null = null;
  private playerSees: ((x: number, y: number, z: number) => boolean) | null = null;
  private playerSpot: number | null = null;
  private unusable = new Set<number>();
  // First person: head labels only for people near, no floating approval bubbles (the HUD has the
  // card)
  private walking = false;
  // Everyone waits out of sight (the upgrade animation builds the house first), then walks in from
  // the door
  private held = false;
  private homeState: HomeState = emptyHomeState();
  // when each agent was last busy (every agent, at home or out)
  private activity = new Map<string, { lastActive: number }>();
  // Where an idle agent waits when every station is taken
  private queueSpots: QueueSpot[] = [];
  halfRateFar = true;
  // Dev and the capture script: draw at most this many full characters (MAX_RENDERED_AGENTS by
  // default).
  renderCap = MAX_RENDERED_AGENTS;
  /** how many full characters were drawn in the last frame (the capture script reads it) */
  renderedCount = 0;
  private lastNote: string | null = null;

  constructor(
    private readonly controller: HouseController,
    private readonly scene: HouseScene,
    private world: HouseWorld,
  ) {
    agentStore.start();
    this.unsub.push(agentStore.subscribeEvents((agent) => this.onAgent(agent)));
    this.unsub.push(agentStore.subscribeRemovals((id) => this.removeAgent(id)));
    this.scene.renderer.domElement.addEventListener('pointermove', this.onPointer);
  }

  // The home (re)built: relist the spots and stations, rebuild the nav, and put everyone back where
  // they belong.
  onHome(
    view: HomeView,
    world: HouseWorld,
    opts: { walkIn?: boolean; instant?: boolean } = {},
  ): void {
    // another house (a move between the houses the user owns, or an upgrade)
    const newHouse = this.view !== null && this.view.tier !== view.tier;
    this.world = world;
    this.view = view;
    this.blueprint = view.blueprint;
    this.pinned = new Map(Object.entries(view.pins));
    const plan = world.plan;
    if (!plan) return;
    // (somebody out in a car stays in it
    const riding = (rec: AgentRec): boolean => !newHouse && !opts.walkIn && rideOf(rec) !== null;
    // Stop every run (the stations they used were rebuilt) and forget held spots
    for (const rec of this.recs.values()) if (!riding(rec)) this.endRun(rec, true);
    this.shared.clear();
    const bp = view.blueprint;
    const lay = view.layout;
    // Spots: work seats, station slots (player slots from the def's activity anchors), beds, sofa
    // seats
    const mine = newHouse ? null : this.playerSpotNow;
    this.spots = spotsOf({
      layout: lay,
      blueprint: bp,
      catalog: catalogLookup,
      seatAnchors: seatAnchorsOf,
    });
    // (the spots are numbered again: the seat the user sits on keeps its own number, never another
    // piece's)
    this.playerSpot = mine ? sameSpot(this.spots, mine) : null;
    this.unusable.clear();
    const roomRects = new Map(roomsOf(bp, lay.expansions).map((r) => [r.id, r.rect] as const));
    for (const s of this.spots) {
      if (s.kind !== 'work') continue;
      const desk = plan.items.find((p) => p.item.uid === s.itemUid);
      const seat = workSeatFit(
        s,
        desk,
        { plan, roomRect: (_l, id) => roomRects.get(id) ?? null },
        this.seatHeight(s),
      );
      if (seat.problem) this.unusable.add(s.index);
    }
    // Stations by item.
    this.stations.clear();
    for (const p of plan.items) {
      const activity = p.cat.def
        ? (FURNITURE_DEFS[p.cat.def]?.anchors.activity as ActivityAnchors | undefined)
        : undefined;
      if (!p.cat.activity || !activity) continue;
      const world2 = worldStation(p.item as PlacedItem, activity);
      const spots = this.spots.filter((s) => s.kind === 'station' && s.itemUid === p.item.uid);
      this.stations.set(p.item.uid, {
        uid: p.item.uid,
        item: p,
        kind: p.cat.activity,
        world: world2,
        spots,
      });
    }
    // The nav: one grid per level with the furniture footprints, and the connector graph.
    const furniture = new Map<number, Rect[]>();
    for (const [level, items] of furnitureByLevel(lay, bp, catalogLookup))
      furniture.set(
        level,
        items.map((i) => i.rect),
      );
    if (plan.pool) {
      const list = [...(furniture.get(0) ?? []), plan.pool.basin];
      furniture.set(0, list);
    }
    this.stack = buildFloorStack(bp, lay.expansions, furniture);
    this.graph = new ConnectorGraph(this.stack);
    this.buildQueueSpots();
    // The agents already here: redo their placement (instant: the house just appeared)
    for (const rec of this.recs.values()) {
      if (riding(rec)) continue;
      rec.held = null;
      rec.queueKey = null;
      this.leaveRide(rec);
      rec.target = { kind: 'stay' };
      rec.arrived = false;
      rec.runKey = '';
      rec.lastPlanKey = '';
    }
    if (newHouse) this.enterNewHouse();
    this.syncAgents();
    if (opts.walkIn) {
      // an upgrade: the new house is built while nobody is in it; everybody comes in at the door
      // when it is done
      for (const rec of this.recs.values()) this.placeAtDoor(rec);
      this.held = true;
      return;
    }
    this.held = false;
    // (a saved layout is not instant: the agents walk to what moved)
    this.decide(performance.now(), opts.instant ?? true);
  }

  private enterNewHouse(): void {
    for (const rec of [...this.recs.values()]) {
      rec.walker?.cancel();
      rec.walker = null;
      if (rec.leaving) {
        this.removeRec(rec);
        continue;
      }
      if (rec.arriving) {
        rec.arriving = null;
        rec.actor.setFade(1);
      }
      rec.outside = false;
      rec.actor.setStance('stand');
      this.placeAtDoor(rec);
    }
  }

  releaseAgents(walk = true): void {
    if (!this.held) return;
    this.held = false;
    this.decide(performance.now(), !walk);
  }

  get holding(): boolean {
    return this.held;
  }

  private syncAgents(): void {
    const now = performance.now();
    for (const agent of houseResidents(agentStore.getAll())) this.noteActivity(agent, now);
    this.reconcileHome(now, true);
  }

  private noteActivity(agent: AgentState, now: number): void {
    const id = agent.config.id;
    const known = this.activity.get(id);
    const idle = agent.visual === 'idle' || agent.visual === 'done';
    if (!known) this.activity.set(id, { lastActive: now });
    else if (!idle || agent.pendingApprovals.length > 0) known.lastActive = now;
  }

  private onAgent(agent: AgentState): void {
    const id = agent.config.id;
    if (!this.world.plan) return;
    const now = performance.now();
    this.noteActivity(agent, now);
    const rec = this.recs.get(id);
    if (!rec) {
      this.scene.wake();
      return;
    }
    const before = rec.state.visual;
    rec.state = agent;
    rec.actor.setConfig(agent.config);
    if (before !== agent.visual && (agent.visual === 'idle' || agent.visual === 'done'))
      rec.idleSince = now;
    rec.actor.setApprovals(agent.pendingApprovals);
    this.scene.wake();
  }

  private createRec(agent: AgentState, arrival: 'instant' | 'street'): AgentRec {
    const id = agent.config.id;
    const root = this.world.houseGroup;
    const actor = new HouseActor(id, agent.config, root, this.scene.labelLayer, {
      allow: (requestId) => void window.crew.answerApproval(id, requestId, 'allow_once'),
      deny: (requestId) => void window.crew.answerApproval(id, requestId, 'deny'),
      openInOffice: () => void window.crew.focusAgentInOffice(id),
    });
    actor.label.setBadge(agent.config.adapter === 'external' ? '>_' : null);
    actor.label.onHover = (hovered) =>
      (this.hovered = hovered ? id : this.hovered === id ? null : this.hovered);
    actor.bubble.onHover = (hovered) =>
      (this.hovered = hovered ? id : this.hovered === id ? null : this.hovered);
    actor.onReady = () => this.scene.wake();
    actor.setMarkOccluded(this.walking);
    void actor.setCharacter(agent.config.characterId ?? null);
    const rec: AgentRec = {
      id,
      actor,
      hold: new PresenceHold(),
      state: agent,
      idleSince: performance.now(),
      target: { kind: 'stay' },
      held: null,
      walker: null,
      run: null,
      runKey: '',
      recent: [],
      sessionLeft: 0,
      waitedAtStation: 0,
      urgent: false,
      seated: false,
      plan: null,
      lastPlanKey: '',
      label: '',
      laptop: null,
      arrived: false,
      gateWait: 0,
      inWater: false,
      forced: false,
      notice: { looking: false, lastGreetMs: Number.NEGATIVE_INFINITY, homeYaw: null },
      queueKey: null,
      leaving: null,
      arriving: null,
      outside: false,
      pendingDt: 0,
      leaveNext: false,
    };
    this.recs.set(id, rec);
    actor.setApprovals(agent.pendingApprovals);
    if (arrival === 'street' && this.blueprint) this.placeOnStreet(rec);
    else this.placeAtDoor(rec);
    return rec;
  }

  private removeAgent(id: string): void {
    this.activity.delete(id);
    const rec = this.recs.get(id);
    if (!rec) return;
    this.removeRec(rec);
  }

  // Take an agent's body out of the house (it left the store, or it is out for the day).
  private removeRec(rec: AgentRec): void {
    this.endRun(rec, true);
    rec.walker?.cancel();
    rec.actor.dispose();
    this.recs.delete(rec.id);
    this.ripples.delete(rec.id);
  }

  // A new agent appears at the front door and walks in.
  private placeAtDoor(rec: AgentRec): void {
    const bp = this.blueprint;
    if (!bp) return;
    const e = bp.entrance.at;
    rec.actor.place(e.x, levelY(0), e.z, 0);
    rec.actor.level = 0;
  }

  /** What the planner needs to know about each agent */
  private homeAgents(now: number): HomeAgent[] {
    return houseResidents(agentStore.getAll()).map((a) => ({
      id: a.config.id,
      cls: seatClassOf({
        needsYou: attentionOf(a) !== null,
        working: isWorkingVisual(a.visual),
        external: isExternalAgent(a),
      }),
      lastActive: this.activity.get(a.config.id)?.lastActive ?? now,
    }));
  }

  get capacity(): number {
    return capacityOfHome(this.view);
  }

  // Run the planner and make the house match: bodies for who is home, a walk out of the door for
  // who is not
  private reconcileHome(now: number, instant: boolean): void {
    if (!this.world.plan) return;
    const plan = planHome(this.homeState, this.homeAgents(now), now, this.capacity);
    this.homeState = plan.state;
    this.applyMoves(plan.moves, instant);
    // anybody the store forgot
    const residents = new Map(houseResidents(agentStore.getAll()).map((a) => [a.config.id, a]));
    for (const id of [...this.recs.keys()]) if (!residents.has(id)) this.removeAgent(id);
    for (const id of this.homeState.home) {
      if (this.recs.has(id)) continue;
      const agent = residents.get(id);
      if (agent) this.createRec(agent, 'instant');
    }
  }

  private applyMoves(moves: readonly HomeMove[], instant: boolean): void {
    const residents = new Map(houseResidents(agentStore.getAll()).map((a) => [a.config.id, a]));
    for (const m of moves) {
      const agent = residents.get(m.id);
      if (!agent) continue;
      const rec = this.recs.get(m.id);
      if (m.to === 'home') {
        if (rec) rec.leaveNext = false;
        if (rec?.leaving) {
          // changed its mind at the door: turn round, it is wanted at home again
          rec.leaving = null;
          rec.walker?.cancel();
          rec.walker = null;
          rec.actor.setFade(1);
          rec.outside = rec.actor.pos.z < -0.2;
          rec.arrived = false;
          rec.lastPlanKey = '';
        } else if (!rec) {
          const walk = !instant && this.canWalkOutdoors();
          const made = this.createRec(agent, walk ? 'street' : 'instant');
          if (!instant) {
            made.arriving = { t: 0, mode: walk ? 'walk' : 'fade' };
            made.actor.setFade(0);
          }
        }
      } else if (rec) {
        if (instant) this.removeRec(rec);
        else this.startLeave(rec);
      }
    }
  }

  private canWalkOutdoors(): boolean {
    return !!this.graph && !!this.blueprint && !this.scene.reducedMotion;
  }

  private streetEnd(place: OutPlace): { x: number; z: number } {
    const gate = this.blueprint?.gate.at ?? { x: 20, z: 0 };
    return { x: gate.x + (place === 'cafe' ? -8 : 8), z: -1 };
  }

  // The nearest free point inside the lot to the gate: where a trip to or from the street starts
  // and ends.
  private gateApproach(): { x: number; z: number } | null {
    const gate = this.blueprint?.gate.at;
    if (!gate) return null;
    return this.approachOf(0, gate);
  }

  private placeOnStreet(rec: AgentRec): void {
    const end = this.streetEnd(outPlaceOf(rec.id));
    const gate = this.blueprint?.gate.at ?? end;
    rec.actor.place(end.x, levelY(0), end.z, Math.atan2(gate.x - end.x, 0.001));
    rec.actor.level = 0;
    rec.outside = true;
  }

  private startLeave(rec: AgentRec): void {
    if (rec.leaving) return;
    const ride = rideOf(rec);
    if (ride) {
      // (first out of the car: `retarget` comes back here)
      ride.callHome();
      rec.leaveNext = true;
      return;
    }
    rec.leaveNext = false;
    this.leaveRide(rec);
    const place = outPlaceOf(rec.id);
    this.endRun(rec, true);
    rec.walker?.cancel();
    rec.walker = null;
    rec.target = { kind: 'stay' };
    rec.queueKey = null;
    rec.arrived = false;
    rec.forced = false;
    rec.arriving = null;
    const approach = this.gateApproach();
    const end = this.streetEnd(place);
    const gate = this.blueprint?.gate.at;
    const from = { level: rec.actor.level, at: { x: rec.actor.pos.x, z: rec.actor.pos.z } };
    const trip =
      this.canWalkOutdoors() && approach && gate
        ? (this.graph?.plan(from, { level: 0, at: approach }) ?? null)
        : null;
    if (!trip || !approach || !gate) {
      rec.leaving = { mode: 'fade', place, end: null, t: 0 };
      return;
    }
    const path = [approach, { x: gate.x, z: -0.3 }, { x: gate.x, z: end.z }, end];
    let length = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as { x: number; z: number };
      const b = path[i] as { x: number; z: number };
      length += Math.hypot(b.x - a.x, b.z - a.z);
    }
    const out: TripLeg = { kind: 'walk', level: 0, from: approach, to: end, path, length };
    trip.legs.push(out);
    rec.leaving = { mode: 'walk', place, end, t: 0 };
    rec.walker = new Walker(
      trip,
      this.tripEnv(),
      {
        x: rec.actor.pos.x,
        y: rec.actor.pos.y,
        z: rec.actor.pos.z,
        level: rec.actor.level,
        yaw: rec.actor.yaw,
      },
      false,
    );
    rec.urgent = false;
  }

  private finishLeave(rec: AgentRec): void {
    this.removeRec(rec);
    this.scene.wake();
  }

  private outdoorFade(rec: AgentRec, dt: number): void {
    const actor = rec.actor;
    const l = rec.leaving;
    if (l) {
      if (l.mode === 'fade') {
        l.t += dt;
        actor.setFade(1 - Math.min(1, l.t / 0.7));
        if (l.t >= 0.7) this.finishLeave(rec);
      } else if (l.end && actor.pos.z < -0.1) {
        // outside the gate: fade over the last four metres of the sidewalk
        const left = Math.hypot(l.end.x - actor.pos.x, l.end.z - actor.pos.z);
        actor.setFade(Math.min(1, Math.max(0, left / 4)));
      }
      return;
    }
    const a = rec.arriving;
    if (a) {
      a.t += dt;
      const k = Math.min(1, a.t / (a.mode === 'walk' ? 2.2 : 0.7));
      actor.setFade(k);
      if (k >= 1) rec.arriving = null;
    }
  }

  callHome(agentId: string): { ok: boolean; message: string } {
    const now = performance.now();
    const residents = houseResidents(agentStore.getAll());
    const name = (id: string): string =>
      residents.find((a) => a.config.id === id)?.config.name ?? 'Someone';
    if (!this.world.plan) return { ok: false, message: 'The house is not ready yet.' };
    // bring the plan up to date first, so the answer is about the house as it is now
    this.reconcileHome(now, false);
    const result = callHome(this.homeState, this.homeAgents(now), agentId, now, this.capacity);
    if (!result.ok) {
      const message =
        result.reason === 'not-out'
          ? `${name(agentId)} is already home.`
          : 'Everyone at home is busy or waiting on you, so there is no room to swap.';
      this.lastNote = message;
      return { ok: false, message };
    }
    this.homeState = result.plan.state;
    this.applyMoves(result.plan.moves, false);
    const message = result.swappedOut
      ? `${name(agentId)} is coming home. ${name(result.swappedOut)} stepped out.`
      : `${name(agentId)} is coming home.`;
    this.lastNote = message;
    this.scene.wake();
    return { ok: true, message };
  }

  // Who is out right now and where (the board and the chat list them; the agents have no body).
  outAgents(): Map<string, OutPlace> {
    const out = new Map<string, OutPlace>();
    for (const id of this.homeState.out) out.set(id, outPlaceOf(id));
    // an agent walking out of the door is still out as far as the board is concerned
    for (const rec of this.recs.values()) if (rec.leaving) out.set(rec.id, rec.leaving.place);
    return out;
  }

  homeCounts(): { home: number; out: number; capacity: number; bodies: number } {
    return {
      home: this.homeState.home.length,
      out: this.homeState.out.length,
      capacity: this.capacity,
      bodies: this.recs.size,
    };
  }

  /** The last call-home answer (null before the first) */
  get note(): string | null {
    return this.lastNote;
  }

  private buildQueueSpots(): void {
    const list: QueueSpot[] = [];
    const stack = this.stack;
    const bp = this.blueprint;
    if (!stack || !bp) {
      this.queueSpots = list;
      return;
    }
    const walkable = (level: number, x: number, z: number): boolean =>
      stack.byLevel.get(level)?.floor.grid.isWalkable({ x, z }) ?? false;
    for (const st of this.stations.values()) {
      const level = st.item.level;
      const players = st.world.slots.filter((s) => s.role === 'player');
      let watcherIndex = 0;
      for (const s of st.world.slots) {
        if (s.role !== 'watcher') continue;
        list.push({
          key: `w:${st.uid}:${watcherIndex++}`,
          kind: 'watch',
          level,
          x: s.x,
          z: s.z,
          yaw: s.yaw,
          stationUid: st.uid,
        });
      }
      const foot = st.item.cat.footprint ?? { w: 1, d: 1 };
      let leanIndex = 0;
      for (const p of leanPoints({
        x: st.item.x,
        z: st.item.z,
        w: foot.w,
        d: foot.d,
        yaw: st.item.yaw,
      })) {
        if (leanIndex >= 3) break;
        if (!walkable(level, p.x, p.z)) continue;
        if (players.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 0.9)) continue;
        list.push({
          key: `l:${st.uid}:${leanIndex++}`,
          kind: 'lean',
          level,
          x: p.x,
          z: p.z,
          yaw: p.yaw,
          stationUid: st.uid,
        });
      }
    }
    // the yard: a loose grid of free ground, away from the path between the gate and the door
    const gate = bp.gate.at;
    const door = bp.entrance.at;
    let yardIndex = 0;
    for (const room of roomsOf(bp, this.view?.layout.expansions ?? [], 0)) {
      if (room.kind !== 'yard') continue;
      for (const p of gridPoints(room.rect, 2.2, 1.4)) {
        if (Math.abs(p.x - gate.x) < 2.2 && p.z < door.z + 1) continue;
        if (!walkable(0, p.x, p.z)) continue;
        list.push({
          key: `y:${yardIndex++}`,
          kind: 'yard',
          level: 0,
          x: p.x,
          z: p.z,
          yaw: Math.atan2(door.x - p.x, door.z - p.z),
        });
      }
    }
    this.queueSpots = list;
  }

  // The spot an idle agent waits at when no station will have it: a full station's wall, a sofa,
  // the yard
  private pickWait(rec: AgentRec): QueueSpot | null {
    const taken = this.taken(rec.id);
    const held = new Set<string>();
    const occupied: { x: number; z: number; level: number }[] = [];
    for (const r of this.recs.values()) {
      if (r === rec) continue;
      if (r.queueKey) held.add(r.queueKey);
      // everybody who stands somewhere (not walking) takes up room
      if (!r.walker) occupied.push({ x: r.actor.pos.x, z: r.actor.pos.z, level: r.actor.level });
    }
    const full = new Set<string>();
    for (const st of this.stations.values())
      if (st.spots.length > 0 && st.spots.every((s) => taken.has(s.index))) full.add(st.uid);
    const sofas: QueueSpot[] = [];
    for (const s of this.spots) {
      if (s.kind !== 'sofa' || taken.has(s.index)) continue;
      sofas.push({
        key: `s:${s.index}`,
        kind: 'sofa',
        level: s.level,
        x: s.at.x,
        z: s.at.z,
        yaw: s.yaw,
        spotIndex: s.index,
      });
    }
    return pickQueueSpot({
      spots: [...this.queueSpots, ...sofas],
      held,
      occupied,
      fullStations: full,
      from: { x: rec.actor.pos.x, z: rec.actor.pos.z, level: rec.actor.level },
      allowYard: this.scene.lighting.night < 0.3,
    });
  }

  queueReport(): { id: string; key: string | null; x: number; z: number; level: number }[] {
    return [...this.recs.values()].map((r) => ({
      id: r.id,
      key: r.queueKey,
      x: Math.round(r.actor.pos.x * 100) / 100,
      z: Math.round(r.actor.pos.z * 100) / 100,
      level: r.actor.level,
    }));
  }

  private hour(): number {
    return this.scene.currentHour();
  }

  private idleMs(rec: AgentRec, now: number): number {
    const o = this.idleOverride.get(rec.id);
    if (o !== undefined) return o;
    return rec.state.visual === 'idle' || rec.state.visual === 'done' ? now - rec.idleSince : 0;
  }

  private taken(except: string): Set<number> {
    let t = new Set<number>();
    for (const r of this.recs.values()) if (r.id !== except && r.held !== null) t.add(r.held);
    t = crowdedSpots(this.spots, t);
    if (this.playerSpot !== null) t.add(this.playerSpot);
    for (const i of this.unusable) t.add(i);
    return t;
  }

  private takenForSleep(except: string): Set<number> {
    return sleepBlocked(this.spots, this.taken(except));
  }

  private decide(now: number, instant = false): void {
    if (!this.stack || !this.graph) return;
    this.reconcileHome(now, instant);
    for (const rec of this.recs.values()) {
      if (rec.leaving || rec.forced || (!rec.actor.ready && !instant)) continue;
      const plan = planFor({
        visual: rec.state.visual,
        hour: this.hour(),
        idleMs: this.idleMs(rec, now),
      });
      const presence = rec.hold.step(plan.presence, now);
      rec.plan = plan;
      rec.urgent = plan.urgent;
      const eff: PresencePlan =
        presence === plan.presence
          ? plan
          : planFor({
              visual:
                presence === 'working' ? 'editing' : presence === 'sleeping' ? 'idle' : 'idle',
              hour: presence === 'sleeping' ? 23.5 : 12,
              idleMs: presence === 'sleeping' ? 99 * 60 * 1000 : 0,
            });
      const wantedType =
        presence === 'working' || presence === 'waiting'
          ? 'work'
          : presence === 'sleeping'
            ? 'sleep'
            : presence === 'offline'
              ? null
              : 'leisure';
      this.retarget(rec, eff, wantedType, instant);
    }
  }

  private retarget(
    rec: AgentRec,
    plan: PresencePlan,
    type: 'work' | 'sleep' | 'leisure' | null,
    instant: boolean,
  ): void {
    const key = `${type}:${plan.standing}`;
    if (type === null) {
      rec.actor.setVisible(false);
      return;
    }
    const cur = rec.target;
    if (cur.kind === 'ride' && !cur.rider.over) {
      // out for a drive (or on the way to it)
      if (cur.rider.aboard && type !== 'leisure') cur.rider.callHome();
      if (cur.rider.aboard || type === 'leisure') return;
    } else if (cur.kind === 'ride') {
      rec.outside = cur.rider.outside;
      if (rec.leaveNext) {
        rec.target = { kind: 'stay' };
        this.startLeave(rec);
        return;
      }
    }
    if (type === 'work') {
      // Keep the work spot while still working; take a new one when coming from elsewhere.
      if (cur.kind === 'work' && rec.held !== null) {
        if (rec.lastPlanKey !== key) {
          rec.lastPlanKey = key;
          this.afterArrive(rec); // standing <-> seated changes at the same spot
        }
        return;
      }
      const spot = chooseSpot(this.spots, {
        type: 'work',
        pinUid: this.pinned.get(rec.id) ?? null,
        level: rec.actor.level,
        stayAt: rec.held,
        taken: this.taken(rec.id),
      });
      if (!spot) return;
      rec.lastPlanKey = key;
      this.assign(rec, { kind: 'work', spot }, instant, plan.urgent);
      return;
    }
    if (type === 'sleep') {
      if (cur.kind === 'sleep') return;
      const spot = chooseSpot(this.spots, {
        type: 'sleep',
        taken: this.takenForSleep(rec.id),
        stayAt: null,
      });
      if (!spot) return;
      rec.lastPlanKey = key;
      this.assign(rec, { kind: 'sleep', spot }, instant, false);
      return;
    }
    // Leisure: keep the station until the session ends (or it never started); otherwise pick a new
    // one
    if (cur.kind === 'station' && rec.sessionLeft > 0) return;
    if (cur.kind === 'station' && rec.arrived && rec.sessionLeft <= 0) {
      rec.recent.unshift(cur.station.kind);
      rec.recent.length = Math.min(rec.recent.length, 4);
    }
    if (cur.kind === 'thing' && rec.sessionLeft > 0 && !cur.thing.busy()) return;
    const thing = cur.kind !== 'thing' && !instant && rand() < THING_SHARE && this.pickThing(rec);
    const pick = thing ? { kind: 'thing' as const, thing } : this.pickLeisure(rec);
    rec.lastPlanKey = key;
    if (pick) {
      this.assign(rec, pick, instant, false);
      return;
    }
    // Every station is taken
    if (cur.kind === 'queue') return;
    const wait = this.pickWait(rec);
    if (wait) {
      this.assign(rec, { kind: 'queue', q: wait }, instant, false);
      return;
    }
    // Nowhere at all to go: stay where it is, standing.
    if (cur.kind !== 'stay') this.assign(rec, { kind: 'stay' }, instant, false);
  }

  private pickLeisure(rec: AgentRec, soloOnly = false): Target | null {
    const taken = this.taken(rec.id);
    const owned = new Set<string>();
    for (const room of this.view?.layout.rooms ?? [])
      for (const it of room.items) owned.add(it.itemId);
    const candidates: StationCandidate[] = [];
    for (const st of this.stations.values()) {
      if (soloOnly && ACTIVITY_RULES[st.kind].minPlayers > 1) continue;
      const free = st.spots.filter((s) => !taken.has(s.index));
      if (free.length === 0) continue;
      const present = st.spots.length - free.length;
      const p = st.item;
      const dx = rec.actor.pos.x - p.x;
      const dz = rec.actor.pos.z - p.z;
      candidates.push({
        uid: st.uid,
        kind: st.kind,
        freePlayers: free.length,
        present,
        distance: Math.hypot(dx, dz) * 1.3,
        // a cozy room pulls agents in, and calm stations (reading, console, the garden...) feel it
        // most: relaxed idles
        roomComfort: stationComfort(st.kind, this.roomComfort(st.item.item.roomId)),
        hidden: false,
        levelDelta: Math.abs(p.level - rec.actor.level),
      });
    }
    const uid = pickStation({
      candidates,
      hour: this.hour(),
      recent: rec.recent,
      owned,
      random: rand,
    });
    if (!uid) return null;
    const st = this.stations.get(uid);
    if (!st) return null;
    const spot = st.spots.find((s) => !taken.has(s.index));
    if (!spot) return null;
    return { kind: 'station', spot, station: st };
  }

  private things(): Thing[] {
    const { gadgets } = this.controller;
    return freeThings({
      items: this.world.plan?.items ?? [],
      garden: this.world.garden ?? null,
      toLot: (x, z) => this.world.toLot(x, z),
      lotYaw: (this.world.lot.yaw * Math.PI) / 180,
      night: this.scene.lighting.night,
      occupied: (uid) => gadgets.occupied(uid),
      playing: (uid) => gadgets.playing(uid),
    }).filter((t) => {
      for (const r of this.recs.values())
        if (r.target.kind === 'thing' && r.target.thing.key === t.key) return false;
      return true;
    });
  }

  private pickThing(rec: AgentRec): Thing | null {
    if (rec.actor.isAnimal) return null;
    const near = this.things().filter((t) => this.reaches(rec, t));
    return near[Math.floor(rand() * near.length)] ?? null;
  }

  private reaches(rec: AgentRec, t: Thing): boolean {
    const at = this.approachOf(t.level, t);
    return Math.hypot(at.x - t.x, at.z - t.z) < 1.2 && Math.abs(t.level - rec.actor.level) <= 1;
  }

  private assign(rec: AgentRec, target: Target, instant: boolean, urgent: boolean): void {
    this.endRun(rec, false);
    this.leaveRide(rec);
    rec.target = target;
    rec.held =
      target.kind === 'stay' || target.kind === 'ride' || target.kind === 'thing'
        ? null
        : target.kind === 'queue'
          ? (target.q.spotIndex ?? null)
          : target.spot.index;
    rec.queueKey = target.kind === 'queue' ? target.q.key : null;
    rec.arrived = false;
    rec.urgent = urgent;
    rec.waitedAtStation = 0;
    rec.sessionLeft = target.kind === 'station' ? sessionLength(rand) : 0;
    if (target.kind === 'thing')
      rec.sessionLeft = THING_SECONDS[0] + rand() * (THING_SECONDS[1] - THING_SECONDS[0]);
    if (target.kind === 'stay') {
      rec.walker = null;
      if (rec.outside) {
        rec.outside = false;
        this.placeAtDoor(rec);
      }
      this.afterArrive(rec);
      return;
    }
    const dest = this.destinationOf(target);
    let from = { level: rec.actor.level, at: { x: rec.actor.pos.x, z: rec.actor.pos.z } };
    // coming in from the street: the trip starts at the gate, with the walk across the sidewalk in
    // front of it
    let street: TripLeg | null = null;
    if (rec.outside && !instant) {
      const gateIn = this.gateApproach();
      const gate = this.blueprint?.gate.at;
      if (gateIn && gate) {
        const start = from.at;
        const path = [{ x: gate.x, z: start.z }, { x: gate.x, z: -0.3 }, gateIn];
        let length = Math.hypot(gate.x - start.x, 0);
        for (let i = 1; i < path.length; i++) {
          const p = path[i - 1] as { x: number; z: number };
          const q = path[i] as { x: number; z: number };
          length += Math.hypot(q.x - p.x, q.z - p.z);
        }
        street = { kind: 'walk', level: 0, from: start, to: gateIn, path, length };
        from = { level: 0, at: gateIn };
      }
    }
    rec.outside = false;
    // A seat or a slot may stand inside furniture: walk to the nearest free floor and take the last
    // steps onto it.
    const approach = this.approachOf(dest.level, dest.at);
    const trip: Trip | null = instant
      ? null
      : this.route(from, { level: dest.level, at: approach });
    if (trip && street) trip.legs.unshift(street);
    if (trip && (approach.x !== dest.at.x || approach.z !== dest.at.z)) {
      const length = Math.hypot(dest.at.x - approach.x, dest.at.z - approach.z);
      trip.legs.push({
        kind: 'walk',
        level: dest.level,
        from: approach,
        to: dest.at,
        path: [approach, dest.at],
        length,
      });
    }
    if (!trip || instant) {
      // No route (or the house just appeared): appear there.
      rec.actor.place(dest.at.x, levelY(dest.level), dest.at.z, rec.actor.yaw);
      rec.actor.level = dest.level;
      rec.walker = null;
      this.afterArrive(rec);
      return;
    }
    rec.walker = new Walker(
      trip,
      this.tripEnv(),
      {
        x: rec.actor.pos.x,
        y: rec.actor.pos.y,
        z: rec.actor.pos.z,
        level: rec.actor.level,
        yaw: rec.actor.yaw,
      },
      urgent,
    );
  }

  private route(
    from: { level: number; at: { x: number; z: number } },
    to: { level: number; at: { x: number; z: number } },
  ): Trip | null {
    const direct = this.graph?.plan(from, to) ?? null;
    if (direct) return direct;
    // (the nearest free floor may be a pocket between the table and the wall: then round it)
    const near = [this.approachOf(from.level, from.at)];
    const grid = this.stack?.byLevel.get(from.level)?.floor.grid;
    for (const r of [0.8, 1.4])
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const p = { x: from.at.x + Math.cos(a) * r, z: from.at.z + Math.sin(a) * r };
        if (grid?.isWalkable(p)) near.push(p);
      }
    for (const clear of near) {
      const length = Math.hypot(clear.x - from.at.x, clear.z - from.at.z);
      if (length < 1e-3 || length > 1.5) continue;
      const trip = this.graph?.plan({ level: from.level, at: clear }, to) ?? null;
      if (!trip) continue;
      const path = [from.at, clear];
      const { level, at } = from;
      trip.legs.unshift({ kind: 'walk', level, from: at, to: clear, path, length });
      return trip;
    }
    return null;
  }

  private approachOf(level: number, at: { x: number; z: number }): { x: number; z: number } {
    const grid = this.stack?.byLevel.get(level)?.floor.grid;
    return grid?.nearestWalkable(at) ?? at;
  }

  /** Where the agent walks to for a target: a work seat or slot, a bed, the pool's edge for swimming */
  private destinationOf(target: Exclude<Target, { kind: 'stay' }>): {
    level: number;
    at: { x: number; z: number };
  } {
    if (target.kind === 'queue')
      return { level: target.q.level, at: { x: target.q.x, z: target.q.z } };
    if (target.kind === 'ride')
      return { level: 0, at: { x: target.rider.door.x, z: target.rider.door.z } };
    if (target.kind === 'thing')
      return { level: target.thing.level, at: { x: target.thing.x, z: target.thing.z } };
    const s = target.spot;
    if (target.kind === 'station' && target.station.kind === 'swim' && this.world.plan?.pool) {
      const b = this.world.plan.pool.basin;
      // The nearest point on the deck just outside the basin, then the swimmer eases in.
      const x = Math.min(b.maxX + EXTRA_APPROACH, Math.max(b.minX - EXTRA_APPROACH, s.at.x));
      const z = b.maxZ + EXTRA_APPROACH;
      return { level: 0, at: { x, z } };
    }
    return { level: s.level, at: { x: s.at.x, z: s.at.z } };
  }

  private tripEnv(): TripEnv {
    const world = this.world;
    return {
      levelY,
      stairPath: (id) => world.stairs?.paths.get(id)?.points ?? null,
      lift: (id) => this.liftPort(id),
    };
  }

  private liftPort(connectorId: string): LiftPort | null {
    const rig = this.world.elevators.find((e) => e.connector.id === connectorId);
    if (!rig) return null;
    return {
      request: (from, to) => rig.request(from, to),
      cancel: (t) => rig.cancel(t as never),
      doorAt: rig.doorAt,
      standAt: rig.standAt,
      cabY: () => rig.cabY,
      cabReady: (l) => rig.cabReady(l),
    };
  }

  private afterArrive(rec: AgentRec): void {
    rec.arrived = true;
    const t = rec.target;
    const actor = rec.actor;
    this.endRun(rec, false);
    if (t.kind === 'stay') {
      actor.setStance('stand');
      actor.playRef('idle');
      return;
    }
    if (t.kind === 'queue') {
      this.arriveAtQueue(rec, t.q);
      return;
    }
    if (t.kind === 'ride') {
      rec.run = t.rider.arrive(actor);
      rec.runKey = rec.run ? 'ride' : '';
      return;
    }
    if (t.kind === 'thing') {
      const { thing } = t;
      actor.level = thing.level;
      actor.place(thing.x, thing.y, thing.z, thing.yaw);
      actor.setStance('stand');
      if (thing.busy()) {
        // (the user was there first)
        rec.sessionLeft = 0;
        actor.playRef('idle');
        return;
      }
      rec.run = thing.start(actor);
      rec.runKey = `thing:${thing.key}`;
      return;
    }
    const spot = t.spot;
    const level = spot.level;
    actor.level = level;
    const root = this.world.levelRoot(level) ?? this.world.houseGroup;
    const itemPlan = this.world.plan?.items.find((p) => p.item.uid === spot.itemUid);
    if (t.kind === 'work') {
      const standing = rec.plan?.standing ?? false;
      const seatHeight = this.seatHeight(spot);
      const f = { x: Math.sin(spot.yaw), z: Math.cos(spot.yaw) };
      if (standing) {
        // waiting for the user: stands beside the chair, facing the table.
        actor.place(spot.at.x - f.x * 0.62, levelY(level), spot.at.z - f.z * 0.62, spot.yaw);
        actor.setStance('stand');
        actor.playRef('needs_approval');
        this.dropLaptop(rec);
      } else {
        // on the desk's chair, clear of the desk, the laptop on the top in front of the hands
        // (deskFit.ts)
        const fit = itemPlan ? this.deskSeatFor(spot, itemPlan, seatHeight) : null;
        actor.place(fit?.x ?? spot.at.x, levelY(level), fit?.z ?? spot.at.z, spot.yaw);
        actor.setStance('sit', fit?.seat ?? seatHeight);
        rec.laptop ??= propLaptopFor(actor, root, spot, itemPlan, seatHeight, fit?.keys);
        actor.playRef(this.workClip(rec.state.visual));
      }
      return;
    }
    if (t.kind === 'sleep') {
      const def = itemPlan?.cat.def ? FURNITURE_DEFS[itemPlan.cat.def] : undefined;
      const lie = (def?.anchors as { lie?: { y: number }[] } | undefined)?.lie?.[spot.slot];
      const sofa = itemPlan?.cat.rest === 'sofa';
      const env = this.envFor(rec, spot, itemPlan, root, null);
      if (!env) return;
      rec.run = startSleep(env, sofa ? this.seatHeight(spot) + 0.1 : (lie?.y ?? 0.45));
      rec.runKey = 'sleep';
      return;
    }
    // Station
    const st = t.station;
    const model = this.world.standaloneOf(st.uid);
    const env = this.envFor(
      rec,
      spot,
      itemPlan ?? st.item,
      root,
      model ? { group: model.group, root: model.root } : null,
    );
    if (!env) return;
    this.startStationRun(rec, st, spot, env);
  }

  private arriveAtQueue(rec: AgentRec, q: QueueSpot): void {
    const actor = rec.actor;
    actor.level = q.level;
    if (q.kind === 'sofa') {
      const spot = this.spots.find((s) => s.index === q.spotIndex);
      actor.place(q.x, levelY(q.level), q.z, q.yaw);
      actor.setStance('sit', spot ? this.seatHeight(spot) : 0.45);
      actor.playRef('idle');
      return;
    }
    actor.place(q.x, levelY(q.level), q.z, q.yaw);
    actor.setStance('stand');
    actor.playRef('idle');
    const st = q.stationUid ? this.stations.get(q.stationUid) : undefined;
    if (st) {
      const w = this.world.toWorld(st.item.x, st.item.z);
      actor.setFocus(this.tmp.set(w.x, st.item.y + 0.95, w.z));
    }
  }

  private startStationRun(rec: AgentRec, st: StationInfo, _spot: Spot, env: RunEnv): void {
    const present = this.playersAt(st.uid);
    const min = ACTIVITY_RULES[st.kind].minPlayers;
    if (present < min) {
      rec.run = startWatch(st.kind, env);
      rec.runKey = `watch:${st.uid}`;
      rec.waitedAtStation = 0;
      return;
    }
    rec.run = startActivity(st.kind, env);
    rec.runKey = `run:${st.uid}`;
    // A partner who was waiting starts playing too
    for (const other of this.recs.values()) {
      if (other === rec || other.target.kind !== 'station' || other.target.station.uid !== st.uid)
        continue;
      if (other.arrived && other.runKey.startsWith('watch:')) this.afterArrive(other);
    }
  }

  private playersAt(uid: string): number {
    let n = 0;
    for (const r of this.recs.values())
      if (r.arrived && r.target.kind === 'station' && r.target.station.uid === uid) n++;
    return n;
  }

  private envFor(
    rec: AgentRec,
    spot: Spot,
    item: PlanItem | undefined,
    root: import('three').Object3D,
    model: { group: import('three').Object3D; root: import('three').Object3D } | null,
  ): RunEnv | null {
    if (!item) return null;
    const st = rec.target.kind === 'station' ? rec.target.station : null;
    const station: WorldStation = st?.world ?? {
      uid: item.item.uid,
      itemId: item.item.itemId,
      kind: 'pool',
      slots: [],
      points: {},
    };
    const slot = station.slots[spot.slot] ?? {
      index: spot.slot,
      x: spot.at.x,
      z: spot.at.z,
      yaw: spot.yaw,
      role: 'player' as const,
      pose: 'stand' as const,
    };
    const pool = this.world.plan?.pool;
    return {
      actor: rec.actor,
      station,
      slot,
      frame: new ItemFrame(item),
      model,
      root,
      shared: this.shared,
      tick: () => this.frame,
      rand,
      ripple: pool
        ? (x, z, amp) => this.ripples.set(rec.id, { x, z, amp, born: performance.now() })
        : undefined,
      waterY: pool ? pool.water.y : undefined,
      basin: pool ? pool.basin : undefined,
    };
  }

  private ripples = new Map<string, { x: number; z: number; amp: number; born: number }>();

  workSeatOf(spot: Spot): DeskSeat | null {
    if (spot.kind !== 'work') return null;
    const desk = this.world.plan?.items.find((p) => p.item.uid === spot.itemUid);
    return desk ? this.deskSeatFor(spot, desk, this.seatHeight(spot)) : null;
  }

  deskSeatFor(spot: Spot, desk: PlanItem, fallbackSeat: number): DeskSeat | null {
    const plan = this.world.plan;
    if (!plan || spot.kind !== 'work') return null;
    const rects = new Map(
      (this.blueprint ? roomsOf(this.blueprint, this.view?.layout.expansions ?? []) : []).map(
        (r) => [r.id, r.rect] as const,
      ),
    );
    return workSeatFit(
      spot,
      desk,
      { plan, roomRect: (_l, id) => rects.get(id) ?? null },
      fallbackSeat,
    ).fit;
  }

  private seatHeight(spot: Spot): number {
    const plan = this.world.plan?.items.find((p) => p.item.uid === spot.itemUid);
    const def = plan?.cat.def ? FURNITURE_DEFS[plan.cat.def] : undefined;
    const seats = (def?.anchors as { seats?: { y: number }[] } | undefined)?.seats;
    const y = seats?.[spot.slot]?.y ?? 0;
    return y > 0.05 ? y : 0.45;
  }

  private workClip(visual: string): string {
    if (visual === 'thinking' || visual === 'web') return 'thinking';
    if (visual === 'reading') return 'reading';
    return 'editing';
  }

  private dropLaptop(rec: AgentRec): void {
    if (rec.laptop) {
      rec.actor.releaseHands(0.3);
      rec.actor.setFocus(null);
    }
    rec.laptop?.dispose();
    rec.laptop = null;
  }

  /** stop the run (props dropped). `all` also frees the spot. */
  private endRun(rec: AgentRec, all: boolean): void {
    rec.run?.stop();
    rec.run = null;
    rec.runKey = '';
    rec.actor.dropProps();
    rec.actor.setFocus(null);
    rec.actor.setMood(null);
    rec.actor.setEyesClosed(false);
    rec.actor.setBodyPitch(0);
    rec.actor.setBodyOffset(0, 0);
    if (all) {
      this.dropLaptop(rec);
      rec.held = null;
      rec.arrived = false;
    } else {
      this.dropLaptop(rec);
    }
  }

  /** Who could go for a drive now */
  idleForDrive(): IdleAgent[] {
    const out: IdleAgent[] = [];
    for (const rec of this.recs.values()) {
      const { actor, state, target } = rec;
      const free = target.kind !== 'work' && target.kind !== 'sleep' && target.kind !== 'ride';
      const idle = state.visual === 'idle' || state.visual === 'done';
      if (!free || !idle || state.pendingApprovals.length > 0 || rec.plan?.presence === 'sleeping')
        continue;
      if (rec.leaving || rec.arriving || rec.outside || rec.forced || !actor.ready) continue;
      out.push({
        id: rec.id,
        hands: !actor.isAnimal,
        small: actor.armLength('left') < SHORT_ARMS,
        level: actor.level,
        x: actor.pos.x,
        z: actor.pos.z,
      });
    }
    return out;
  }

  /** Send an agent to a vehicle's door. False: it cannot walk there. */
  sendRider(rider: Rider): boolean {
    const rec = this.recs.get(rider.id);
    if (!rec || !this.graph) return false;
    const from = { level: rec.actor.level, at: { x: rec.actor.pos.x, z: rec.actor.pos.z } };
    const at = this.approachOf(0, rider.door);
    if (Math.hypot(at.x - rider.door.x, at.z - rider.door.z) > 2.5) return false;
    if (!this.route(from, { level: 0, at })) return false;
    this.assign(rec, { kind: 'ride', rider }, false, false);
    return true;
  }

  private leaveRide(rec: AgentRec): void {
    if (rec.target.kind === 'ride') rec.target.rider.giveUp();
  }

  update(dt: number, now: number): void {
    if (!this.visible || !this.stack) return;
    this.frame++;
    this.decideClock += dt;
    if (!this.held && this.decideClock >= 0.25) {
      this.decideClock = 0;
      this.decide(now);
    }
    this.tendGate(dt);
    const focus = this.world.focus;
    const entries: LabelEntry[] = [];
    // A person outside the view is not drawn (about forty draw calls each)
    const cam = this.scene.camera;
    cam.updateMatrixWorld();
    this.projView.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView);
    const ownerLevel = this.playerEye?.level ?? (typeof focus === 'number' ? focus : null);
    // 1. step everybody (far agents every second frame), and see who could be drawn
    const wanted: { rec: AgentRec; inView: boolean }[] = [];
    const candidates: RenderCandidate[] = [];
    let index = 0;
    for (const rec of [...this.recs.values()]) {
      const w = this.world.toWorld(rec.actor.pos.x, rec.actor.pos.z);
      const distance = Math.hypot(w.x - cam.position.x, w.z - cam.position.z);
      const ride = rideOf(rec);
      const far =
        this.halfRateFar &&
        ride === null &&
        !(rec.plan?.alert ?? false) &&
        isFar(distance, ownerLevel === null || rec.actor.level === ownerLevel);
      if (!this.held) {
        if (takesStep(this.frame, index++, far)) {
          const step = dt + rec.pendingDt;
          rec.pendingDt = 0;
          this.step(rec, step, now);
        } else rec.pendingDt += dt;
      }
      if (this.recs.get(rec.id) !== rec) continue; // it walked out of the door and is gone
      const inView = this.frustum.intersectsSphere(
        this.bounds.set(this.tmp.set(w.x, rec.actor.pos.y + 0.9, w.z), 1.5),
      );
      const hiddenByWalls =
        this.world.player?.outside === true &&
        ride === null &&
        distance > INDOOR_SEEN_FROM &&
        this.indoorAt(rec.actor.level, rec.actor.pos.x, rec.actor.pos.z);
      const could =
        !this.held &&
        rec.actor.ready &&
        // (a car is out in the open, whatever floors are drawn)
        (ride !== null || this.world.levelShown(rec.actor.level)) &&
        inView &&
        !hiddenByWalls;
      wanted.push({ rec, inView: could });
      if (could) candidates.push({ id: rec.id, alert: rec.plan?.alert ?? false, distance });
    }
    // 2. at most MAX_RENDERED_AGENTS full characters are drawn: the ones that need the user first,
    // then the nearest
    const drawn = pickRendered(candidates, this.renderCap);
    this.renderedCount = drawn.size;
    for (const { rec, inView } of wanted) {
      const visible = inView && drawn.has(rec.id);
      rec.actor.setVisible(visible && rec.plan?.presence !== 'offline');
      if (visible) rec.actor.finish(dt);
      // The closed house hides its people behind the walls and the roof
      const behindWalls =
        !this.walking &&
        this.world.player === null &&
        focus === 'all' &&
        !(rec.plan?.alert ?? false) &&
        this.indoorAt(rec.actor.level, rec.actor.pos.x, rec.actor.pos.z);
      entries.push({
        id: rec.id,
        actor: rec.actor,
        visual: rec.state.visual,
        shown:
          visible &&
          !behindWalls &&
          (!this.walking || this.nearPlayer(rec, rideOf(rec) ? RIDE_LABEL : undefined)) &&
          rec.actor.fadeAmount > 0.6,
        noBubble: this.walking,
      });
    }
    this.avoidOverlaps();
    this.pushRipples(now);
    placeHouseLabels(
      entries,
      (actor, out) => {
        this.scene.project(
          this.tmp.set(
            actor.headWorld.x,
            actor.headWorld.y + (actor.alerting ? 1.0 : 0.5),
            actor.headWorld.z,
          ),
          out,
        );
      },
      { w: this.scene.viewWidth, h: this.scene.viewHeight },
      this.hovered,
    );
  }

  private indoorAt(level: number, x: number, z: number): boolean {
    const rects = this.world.plan?.indoor.get(level);
    return !!rects?.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
  }

  private step(rec: AgentRec, dt: number, now: number): void {
    const actor = rec.actor;
    if (rec.leaving || rec.arriving) {
      this.outdoorFade(rec, dt);
      if (this.recs.get(rec.id) !== rec) return; // out of sight: its body is gone
    }
    this.notice(rec, dt, now);
    // Label text: what the agent is doing.
    const playing =
      rec.run && rec.target.kind === 'station' && rec.runKey.startsWith('run:')
        ? activityLabel(rec.target.station.kind)
        : rec.target.kind === 'ride' && rec.run
          ? rec.target.rider.label
          : rec.target.kind === 'thing' && rec.run
            ? rec.target.thing.label
            : null;
    const text =
      rec.state.visual === 'idle' || rec.state.visual === 'done'
        ? rec.target.kind === 'sleep' && rec.arrived
          ? 'Sleeping'
          : (playing ??
            (rec.target.kind === 'queue' && rec.arrived && !rec.walker
              ? rec.target.q.kind === 'watch' || rec.target.q.kind === 'lean'
                ? 'Waiting a turn'
                : 'Relaxing'
              : rec.state.visual === 'done'
                ? 'Done'
                : 'Idle'))
        : rec.state.label;
    if (text !== rec.label) {
      rec.label = text;
    }
    actor.setVisual(rec.state.visual, text);
    actor.setAlert(rec.plan?.alert ?? false);
    if (rec.walker) {
      const w = rec.walker;
      const slow = this.slowFor(rec);
      const pose = w.update(dt * slow);
      actor.place(pose.x, pose.y, pose.z, pose.yaw);
      actor.level = pose.level;
      actor.setStance('stand');
      actor.walked(pose.moved, rec.urgent);
      if (slow === 0 || pose.kind === 'ride' || pose.kind === 'wait') actor.playRef('idle');
      else actor.playRef(this.walkRef(actor, rec.urgent));
      if (w.done) {
        rec.walker = null;
        actor.moving = false;
        if (rec.leaving) {
          this.finishLeave(rec);
          return;
        }
        this.afterArrive(rec);
      }
      actor.update(dt);
      actor.afterPose(dt);
      return;
    }
    actor.moving = false;
    // Two-player stations give up on a missing partner.
    if (rec.target.kind === 'station' && rec.arrived) {
      const st = rec.target.station;
      if (rec.runKey.startsWith('watch:')) {
        rec.waitedAtStation += dt;
        if (shouldGiveUpWaiting(st.kind, this.playersAt(st.uid), rec.waitedAtStation)) {
          rec.recent.unshift(st.kind);
          const solo = this.pickLeisure(rec, true);
          if (solo) this.assign(rec, solo, false, false);
          else rec.waitedAtStation = 0;
        }
      } else {
        rec.sessionLeft -= dt;
        if (rec.sessionLeft <= 0) {
          // The session is over: the next decide() picks another station
          rec.sessionLeft = 0;
        }
      }
    }
    if (rec.target.kind === 'thing' && rec.arrived)
      rec.sessionLeft = Math.max(0, rec.sessionLeft - dt);
    const animate = this.canAnimate(rec) || rideOf(rec) !== null;
    if (animate) rec.run?.update(dt);
    actor.update(dt);
    // After the pose is written: the run's hands and props, a fading reach, and the laptop's keys
    // (seated work).
    if (animate) rec.run?.post?.(dt);
    actor.afterPose(dt);
    if (rec.target.kind === 'work' && actor.stance === 'sit' && rec.laptop)
      reachKeys(actor, rec.laptop, performance.now() / 1000, rec.state.visual === 'editing');
  }

  private canAnimate(rec: AgentRec): boolean {
    return this.world.levelShown(rec.actor.level);
  }

  private walkRef(actor: HouseActor, urgent: boolean): string {
    if (urgent && actor.hasLibraryClip('Jog_Fwd_Loop')) return 'clip:Jog_Fwd_Loop';
    if (actor.hasLibraryClip('Walk_Loop') && !urgent) return 'clip:Walk_Loop';
    return urgent ? 'run' : 'walk';
  }

  private avoidOverlaps(): void {
    const walking = [...this.recs.values()].filter((r) => r.walker);
    for (const a of walking) {
      for (const o of this.obstacles) {
        if (o.level !== a.actor.level) continue;
        const push = yieldPush(a.actor.pos, o);
        a.actor.group.position.x += push.x;
        a.actor.group.position.z += push.z;
      }
    }
    for (const a of walking) {
      for (const b of this.recs.values()) {
        if (a === b || a.actor.level !== b.actor.level) continue;
        const dx = a.actor.pos.x - b.actor.pos.x;
        const dz = a.actor.pos.z - b.actor.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0 && d < 0.5 && !b.walker) {
          a.actor.group.position.x += (dx / d) * (0.5 - d) * 0.5;
          a.actor.group.position.z += (dz / d) * (0.5 - d) * 0.5;
        }
      }
    }
  }

  private pushRipples(now: number): void {
    const list: { x: number; z: number; amp: number; age: number }[] = [];
    for (const [id, r] of this.ripples) {
      const rec = this.recs.get(id);
      if (!rec || rec.target.kind !== 'station' || rec.target.station.kind !== 'swim' || !rec.run) {
        this.ripples.delete(id);
        continue;
      }
      list.push({ x: r.x, z: r.z, amp: r.amp, age: ((now - r.born) / 1000) % 2.4 });
    }
    this.world.pool?.setRipples(list);
  }

  onFocus(): void {
    this.scene.wake();
  }

  onCamera(): void {
    this.scene.wake();
  }

  private onPointer = (): void => {
    this.scene.wake();
  };

  onDoubleClick(x: number, y: number): void {
    // Look at the agent under the pointer (its head), switching to its floor
    let best: AgentRec | null = null;
    let bestD = 60;
    const out = { x: 0, y: 0, visible: false };
    for (const rec of this.recs.values()) {
      if (!rec.actor.group.visible) continue;
      this.scene.project(
        this.tmp.set(rec.actor.headWorld.x, rec.actor.headWorld.y - 0.4, rec.actor.headWorld.z),
        out,
      );
      const rect = this.scene.renderer.domElement.getBoundingClientRect();
      const d = Math.hypot(out.x + rect.left - x, out.y + rect.top - y);
      if (d < bestD) {
        bestD = d;
        best = rec;
      }
    }
    if (!best) return;
    this.controller.setFocus(best.actor.level);
    const w = this.world.toWorld(best.actor.pos.x, best.actor.pos.z);
    this.scene.rig.lookAt(w.x, w.z, 12);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) this.scene.renderer.domElement.removeEventListener('pointermove', this.onPointer);
    else this.scene.renderer.domElement.addEventListener('pointermove', this.onPointer);
  }

  setPlayers(
    people: readonly PlayerObstacle[],
    eye: { x: number; y: number; z: number; level: number } | null,
    sees: ((x: number, y: number, z: number) => boolean) | null,
    walking: boolean,
  ): void {
    this.obstacles = people.map((p) => {
      const l = this.world.toLot(p.x, p.z);
      return { ...p, x: l.x, z: l.z };
    });
    this.playerEye = eye;
    this.playerSees = sees;
    if (walking !== this.walking)
      for (const rec of this.recs.values()) rec.actor.setMarkOccluded(walking);
    this.walking = walking;
    if (!eye) for (const rec of this.recs.values()) this.endNotice(rec);
  }

  private roomComfort(roomId: string): number {
    return this.view?.comfort.rooms.find((r) => r.roomId === roomId)?.comfort ?? 0;
  }

  // The work seats of the house (for the nameplates): where each is, which way it faces, how high
  // the desk top is
  workSeats(): WorkSeatRef[] {
    return this.spotList()
      .filter((s) => s.spot.kind === 'work' && !this.unusable.has(s.spot.index))
      .map(({ spot, item }) => ({
        itemUid: spot.itemUid,
        slot: spot.slot,
        at: spot.at,
        yaw: spot.yaw,
        level: spot.level,
        floorY: item?.y ?? levelY(spot.level),
        deskHeight: item?.cat.height ?? 0.75,
      }));
  }

  whereabouts(): Map<string, BoardPlace> {
    const out = new Map<string, BoardPlace>();
    const view = this.view;
    if (!view) return out;
    for (const rec of this.recs.values()) {
      const level = rec.actor.level;
      const x = rec.actor.pos.x;
      const z = rec.actor.pos.z;
      if (rideOf(rec)) {
        const spot = { kind: null, itemName: null, itemCategory: null, activity: null };
        out.set(rec.id, {
          level,
          x,
          z,
          roomName: 'Out for a drive',
          roomKind: 'yard',
          spot,
          walking: false,
        });
        continue;
      }
      const room = roomsOf(view.blueprint, view.layout.expansions, level).find(
        (r) => x >= r.rect.minX && x <= r.rect.maxX && z >= r.rect.minZ && z <= r.rect.maxZ,
      );
      const t = rec.target;
      const at = rec.arrived && !rec.walker;
      const itemOf = (uid: string) => this.world.plan?.items.find((p) => p.item.uid === uid);
      let spot: BoardPlace['spot'] = {
        kind: null,
        itemName: null,
        itemCategory: null,
        activity: null,
      };
      if (at && t.kind === 'work') {
        const it = itemOf(t.spot.itemUid);
        spot = {
          kind: 'work',
          itemName: it?.cat.name ?? null,
          itemCategory: it?.cat.category ?? null,
          activity: null,
        };
      } else if (at && t.kind === 'sleep') {
        const it = itemOf(t.spot.itemUid);
        spot = {
          kind: 'sleep',
          itemName: it?.cat.name ?? null,
          itemCategory: it?.cat.category ?? null,
          activity: null,
        };
      } else if (at && t.kind === 'station') {
        spot = {
          kind: 'station',
          itemName: t.station.item.cat.name,
          itemCategory: t.station.item.cat.category,
          activity: t.station.kind,
        };
      } else if (at && t.kind === 'queue') {
        // watching from the wall, leaning by the station, on a sofa or in the yard
        const st = t.q.stationUid ? this.stations.get(t.q.stationUid) : undefined;
        if (st) {
          spot = {
            kind: 'station',
            itemName: st.item.cat.name,
            itemCategory: st.item.cat.category,
            activity: st.kind,
          };
        } else if (t.q.kind === 'sofa') {
          spot = { kind: 'sofa', itemName: null, itemCategory: null, activity: null };
        }
      }
      out.set(rec.id, {
        level,
        x,
        z,
        roomName: room
          ? roomLabel(room, view.layout.roomNames)
          : level === 0
            ? 'Garden'
            : 'Somewhere',
        roomKind: room?.kind ?? 'yard',
        spot,
        walking: !!rec.walker,
      });
    }
    return out;
  }

  routeTo(
    agentId: string,
    from: { level: number; x: number; z: number },
  ): {
    points: { x: number; y: number; z: number }[];
    firstConnector: 'stairs' | 'elevator' | null;
    toLevel: number;
  } | null {
    const rec = this.recs.get(agentId);
    if (!rec || !this.graph) return null;
    const level = rec.actor.level;
    const dest = { level, at: this.approachOf(level, { x: rec.actor.pos.x, z: rec.actor.pos.z }) };
    const trip = this.graph.plan({ level: from.level, at: { x: from.x, z: from.z } }, dest);
    if (!trip) return null;
    const points: { x: number; y: number; z: number }[] = [];
    const first = trip.legs[0];
    if (first && first.kind === 'walk') {
      for (const p of first.path) {
        const w = this.world.toWorld(p.x, p.z);
        points.push({ x: w.x, y: levelY(first.level) + 0.12, z: w.z });
      }
    }
    const link = trip.legs.find((l) => l.kind !== 'walk');
    return {
      points,
      firstConnector: link ? (link.kind as 'stairs' | 'elevator') : null,
      toLevel: level,
    };
  }

  // who sits at a work spot right now (the nameplates remember the spots each agent uses most).
  seatedAtWork(): { agentId: string; itemUid: string }[] {
    const out: { agentId: string; itemUid: string }[] = [];
    for (const rec of this.recs.values()) {
      if (rec.target.kind === 'work' && rec.arrived && rec.target.spot.itemUid)
        out.push({ agentId: rec.id, itemUid: rec.target.spot.itemUid });
    }
    return out;
  }

  /** The user sits on or lies on this spot (null: they got up): no agent takes it meanwhile */
  holdPlayerSpot(index: number | null): void {
    this.playerSpot = index;
  }

  // The spot the user holds, as the house is now (null
  get playerSpotNow(): Spot | null {
    return this.playerSpot === null ? null : (this.spots[this.playerSpot] ?? null);
  }

  spotList(): { spot: Spot; taken: boolean; item: PlanItem | undefined }[] {
    const held = new Set<number>();
    for (const r of this.recs.values()) if (r.held !== null) held.add(r.held);
    const taken = crowdedSpots(this.spots, held);
    return this.spots.map((spot) => ({
      spot,
      taken:
        (taken.has(spot.index) && spot.index !== this.playerSpot) || this.unusable.has(spot.index),
      item: this.world.plan?.items.find((p) => p.item.uid === spot.itemUid),
    }));
  }

  stationWorldOf(uid: string): WorldStation | null {
    return this.stations.get(uid)?.world ?? null;
  }

  // Seat height above the floor for a spot (a def's seat anchor, else a chair's 0.45 m).
  seatHeightOf(spot: Spot): number {
    return this.seatHeight(spot);
  }

  lieHeightOf(spot: Spot): number {
    const plan = this.world.plan?.items.find((p) => p.item.uid === spot.itemUid);
    const def = plan?.cat.def ? FURNITURE_DEFS[plan.cat.def] : undefined;
    const lie = (def?.anchors as { lie?: { y: number }[] } | undefined)?.lie?.[spot.slot];
    return lie?.y ?? 0.45;
  }

  people(): {
    id: string;
    name: string;
    x: number;
    y: number;
    z: number;
    level: number;
    alert: boolean;
    visible: boolean;
    /** In one of the user's vehicles: the vehicle is in the way, not the person */
    riding: boolean;
  }[] {
    return [...this.recs.values()].map((r) => {
      const w = this.world.toWorld(r.actor.pos.x, r.actor.pos.z);
      return {
        id: r.id,
        name: r.actor.name,
        x: w.x,
        y: r.actor.pos.y,
        z: w.z,
        level: r.actor.level,
        alert: r.state.pendingApprovals.length > 0,
        visible: r.actor.group.visible,
        riding: rideOf(r) !== null,
      };
    });
  }

  private nearPlayer(rec: AgentRec, within = 7): boolean {
    const p = this.playerEye;
    if (!p) return true;
    const w = this.world.toWorld(rec.actor.pos.x, rec.actor.pos.z);
    if (rec.actor.level !== p.level && within <= 7) return false;
    if (Math.hypot(w.x - p.x, w.z - p.z) >= within) return false;
    // a name tag behind a wall would float on it: only people the user could see
    const head = rec.actor.headWorld;
    return this.playerSees ? this.playerSees(head.x, head.y, head.z) : true;
  }

  // A walker slows down for a person in its way, so it waits behind them instead of walking through
  // them.
  private slowFor(rec: AgentRec): number {
    if (!rec.walker || this.waitsAtGate(rec)) return rec.walker ? 0 : 1;
    let slow = 1;
    const a = rec.actor;
    for (const o of this.obstacles) {
      if (o.level !== a.level) continue;
      slow = Math.min(slow, yieldSpeed({ x: a.pos.x, z: a.pos.z, yaw: a.yaw }, o));
    }
    return slow;
  }

  private waitsAtGate(rec: AgentRec): boolean {
    const castle = this.world.castle;
    const a = rec.actor;
    const wait = !!castle && a.level === 0 && castle.stops(a.pos.x, a.pos.z, a.yaw);
    rec.gateWait = wait ? rec.gateWait : 0;
    return wait;
  }

  private tendGate(dt: number): void {
    const castle = this.world.castle;
    if (!castle) return;
    let on = false;
    let ask = false;
    for (const rec of this.recs.values()) {
      const a = rec.actor;
      if (a.level !== 0) continue;
      if (castle.inGate(a.pos.x, a.pos.z)) on = true;
      else if (rec.walker && castle.stops(a.pos.x, a.pos.z, a.yaw)) {
        rec.gateWait += dt;
        if (rec.gateWait > GATE_PATIENCE) ask = true;
      }
    }
    castle.hold('agents', on);
    if (ask && castle.gate.open === 0 && castle.gate.target === 0) castle.toggleGate();
  }

  private notice(rec: AgentRec, dt: number, now: number): void {
    const actor = rec.actor;
    const st = rec.notice;
    const p = this.playerEye;
    if (!p || !actor.group.visible || rec.walker) {
      if (st.looking) this.endNotice(rec);
      return;
    }
    const w = this.world.toWorld(actor.pos.x, actor.pos.z);
    const dx = p.x - w.x;
    const dz = p.z - w.z;
    const distance = Math.hypot(dx, dz);
    const sameLevel = actor.level === p.level;
    const head = actor.headWorld;
    const seeing =
      sameLevel &&
      distance <= LOSE_RADIUS &&
      (this.playerSees ? this.playerSees(head.x, head.y, head.z) : true);
    const working = rec.target.kind === 'work' && actor.stance === 'sit';
    const alert = rec.plan?.alert ?? false;
    const free =
      actor.stance === 'stand' &&
      !alert &&
      (rec.target.kind === 'stay' ||
        (rec.target.kind === 'queue' && rec.target.q.kind !== 'sofa') ||
        rec.runKey.startsWith('watch:') ||
        (rec.run === null && rec.arrived));
    const n = noticeDecision({
      distance,
      sameLevel,
      seeing,
      looking: st.looking,
      working,
      freeToTurn: free,
      nowMs: now,
      lastGreetMs: st.lastGreetMs,
    });
    if (n.look) {
      actor.lookAtPoint(this.tmp.set(p.x, p.y, p.z));
      st.looking = true;
    } else if (st.looking) {
      this.endNotice(rec);
    }
    const lot = (this.world.lot.yaw * Math.PI) / 180;
    if (n.turnBody) {
      st.homeYaw ??= actor.yaw;
      actor.turnToward(Math.atan2(dx, dz) - lot, 5 * dt);
    } else if (st.homeYaw !== null) {
      actor.turnToward(st.homeYaw, 3 * dt);
      if (Math.abs(actor.yaw - st.homeYaw) < 0.01) st.homeYaw = null;
    }
    if (n.greet) {
      st.lastGreetMs = now;
      if (n.greet === 'wave') actor.playOnce('proc:wave', 2.3);
      else actor.nod();
    }
  }

  private endNotice(rec: AgentRec): void {
    rec.notice.looking = false;
    rec.actor.lookAtPoint(null);
  }

  // Everything the checks need: where each agent is and what it is doing.
  report(): {
    id: string;
    name: string;
    visual: string;
    presence: string;
    target: string;
    spot: number | null;
    level: number;
    x: number;
    z: number;
    run: string;
    walking: boolean;
    visible: boolean;
    leaving: string | null;
    arriving: boolean;
    fade: number;
  }[] {
    return [...this.recs.values()].map((r) => ({
      id: r.id,
      name: r.actor.name,
      visual: r.state.visual,
      presence: r.hold.current,
      target:
        r.target.kind === 'station'
          ? `station:${r.target.station.kind}`
          : r.target.kind === 'stay' || r.target.kind === 'ride'
            ? r.target.kind
            : r.target.kind === 'thing'
              ? `thing:${r.target.thing.kind}`
              : r.target.kind === 'queue'
                ? `queue:${r.target.q.kind}`
                : `${r.target.kind}:${r.target.spot.roomKind}`,
      spot: r.held,
      level: r.actor.level,
      x: Math.round(r.actor.pos.x * 100) / 100,
      z: Math.round(r.actor.pos.z * 100) / 100,
      run: r.runKey || (r.walker ? 'walking' : ''),
      walking: !!r.walker,
      visible: r.actor.group.visible,
      leaving: r.leaving ? r.leaving.place : null,
      arriving: r.arriving !== null,
      fade: Math.round(r.actor.fadeAmount * 100) / 100,
    }));
  }

  // Dev: send an agent somewhere right now (`instant` skips the walk). kind: an activity, 'work',
  // 'sleep'
  force(
    agentId: string,
    what: ActivityKind | 'work' | 'sleep' | 'stay',
    instant = false,
    room?: string,
  ): string {
    const rec = this.recs.get(agentId);
    if (!rec) return 'no such agent';
    const now = performance.now();
    rec.hold.step('idle', now);
    rec.forced = true;
    if (what === 'stay') {
      this.assign(rec, { kind: 'stay' }, instant, false);
      return 'stay';
    }
    if (what === 'work') {
      const taken = this.taken(rec.id);
      const spot =
        (room
          ? this.spots.find((s) => s.kind === 'work' && s.roomId === room && !taken.has(s.index))
          : null) ?? chooseSpot(this.spots, { type: 'work', pinUid: null, taken, stayAt: null });
      if (!spot) return 'no work spot';
      this.assign(rec, { kind: 'work', spot }, instant, false);
      return `work spot ${spot.index} (${spot.roomKind})`;
    }
    if (what === 'sleep') {
      const spot = chooseSpot(this.spots, {
        type: 'sleep',
        taken: this.takenForSleep(rec.id),
        stayAt: null,
      });
      if (!spot) return 'no bed';
      this.assign(rec, { kind: 'sleep', spot }, instant, false);
      return `bed ${spot.index}`;
    }
    const taken = this.taken(rec.id);
    for (const st of this.stations.values()) {
      if (st.kind !== what) continue;
      const spot = st.spots.find((s) => !taken.has(s.index));
      if (!spot) continue;
      rec.sessionLeft = 3600;
      this.assign(rec, { kind: 'station', spot, station: st }, instant, false);
      rec.sessionLeft = 3600;
      return `${what} slot ${spot.slot}`;
    }
    return `no free ${what} station`;
  }

  forceThing(agentId: string, kind: Thing['kind'], instant = false): string {
    const rec = this.recs.get(agentId);
    const thing = this.things().find((t) => t.kind === kind);
    if (!rec || !thing) return `no free ${kind}`;
    rec.forced = true;
    this.assign(rec, { kind: 'thing', thing }, instant, false);
    return thing.key;
  }

  release(agentId?: string): void {
    for (const r of this.recs.values()) if (!agentId || r.id === agentId) r.forced = false;
  }

  actorOf(name: string): HouseActor | null {
    for (const r of this.recs.values()) if (r.actor.name === name) return r.actor;
    return null;
  }

  actorById(id: string): HouseActor | null {
    return this.recs.get(id)?.actor ?? null;
  }

  /** Dev: pretend an agent has been idle this long (the sleep rule needs 10 minutes at night) */
  setIdleMs(agentId: string, ms: number | null): void {
    if (ms === null) this.idleOverride.delete(agentId);
    else this.idleOverride.set(agentId, ms);
  }

  get speed(): number {
    return WALK_SPEED;
  }

  dispose(): void {
    for (const off of this.unsub) off();
    this.unsub.length = 0;
    this.scene.renderer.domElement.removeEventListener('pointermove', this.onPointer);
    for (const rec of this.recs.values()) {
      this.endRun(rec, true);
      rec.walker?.cancel();
      rec.actor.dispose();
    }
    this.recs.clear();
  }
}

export type { Vec3, Blueprint };
