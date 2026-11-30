// The Modules view's live data: who is doing what right now, what waits for the user, the queue.

import { useSyncExternalStore } from 'react';
import { type VisualState } from '@shared/agent';
import {
  approvalsAnsweredToday,
  buildDashboard,
  startOfDay,
  type DashStatus,
  type NeedsItem,
} from '@shared/dashboard';
import type { HelperRow } from '@shared/helpers';
import { engineLabel } from '@shared/engines';
import { isFinished, type QueueStatus } from '@shared/queue/types';
import { agentStore } from '../../../../../shared/agentStore';
import { sliceWhole } from '../../../../../shared/copy';
import { offTrackStore } from '../../../../../shared/offTrackStore';
import { queueStore } from '../../../../../shared/queueStore';
import { subscribeLocalDay } from '../../../../../shared/localDay';
import { roomStore } from '../../../../../shared/roomStores';
import { timelineStore } from '../../../../../shared/timelineStore';
import { reviewStore } from '../../../../../shared/utilityStores';
import { observedClocks, startAgentClocks } from '../../agentClocks';

/** The longest the page waits between two looks at the stores */
export const LIVE_MIN_MS = 1000;

export interface FleetRow {
  id: string;
  name: string;
  color: string;
  terminal: boolean;
  roomId: string | null;
  roomName: string;
  engine: string;
  model: string | null;
  status: DashStatus;
  statusText: string;
  visual: VisualState;
  activity: string;
  // when it entered this status (null when nothing remembers).
  since: number | null;
  turnStartedAt: number | null;
  steps: { done: number; total: number } | null;
  turnsToday: number;
  bucket: 0 | 1 | 2;
  /** Its helpers (subagents), running ones first */
  helpers: readonly HelperRow[];
}

export interface FleetCounts {
  agents: number;
  working: number;
  waiting: number;
  errors: number;
  idle: number;
}

export interface FleetSlice {
  rows: readonly FleetRow[];
  counts: FleetCounts;
}

export interface NeedsSlice {
  items: readonly NeedsItem[];
  allQuiet: boolean;
  // Requests the user allowed or denied today, from the timeline (`atLeast`: the log was full).
  answered: { count: number; atLeast: boolean };
}

export interface ProjectLive {
  id: string;
  name: string;
  kind: 'room' | 'sessions';
  folder: string | null;
  agents: number;
  working: number;
  needsYou: number;
  engines: readonly string[];
  agentIds: readonly string[];
}

export interface QueueRow {
  id: string;
  agentId: string;
  agentName: string;
  color: string;
  text: string;
  status: QueueStatus;
  reason: string;
  createdAt: number;
  pinned: boolean;
}

export interface QueueSlice {
  rows: readonly QueueRow[];
  /** Messages waiting in the whole app, turns the queue started today, and the day's cap */
  waiting: number;
  startedToday: number;
  cap: number;
  byAgent: ReadonlyMap<string, number>;
}

export interface AgentInfo {
  name: string;
  color: string;
  engine: string;
  terminal: boolean;
}

export interface ContextRow {
  id: string;
  name: string;
  percent: number;
  label: string;
  level: 'ok' | 'warn' | 'high';
}

// the latest plan-limit event an agent reported (a warning, or a rejection), with who said it.
export interface LimitSeen {
  status: 'warning' | 'rejected';
  /** When the tool said the limit resets (ms since epoch), when it said */
  resetsAt: number | null;
  ts: number;
  agentName: string;
}

export interface UsageLive {
  contexts: readonly ContextRow[];
  limit: LimitSeen | null;
}

export interface LiveModel {
  ready: boolean;
  fleet: FleetSlice;
  needs: NeedsSlice;
  projects: readonly ProjectLive[];
  queue: QueueSlice;
  usage: UsageLive;
  directory: ReadonlyMap<string, AgentInfo>;
}

const EMPTY: LiveModel = {
  ready: false,
  fleet: { rows: [], counts: { agents: 0, working: 0, waiting: 0, errors: 0, idle: 0 } },
  needs: { items: [], allQuiet: true, answered: { count: 0, atLeast: false } },
  projects: [],
  queue: { rows: [], waiting: 0, startedToday: 0, cap: 0, byAgent: new Map() },
  usage: { contexts: [], limit: null },
  directory: new Map(),
};

let model: LiveModel = EMPTY;
const listeners = new Set<() => void>();
let users = 0;
let timer = 0;
let lastRun = 0;
let offs: (() => void)[] = [];
// The signature of each slice as last published (a slice is kept as it was while its signature is
// the same).
const sigs = { fleet: '', needs: '', projects: '', queue: '', directory: '', usage: '' };

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${sliceWhole(flat, max - 1).trimEnd()}…`;
};

function run(): void {
  timer = 0;
  lastRun = Date.now();
  const agents = agentStore.getSnapshot();
  const rooms = roomStore.getSnapshot();
  const dashboard = buildDashboard({
    agents,
    rooms,
    timeline: timelineStore.getSnapshot(),
    reviews: reviewStore.getSnapshot(),
    observed: observedClocks(),
    offTrack: offTrackStore.getSnapshot(),
    dayStart: new Date().setHours(0, 0, 0, 0),
  });

  // ---- the fleet: one row per agent, in the List view's order
  const rows: FleetRow[] = [];
  for (const group of dashboard.groups) {
    for (const r of group.rows) {
      rows.push({
        id: r.agentId,
        name: r.name,
        color: r.color,
        terminal: r.terminal,
        roomId: r.roomId,
        roomName: r.roomName,
        engine: r.engine,
        model: r.model,
        status: r.status,
        statusText: r.statusText,
        visual: r.visual,
        activity: r.activity,
        since: r.timing.stateSince,
        turnStartedAt: r.timing.turnStartedAt,
        steps: r.steps ? { done: r.steps.done, total: r.steps.total } : null,
        turnsToday: r.turnsToday.count,
        bucket: r.bucket,
        helpers: r.helpers,
      });
    }
  }
  rows.sort((a, b) => a.bucket - b.bucket);
  const fleetSig = rows
    .map((r) =>
      [
        r.id,
        r.name,
        r.color,
        r.roomId,
        r.roomName,
        r.engine,
        r.model,
        r.status,
        r.visual,
        r.activity,
        r.since,
        r.turnStartedAt,
        r.steps?.done,
        r.steps?.total,
        r.turnsToday,
        JSON.stringify(r.helpers),
      ].join('|'),
    )
    .join('\n');

  // ---- what needs the user
  const allQuiet =
    dashboard.summary.working === 0 &&
    dashboard.summary.waiting === 0 &&
    dashboard.summary.errors === 0;
  const answered = approvalsAnsweredToday(timelineStore.getSnapshot(), startOfDay(Date.now()));
  const needsSig = `${allQuiet}|${answered.count}|${answered.atLeast}\n${dashboard.needs
    .map((n) => `${n.id}|${n.since}|${n.summary}|${n.danger ?? ''}|${n.name}`)
    .join('\n')}`;

  // ---- the projects (the live half of each card: the numbers of turns come from the history)
  const projects: ProjectLive[] = dashboard.groups.map((g) => ({
    id: g.id,
    name: g.name,
    kind: g.kind,
    folder: g.folder,
    agents: g.counts.agents,
    working: g.counts.working,
    needsYou: g.counts.needsYou,
    engines: [...new Set(g.rows.map((r) => r.engine).filter((e) => e !== ''))],
    agentIds: g.rows.map((r) => r.agentId),
  }));
  const projectsSig = JSON.stringify(projects);

  // ---- who is who (for the leaderboards' names and colours)
  const directory = new Map<string, AgentInfo>();
  for (const a of agents) {
    directory.set(a.config.id, {
      name: a.config.name,
      color: a.config.color,
      engine: engineLabel(a.config),
      terminal: a.config.adapter === 'external',
    });
  }
  const directorySig = JSON.stringify([...directory]);

  // ---- the queue
  const snapshot = queueStore.get();
  const names = new Map(agents.map((a) => [a.config.id, a.config]));
  const queueRows: QueueRow[] = [];
  const byAgent = new Map<string, number>();
  for (const view of snapshot.agents) {
    const cfg = names.get(view.agentId);
    for (const item of view.items) {
      if (isFinished(item.status)) continue;
      if (item.status !== 'running')
        byAgent.set(view.agentId, (byAgent.get(view.agentId) ?? 0) + 1);
      queueRows.push({
        id: item.id,
        agentId: view.agentId,
        agentName: cfg?.name ?? 'Removed agent',
        color: cfg?.color ?? '',
        text: clip(item.text, 120),
        status: item.status,
        reason: item.reason,
        createdAt: item.createdAt,
        pinned: item.pinned,
      });
    }
  }
  queueRows.sort(
    (a, b) =>
      Number(b.status === 'running') - Number(a.status === 'running') || a.createdAt - b.createdAt,
  );
  const queueSig = `${snapshot.today.started}|${snapshot.today.cap}|${JSON.stringify(queueRows)}`;

  // ---- the fullest contexts and the latest limit event (for the cache and usage panels)
  const contexts: ContextRow[] = [];
  for (const group of dashboard.groups)
    for (const r of group.rows)
      if (r.context)
        contexts.push({
          id: r.agentId,
          name: r.name,
          percent: r.context.percent,
          label: r.context.label,
          level: r.context.level,
        });
  contexts.sort((a, b) => b.percent - a.percent || a.name.localeCompare(b.name));
  let limit: LimitSeen | null = null;
  for (const a of agents) {
    const l = a.limit;
    if (!l || (limit !== null && l.ts <= limit.ts)) continue;
    limit = {
      status: l.status,
      resetsAt: l.resetsAt ?? null,
      ts: l.ts,
      agentName: a.config.name,
    };
  }
  const usageLive: UsageLive = { contexts: contexts.slice(0, 5), limit };
  const usageSig = JSON.stringify(usageLive);

  const s = dashboard.summary;
  const next: LiveModel = {
    ready: true,
    fleet:
      fleetSig === sigs.fleet
        ? model.fleet
        : {
            rows,
            counts: {
              agents: s.agents,
              working: s.working,
              waiting: s.waiting,
              errors: s.errors,
              idle: s.resting,
            },
          },
    needs:
      needsSig === sigs.needs
        ? model.needs
        : {
            items: dashboard.needs,
            allQuiet,
            answered,
          },
    projects: projectsSig === sigs.projects ? model.projects : projects,
    usage: usageSig === sigs.usage ? model.usage : usageLive,
    directory: directorySig === sigs.directory ? model.directory : directory,
    queue:
      queueSig === sigs.queue
        ? model.queue
        : {
            rows: queueRows,
            waiting: queueRows.filter((r) => r.status !== 'running').length,
            startedToday: snapshot.today.started,
            cap: snapshot.today.cap,
            byAgent,
          },
  };
  sigs.fleet = fleetSig;
  sigs.needs = needsSig;
  sigs.projects = projectsSig;
  sigs.queue = queueSig;
  sigs.directory = directorySig;
  sigs.usage = usageSig;
  // the fleet's counts can change with no row signature change only if rows did
  if (
    model.ready &&
    next.fleet === model.fleet &&
    next.needs === model.needs &&
    next.projects === model.projects &&
    next.directory === model.directory &&
    next.usage === model.usage &&
    next.queue === model.queue
  ) {
    return;
  }
  model = next;
  for (const l of listeners) l();
}

function schedule(): void {
  if (timer !== 0) return;
  timer = window.setTimeout(run, Math.max(0, lastRun + LIVE_MIN_MS - Date.now()));
}

export function retainLive(): () => void {
  users += 1;
  if (users === 1) {
    startAgentClocks();
    agentStore.start();
    timelineStore.start();
    roomStore.start();
    reviewStore.start();
    queueStore.start();
    offTrackStore.start();
    offs = [
      offTrackStore.subscribe(schedule),
      agentStore.subscribe(schedule),
      timelineStore.subscribe(schedule),
      roomStore.subscribe(schedule),
      reviewStore.subscribe(schedule),
      queueStore.subscribe(schedule),
      subscribeLocalDay(schedule),
    ];
    lastRun = 0;
    schedule();
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    users -= 1;
    if (users === 0) {
      for (const off of offs) off();
      offs = [];
      window.clearTimeout(timer);
      timer = 0;
    }
  };
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useFleet = (): FleetSlice => useSyncExternalStore(subscribe, () => model.fleet);
export const useNeeds = (): NeedsSlice => useSyncExternalStore(subscribe, () => model.needs);
export const useProjectsLive = (): readonly ProjectLive[] =>
  useSyncExternalStore(subscribe, () => model.projects);
export const useQueueSlice = (): QueueSlice => useSyncExternalStore(subscribe, () => model.queue);
export const useUsageLive = (): UsageLive => useSyncExternalStore(subscribe, () => model.usage);
export const useDirectory = (): ReadonlyMap<string, AgentInfo> =>
  useSyncExternalStore(subscribe, () => model.directory);
export const useQueueActive = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => model.queue.rows.length > 0 || model.queue.startedToday > 0,
  );
export const useLiveReady = (): boolean => useSyncExternalStore(subscribe, () => model.ready);

export function liveModelForTest(): LiveModel {
  return model;
}
