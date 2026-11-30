// A small script for building agent event sequences by hand

import type {
  AgentEvent,
  AgentEventPayloads,
  AgentEventType,
  ApprovalDecision,
  ToolKind,
  TurnEndReason,
} from './events';

export class EventScript {
  readonly events: AgentEvent[] = [];
  private seq = 0;
  private reqs = 0;
  private tools = 0;
  now: number;

  constructor(
    readonly agentId = 'agent-1',
    readonly turnId = 'turn-1',
    start = 1_000_000,
  ) {
    this.now = start;
  }

  wait(ms: number): this {
    this.now += ms;
    return this;
  }

  push<K extends AgentEventType>(
    type: K,
    payload: AgentEventPayloads[K],
    parentId?: string,
  ): AgentEvent {
    const event = {
      seq: ++this.seq,
      agentId: this.agentId,
      turnId: this.turnId,
      ts: this.now,
      type,
      payload,
      ...(parentId !== undefined ? { parentId } : {}),
    } as AgentEvent;
    this.events.push(event);
    return event;
  }

  nextToolId(): string {
    return `tool-${++this.tools}`;
  }

  start(message: string): this {
    this.push('turn_start', { userMessage: message });
    return this;
  }

  /** A tool call that takes `ms` and then reports back. Returns its tool_use id. */
  tool(
    tool: string,
    kind: ToolKind,
    target: string | undefined,
    options: {
      ms?: number;
      ok?: boolean;
      error?: string;
      parent?: string;
      id?: string;
      output?: string;
    } = {},
  ): string {
    const id = options.id ?? this.nextToolId();
    this.push(
      'tool_start',
      { toolUseId: id, tool, kind, ...(target !== undefined ? { target } : {}) },
      options.parent,
    );
    this.wait(options.ms ?? 200);
    if (options.output !== undefined) {
      this.push(
        'tool_output',
        { toolUseId: id, tail: options.output, tool, isError: options.ok === false },
        options.parent,
      );
    }
    const ok = options.ok ?? true;
    this.push(
      'tool_result',
      ok
        ? { toolUseId: id, ok }
        : { toolUseId: id, ok, ...(options.error ? { error: options.error } : {}) },
      options.parent,
    );
    return id;
  }

  begin(
    tool: string,
    kind: ToolKind,
    target: string | undefined,
    parent?: string,
    id?: string,
  ): string {
    const toolId = id ?? this.nextToolId();
    this.push(
      'tool_start',
      { toolUseId: toolId, tool, kind, ...(target !== undefined ? { target } : {}) },
      parent,
    );
    return toolId;
  }

  finish(id: string, ok = true, parent?: string, error?: string): this {
    this.push(
      'tool_result',
      ok ? { toolUseId: id, ok } : { toolUseId: id, ok, ...(error ? { error } : {}) },
      parent,
    );
    return this;
  }

  /** An approval card: asked now, answered after `waitMs`. Returns the request id. */
  ask(
    tool: string,
    kind: ToolKind,
    target: string,
    decision: ApprovalDecision | null,
    options: { waitMs?: number; toolUseId?: string; dangerReason?: string; parent?: string } = {},
  ): { requestId: string; toolUseId: string } {
    const requestId = `req-${++this.reqs}`;
    const toolUseId = options.toolUseId ?? this.nextToolId();
    this.push(
      'tool_request',
      {
        requestId,
        toolUseId,
        tool,
        kind,
        target,
        workspace: '/work',
        alwaysAllowKey: null,
        ...(options.dangerReason ? { dangerReason: options.dangerReason } : {}),
      },
      options.parent,
    );
    if (decision !== null) {
      this.wait(options.waitMs ?? 1500);
      this.push('approval_resolved', { requestId, decision }, options.parent);
    }
    return { requestId, toolUseId };
  }

  helper(description: string, id?: string): string {
    const toolId = this.begin('Agent', 'subagent', description, undefined, id);
    this.wait(50);
    this.push('subagent_start', { subagentId: toolId, description });
    return toolId;
  }

  endHelper(id: string, ok = true): this {
    this.push('subagent_end', { subagentId: id, ok });
    this.wait(20);
    this.finish(id, ok);
    return this;
  }

  say(text: string): this {
    this.push('message_done', { text });
    return this;
  }

  end(reason: TurnEndReason = 'done'): this {
    this.push('turn_end', { reason });
    return this;
  }
}
