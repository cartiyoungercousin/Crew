// Watches the agents' file writes and tells the user when two of them write the same file (B2).

import {
  CollisionDetector,
  type Collision,
  type CollisionChoice,
  type CollisionState,
} from '@shared/collisions';
import type { AgentEvent } from '@shared/events';
import type { SimpleResult } from '@shared/ipc';
import { resolveAgentPath } from '../handoffs/fileTracker';

const MAX_CHOICES = 50;

export interface MonitorAgent {
  workspacePath: string;
  /** Set when the agent works in a Crew worktree: the repository's main checkout */
  worktreeOf?: string;
}

export interface CollisionMonitorOptions {
  getAgent: (agentId: string) => MonitorAgent | undefined;
  onChanged: (state: CollisionState) => void;
  // Stop an agent (the existing Stop path).
  stopAgent: (agentId: string) => unknown;
  worktreeRootOf?: (workspacePath: string) => Promise<string | null>;
  now?: () => number;
  platform?: NodeJS.Platform;
}

export class CollisionMonitor {
  private readonly detector: CollisionDetector;
  private readonly choices: CollisionChoice[] = [];
  private readonly roots = new Map<string, string | null>();
  private readonly now: () => number;
  private readonly platform: NodeJS.Platform;
  private signature = '';

  constructor(private readonly options: CollisionMonitorOptions) {
    this.now = options.now ?? Date.now;
    this.platform = options.platform ?? process.platform;
    this.detector = new CollisionDetector({
      platform: this.platform === 'win32' ? 'win32' : 'posix',
    });
  }

  handleEvent(event: AgentEvent): void {
    if (event.type !== 'file_write') return;
    const agent = this.options.getAgent(event.agentId);
    if (!agent || event.payload.path === '') return;
    this.record(
      event.agentId,
      agent,
      resolveAgentPath(agent.workspacePath, event.payload.path, this.platform),
      event.ts,
    );
  }

  noteWrite(agentId: string, absPath: string): void {
    const agent = this.options.getAgent(agentId);
    if (!agent) return;
    this.record(agentId, agent, absPath, this.now());
  }

  list(): CollisionState {
    return { collisions: this.detector.active(this.now()), choices: [...this.choices] };
  }

  dismiss(collisionId: string): SimpleResult {
    if (!this.detector.dismiss(collisionId)) return { ok: false, error: 'That collision is gone.' };
    this.publish();
    return { ok: true };
  }

  pauseAgent(collisionId: string, agentId: string): SimpleResult {
    const collision = this.detector.get(collisionId);
    if (!collision) return { ok: false, error: 'That collision is gone.' };
    if (!collision.agents.includes(agentId)) {
      return { ok: false, error: 'That agent is not part of this collision.' };
    }
    this.options.stopAgent(agentId); // does not start anything
    this.detector.resolve(collisionId);
    this.publish();
    return { ok: true };
  }

  handFileTo(collisionId: string, agentId: string): SimpleResult {
    const collision = this.detector.get(collisionId);
    if (!collision) return { ok: false, error: 'That collision is gone.' };
    if (!collision.agents.includes(agentId)) {
      return { ok: false, error: 'That agent is not part of this collision.' };
    }
    this.choices.push({ collisionId, file: collision.file, agentId, ts: this.now() });
    if (this.choices.length > MAX_CHOICES) this.choices.shift();
    this.detector.resolve(collisionId);
    this.publish();
    return { ok: true };
  }

  agentsChanged(agentIds: readonly string[]): void {
    for (const id of new Set(this.detector.active().flatMap((c) => c.agents))) {
      if (!agentIds.includes(id)) this.detector.forgetAgent(id);
    }
    for (const key of [...this.roots.keys()]) this.roots.delete(key);
    this.publish();
  }

  private record(agentId: string, agent: MonitorAgent, path: string, ts: number): void {
    const found = this.detector.record({
      agentId,
      workspaceRoot: agent.workspacePath,
      ...(agent.worktreeOf ? { worktreeOf: agent.worktreeOf } : {}),
      ...this.worktreeRootFor(agent),
      path,
      ts,
    });
    if (found.length > 0 || this.signature !== this.currentSignature()) this.publish();
  }

  private worktreeRootFor(agent: MonitorAgent): { worktreeRoot?: string } {
    if (!agent.worktreeOf || !this.options.worktreeRootOf) return {};
    const known = this.roots.get(agent.workspacePath);
    if (known !== undefined) return known ? { worktreeRoot: known } : {};
    this.roots.set(agent.workspacePath, null); // looked up once; used from the next write on
    void this.options
      .worktreeRootOf(agent.workspacePath)
      .then((root) => this.roots.set(agent.workspacePath, root))
      .catch(() => undefined);
    return {};
  }

  private currentSignature(): string {
    return this.detector
      .active(this.now())
      .map((c: Collision) => c.id)
      .sort()
      .join('\n');
  }

  private publish(): void {
    this.signature = this.currentSignature();
    this.options.onChanged(this.list());
  }
}
