import type { SessionHolder } from '@shared/sessionHandoff';
import { SESSION_AWAY, SESSION_OPEN_IN_CLAUDE, SESSION_OPEN_UNKNOWN } from '@shared/sessionHandoff';
import type { Scheduler } from '../agents/Scheduler';
import type { HolderOptions } from './liveRegistry';

export const YIELD_POLL_MS = 2000;

const OWN_ENTRYPOINTS: readonly string[] = ['sdk-cli'];

export interface SessionGuardDeps {
  registry?: { holderOf(sessionId: string, options?: HolderOptions): SessionHolder };
  scheduler: Scheduler;
  // The Claude Code session the agent would resume (null = none yet
  sessionIdOf: (agentId: string) => string | null;
  // The next turn is a copy (a new session): the original may be open elsewhere, it is not written
  // to.
  isForkPending: (agentId: string) => boolean;
  isBusy: (agentId: string) => boolean;
  onYield: (agentId: string) => void;
  loadAway: (agentId: string) => boolean;
  saveAway: (agentId: string, away: boolean) => void;
  // The agent's state shows (or stops showing) that it is away.
  onAwayChanged: (agentId: string, away: boolean) => void;
  pollMs?: number;
}

/** `held` = the refusal is the single-writer rule (another holder, or an unreadable registry) */
export type GuardCheck =
  { ok: true } | { ok: false; error: string; transient: boolean; held?: true };
export type TakeBackResult = { ok: true } | { ok: false; error: string; canCopy: boolean };

export class SessionGuard {
  private readonly away = new Set<string>();
  private readonly timers = new Map<string, unknown>();
  private disposed = false;

  constructor(private readonly deps: SessionGuardDeps) {}

  hydrate(agentId: string): boolean {
    let away: boolean;
    try {
      away = this.deps.loadAway(agentId);
    } catch {
      away = false;
    }
    if (away) this.away.add(agentId);
    return away;
  }

  isAway(agentId: string): boolean {
    return this.away.has(agentId);
  }

  setAway(agentId: string, away: boolean): void {
    if (away === this.away.has(agentId)) return;
    if (away) this.away.add(agentId);
    else this.away.delete(agentId);
    try {
      this.deps.saveAway(agentId, away);
    } catch {
      // the flag still holds for this run of Crew
    }
    this.deps.onAwayChanged(agentId, away);
  }

  holderOf(agentId: string, options?: HolderOptions): SessionHolder {
    const registry = this.deps.registry;
    if (!registry) return { state: 'free' };
    const sessionId = this.deps.sessionIdOf(agentId);
    if (sessionId === null) return { state: 'free' };
    return registry.holderOf(sessionId, options);
  }

  check(agentId: string): GuardCheck {
    if (this.away.has(agentId)) {
      // Away while the session is still held (or unreadable)
      const held = this.holderOf(agentId).state !== 'free';
      return held
        ? { ok: false, error: SESSION_AWAY, transient: true, held: true }
        : { ok: false, error: SESSION_AWAY, transient: false };
    }
    if (this.deps.isForkPending(agentId)) return { ok: true }; // a copy writes a new session, never the open one
    const holder = this.holderOf(agentId);
    if (holder.state === 'live') {
      return { ok: false, error: SESSION_OPEN_IN_CLAUDE, transient: true, held: true };
    }
    if (holder.state === 'unknown') {
      return { ok: false, error: SESSION_OPEN_UNKNOWN, transient: true, held: true };
    }
    return { ok: true };
  }

  takeBackIfFree(agentId: string): boolean {
    if (!this.away.has(agentId)) return true;
    if (this.holderOf(agentId).state !== 'free') return false;
    this.setAway(agentId, false);
    return true;
  }

  /** "Take back": the session must be free. Otherwise nothing changes and a copy is offered. */
  takeBack(agentId: string): TakeBackResult {
    if (!this.away.has(agentId)) return { ok: true };
    const holder = this.holderOf(agentId);
    if (holder.state === 'live') {
      return {
        ok: false,
        error:
          'Claude still has this session open. Close it there first, or make a copy to work on here.',
        canCopy: true,
      };
    }
    if (holder.state === 'unknown') {
      return { ok: false, error: SESSION_OPEN_UNKNOWN, canCopy: true };
    }
    this.setAway(agentId, false);
    return { ok: true };
  }

  watch(agentId: string): void {
    if (!this.deps.registry || this.disposed) return;
    this.unwatch(agentId);
    const tick = (): void => {
      this.timers.delete(agentId);
      if (this.disposed || !this.deps.isBusy(agentId)) return;
      // A copy's original is held on purpose; once the copy has its own id the check below is about
      // that id.
      if (!this.deps.isForkPending(agentId)) {
        const holder = this.holderOf(agentId, { ignoreEntrypoints: OWN_ENTRYPOINTS });
        if (holder.state === 'live') {
          this.deps.onYield(agentId);
          return;
        }
      }
      this.timers.set(
        agentId,
        this.deps.scheduler.setTimeout(tick, this.deps.pollMs ?? YIELD_POLL_MS),
      );
    };
    this.timers.set(
      agentId,
      this.deps.scheduler.setTimeout(tick, this.deps.pollMs ?? YIELD_POLL_MS),
    );
  }

  unwatch(agentId: string): void {
    const timer = this.timers.get(agentId);
    if (timer === undefined) return;
    this.deps.scheduler.clearTimeout(timer);
    this.timers.delete(agentId);
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers.values()) this.deps.scheduler.clearTimeout(timer);
    this.timers.clear();
  }
}
