// Shared fakes for the workflow runner tests: a fake AgentManager and a fake HandoffEngine.
import type { AgentConfig, AgentState } from '@shared/agent';
import { createAgentState } from '@shared/agentReducer';
import type { AgentEvent, TurnEndReason } from '@shared/events';
import type { StartHandoffResult } from '@shared/handoff';
import type { SendMessageResult } from '@shared/ipc';
import {
  spendTicket,
  ticketArmedInfo,
  ticketKind,
  type ArmedTicketInfo,
  type TicketKind,
  type UserActionTicket,
} from '../agents/tickets';
import type { WorkflowAgents, WorkflowHandoffs, WorkflowRunner } from './WorkflowRunner';

export const config = (id: string, name: string, color: string): AgentConfig => ({
  id,
  name,
  role: 'Role',
  color,
  voice: null,
  voiceMuted: false,
  workspacePath: `/ws/${id}`,
  model: null,
  adapter: 'mock',
  permissionProfile: 'ask',
});

export interface Send {
  agentId: string;
  text: string;
  turnId: string;
}

export class FakeAgents implements WorkflowAgents {
  states = new Map<string, AgentState>();
  sends: Send[] = [];
  stops: string[] = [];
  refused = 0;
  ticketLog: { kind: TicketKind | undefined; armed: ArmedTicketInfo | null }[] = [];
  failNext: string | null = null;
  endSynchronously: TurnEndReason | null = null;
  runner: WorkflowRunner | null = null;
  private turns = 0;

  add(c: AgentConfig): void {
    this.states.set(c.id, createAgentState(c, [], 0));
  }
  remove(id: string): void {
    this.states.delete(id);
  }
  list(): AgentState[] {
    return [...this.states.values()];
  }
  get(id: string): AgentState | undefined {
    return this.states.get(id);
  }
  stop(id: string): void {
    this.stops.push(id);
  }

  startTurn(
    agentId: string,
    text: string,
    ticket: UserActionTicket | null | undefined,
  ): SendMessageResult {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.' };
    const kind = ticketKind(ticket);
    const armed = ticketArmedInfo(ticket);
    if (!spendTicket(ticket)) {
      this.refused++;
      return { ok: false, error: 'Refused: a turn can only start from an owner action.' };
    }
    if (this.failNext !== null) {
      const error = this.failNext;
      this.failNext = null;
      return { ok: false, error };
    }
    if (state.busy) return { ok: false, error: `${state.config.name} is busy.` };
    const turnId = `turn-${++this.turns}`;
    this.ticketLog.push({ kind, armed });
    this.sends.push({ agentId, text, turnId });
    this.states.set(agentId, {
      ...state,
      busy: true,
      currentTurnId: turnId,
      turnCount: state.turnCount + 1,
      messages: [...state.messages, { id: `${turnId}:user`, role: 'user', text, ts: 0 }],
    });
    this.runner?.handleEvent(this.event(agentId, turnId, 'turn_start'));
    if (this.endSynchronously !== null) this.end(agentId, this.endSynchronously);
    return { ok: true, turnId };
  }

  end(agentId: string, reason: TurnEndReason = 'done', ...replies: string[]): void {
    const state = this.states.get(agentId)!;
    const turnId = state.currentTurnId!;
    this.states.set(agentId, {
      ...state,
      busy: false,
      currentTurnId: null,
      messages: [
        ...state.messages,
        ...replies.map((text, i) => ({
          id: `${turnId}:a${i}`,
          role: 'assistant' as const,
          text,
          ts: 0,
        })),
      ],
    });
    this.runner?.handleEvent(this.event(agentId, turnId, 'turn_end', reason));
  }

  setBusy(agentId: string, busy: boolean): void {
    const state = this.states.get(agentId)!;
    this.states.set(agentId, { ...state, busy, currentTurnId: busy ? 'owner-turn' : null });
  }

  private event(
    agentId: string,
    turnId: string,
    type: 'turn_start' | 'turn_end',
    reason?: TurnEndReason,
  ): AgentEvent {
    const base = { seq: 1, ts: 1, agentId, turnId };
    return type === 'turn_start'
      ? { ...base, type, payload: { userMessage: '' } }
      : { ...base, type, payload: { reason: reason ?? 'done' } };
  }
}

export interface FakeHandoff {
  id: string;
  from: string;
  to: string;
  title: string;
  status: 'carrying' | 'started' | 'cancelled' | 'failed';
  onArrived: (id: string) => void;
  chute?: { roomName: string };
}

export class FakeHandoffs implements WorkflowHandoffs {
  list: FakeHandoff[] = [];
  private n = 0;
  startWorkflowHandoff(
    input: {
      fromAgentId: string;
      toAgentId: string;
      title: string;
      chute?: { roomName: string };
    },
    onArrived: (handoffId: string) => void,
  ): StartHandoffResult {
    const handoff: FakeHandoff = {
      id: `h${++this.n}`,
      from: input.fromAgentId,
      to: input.toAgentId,
      title: input.title,
      status: 'carrying',
      onArrived,
      ...(input.chute ? { chute: input.chute } : {}),
    };
    this.list.push(handoff);
    return {
      ok: true,
      handoff: {
        id: handoff.id,
        kind: 'workflow',
        from: handoff.from,
        to: handoff.to,
        title: handoff.title,
        color: '#fff',
        status: 'carrying',
        createdAt: 0,
        toTray: false,
      },
    };
  }
  finishWorkflowHandoff(id: string, status: 'started' | 'cancelled' | 'failed'): void {
    const h = this.list.find((x) => x.id === id);
    if (h && h.status === 'carrying') h.status = status;
  }
  arrive(index = this.list.length - 1): void {
    const h = this.list[index]!;
    h.onArrived(h.id);
  }
}
