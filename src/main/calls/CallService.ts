import {
  CATEGORY_SETTING,
  CATEGORY_SHORT,
  callText,
  type Call,
  type CallCategory,
  type CallSettings,
  type CallSeverity,
  type CallsState,
} from '@shared/calls';
import type { CollisionState } from '@shared/collisions';
import type { AgentEvent } from '@shared/events';
import type { SimpleResult } from '@shared/ipc';
import { inQuietHours } from '@shared/workflowArming';
import type { Scheduler } from '../agents/Scheduler';
import { CallQueue, type CallQueueEvent } from './callQueue';
import { CallTriggers, type AgentInfo, type RaiseRequest, type ResolveRequest } from './triggers';

// One line for the timeline: no agent name (the list shows it), a short fixed sentence.
export interface CallLogLine {
  agentId: string;
  tone: 'neutral' | 'good' | 'warn' | 'bad';
  text: string;
}

export interface CallServiceOptions {
  scheduler: Scheduler;
  now?: () => number;
  settings: () => CallSettings;
  // the agent's name and kind, or undefined when there is no such agent.
  getAgent: (agentId: string) => { name: string; adapter: string } | undefined;
  onChanged: (state: CallsState) => void;
  log?: (line: CallLogLine) => void;
  /** The user answered: the window comes forward and shows the right thing */
  onAnswer?: (call: Call) => void;
  notify?: (call: Call) => (() => void) | void;
}

const severityTone = (severity: CallSeverity): CallLogLine['tone'] =>
  severity === 'critical' ? 'bad' : severity === 'important' ? 'warn' : 'neutral';

export class CallService {
  private readonly queue: CallQueue;
  private readonly triggers: CallTriggers;
  private readonly closers = new Map<string, () => void>();
  private readonly now: () => number;

  constructor(private readonly options: CallServiceOptions) {
    this.now = options.now ?? Date.now;
    this.queue = new CallQueue({
      scheduler: options.scheduler,
      now: this.now,
      allows: (severity) => this.allows(severity),
      onChanged: options.onChanged,
      onEvent: (event) => this.onQueueEvent(event),
    });
    this.triggers = new CallTriggers({
      scheduler: options.scheduler,
      now: this.now,
      settings: options.settings,
      raise: (request) => this.raise(request),
      resolve: (request) => this.resolve(request),
    });
  }

  state(): CallsState {
    return this.queue.state();
  }

  /** Every agent event (index.ts forwards them, like the narrator and the timeline) */
  handleEvent(event: AgentEvent): void {
    this.triggers.handleEvent(event);
  }

  agentsChanged(agents: readonly AgentInfo[]): void {
    const ids = new Set(agents.map((a) => a.id));
    // Calls about agents that left end, except the one that says a session ended (that agent is
    // gone by design).
    for (const call of [this.state().ringing, ...this.state().queue]) {
      if (call && !ids.has(call.agentId)) this.queue.forgetAgent(call.agentId, ['sessionEnded']);
    }
    this.triggers.agentsChanged(agents);
  }

  /** The collision monitor's state changed */
  collisionsChanged(state: CollisionState): void {
    this.triggers.collisionsChanged(state);
  }

  answer(callId: string): SimpleResult {
    const call = this.queue.answer(callId);
    if (!call) return { ok: false, error: 'That call is over.' };
    this.options.onAnswer?.(call);
    return { ok: true };
  }

  snooze(callId: string): SimpleResult {
    return this.queue.snooze(callId) ? { ok: true } : { ok: false, error: 'That call is over.' };
  }

  dismiss(callId: string): SimpleResult {
    return this.queue.dismiss(callId) ? { ok: true } : { ok: false, error: 'That call is over.' };
  }

  ringForDev(agentId: string, category: CallCategory): SimpleResult {
    const agent = this.options.getAgent(agentId);
    if (!agent) return { ok: false, error: 'No such agent.' };
    const severity: CallSeverity =
      category === 'dangerApproval' ? 'critical' : category === 'attention' ? 'info' : 'important';
    this.raise({
      agentId,
      category,
      severity,
      facts: { tool: 'Bash', minutes: 2, count: 3, file: 'app.ts', limit: 'rejected' },
      ...(category === 'attention' ? { quote: 'Claude needs your permission to use Bash' } : {}),
    });
    return { ok: true };
  }

  dispose(): void {
    this.triggers.dispose();
    this.queue.dispose();
    for (const close of this.closers.values()) close();
    this.closers.clear();
  }

  /** do not disturb: between the two hours only critical calls ring, and only if the user allows it */
  private allows(severity: CallSeverity): boolean {
    const s = this.options.settings();
    if (!s['calls.dnd']) return true;
    const quiet = inQuietHours({ start: s['calls.dndStart'], end: s['calls.dndEnd'] }, this.now());
    if (!quiet) return true;
    return severity === 'critical' && s['calls.dndAllowCritical'];
  }

  private raise(request: RaiseRequest): void {
    const settings = this.options.settings();
    if (!settings[CATEGORY_SETTING[request.category]]) return;
    const name = request.name ?? this.options.getAgent(request.agentId)?.name;
    if (name === undefined) return; // no such agent (anymore): nobody to ring about
    this.queue.add({
      agentId: request.agentId,
      agentName: name,
      category: request.category,
      severity: request.severity,
      text: callText(request.category, { name, ...request.facts }),
      ...(request.quote ? { quote: request.quote } : {}),
      ...(request.ref !== undefined ? { ref: request.ref } : {}),
      since: this.now(),
    });
  }

  private resolve(request: ResolveRequest): void {
    this.queue.resolveWhere(
      (c) =>
        c.category === request.category &&
        (request.agentId === undefined || c.agentId === request.agentId) &&
        (request.ref === undefined || c.ref === request.ref),
    );
  }

  private onQueueEvent(event: CallQueueEvent): void {
    const { call } = event;
    if (event.kind === 'ring') {
      this.log(call, severityTone(call.severity), `Called you: ${CATEGORY_SHORT[call.category]}`);
      const s = this.options.settings();
      if (call.severity === 'critical' && s['calls.osNotifications']) {
        const close = this.options.notify?.(call);
        if (close) this.closers.set(call.id, close);
      }
      return;
    }
    this.closers.get(call.id)?.();
    this.closers.delete(call.id);
    const what = CATEGORY_SHORT[call.category];
    if (event.kind === 'answer') this.log(call, 'neutral', `You answered the call: ${what}`);
    else if (event.kind === 'snooze')
      this.log(call, 'neutral', `You snoozed the call for 15 minutes: ${what}`);
    else if (event.kind === 'dismiss') this.log(call, 'neutral', `You dismissed the call: ${what}`);
  }

  private log(call: Call, tone: CallLogLine['tone'], text: string): void {
    try {
      this.options.log?.({ agentId: call.agentId, tone, text });
    } catch {
      // the timeline is a convenience
    }
  }
}
