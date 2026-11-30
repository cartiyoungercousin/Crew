import type { AgentState, AgentStateLite, ChatMessage } from './agent';
import type { AgentEvent } from './events';
import type { AgentEventMessage } from './ipc';

export function slimAgent(agent: AgentState): AgentStateLite {
  const { messages: _messages, ...rest } = agent;
  void _messages;
  return rest;
}

export function changedMessages(
  before: readonly ChatMessage[],
  after: readonly ChatMessage[],
): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (let i = 0; i < after.length; i++) {
    if (before[i] !== after[i]) out.push(after[i] as ChatMessage);
  }
  return out;
}

export function makeEventMessage(
  event: AgentEvent,
  before: AgentState,
  after: AgentState,
): AgentEventMessage {
  return {
    event,
    agent: slimAgent(after),
    changed: changedMessages(before.messages, after.messages),
    messageCount: after.messages.length,
  };
}

export interface MergeResult {
  agent: AgentState;
  inSync: boolean;
}

export function applyEventMessage(
  existing: AgentState | undefined,
  message: AgentEventMessage,
): MergeResult {
  const base = existing?.messages ?? [];
  let messages: ChatMessage[] = base as ChatMessage[];
  if (message.changed.length > 0) {
    messages = base.slice();
    for (const change of message.changed) {
      let at = -1;
      for (let i = messages.length - 1; i >= 0; i--) {
        if ((messages[i] as ChatMessage).id === change.id) {
          at = i;
          break;
        }
      }
      if (at >= 0) messages[at] = change;
      else messages.push(change);
    }
  }
  return {
    agent: { ...message.agent, messages },
    inSync: messages.length === message.messageCount,
  };
}
