// What the buttons of the Requested section do.

import { buildInstruction } from '@shared/deliverableRequests/model';
import type { CreateRequestInput } from '@shared/deliverableRequests/ipc';
import type { DeliverableRequest, RequestResult } from '@shared/deliverableRequests/types';
import type { AgentState } from '@shared/agent';
import { queueStore, waitingCount } from '../../../shared/queueStore';
import { errorMessage } from '../format';
import { sendText } from '../chat/sendDraft';
import { composerMode } from '../queue/queueText';

const api = () => window.crew.deliverableRequests;

async function run(call: () => Promise<RequestResult>): Promise<string | null> {
  try {
    const result = await call();
    return result.ok ? null : result.error;
  } catch (error) {
    return errorMessage(error);
  }
}

function modeFor(agent: Pick<AgentState, 'busy'> & { config: { id: string } }): 'send' | 'queue' {
  const view = queueStore.get().agents.find((a) => a.agentId === agent.config.id) ?? null;
  return composerMode(agent.busy, waitingCount(view));
}

export async function submitRequest(
  input: CreateRequestInput,
  agent: AgentState,
): Promise<string | null> {
  let made: RequestResult;
  try {
    made = await api().create(input);
  } catch (error) {
    return errorMessage(error);
  }
  if (!made.ok) return made.error;
  if (!made.request || !made.instruction) return 'Could not save the request.';
  const failure = await sendText(agent.config.id, made.instruction, modeFor(agent));
  await run(() => api().markSent({ id: made.request!.id, sent: failure === null }));
  return failure;
}

export function reassignNote(request: DeliverableRequest, now: number): string {
  return buildInstruction(request, now, request.agentName);
}

export async function reassignRequest(
  request: DeliverableRequest,
  agent: AgentState,
  now: number,
): Promise<string | null> {
  const failure = await sendText(agent.config.id, reassignNote(request, now), modeFor(agent));
  if (failure !== null) return failure;
  return run(() => api().reassign({ id: request.id, agentId: agent.config.id }));
}

export const changeDue = (id: string, dueAt: number | null) =>
  run(() => api().update({ id, dueAt }));
export const cancelRequest = (id: string) => run(() => api().cancel(id));
export const removeRequest = (id: string) => run(() => api().remove(id));
export const markRequestDelivered = (id: string, itemId?: string) =>
  run(() => api().markDelivered(itemId ? { id, itemId } : { id }));
export const reopenRequest = (id: string) => run(() => api().reopen(id));
