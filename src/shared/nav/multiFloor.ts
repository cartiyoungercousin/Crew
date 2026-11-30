// Multi-floor navigation (Crew House A7): one NavGrid per level plus a connector graph

import {
  connectorsAt,
  doorsOf,
  levelOf,
  levelsOf,
  roomsOf,
  type Blueprint,
  type Connector,
  type ConnectorEntry,
} from '../home/blueprint';
import { itemFootprint, type CatalogLookup, type HomeLayout } from '../home/layout';
import { ELEVATOR_BASE_COST_M, ELEVATOR_LEVEL_COST_M, STAIR_COST_M } from '../house/moduleTable';
import { buildFloorGrid, type FloorGrid, type FloorPlan } from './floorGrid';
import type { Rect, Vec2 } from './navGrid';
import { findPath } from './pathfinding';
import {
  DOOR_SNAP,
  doorPoints,
  floodFromMany,
  nearReached,
  pointReached,
  type FloorReachTarget,
  type ReachItem,
} from './reachability';

export interface LevelNav {
  level: number;
  plan: FloorPlan;
  floor: FloorGrid;
}

export interface FloorStack {
  bp: Blueprint;
  expansions: readonly string[];
  levels: LevelNav[];
  byLevel: Map<number, LevelNav>;
  setFurniture(level: number, rects: readonly Rect[]): void;
}

export function levelPlan(bp: Blueprint, expansions: readonly string[], level: number): FloorPlan {
  return {
    lot: bp.lot,
    rooms: roomsOf(bp, expansions, level),
    doors: doorsOf(bp, expansions, level),
    groundWalkable: level === 0,
    extraObstacles: connectorsAt(bp, level).map((c) => c.rect),
  };
}

export function buildFloorStack(
  bp: Blueprint,
  expansions: readonly string[] = [],
  furniture: ReadonlyMap<number, readonly Rect[]> = new Map(),
): FloorStack {
  const levels: LevelNav[] = levelsOf(bp).map((level) => {
    const plan = levelPlan(bp, expansions, level);
    return { level, plan, floor: buildFloorGrid(plan, furniture.get(level) ?? []) };
  });
  const byLevel = new Map(levels.map((l) => [l.level, l]));
  return {
    bp,
    expansions,
    levels,
    byLevel,
    setFurniture: (level, rects) => byLevel.get(level)?.floor.setFurniture(rects),
  };
}

// The blocking footprints of a layout, per level and with uids (for reachability and blame).
export function furnitureByLevel(
  layout: HomeLayout,
  bp: Blueprint,
  catalog: CatalogLookup,
): Map<number, ReachItem[]> {
  const out = new Map<number, ReachItem[]>();
  for (const room of layout.rooms) {
    const level = levelOf(bp, room.roomId) ?? 0;
    for (const it of room.items) {
      const rect = itemFootprint(it, catalog(it.itemId));
      if (!rect) continue;
      const list = out.get(level) ?? [];
      list.push({ uid: it.uid, rect });
      out.set(level, list);
    }
  }
  return out;
}

/** Where a connector's walkers meet the floor on `level`, or undefined */
function entriesOn(c: Connector, level: number): ConnectorEntry[] {
  return c.entries.filter((e) => e.level === level);
}

export function floodStack(stack: FloorStack, entrance: Vec2): Map<number, Uint8Array | null> {
  const seeds = new Map<number, Vec2[]>(stack.levels.map((l) => [l.level, []]));
  seeds.get(0)?.push(entrance);
  const reached = new Map<number, Uint8Array | null>();
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 200) {
    changed = false;
    for (const nav of stack.levels) {
      const here = seeds.get(nav.level) ?? [];
      if (here.length === 0) continue;
      const seen = floodFromMany(nav.floor.grid, here);
      reached.set(nav.level, seen);
      if (!seen) continue;
      for (const c of connectorsAt(stack.bp, nav.level)) {
        const usable = entriesOn(c, nav.level).some((e) =>
          pointReached(nav.floor.grid, seen, e.at, DOOR_SNAP),
        );
        if (!usable) continue;
        for (const e of c.entries) {
          if (e.level === nav.level) continue;
          const list = seeds.get(e.level);
          if (list && !list.some((p) => p.x === e.at.x && p.z === e.at.z)) {
            list.push(e.at);
            changed = true;
          }
        }
      }
    }
  }
  for (const nav of stack.levels) if (!reached.has(nav.level)) reached.set(nav.level, null);
  return reached;
}

export interface StackReachTarget extends FloorReachTarget {
  level: number;
}

function targetReachedAt(
  stack: FloorStack,
  reached: ReadonlyMap<number, Uint8Array | null>,
  t: StackReachTarget,
): boolean {
  const nav = stack.byLevel.get(t.level);
  const seen = reached.get(t.level);
  if (!nav || !seen) return false;
  if (t.near) return nearReached(nav.floor.grid, seen, t.near);
  return (t.points ?? []).every((p) => pointReached(nav.floor.grid, seen, p, DOOR_SNAP));
}

export interface StackUnreachable {
  kind: FloorReachTarget['kind'];
  ref: string;
  level: number;
  blockers: string[];
  nearby: string[];
}

export type StackReachResult =
  { ok: true } | { ok: false; entranceBlocked: boolean; unreachable: StackUnreachable[] };

const MAX_BLAME_CANDIDATES = 200;

function reachDistance(rect: Rect, t: StackReachTarget): number {
  const spots: Rect[] = t.near
    ? [t.near]
    : (t.points ?? []).map((p) => ({ minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z }));
  let best = Infinity;
  for (const s of spots)
    best = Math.min(
      best,
      Math.hypot(
        Math.max(0, s.minX - rect.maxX, rect.minX - s.maxX),
        Math.max(0, s.minZ - rect.maxZ, rect.minZ - s.maxZ),
      ),
    );
  return best;
}

// Everything that must be reachable from the entrance, per level (items, doors, connector entries,
// gate).
export function stackTargets(
  stack: FloorStack,
  layout: HomeLayout,
  catalog: CatalogLookup,
): { targets: StackReachTarget[]; items: Map<number, ReachItem[]> } {
  const items = furnitureByLevel(layout, stack.bp, catalog);
  const rects = new Map<string, Rect>();
  for (const list of items.values()) for (const i of list) rects.set(i.uid, i.rect);
  const targets: StackReachTarget[] = [];
  for (const nav of stack.levels) {
    for (const d of nav.plan.doors) {
      targets.push({
        kind: 'door',
        ref: d.id,
        level: nav.level,
        points: doorPoints(d, stack.bp.lot),
      });
    }
  }
  for (const room of layout.rooms) {
    const level = levelOf(stack.bp, room.roomId) ?? 0;
    for (const it of room.items) {
      const cat = catalog(it.itemId);
      const near = rects.get(it.uid);
      if (!cat || !near) continue;
      const kind: FloorReachTarget['kind'] | null = cat.workSpot
        ? 'seat'
        : cat.activity
          ? 'station'
          : cat.rest === 'bed'
            ? 'bed'
            : null;
      if (kind) targets.push({ kind, ref: it.uid, level, near });
    }
  }
  for (const c of stack.bp.connectors) {
    for (const e of c.entries) {
      targets.push({
        kind: 'connector',
        ref: `${c.id}:${e.level}`,
        level: e.level,
        points: [e.at],
      });
    }
  }
  targets.push({ kind: 'gate', ref: 'gate', level: 0, points: [stack.bp.gate.at] });
  return { targets, items };
}

export function checkStackReachability(
  bp: Blueprint,
  expansions: readonly string[],
  layout: HomeLayout,
  catalog: CatalogLookup,
): StackReachResult {
  const stack = buildFloorStack(bp, expansions);
  const { targets, items } = stackTargets(stack, layout, catalog);
  const apply = (skip?: string): void => {
    for (const nav of stack.levels) {
      nav.floor.setFurniture(
        (items.get(nav.level) ?? []).filter((i) => i.uid !== skip).map((i) => i.rect),
      );
    }
  };
  apply();
  const entrance = bp.entrance.at;
  const reached = floodStack(stack, entrance);
  const missing = targets.filter((t) => !targetReachedAt(stack, reached, t));
  if (missing.length === 0) return { ok: true };
  const unreachable: StackUnreachable[] = missing.map((t) => ({
    kind: t.kind,
    ref: t.ref,
    level: t.level,
    blockers: [],
    nearby: (items.get(t.level) ?? [])
      .filter((i) => i.uid !== t.ref)
      .map((i) => ({ uid: i.uid, d: reachDistance(i.rect, t) }))
      .sort((a, b) => a.d - b.d)
      .map((i) => i.uid),
  }));
  // Blame: take each candidate away on its own and see which missing targets come back
  const candidates = [...items]
    .flatMap(([level, list]) => {
      const cut = missing.filter((t) => t.level === level);
      return list.map((item) => ({
        item,
        d: Math.min(Infinity, ...cut.map((t) => reachDistance(item.rect, t))),
      }));
    })
    .sort((a, b) => (a.d === b.d ? 0 : a.d - b.d))
    .slice(0, MAX_BLAME_CANDIDATES)
    .map((c) => c.item);
  for (const item of candidates) {
    apply(item.uid);
    const after = floodStack(stack, entrance);
    missing.forEach((t, i) => {
      if (t.ref !== item.uid && targetReachedAt(stack, after, t)) {
        (unreachable[i] as StackUnreachable).blockers.push(item.uid);
      }
    });
  }
  const entranceBlocked = [...reached.values()].every((seen) => seen === null);
  return { ok: false, entranceBlocked, unreachable };
}

export function describeUnreachable(u: Omit<StackUnreachable, 'nearby'>): string {
  switch (u.kind) {
    case 'connector': {
      const level = Number(u.ref.split(':')[1]);
      return level > 0 || u.level > 0
        ? `The way up to level ${u.level} is blocked.`
        : 'The stairs or elevator on this floor are blocked.';
    }
    case 'gate':
      return 'The way out to the street is blocked.';
    case 'door':
      return `A door (${u.ref}) is blocked.`;
    case 'seat':
      return 'A work seat is blocked.';
    case 'station':
      return 'A leisure station is blocked.';
    case 'bed':
      return 'A bed is blocked.';
  }
}

export interface GraphNode {
  id: string;
  level: number;
  at: Vec2;
}

export type TripLeg =
  | { kind: 'walk'; level: number; from: Vec2; to: Vec2; path: Vec2[]; length: number }
  | {
      kind: 'stairs' | 'elevator';
      connectorId: string;
      fromLevel: number;
      toLevel: number;
      cost: number;
    };

export interface Trip {
  legs: TripLeg[];
  cost: number;
}

interface Edge {
  to: string;
  cost: number;
  connectorId?: string;
  connectorKind?: 'stairs' | 'elevator';
}

export function connectorCost(c: Connector, fromLevel: number, toLevel: number): number {
  return c.kind === 'stairs'
    ? STAIR_COST_M
    : ELEVATOR_BASE_COST_M + ELEVATOR_LEVEL_COST_M * Math.abs(toLevel - fromLevel);
}

export class ConnectorGraph {
  readonly nodes: GraphNode[] = [];
  private readonly edges = new Map<string, Edge[]>();

  constructor(private readonly stack: FloorStack) {
    for (const c of stack.bp.connectors) {
      for (const e of c.entries)
        this.nodes.push({ id: `${c.id}:${e.level}`, level: e.level, at: e.at });
    }
    this.nodes.push({ id: 'gate', level: 0, at: stack.bp.gate.at });
    for (const n of this.nodes) this.edges.set(n.id, []);
    // Intra-floor edges.
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const a = this.nodes[i] as GraphNode;
        const b = this.nodes[j] as GraphNode;
        if (a.level !== b.level) continue;
        const nav = stack.byLevel.get(a.level);
        if (!nav) continue;
        const p = findPath(nav.floor.grid, a.at, b.at);
        if (!p.reachedTarget) continue;
        this.edges.get(a.id)?.push({ to: b.id, cost: p.length });
        this.edges.get(b.id)?.push({ to: a.id, cost: p.length });
      }
    }
    // Connector traversal edges
    for (const c of stack.bp.connectors) {
      for (const a of c.entries) {
        for (const b of c.entries) {
          if (a.level === b.level) continue;
          this.edges.get(`${c.id}:${a.level}`)?.push({
            to: `${c.id}:${b.level}`,
            cost: connectorCost(c, a.level, b.level),
            connectorId: c.id,
            connectorKind: c.kind,
          });
        }
      }
    }
  }

  // A trip from (level a, p) to (level b, q), or null when there is none.
  plan(from: { level: number; at: Vec2 }, to: { level: number; at: Vec2 }): Trip | null {
    const fromNav = this.stack.byLevel.get(from.level);
    const toNav = this.stack.byLevel.get(to.level);
    if (!fromNav || !toNav) return null;
    const walk = (level: number, a: Vec2, b: Vec2): { path: Vec2[]; length: number } | null => {
      const nav = this.stack.byLevel.get(level);
      if (!nav) return null;
      const r = findPath(nav.floor.grid, a, b);
      return r.reachedTarget ? { path: r.waypoints, length: r.length } : null;
    };
    if (from.level === to.level) {
      const w = walk(from.level, from.at, to.at);
      return w
        ? {
            legs: [{ kind: 'walk', level: from.level, from: from.at, to: to.at, ...w }],
            cost: w.length,
          }
        : null;
    }
    // dijkstra over the graph nodes with temporary start/goal nodes.
    const START = '#start';
    const GOAL = '#goal';
    const dist = new Map<string, number>([[START, 0]]);
    const prev = new Map<string, { from: string; edge: Edge | null }>();
    const done = new Set<string>();
    const startEdges: Edge[] = [];
    const walkCache = new Map<string, { path: Vec2[]; length: number }>();
    for (const n of this.nodes) {
      if (n.level !== from.level) continue;
      const w = walk(from.level, from.at, n.at);
      if (w) {
        startEdges.push({ to: n.id, cost: w.length });
        walkCache.set(`${START}>${n.id}`, w);
      }
    }
    const goalCost = new Map<string, number>();
    for (const n of this.nodes) {
      if (n.level !== to.level) continue;
      const w = walk(to.level, n.at, to.at);
      if (w) {
        goalCost.set(n.id, w.length);
        walkCache.set(`${n.id}>${GOAL}`, w);
      }
    }
    const neighbours = (id: string): Edge[] =>
      id === START
        ? startEdges
        : [
            ...(this.edges.get(id) ?? []),
            ...(goalCost.has(id) ? [{ to: GOAL, cost: goalCost.get(id) as number }] : []),
          ];
    for (;;) {
      let cur: string | null = null;
      let best = Infinity;
      for (const [id, d] of dist) {
        if (!done.has(id) && d < best) {
          best = d;
          cur = id;
        }
      }
      if (cur === null || cur === GOAL) break;
      done.add(cur);
      for (const e of neighbours(cur)) {
        const nd = best + e.cost;
        if (nd < (dist.get(e.to) ?? Infinity)) {
          dist.set(e.to, nd);
          prev.set(e.to, { from: cur, edge: e });
        }
      }
    }
    if (!dist.has(GOAL)) return null;
    const chain: { from: string; to: string; edge: Edge }[] = [];
    for (let at = GOAL; at !== START;) {
      const p = prev.get(at) as { from: string; edge: Edge };
      chain.unshift({ from: p.from, to: at, edge: p.edge });
      at = p.from;
    }
    const nodeById = new Map(this.nodes.map((n) => [n.id, n]));
    const legs: TripLeg[] = [];
    for (const step of chain) {
      if (step.edge.connectorId) {
        legs.push({
          kind: step.edge.connectorKind as 'stairs' | 'elevator',
          connectorId: step.edge.connectorId,
          fromLevel: (nodeById.get(step.from) as GraphNode).level,
          toLevel: (nodeById.get(step.to) as GraphNode).level,
          cost: step.edge.cost,
        });
        continue;
      }
      const a = step.from === START ? from.at : (nodeById.get(step.from) as GraphNode).at;
      const b = step.to === GOAL ? to.at : (nodeById.get(step.to) as GraphNode).at;
      const level = step.from === START ? from.level : (nodeById.get(step.from) as GraphNode).level;
      const w = walkCache.get(`${step.from}>${step.to}`) ??
        walk(level, a, b) ?? { path: [a, b], length: step.edge.cost };
      legs.push({ kind: 'walk', level, from: a, to: b, path: w.path, length: w.length });
    }
    return { legs, cost: dist.get(GOAL) as number };
  }
}
