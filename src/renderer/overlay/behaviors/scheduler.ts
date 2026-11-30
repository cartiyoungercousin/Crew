import type { Buddy, HandoffJob, Script } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { pickWeighted, rangeOf } from '../world/rng';
import { dropToFloor } from './movement';
import { handoffRun, helperLife } from './helper';
import { MAKE_WAY_TRIGGER, makeWay, pokeScript, pokeWhileBusy } from './reactions';
import { BEHAVIORS, POOL_WEIGHT, type BehaviorDef, type Pool } from './registry';
import { pointerOn, relocate } from './script';
import { ringing, workScriptFor, type WorkScript } from './work';

export const PICK_GAP: readonly [number, number] = [8, 25];
export const SOCIAL_RANGE = 500;
// After stepping aside for the cursor a mini ignores it for this long (s): no thrashing, no
// flip-flopping.
export const MAKE_WAY_COOLDOWN = 2;

export function updateScheduler(sim: Simulation): void {
  // User pokes first: they react at once
  if (sim.pendingPokes.size > 0) {
    for (const id of sim.pendingPokes) {
      const b = sim.buddies.get(id);
      if (b) handlePoke(sim, b);
    }
    sim.pendingPokes.clear();
  }

  for (const b of [...sim.order]) {
    if (!sim.buddies.has(b.id)) continue;
    if (b.held && b.behavior !== 'held') continue;
    if (b.helper) {
      stepHelper(sim, b);
      continue;
    }

    // Handoffs preempt play and work (visual only)
    if (b.handoffs.length > 0 && b.behavior !== 'handoff' && !isOwnerReaction(b) && !b.attention) {
      const job = b.handoffs.shift()!;
      sim.interrupt(b, 'handoff');
      sim.startBehavior(b, 'work', 'handoff', handoffScript(sim, b, job));
    }

    if (b.stateDirty) applyStateChange(sim, b);
    if (sim.reducedMotion !== b.reducedApplied) {
      b.reducedApplied = sim.reducedMotion;
      if (sim.reducedMotion) settleForReducedMotion(sim, b);
    }
    handleCursor(sim, b);
    handleSlotCrowding(sim, b);
    handleOverlap(sim, b);
    handlePanel(sim, b);

    if (b.session) {
      // Only the lead (members[0]) owns the script.
      if (b.session.members[0] === b) stepSession(sim, b);
      continue;
    }
    if (b.script) stepScript(sim, b);
    else if (
      b.surface !== 'floor' &&
      b.surface !== 'held' &&
      !(b.surface === 'air' && b.ballistic)
    ) {
      // left off the floor by an interrupted hop: come back down before anything else
      sim.startBehavior(b, 'recover', 'recover', recoverScript(sim, b));
    } else if (b.ringing && b.visual !== 'needs_approval') startRinging(sim, b);
    else maybeStart(sim, b);
  }
}

const isOwnerReaction = (b: Buddy): boolean =>
  b.behavior === 'held' || b.behavior === 'make_way' || b.behavior === 'poke';

function stepScript(sim: Simulation, b: Buddy): void {
  const script = b.script;
  if (!script) return;
  let done: boolean;
  try {
    done = script.next().done === true;
  } catch (error) {
    console.error('[crew] a buddy behaviour threw', b.behavior, error);
    done = true;
  }
  if (!done) return;
  const kind = b.behaviorKind;
  const was = b.behavior;
  sim.endScript(b);
  b.nextPickAt = sim.time + rangeOf(b.rng, PICK_GAP[0], PICK_GAP[1]);
  // A handoff, a make-way, a poke or a pick-up interrupted the work: go back to it.
  if (kind === 'reaction' || kind === 'recover' || was === 'handoff') {
    if (workScriptFor(b.visual) && b.visual !== 'done') b.stateDirty = true;
  }
}

function stepSession(sim: Simulation, lead: Buddy): void {
  const session = lead.session;
  if (!session) return;
  const script = lead.script;
  if (!script) {
    sim.endSession(session, null, true);
    return;
  }
  let done: boolean;
  try {
    done = script.next().done === true;
  } catch (error) {
    console.error('[crew] a social behaviour threw', session.behavior, error);
    done = true;
  }
  if (!done) return;
  const members = [...session.members];
  sim.endSession(session, null, true);
  for (const m of members) m.nextPickAt = sim.time + rangeOf(m.rng, PICK_GAP[0], PICK_GAP[1]);
}

function stepHelper(sim: Simulation, b: Buddy): void {
  if (b.stateDirty && b.script && !b.retiring) {
    // The subagent's state changed: restart its work loop in place.
    b.stateDirty = false;
    sim.interrupt(b, 'state');
    sim.startBehavior(b, 'work', 'helper', helperLife(sim, b, true));
  }
  if (!b.script && !b.vanishing) {
    b.stateDirty = false;
    sim.startBehavior(b, 'work', 'helper', helperLife(sim, b));
  }
  if (b.script) {
    let done: boolean;
    try {
      done = b.script.next().done === true;
    } catch (error) {
      console.error('[crew] a helper threw', error);
      done = true;
    }
    if (done) {
      sim.endScript(b);
      if (b.retiring || b.vanishing) sim.removeBuddy(b.id);
    }
  }
}

function* workWrapper(sim: Simulation, b: Buddy, work: WorkScript): Script {
  // Back on the floor first (from a wall, the ceiling or the air), then do the work
  yield* dropToFloor(sim, b);
  yield* work(sim, b);
}

function* handoffScript(sim: Simulation, b: Buddy, job: HandoffJob): Script {
  yield* handoffRun(sim, b, job);
}

function* recoverScript(sim: Simulation, b: Buddy): Script {
  yield* dropToFloor(sim, b);
}

function startRinging(sim: Simulation, b: Buddy): void {
  if (b.script || b.session || b.held || b.pop < 1) return;
  if (b.visual !== 'idle' && b.visual !== 'done' && b.visual !== 'blocked') return;
  sim.startBehavior(b, 'work', 'work.ringing', workWrapper(sim, b, ringing));
}

/** A work state started, changed or ended: interrupt play (or the old state) and start the new one */
function applyStateChange(sim: Simulation, b: Buddy): void {
  // Do not cut across the user holding the mini, or a handoff run: both restart the work
  // afterwards.
  if (b.behavior === 'held' || b.behavior === 'handoff') return;
  b.stateDirty = false;
  const work = workScriptFor(b.visual);
  if (b.behavior !== null || b.session) sim.interrupt(b, 'state');
  if (b.ringing && !work) {
    // A call is ringing and the mini was just idling: no walking off, no play; `updateScheduler`
    // starts the script.
    b.nextPickAt = sim.time + rangeOf(b.rng, PICK_GAP[0], PICK_GAP[1]);
    if (b.surface !== 'floor') sim.startBehavior(b, 'recover', 'recover', recoverScript(sim, b));
  } else if (work) {
    sim.startBehavior(b, 'work', `work.${b.visual}`, workWrapper(sim, b, work));
    b.nextPickAt = sim.time + rangeOf(b.rng, PICK_GAP[0], PICK_GAP[1]);
  } else {
    b.workX = null;
    b.nextPickAt = sim.time + rangeOf(b.rng, 3, 8);
    if (b.surface !== 'floor') sim.startBehavior(b, 'recover', 'recover', recoverScript(sim, b));
  }
}

function handlePoke(sim: Simulation, b: Buddy): void {
  if (b.helper || b.held) return;
  if (b.behaviorKind === 'work' || b.session) {
    pokeWhileBusy(b);
    return;
  }
  if (b.script && b.behaviorKind === 'reaction') return;
  sim.interrupt(b, 'poke');
  if (b.surface !== 'floor') {
    pokeWhileBusy(b);
    sim.startBehavior(b, 'recover', 'recover', recoverScript(sim, b));
    return;
  }
  sim.startBehavior(b, 'reaction', 'poke', pokeScript(sim, b));
}

function handleCursor(sim: Simulation, b: Buddy): void {
  if (!sim.cursor.known || b.bubbleOpen || b.held || b.helper || b.attention) return;
  if (sim.time < b.protectedUntil || sim.time < b.makeWayAt + MAKE_WAY_COOLDOWN) return;
  if (b.behaviorKind === 'reaction' || b.behaviorKind === 'recover' || b.behavior === 'handoff')
    return;
  if (b.surface === 'air') return;
  if (b.pop < 0.5) return;
  const d = Math.min(
    sim.cursor.distanceTo(b.x, b.centerY),
    sim.cursor.distanceTo(b.x, b.y - b.size * 0.2),
  );
  if (d >= sim.cursor.radius * MAKE_WAY_TRIGGER) return;
  b.makeWayAt = sim.time;
  const wasWork = b.behaviorKind === 'work' && b.visual !== 'done';
  sim.interrupt(b, 'cursor');
  sim.startBehavior(b, 'reaction', 'make_way', makeWay(sim, b));
  if (wasWork) b.workX = null; // pick a fresh spot after getting out of the way
}

function handleSlotCrowding(sim: Simulation, b: Buddy): void {
  if (b.helper || b.held || b.bubbleOpen || b.session || b.script || b.attention) return;
  if (b.visual !== 'idle' || b.surface !== 'floor' || sim.time < b.makeWayAt + 1.5) return;
  for (const o of sim.order) {
    if (o === b || !o.attention || o.workX === null) continue;
    if (Math.abs(b.x - o.workX) < b.size * 0.9) {
      b.makeWayAt = sim.time;
      sim.startBehavior(b, 'reaction', 'make_way', makeWay(sim, b, o.workX));
      return;
    }
  }
}

function handleOverlap(sim: Simulation, b: Buddy): void {
  if (b.helper || b.held || b.bubbleOpen || b.session || b.script || b.attention || b.pop < 1)
    return;
  if (b.visual !== 'idle' || b.surface !== 'floor' || sim.time < b.makeWayAt + 1.5) return;
  for (const o of sim.order) {
    if (o === b || o.helper || o.surface !== 'floor' || o.gait !== 'stand') continue;
    if (Math.abs(b.x - o.x) >= b.size * 0.55) continue;
    if (o.script === null && o.session === null && o.index > b.index) continue; // it will be the one to move
    b.makeWayAt = sim.time;
    sim.startBehavior(b, 'reaction', 'make_way', makeWay(sim, b, o.x));
    return;
  }
}

function handlePanel(sim: Simulation, b: Buddy): void {
  if (b.attention) {
    waitInTheOpen(sim, b);
    return;
  }
  if (b.helper || b.held || b.bubbleOpen || b.session || b.pop < 1) return;
  if (b.surface !== 'floor' || b.gait !== 'stand' || sim.time < b.makeWayAt + 1.5) return;
  if (b.script && (b.behaviorKind !== 'work' || b.behavior === 'handoff')) return;
  if (!sim.underPanel(b.x)) return;
  b.makeWayAt = sim.time;
  const wasWork = b.behaviorKind === 'work' && b.visual !== 'done';
  if (b.script) sim.interrupt(b, 'panel');
  sim.startBehavior(b, 'reaction', 'make_way', relocate(sim, b));
  if (wasWork) b.workX = null;
}

function waitInTheOpen(sim: Simulation, b: Buddy): void {
  if (b.helper || b.held || b.bubbleOpen || b.session || b.pop < 1) return;
  if (b.visual !== 'needs_approval' || b.behavior !== 'work.needs_approval') return;
  if (b.surface !== 'floor' || b.gait !== 'stand' || sim.time < b.makeWayAt + 1.5) return;
  if (!sim.underPanel(b.x) || pointerOn(sim, b)) return;
  if (sim.underPanel(sim.frontSlot(b))) return;
  b.makeWayAt = sim.time;
  b.stateDirty = true;
}

function settleForReducedMotion(sim: Simulation, b: Buddy): void {
  if (b.behaviorKind === 'work' || b.behaviorKind === 'reaction' || b.behavior === 'handoff')
    return;
  if (b.behavior !== null || b.session) {
    sim.interrupt(b, 'reduced');
    if (b.surface !== 'floor') sim.startBehavior(b, 'recover', 'recover', recoverScript(sim, b));
  }
}

function eligible(sim: Simulation, b: Buddy, def: BehaviorDef, partners: Buddy[]): boolean {
  const quiet = sim.isQuiet();
  if (def.nightOnly && !quiet) return false;
  if (quiet && !def.quietOk) return false;
  if (sim.reducedMotion && !def.reducedOk) return false;
  if (b.recent[0] === def.id) return false; // never the same twice running
  if (def.big && sim.bigActive()) return false;
  if (def.group) {
    if (sim.time < sim.nextSocialAt && !def.nightOnly) return false;
    if (sim.socialActive() >= 2) return false;
    if (partners.length + 1 < def.group[0]) return false;
  } else if (def.pool === 'idle' && sim.order.some((o) => o !== b && o.behavior === def.id)) {
    // Two minis never do the same solo thing at the same time (the marching-band rule)
    return false;
  }
  return def.can ? def.can(sim, b) : true;
}

export function pickBehavior(
  sim: Simulation,
  b: Buddy,
  partners: Buddy[] = sim.freeNear(b, SOCIAL_RANGE),
): BehaviorDef | null {
  const options = BEHAVIORS.filter((d) => eligible(sim, b, d, partners));
  if (options.length === 0) return null;
  const quiet = sim.isQuiet();
  const pools: Pool[] = ['idle', 'move', 'social'];
  const present = pools.filter((p) => options.some((o) => o.pool === p));
  const pool = pickWeighted(b.rng, present, (p) => (quiet ? 1 : POOL_WEIGHT[p]));
  if (!pool) return null;
  const inPool = options.filter((o) => o.pool === pool);
  // Behaviours played recently are less likely (the last three), the rest by their catalog weight.
  return pickWeighted(b.rng, inPool, (d) => d.weight * (b.recent.includes(d.id) ? 0.3 : 1));
}

function maybeStart(sim: Simulation, b: Buddy): void {
  if (b.held || b.bubbleOpen || b.pop < 1 || sim.time < b.nextPickAt) return;
  if (b.visual !== 'idle' && b.visual !== 'done') return;
  if (sim.time - b.visualSince < 1.5) return;
  if (b.surface !== 'floor') return;
  const partners = sim.freeNear(b, SOCIAL_RANGE);
  const def = pickBehavior(sim, b, partners);
  if (!def) {
    b.nextPickAt = sim.time + rangeOf(b.rng, 2, 5);
    return;
  }
  startPlay(sim, b, def, partners);
}

export function startPlay(sim: Simulation, b: Buddy, def: BehaviorDef, partners: Buddy[]): boolean {
  // A social behaviour needs its minimum number of friends (it cannot be played alone)
  if (def.group && partners.length + 1 < def.group[0]) return false;
  b.recent.unshift(def.id);
  if (b.recent.length > 3) b.recent.length = 3;
  if (def.group) {
    // The nearest idle friends join, as many as the behaviour takes (2, or 2-3, or 2-4).
    const sorted = [...partners].sort((p, q) => Math.abs(p.x - b.x) - Math.abs(q.x - b.x));
    const max = Math.min(def.group[1], sorted.length + 1);
    const count = def.group[0] + Math.floor(b.rng() * (max - def.group[0] + 1));
    const members = [b, ...sorted.slice(0, count - 1)];
    const session = sim.beginSession(def.id, members, def.big === true);
    b.bigBehavior = def.big === true;
    b.script = def.run(sim, b, members);
    b.behaviorSince = sim.time;
    for (const m of members) m.recent.unshift(def.id);
    void session;
    return true;
  }
  const kind = def.pool === 'move' ? 'move' : 'idle';
  sim.startBehavior(b, kind, def.id, def.run(sim, b, [b]));
  b.bigBehavior = def.big === true;
  if (def.id === 'cursor_curiosity') b.lastCuriousAt = sim.time;
  return true;
}
