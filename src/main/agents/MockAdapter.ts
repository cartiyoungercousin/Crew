// The scripted agent used for all visual work.

import type { AgentConfig } from '@shared/agent';
import type { ApprovalDecision, RawAgentEvent } from '@shared/events';
import type { AgentAdapter, EmitEvent } from './AgentAdapter';
import { classify } from '../approvals/policy';
import { SCRIPTS, pickScript, type Instr, type Script } from './mockScripts';
import { realScheduler, type Scheduler } from './Scheduler';

export class MockAdapter implements AgentAdapter {
  private script: Script | null = null;
  private turnId = '';
  private timer: unknown = null;
  private pendingRequestId: string | null = null;
  private counter = 0;

  // Tracked so stop() can tidy up a half-streamed reply or an open subagent.
  private streamed = '';
  private openSubagents: string[] = [];

  constructor(
    private readonly agent: AgentConfig,
    private readonly output: EmitEvent,
    private readonly scheduler: Scheduler = realScheduler,
  ) {}

  /** True while a turn is in progress (running or waiting for the user) */
  get running(): boolean {
    return this.script !== null;
  }

  send(input: { turnId: string; text: string }): void {
    if (this.script) throw new Error('MockAdapter is already running a turn');
    this.turnId = input.turnId;
    this.streamed = '';
    this.openSubagents = [];
    this.pendingRequestId = null;
    const name = pickScript(input.text);
    this.script = SCRIPTS[name]({
      workspace: this.agent.workspacePath,
      text: input.text,
      nextToolUseId: () => `tool-${++this.counter}`,
    });
    this.pump(undefined);
  }

  approve(requestId: string, decision: ApprovalDecision): void {
    if (!this.script || this.pendingRequestId !== requestId) return; // not waiting for this
    this.pendingRequestId = null;
    this.emit({ type: 'approval_resolved', payload: { requestId, decision } });
    this.pump(decision);
  }

  stop(): void {
    if (!this.script) return;
    this.cancel();
    if (this.streamed) this.emit({ type: 'message_done', payload: { text: this.streamed } });
    for (const subagentId of this.openSubagents) {
      this.emit({ type: 'subagent_end', payload: { subagentId, ok: false } });
    }
    this.emit({ type: 'turn_end', payload: { reason: 'stopped' } });
    this.finish();
  }

  dispose(): void {
    this.cancel();
    this.finish();
  }

  /** Run the script until it needs to wait, blocks on an approval, or ends */
  private pump(resume: ApprovalDecision | undefined): void {
    const script = this.script;
    if (!script) return;
    try {
      let step = script.next(resume);
      while (!step.done) {
        const instr: Instr = step.value;
        if (instr.op === 'wait') {
          this.timer = this.scheduler.setTimeout(() => {
            this.timer = null;
            this.pump(undefined);
          }, instr.ms);
          return;
        }
        if (instr.op === 'approval') {
          this.pendingRequestId = `${this.agent.id}:${this.turnId}:req-${++this.counter}`;
          // The mock asks the same policy the real agent does, so its cards look the same.
          const verdict = classify(
            instr.tool,
            instr.kind === 'command' ? { command: instr.target } : { file_path: instr.target },
            this.agent.workspacePath,
          );
          this.emit({
            type: 'tool_request',
            payload: {
              requestId: this.pendingRequestId,
              toolUseId: instr.toolUseId,
              tool: instr.tool,
              kind: instr.kind,
              target: instr.target,
              workspace: this.agent.workspacePath,
              alwaysAllowKey: verdict.alwaysAllowKey,
              ...(verdict.reason !== undefined ? { dangerReason: verdict.reason } : {}),
            },
          });
          return; // blocked until approve() (or stop())
        }
        this.emitRaw(instr.build({ agentId: this.agent.id, turnId: this.turnId }));
        if (this.script !== script) return; // a listener stopped us mid-emit
        step = script.next(undefined);
      }
      this.finish();
    } catch (error) {
      this.cancel();
      this.emit({
        type: 'error',
        payload: { message: error instanceof Error ? error.message : String(error) },
      });
      this.emit({ type: 'turn_end', payload: { reason: 'error' } });
      this.finish();
    }
  }

  private emit(event: Pick<RawAgentEvent, 'type' | 'payload'>): void {
    this.emitRaw({ agentId: this.agent.id, turnId: this.turnId, ...event } as RawAgentEvent);
  }

  private emitRaw(event: RawAgentEvent): void {
    if (event.type === 'message_delta' && !event.parentId) this.streamed += event.payload.text;
    if (event.type === 'message_done' && !event.parentId) this.streamed = '';
    if (event.type === 'subagent_start') this.openSubagents.push(event.payload.subagentId);
    if (event.type === 'subagent_end') {
      this.openSubagents = this.openSubagents.filter((id) => id !== event.payload.subagentId);
    }
    this.output(event);
  }

  private cancel(): void {
    if (this.timer !== null) this.scheduler.clearTimeout(this.timer);
    this.timer = null;
    this.pendingRequestId = null;
  }

  private finish(): void {
    this.script?.return();
    this.script = null;
    this.streamed = '';
    this.openSubagents = [];
  }
}
