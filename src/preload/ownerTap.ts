// Reports the user's own actions to the page, so the user's avatar can react.

import type { CrewApi } from '@shared/ipc';
import type { OwnerAction, OwnerActionListener } from '@shared/ownerAction';

export interface OwnerTap {
  subscribe(listener: OwnerActionListener): () => void;
  install(api: CrewApi): void;
}

export function createOwnerTap(): OwnerTap {
  const listeners = new Set<OwnerActionListener>();
  const emit = (action: OwnerAction): void => {
    for (const listener of [...listeners]) {
      try {
        listener(action);
      } catch {
        // a broken listener must never change what the user's call returns
      }
    }
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    install(api) {
      const send = api.sendMessage;
      api.sendMessage = async (agentId, text) => {
        const result = await send(agentId, text);
        if (result.ok) emit({ type: 'message', agentId, text });
        return result;
      };
      const answer = api.answerApproval;
      api.answerApproval = async (agentId, requestId, decision) => {
        await answer(agentId, requestId, decision);
        emit({ type: decision === 'deny' ? 'deny' : 'allow', agentId });
      };
      const handoff = api.startHandoff;
      api.startHandoff = async (input) => {
        const result = await handoff(input);
        if (result.ok) emit({ type: 'handoff', fromId: input.fromAgentId, toId: input.toAgentId });
        return result;
      };
      const broadcast = api.broadcastMessage;
      api.broadcastMessage = async (agentIds, text) => {
        const result = await broadcast(agentIds, text);
        if (result.ok) emit({ type: 'broadcast', agentIds });
        return result;
      };
      const workflow = api.startWorkflow;
      api.startWorkflow = async (workflowId, input) => {
        const result = await workflow(workflowId, input);
        if (result.ok) emit({ type: 'workflow', workflowId });
        return result;
      };
      // A task card dropped on an agent is a message to it (title and details); the avatar visits
      // like for a message.
      const assign = api.assignTask;
      api.assignTask = async (taskId, agentId) => {
        const result = await assign(taskId, agentId);
        if (result.ok) emit({ type: 'message', agentId, text: result.task.title });
        return result;
      };
    },
  };
}
