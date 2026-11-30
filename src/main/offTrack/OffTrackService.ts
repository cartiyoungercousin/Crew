// Off-track alerts, in main

import type { AgentState } from '@shared/agent';
import type { AgentEvent } from '@shared/events';
import {
  OffTrackTracker,
  type OffTrackAlert,
  type OffTrackContext,
  type OffTrackFinding,
} from '@shared/offTrack';
import { OFF_TRACK_TICK_MS, TOKEN_RATE_MIN_TURNS } from '@shared/offTrackConfig';

export const DISMISS_MEMORY_MS = 2 * 60_000;

export interface OffTrackServiceOptions {
  now?: () => number;
  /** The "Flag agents that look off track" setting. Off: nothing is followed and the list is empty. */
  isEnabled: () => boolean;
  /** The agent's current state (undefined when it is gone) */
  getAgent: (agentId: string) => AgentState | undefined;
  stall?: { quietMs?: number; toolMs?: number };
  // How often to look again for stalls (a live check shortens it; index.ts passes it only in a dev
  // build)
  tickMs?: number;
  // The list of alerts changed (the windows are told).
  onChanged: (alerts: OffTrackAlert[]) => void;
}

interface Episode {
  finding: OffTrackFinding;
  dismissed: boolean;
  // When its pattern stopped (the episode is forgotten DISMISS_MEMORY_MS later); undefined while it
  // lasts
  goneAt?: number;
}

interface Subject {
  key: string;
  agentId: string;
  helperId?: string;
  tracker: OffTrackTracker;
  episodes: Map<string, Episode>;
}

// Which alert an agent shows when several things look off: the clearest first.
const PRIORITY: Record<OffTrackFinding['kind'], number> = {
  failing: 0,
  circles: 1,
  tokens: 2,
  stalled: 3,
};

const subjectKey = (agentId: string, helperId?: string): string =>
  helperId === undefined ? agentId : `${agentId}::${helperId}`;

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

const clip = (text: string, max: number): string => {
  const c = text.replace(/\s+/g, ' ').trim();
  return c.length <= max ? c : `${c.slice(0, max - 1).trimEnd()}…`;
};

export class OffTrackService {
  private readonly subjects = new Map<string, Subject>();
  private readonly now: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastJson = '[]';
  private current: OffTrackAlert[] = [];

  constructor(private readonly options: OffTrackServiceOptions) {
    this.now = options.now ?? Date.now;
  }

  // Start the timer that looks again for stalls. Idempotent.
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), this.options.tickMs ?? OFF_TRACK_TICK_MS);
    this.timer.unref?.();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.subjects.clear();
  }

  list(): OffTrackAlert[] {
    return this.current;
  }

  /** Every agent event (the same stream the timeline and the call service read) */
  handleEvent(event: AgentEvent): void {
    if (!this.options.isEnabled()) return;
    if (!this.options.getAgent(event.agentId)) return;
    const subject = this.subjectFor(event.agentId, event.parentId);
    subject.tracker.observe(event);
    // a turn that ended or began changes what is wanted; any other event may complete a pattern
    this.refresh(subject);
    this.publish();
  }

  agentsChanged(ids: readonly string[]): void {
    const alive = new Set(ids);
    let changed = false;
    for (const [key, subject] of this.subjects) {
      if (!alive.has(subject.agentId)) {
        this.subjects.delete(key);
        changed = true;
      }
    }
    if (changed) this.publish();
  }

  /** the setting changed: switching it off clears the list at once */
  settingsChanged(): void {
    if (!this.options.isEnabled()) this.subjects.clear();
    this.publish();
  }

  dismiss(alertId: string): boolean {
    for (const subject of this.subjects.values()) {
      for (const [key, episode] of subject.episodes) {
        if (`${subject.key}|${key}` !== alertId) continue;
        episode.dismissed = true;
        this.publish();
        return true;
      }
    }
    return false;
  }

  tick(): void {
    if (!this.options.isEnabled()) {
      this.publish();
      return;
    }
    for (const subject of [...this.subjects.values()]) this.refresh(subject);
    this.publish();
  }

  private subjectFor(agentId: string, helperId?: string): Subject {
    const key = subjectKey(agentId, helperId);
    let subject = this.subjects.get(key);
    if (!subject) {
      subject = {
        key,
        agentId,
        ...(helperId !== undefined ? { helperId } : {}),
        tracker: new OffTrackTracker(),
        episodes: new Map(),
      };
      this.subjects.set(key, subject);
    }
    return subject;
  }

  // What the usual token rate of a room is: the median of its agents' finished turns, when there
  // are enough
  private roomRate(workspace: string): number | null {
    const rates: number[] = [];
    for (const s of this.subjects.values()) {
      if (s.helperId !== undefined) continue;
      if (this.options.getAgent(s.agentId)?.config.workspacePath !== workspace) continue;
      rates.push(...s.tracker.turnRates);
    }
    return rates.length >= TOKEN_RATE_MIN_TURNS ? median(rates) : null;
  }

  private contextFor(subject: Subject, agent: AgentState): OffTrackContext {
    const lead = subject.helperId === undefined;
    return {
      now: this.now(),
      busy: lead ? agent.busy : true,
      waitingForOwner: agent.pendingApprovals.length > 0 || agent.visual === 'needs_approval',
      usageLimited: agent.limit?.status === 'rejected',
      compacting: agent.compacting,
      helpersRunning: lead ? agent.subagents.length : 0,
      backgroundCommands: lead ? (agent.config.external?.background?.length ?? 0) : 0,
      typicalRatePerMin: this.roomRate(agent.config.workspacePath),
      ...(this.options.stall?.quietMs !== undefined
        ? { stallQuietMs: this.options.stall.quietMs }
        : {}),
      ...(this.options.stall?.toolMs !== undefined
        ? { stallToolMs: this.options.stall.toolMs }
        : {}),
    };
  }

  private refresh(subject: Subject): void {
    const agent = this.options.getAgent(subject.agentId);
    const now = this.now();
    let findings: OffTrackFinding[] = [];
    if (agent) {
      const helper =
        subject.helperId === undefined
          ? null
          : (agent.subagents.find((s) => s.id === subject.helperId) ?? null);
      // a helper that is not running any more is finished
      if (subject.helperId === undefined || helper !== null) {
        findings = subject.tracker.evaluate(this.contextFor(subject, agent));
        // a helper's own tool results are only seen when hooks report them
        if (subject.helperId !== undefined) {
          findings = findings.filter((f) => f.kind === 'failing' || f.kind === 'circles');
        }
      }
    }
    const seen = new Set<string>();
    for (const finding of findings) {
      seen.add(finding.key);
      const had = subject.episodes.get(finding.key);
      if (had) {
        had.finding = finding;
        delete had.goneAt;
      } else subject.episodes.set(finding.key, { finding, dismissed: false });
    }
    for (const [key, episode] of subject.episodes) {
      if (seen.has(key)) continue;
      episode.goneAt ??= now;
      if (now - episode.goneAt > DISMISS_MEMORY_MS) subject.episodes.delete(key);
    }
  }

  // build the list from the live episodes: one alert per agent or helper, the most telling that is
  // not dismissed
  private publish(): void {
    const alerts: OffTrackAlert[] = [];
    if (this.options.isEnabled()) {
      for (const subject of this.subjects.values()) {
        const agent = this.options.getAgent(subject.agentId);
        if (!agent) continue;
        const live = [...subject.episodes.entries()]
          .filter(([, e]) => e.goneAt === undefined && !e.dismissed)
          .sort(
            ([, a], [, b]) =>
              PRIORITY[a.finding.kind] - PRIORITY[b.finding.kind] ||
              a.finding.since - b.finding.since,
          );
        const first = live[0];
        if (!first) continue;
        const [key, episode] = first;
        const helper =
          subject.helperId === undefined
            ? null
            : agent.subagents.find((s) => s.id === subject.helperId);
        if (subject.helperId !== undefined && !helper) continue;
        alerts.push({
          id: `${subject.key}|${key}`,
          agentId: subject.agentId,
          ...(subject.helperId !== undefined ? { helperId: subject.helperId } : {}),
          kind: episode.finding.kind,
          reason: helper
            ? `Helper “${clip(helper.description, 36)}”: ${episode.finding.reason}`
            : episode.finding.reason,
          since: episode.finding.since,
        });
      }
    }
    const json = JSON.stringify(alerts);
    if (json === this.lastJson) return;
    this.lastJson = json;
    this.current = alerts;
    this.options.onChanged(alerts);
  }
}
