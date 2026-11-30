// The scratch room ("Just ask

import {
  SCRATCH_AGENT_NAME,
  SCRATCH_AGENT_ROLE,
  SCRATCH_ROOM_NAME,
  SCRATCH_TEMPLATE,
  type ScratchResult,
} from '@shared/quickStart';
import type { Room } from '@shared/rooms';
import type { AgentState } from '@shared/agent';
import type { CreateAgentResult } from '@shared/ipc';

export interface ScratchRooms {
  list(): Room[];
  createRoom(input: {
    name: string;
    folder: string;
    git: boolean;
    template: string;
  }): { ok: true; room: Room; existed: boolean } | { ok: false; error: string };
}

/** The slice of AgentManager the scratch room needs */
export interface ScratchAgents {
  list(): AgentState[];
  createAgent(raw: unknown): CreateAgentResult;
  newSession(agentId: string): { ok: true } | { ok: false; error: string };
  updateAgent(agentId: string, patch: unknown): { ok: boolean };
}

export interface ScratchOptions {
  folder: string;
  rooms: ScratchRooms;
  agents: ScratchAgents;
  // Claude Code is installed and signed in right now (else the scratch agent is a practice agent
  // until it is).
  cliReady: () => boolean;
  ensureFolder: (path: string) => void;
  log?: (line: string) => void;
}

const SCRATCH_COLOR = '#74b9e8';

export class ScratchService {
  constructor(private readonly options: ScratchOptions) {}

  get folder(): string {
    return this.options.folder;
  }

  private agentHere(roomId: string): AgentState | undefined {
    return this.options.agents
      .list()
      .find((a) => a.config.adapter !== 'external' && a.config.roomId === roomId);
  }

  ensure(fresh: boolean): ScratchResult {
    try {
      this.options.ensureFolder(this.options.folder);
      const made = this.options.rooms.createRoom({
        name: SCRATCH_ROOM_NAME,
        folder: this.options.folder,
        git: false,
        template: SCRATCH_TEMPLATE,
      });
      if (!made.ok) return made;
      const room = made.room;
      let created = !made.existed;
      let agent = this.agentHere(room.id);
      if (!agent) {
        const adapter = this.options.cliReady() ? 'claude-cli' : 'mock';
        const result = this.options.agents.createAgent({
          name: SCRATCH_AGENT_NAME,
          role: SCRATCH_AGENT_ROLE,
          color: SCRATCH_COLOR,
          voice: null,
          adapter,
          model: null,
          permissionProfile: 'ask',
          workspacePath: this.options.folder,
          roomId: room.id,
        });
        if (!result.ok) return { ok: false, error: result.error };
        created = true;
        this.options.log?.(`scratch room ready (${adapter})`);
        return { ok: true, roomId: room.id, agentId: result.agent.config.id, created, busy: false };
      }
      // A practice scratch agent from before Claude Code was set up becomes a real one once it is
      if (agent.config.adapter === 'mock' && this.options.cliReady() && !agent.busy) {
        this.options.agents.updateAgent(agent.config.id, { adapter: 'claude-cli' });
      }
      if (fresh && !agent.busy) this.options.agents.newSession(agent.config.id);
      agent = this.agentHere(room.id) ?? agent;
      return { ok: true, roomId: room.id, agentId: agent.config.id, created, busy: agent.busy };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Could not open the scratch room.',
      };
    }
  }
}
