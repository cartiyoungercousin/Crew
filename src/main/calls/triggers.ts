import {
  notificationSeverity,
  type CallCategory,
  type CallFacts,
  type CallSettings,
  type CallSeverity,
} from '@shared/calls';
import type { Collision, CollisionState } from '@shared/collisions';
import type { AgentEvent } from '@shared/events';
import type { Scheduler } from '../agents/Scheduler';

export interface RaiseRequest {
  agentId: string;
  category: CallCategory;
  severity: CallSeverity;
  facts: Omit<CallFacts, 'name'>;
  /** Claude Code's own short note (attention calls only) */
  quote?: string;
  ref?: string;
  name?: string;
}

export interface ResolveRequest {
  agentId?: string;
  category: CallCategory;
  ref?: string;
}

export interface AgentInfo {
  id: string;
  name: string;
  adapter: string;
  engine?: string;
}

export interface TriggerHost {
  scheduler: Scheduler;
  now: () => number;
  settings: () => CallSettings;
  raise: (request: RaiseRequest) => void;
  resolve: (request: ResolveRequest) => void;
}

interface PendingApproval {
  agentId: string;
  toolUseId: string;
  tool: string;
  danger: boolean;
  timers: unknown[];
  raisedDanger: boolean;
}

const MINUTE_MS = 60_000;
const LIMIT_COOLDOWN_MS: Record<'warning' | 'rejected', number> = {
  warning: 30 * MINUTE_MS,
  rejected: 10 * MINUTE_MS,
};
const GUARD_COOLDOWN_MS = 2 * MINUTE_MS;
const MAX_REMEMBERED = 300;
const MAX_QUOTE = 140;

const clip = (text: string, max: number): string => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
};

const baseName = (path: string): string => {
  const trimmed = path.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return cut >= 0 ? trimmed.slice(cut + 1) || trimmed : trimmed;
};

function remember<K, V>(map: Map<K, V>, key: K, value: V): void {
  map.set(key, value);
  if (map.size > MAX_REMEMBERED) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export class CallTriggers {
  private readonly approvals = new Map<string, PendingApproval>();
  private readonly toolNames = new Map<string, string>();
  private readonly deniedTools = new Map<string, true>();
  private readonly failures = new Map<string, { tool: string; count: number }>();
  private readonly redTurn = new Map<string, string>();
  private readonly openTurns = new Set<string>();
  // agentId -> the prompt a watched session waits at (it rings once).
  private readonly waits = new Map<string, string>();
  private readonly notified = new Set<string>();
  private readonly cooldowns = new Map<string, number>();
  private readonly seenCollisions = new Set<string>();
  private agents = new Map<string, AgentInfo>();

  constructor(private readonly host: TriggerHost) {}

  /** Every agent event (index.ts forwards them) */
  handleEvent(event: AgentEvent): void {
    const id = event.agentId;
    // A yes in the terminal starts no new turn: the session simply goes on, and nobody waits any
    // more.
    if (
      (event.type === 'tool_start' || event.type === 'message_done') &&
      event.parentId === undefined &&
      this.notified.delete(id)
    )
      this.host.resolve({ agentId: id, category: 'attention' });
    switch (event.type) {
      case 'turn_start':
        if (event.parentId !== undefined) return;
        this.openTurns.add(id);
        this.redTurn.delete(id);
        // the user typed in the terminal: whatever it was waiting for is over
        this.host.resolve({ agentId: id, category: 'attention' });
        return;
      case 'turn_end':
        if (event.parentId !== undefined) return;
        this.openTurns.delete(id);
        this.waits.delete(id);
        this.clearApprovalsOf(id);
        this.host.resolve({ agentId: id, category: 'attention' });
        if (this.redTurn.get(id) === event.turnId && event.payload.reason === 'done') {
          this.host.raise({ agentId: id, category: 'testsRed', severity: 'important', facts: {} });
        }
        this.redTurn.delete(id);
        return;
      case 'tool_request':
        this.onToolRequest(event);
        return;
      case 'approval_resolved':
        this.onApprovalResolved(event.agentId, event.payload.requestId, event.payload.decision);
        return;
      case 'tool_start':
        remember(this.toolNames, event.payload.toolUseId, event.payload.tool);
        return;
      case 'tool_result':
        if (event.parentId === undefined) this.onToolResult(id, event.payload);
        return;
      case 'usage_limit': {
        const status = event.payload.status;
        if (!this.cooledDown(`limit|${id}|${status}`, LIMIT_COOLDOWN_MS[status])) return;
        this.host.raise({
          agentId: id,
          category: 'usageLimit',
          severity: status === 'rejected' ? 'critical' : 'important',
          facts: { limit: status },
        });
        return;
      }
      case 'guard_block':
        if (!this.cooledDown(`guard|${id}`, GUARD_COOLDOWN_MS)) return;
        this.host.raise({
          agentId: id,
          category: 'guardBlock',
          severity: 'important',
          facts: { tool: event.payload.tool },
        });
        return;
      case 'test_result':
        if (event.parentId !== undefined) return;
        if (event.payload.passed) {
          if (this.redTurn.get(id) === event.turnId) this.redTurn.delete(id);
        } else {
          this.redTurn.set(id, event.turnId);
        }
        return;
      case 'terminal_wait': {
        // A watched session stopped at its own prompt: ring for it, and stop ringing the moment it
        // moves on.
        const p = event.payload;
        if (!p.waiting) {
          this.waits.delete(id);
          this.host.resolve({ agentId: id, category: 'attention' });
          return;
        }
        if (this.waits.get(id) === p.waitId) return;
        this.waits.set(id, p.waitId);
        const engine = this.agents.get(id)?.engine;
        this.host.raise({
          agentId: id,
          category: 'attention',
          severity: 'important',
          facts: engine ? { engine } : {},
          quote: clip(p.text, MAX_QUOTE),
        });
        return;
      }
      case 'note': {
        // Only a note that Claude Code's own Notification hook made (it carries its type) is a
        // request for attention
        const type = event.payload.notificationType;
        if (type === undefined) return;
        this.notified.add(id);
        this.host.raise({
          agentId: id,
          category: 'attention',
          severity: notificationSeverity(type),
          facts: {},
          quote: clip(event.payload.text, MAX_QUOTE),
        });
        return;
      }
      default:
        return;
    }
  }

  agentsChanged(agents: readonly AgentInfo[]): void {
    const now = new Map(agents.map((a) => [a.id, a]));
    for (const [id, was] of this.agents) {
      if (now.has(id)) continue;
      const diedWorking = was.adapter === 'external' && this.openTurns.has(id);
      this.forget(id);
      if (diedWorking) {
        this.host.raise({
          agentId: id,
          category: 'sessionEnded',
          severity: 'important',
          facts: {},
          name: was.name,
        });
      }
    }
    this.agents = now;
  }

  /** The collision monitor's whole state: a new collision rings, one that is gone ends its call */
  collisionsChanged(state: CollisionState): void {
    const current = new Set<string>();
    for (const collision of state.collisions) {
      current.add(collision.id);
      if (this.seenCollisions.has(collision.id)) continue;
      this.seenCollisions.add(collision.id);
      this.raiseCollision(collision);
    }
    for (const id of [...this.seenCollisions]) {
      if (current.has(id)) continue;
      this.seenCollisions.delete(id);
      this.host.resolve({ category: 'collision', ref: id });
    }
  }

  dispose(): void {
    for (const id of [...this.approvals.keys()]) this.dropApproval(id);
  }

  private onToolRequest(event: AgentEvent & { type: 'tool_request' }): void {
    const p = event.payload;
    const settings = this.host.settings();
    const pending: PendingApproval = {
      agentId: event.agentId,
      toolUseId: p.toolUseId,
      tool: p.tool,
      danger: p.dangerReason !== undefined,
      timers: [],
      raisedDanger: false,
    };
    this.approvals.set(p.requestId, pending);
    const { scheduler } = this.host;
    if (pending.danger) {
      const minutes = settings['calls.dangerApprovalMinutes'];
      pending.timers.push(
        scheduler.setTimeout(() => {
          pending.raisedDanger = true;
          this.host.raise({
            agentId: pending.agentId,
            category: 'dangerApproval',
            severity: 'critical',
            facts: { tool: pending.tool, minutes },
            ref: p.requestId,
          });
        }, minutes * MINUTE_MS),
      );
    }
    const minutes = settings['calls.approvalMinutes'];
    pending.timers.push(
      scheduler.setTimeout(() => {
        // a risky request already rang once for this same wait
        if (pending.raisedDanger) return;
        this.host.raise({
          agentId: pending.agentId,
          category: 'slowApproval',
          severity: 'important',
          facts: { tool: pending.tool, minutes },
          ref: p.requestId,
        });
      }, minutes * MINUTE_MS),
    );
  }

  private onApprovalResolved(agentId: string, requestId: string, decision: string): void {
    const pending = this.approvals.get(requestId);
    if (pending && decision === 'deny') remember(this.deniedTools, pending.toolUseId, true);
    this.dropApproval(requestId);
    this.host.resolve({ agentId, category: 'dangerApproval', ref: requestId });
    this.host.resolve({ agentId, category: 'slowApproval', ref: requestId });
  }

  private onToolResult(agentId: string, result: { toolUseId: string; ok: boolean }): void {
    const tool = this.toolNames.get(result.toolUseId);
    this.toolNames.delete(result.toolUseId);
    if (result.ok) {
      this.failures.delete(agentId);
      this.host.resolve({ agentId, category: 'toolFailures' });
      return;
    }
    // A request the user denied, or one the guard stopped (no tool_start), did not fail on its own.
    if (this.deniedTools.delete(result.toolUseId) || tool === undefined) return;
    const was = this.failures.get(agentId);
    const count = was && was.tool === tool ? was.count + 1 : 1;
    const needed = this.host.settings()['calls.toolFailureCount'];
    if (count >= needed) {
      this.failures.set(agentId, { tool, count: 0 });
      this.host.raise({
        agentId,
        category: 'toolFailures',
        severity: 'important',
        facts: { tool, count },
      });
    } else {
      this.failures.set(agentId, { tool, count });
    }
  }

  private raiseCollision(collision: Collision): void {
    const [first, second] = collision.agents;
    this.host.raise({
      agentId: second,
      category: 'collision',
      severity: 'important',
      facts: {
        ...(this.agents.get(first) ? { other: this.agents.get(first)!.name } : {}),
        file: baseName(collision.file),
      },
      ref: collision.id,
    });
  }

  private dropApproval(requestId: string): void {
    const pending = this.approvals.get(requestId);
    if (!pending) return;
    for (const timer of pending.timers) this.host.scheduler.clearTimeout(timer);
    this.approvals.delete(requestId);
  }

  private clearApprovalsOf(agentId: string): void {
    for (const [requestId, pending] of [...this.approvals]) {
      if (pending.agentId === agentId) this.dropApproval(requestId);
    }
  }

  private forget(agentId: string): void {
    this.clearApprovalsOf(agentId);
    this.failures.delete(agentId);
    this.redTurn.delete(agentId);
    this.openTurns.delete(agentId);
    this.waits.delete(agentId);
    this.notified.delete(agentId);
    for (const key of [...this.cooldowns.keys()]) {
      if (key.split('|')[1] === agentId) this.cooldowns.delete(key);
    }
  }

  private cooledDown(key: string, ms: number): boolean {
    const now = this.host.now();
    const last = this.cooldowns.get(key);
    if (last !== undefined && now - last < ms) return false;
    this.cooldowns.set(key, now);
    return true;
  }
}
