import { LIMIT_RESET_MARGIN_MS, deadlineOf, expiredByDuration, orderItems } from './model';
import { clockText, durationText, hoursText, limitWaitText } from './text';
import type {
  AfterCondition,
  FailMode,
  PauseReason,
  QueueConfig,
  QueueItem,
  QueueStatus,
  TurnFacts,
} from './types';

export interface AgentFacts {
  exists: boolean;
  // A terminal session: Crew can never send to it.
  external: boolean;
  name: string;
  busy: boolean;
  currentTurnId: string | null;
  // How its latest finished turn ended (null = nothing known since Crew started).
  last: TurnFacts | null;
  limited?: { until: number | null } | null;
}

export interface World {
  now: number;
  agent: AgentFacts;
  other(agentId: string): AgentFacts | null;
  quiet: { enabled: boolean; start: number; end: number };
  present: boolean;
  gapLeftMs: number;
  startedToday: number;
  dailyCap: number;
  blocked: string | null;
}

export interface ItemPlan {
  id: string;
  status: QueueStatus;
  reason: string;
  // When it can start at the earliest, for a countdown.
  startsAt: number | null;
}

export interface QueuePlan {
  /** What every waiting item should show (the ones that are over are in `over`) */
  items: ItemPlan[];
  over: { id: string; status: 'skipped' | 'expired'; reason: string }[];
  start: string | null;
  // The queue must pause (a condition said so, or the day's cap is reached).
  pause: { reason: PauseReason; note: string | null } | null;
}

export const PAUSE_TEXT: Record<PauseReason, (name: string) => string> = {
  restart: () => 'Paused after a restart. Resume to continue.',
  owner: () => 'Queue paused.',
  stopped: (name) => `Paused because you stopped ${name}.`,
  failure: (name) => `Paused: ${name}'s last queued turn failed.`,
  'daily-cap': () => 'Paused: the daily limit of queued turns is reached.',
  'after-current': () => 'Paused after the item that was running.',
  condition: () => 'Paused.',
};

type Verdict =
  | { kind: 'met' }
  | { kind: 'wait'; reason: string }
  | { kind: 'unmet'; reason: string; gate: boolean };

function turnWords(last: TurnFacts | null): string {
  if (last === null) return 'no earlier turn is known';
  if (last.outcome === 'error') return 'last turn failed';
  if (last.outcome === 'denied') return 'last turn was refused';
  if (last.outcome === 'stopped') return 'last turn was stopped';
  return 'last turn did not fail';
}

function prevVerdict(item: QueueItem, last: TurnFacts | null): Verdict {
  switch (item.conditions.prev) {
    case 'any':
      return { kind: 'met' };
    case 'succeeded':
      // Nothing known (a fresh start) is not a failure: there is nothing to be afraid of
      if (last === null || last.outcome === 'done') return { kind: 'met' };
      return { kind: 'unmet', reason: turnWords(last), gate: false };
    case 'tests-passed':
      if (last === null)
        return { kind: 'unmet', reason: 'no tests ran in the last turn', gate: false };
      if (last.outcome !== 'done') return { kind: 'unmet', reason: turnWords(last), gate: false };
      if (last.tests === 'failed') return { kind: 'unmet', reason: 'tests failed', gate: false };
      if (last.tests === null)
        return { kind: 'unmet', reason: 'no tests ran in the last turn', gate: false };
      return { kind: 'met' };
    case 'failed':
      if (
        last !== null &&
        (last.outcome === 'error' || last.outcome === 'denied' || last.tests === 'failed')
      ) {
        return { kind: 'met' };
      }
      return { kind: 'unmet', reason: 'last turn did not fail', gate: false };
  }
}

function afterVerdict(item: QueueItem, cond: AfterCondition, world: World): Verdict {
  const other = world.other(cond.agentId);
  if (item.after.ended !== null) {
    return !cond.requireOk || item.after.ended.outcome === 'done'
      ? { kind: 'met' }
      : {
          kind: 'unmet',
          reason: `${other?.name ?? 'the other agent'}'s turn did not end OK`,
          gate: false,
        };
  }
  if (!other?.exists)
    return { kind: 'unmet', reason: 'the agent it waits for is gone', gate: false };
  const name = other.name;
  return {
    kind: 'wait',
    reason:
      item.after.turnId !== null
        ? `Waiting for ${name} to finish`
        : `Waiting for ${name}'s next turn`,
  };
}

function hoursVerdict(item: QueueItem, world: World): Verdict {
  const hours = item.conditions.hours;
  if (hours === 'any') return { kind: 'met' };
  const hour = new Date(world.now).getHours();
  if (hours === 'outside-quiet') {
    const { enabled, start, end } = world.quiet;
    if (!enabled || start === end) return { kind: 'met' };
    const inQuiet = start < end ? hour >= start && hour < end : hour >= start || hour < end;
    return inQuiet
      ? { kind: 'unmet', reason: 'waiting for quiet hours to end', gate: true }
      : { kind: 'met' };
  }
  const { start, end } = hours;
  if (start === end) return { kind: 'met' };
  const inside = start < end ? hour >= start && hour < end : hour >= start || hour < end;
  return inside
    ? { kind: 'met' }
    : { kind: 'unmet', reason: `waiting for ${hoursText(start, end)}`, gate: true };
}

function effectiveFail(item: QueueItem, gate: boolean, config: QueueConfig): FailMode {
  return item.onFail ?? (gate ? 'wait' : config.onFail);
}

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

// The first condition that does not hold, or met.
function conditionVerdict(item: QueueItem, world: World): Verdict {
  if (item.conditions.after) {
    const v = afterVerdict(item, item.conditions.after, world);
    if (v.kind !== 'met') return v;
  }
  const prev = prevVerdict(item, world.agent.last);
  if (prev.kind !== 'met') return prev;
  const hours = hoursVerdict(item, world);
  if (hours.kind !== 'met') return hours;
  if (item.conditions.presence && !world.present) {
    return { kind: 'unmet', reason: 'waiting until you are back at your computer', gate: true };
  }
  return { kind: 'met' };
}

function expiryReason(item: QueueItem, now: number): string | null {
  const deadline = deadlineOf(item);
  if (deadline === null || now < deadline) return null;
  return expiredByDuration(item) && item.limits.expireAfterMs !== null
    ? `Expired after ${durationText(item.limits.expireAfterMs)}`
    : `Expired at ${clockText(deadline, now)}`;
}

export function planQueue(
  items: readonly QueueItem[],
  config: QueueConfig,
  world: World,
  armed: (id: string) => boolean,
  running: boolean,
): QueuePlan {
  const plan: QueuePlan = { items: [], over: [], start: null, pause: null };
  const name = world.agent.name;
  let live = orderItems(items);

  // 1. expiry, for everything waiting
  const stillLive: QueueItem[] = [];
  for (const item of live) {
    const reason = expiryReason(item, world.now);
    if (reason !== null) plan.over.push({ id: item.id, status: 'expired', reason });
    else stillLive.push(item);
  }
  live = stillLive;

  // The line, with a scheduled item that is not due passed over
  const passedOver = (item: QueueItem): boolean =>
    !item.immediate && item.conditions.notBefore !== null && item.conditions.notBefore > world.now;

  const decide = (): void => {
    plan.items = [];
    plan.start = null;
    plan.pause = null;
    const head = live.find((item) => !passedOver(item)) ?? null;
    const pausedWhole = config.paused;
    const pausedText = config.pauseReason
      ? PAUSE_TEXT[config.pauseReason](name) + (config.pauseNote ? ` ${config.pauseNote}` : '')
      : 'Queue paused.';
    let ahead = 0;
    for (const item of live) {
      const isHead = head !== null && item.id === head.id;
      const holdsTicket = armed(item.id);
      const exempt = item.immediate && holdsTicket; // Run now / Stop and send now ignore the pause
      if (passedOver(item)) {
        plan.items.push({
          id: item.id,
          status: pausedWhole && !exempt ? 'paused' : 'scheduled',
          reason:
            pausedWhole && !exempt
              ? pausedText
              : `Starts at ${clockText(item.conditions.notBefore!, world.now)}`,
          startsAt: item.conditions.notBefore,
        });
        continue;
      }
      if (!isHead) {
        ahead++;
        plan.items.push({
          id: item.id,
          status: pausedWhole ? 'paused' : 'queued',
          reason: pausedWhole ? pausedText : `Behind ${ahead} ${ahead === 1 ? 'item' : 'items'}`,
          startsAt: null,
        });
        continue;
      }
      // the item at the front
      const push = (status: QueueStatus, reason: string, startsAt: number | null = null): void => {
        plan.items.push({ id: item.id, status, reason, startsAt });
      };
      if (pausedWhole && !exempt) {
        push('paused', pausedText);
        continue;
      }
      if (!holdsTicket) {
        push('paused', 'Needs your click to resume.');
        continue;
      }
      if (running || world.agent.busy) {
        push('queued', `Waiting for ${name} to finish`);
        continue;
      }
      if (!world.agent.exists || world.agent.external) {
        push(
          'waiting',
          world.agent.external ? 'A terminal session cannot be sent to.' : 'The agent is gone.',
        );
        continue;
      }
      if (world.blocked !== null) {
        push('waiting', world.blocked);
        continue;
      }
      if (item.immediate) {
        plan.start = item.id;
        push('waiting', 'Starting now');
        continue;
      }
      // the tool still refuses this agent: wait (the ticket is kept), never start a turn it would
      // refuse
      const limited = world.agent.limited ?? null;
      if (limited !== null) {
        push(
          'waiting',
          limitWaitText(limited.until, world.now),
          limited.until === null ? null : limited.until + LIMIT_RESET_MARGIN_MS,
        );
        continue;
      }
      if (world.gapLeftMs > 0) {
        push(
          'waiting',
          `Waiting ${durationText(config.gapMs)} between items`,
          world.now + world.gapLeftMs,
        );
        continue;
      }
      if (world.startedToday >= world.dailyCap) {
        plan.pause = { reason: 'daily-cap', note: null };
        push('paused', PAUSE_TEXT['daily-cap'](name));
        continue;
      }
      const verdict = conditionVerdict(item, world);
      if (verdict.kind === 'met') {
        plan.start = item.id;
        push('waiting', 'Starting now');
      } else if (verdict.kind === 'wait') {
        push('waiting', verdict.reason);
      } else {
        const mode = effectiveFail(item, verdict.gate, config);
        const words = capitalise(verdict.reason);
        if (mode === 'wait') {
          push('waiting', verdict.gate ? words : `Waiting: ${verdict.reason}`);
        } else if (mode === 'pause') {
          plan.pause = { reason: 'condition', note: words };
          push('paused', `Paused: ${verdict.reason}`);
        } else {
          // skip: this item is over, and the next one is looked at with the same facts
          plan.over.push({ id: item.id, status: 'skipped', reason: `Skipped: ${verdict.reason}` });
          live = live.filter((other) => other.id !== item.id);
          return decide();
        }
      }
    }
  };
  decide();
  return plan;
}

/** When the next time-based change of this queue can happen (for the single timer), or null */
export function nextDueAt(
  items: readonly QueueItem[],
  world: Pick<World, 'now' | 'gapLeftMs'>,
): number | null {
  let next: number | null = null;
  const consider = (at: number | null): void => {
    if (at !== null && (next === null || at < next)) next = at;
  };
  for (const item of items) {
    consider(deadlineOf(item));
    const notBefore = item.conditions.notBefore;
    if (notBefore !== null && notBefore > world.now) consider(notBefore);
  }
  if (world.gapLeftMs > 0) consider(world.now + world.gapLeftMs);
  return next;
}

// An item that holds the line for a failure: a fix-up message ("only if it failed") catches a
// failed turn.
export const catchesFailure = (item: Pick<QueueItem, 'conditions'>): boolean =>
  item.conditions.prev === 'failed';
