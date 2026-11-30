import { describe, expect, it, vi } from 'vitest';
import type { AgentState } from '@shared/agent';
import type { CreateAgentResult } from '@shared/ipc';
import { SCRATCH_ROOM_NAME, SCRATCH_TEMPLATE } from '@shared/quickStart';
import type { Room } from '@shared/rooms';
import { defaultProjectParent } from './projectParent';
import { ScratchService, type ScratchAgents, type ScratchRooms } from './ScratchService';

const FOLDER = 'C:\\Users\\me\\AppData\\Roaming\\Crew\\scratch';

function setup(
  options: {
    cliReady?: boolean;
    existingAgent?: Partial<AgentState['config']> & { busy?: boolean };
  } = {},
) {
  const rooms: Room[] = [];
  const agents: AgentState[] = [];
  const created: unknown[] = [];
  const sessions: string[] = [];
  const updates: unknown[] = [];
  const folders: string[] = [];
  let n = 0;
  const roomsApi: ScratchRooms = {
    list: () => rooms,
    createRoom: (input) => {
      const same = rooms.find((r) => r.folder === input.folder);
      if (same) return { ok: true, room: same, existed: true };
      const room: Room = {
        id: `room-${++n}`,
        name: input.name,
        folder: input.folder,
        createdAt: 1,
        git: input.git,
        template: input.template,
        sort: 0,
      };
      rooms.push(room);
      return { ok: true, room, existed: false };
    },
  };
  const agentsApi: ScratchAgents = {
    list: () => agents,
    createAgent: (raw): CreateAgentResult => {
      created.push(raw);
      const input = raw as {
        name: string;
        adapter: 'mock' | 'claude-cli';
        roomId: string;
        workspacePath: string;
      };
      const state = {
        config: {
          id: `agent-${++n}`,
          name: input.name,
          adapter: input.adapter,
          roomId: input.roomId,
          workspacePath: input.workspacePath,
        },
        busy: false,
      } as unknown as AgentState;
      agents.push(state);
      return { ok: true, agent: state };
    },
    newSession: (id) => {
      sessions.push(id);
      return { ok: true };
    },
    updateAgent: (id, patch) => {
      updates.push([id, patch]);
      const a = agents.find((x) => x.config.id === id)!;
      Object.assign(a.config, patch);
      return { ok: true };
    },
  };
  const service = new ScratchService({
    folder: FOLDER,
    rooms: roomsApi,
    agents: agentsApi,
    cliReady: () => options.cliReady ?? false,
    ensureFolder: (p) => void folders.push(p),
  });
  return { service, rooms, agents, created, sessions, updates, folders };
}

describe('the scratch room ("Just ask")', () => {
  it('is made on first use: the Crew-owned folder, one room, one agent', () => {
    const { service, rooms, agents, created, folders } = setup();
    const result = service.ensure(false);
    expect(result).toMatchObject({ ok: true, created: true, busy: false });
    expect(folders).toEqual([FOLDER]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({
      name: SCRATCH_ROOM_NAME,
      folder: FOLDER,
      template: SCRATCH_TEMPLATE,
      git: false,
    });
    expect(agents).toHaveLength(1);
    expect(created[0]).toMatchObject({
      name: 'Scratch',
      role: 'Quick questions',
      workspacePath: FOLDER,
      roomId: rooms[0]!.id,
      permissionProfile: 'ask',
      model: null,
    });
  });

  it('is a practice agent until Claude Code is ready, then a Claude Code agent', () => {
    const a = setup({ cliReady: false });
    a.service.ensure(false);
    expect((a.created[0] as { adapter: string }).adapter).toBe('mock');
    const b = setup({ cliReady: true });
    b.service.ensure(false);
    expect((b.created[0] as { adapter: string }).adapter).toBe('claude-cli');
  });

  it('is reused on the next call: the same room and the same agent, nothing made twice', () => {
    const { service, rooms, agents } = setup();
    const first = service.ensure(false);
    const second = service.ensure(false);
    expect(second).toMatchObject({ ok: true, created: false });
    expect(first.ok && second.ok && first.agentId === second.agentId).toBe(true);
    expect(rooms).toHaveLength(1);
    expect(agents).toHaveLength(1);
  });

  it('a fresh chat forgets the CLI session, but never the first time and never while the agent is working', () => {
    const { service, agents, sessions } = setup();
    service.ensure(true);
    expect(sessions).toEqual([]); // nothing to forget yet: it was just made
    service.ensure(true);
    expect(sessions).toEqual([agents[0]!.config.id]);
    (agents[0] as { busy: boolean }).busy = true;
    const busy = service.ensure(true);
    expect(sessions).toHaveLength(1);
    expect(busy).toMatchObject({ ok: true, busy: true });
  });

  it('is not fresh unless asked', () => {
    const { service, sessions } = setup();
    service.ensure(false);
    service.ensure(false);
    expect(sessions).toEqual([]);
  });

  it('turns a practice scratch agent into a Claude Code one once Claude Code is ready (and not while it works)', () => {
    let ready = false;
    const rooms: Room[] = [];
    const agents: AgentState[] = [];
    const updates: unknown[] = [];
    const service = new ScratchService({
      folder: FOLDER,
      rooms: {
        list: () => rooms,
        createRoom: (i) => {
          if (rooms[0]) return { ok: true, room: rooms[0], existed: true };
          rooms.push({
            id: 'r',
            name: i.name,
            folder: i.folder,
            createdAt: 1,
            git: false,
            template: i.template,
            sort: 0,
          });
          return { ok: true, room: rooms[0]!, existed: false };
        },
      },
      agents: {
        list: () => agents,
        createAgent: (raw) => {
          const input = raw as { adapter: 'mock'; roomId: string; workspacePath: string };
          const state = {
            config: {
              id: 'a',
              name: 'Scratch',
              adapter: input.adapter,
              roomId: input.roomId,
              workspacePath: input.workspacePath,
            },
            busy: false,
          } as unknown as AgentState;
          agents.push(state);
          return { ok: true, agent: state };
        },
        newSession: () => ({ ok: true }),
        updateAgent: (id, patch) => {
          updates.push([id, patch]);
          Object.assign(agents[0]!.config, patch);
          return { ok: true };
        },
      },
      cliReady: () => ready,
      ensureFolder: () => undefined,
    });
    service.ensure(false);
    expect(agents[0]!.config.adapter).toBe('mock');
    service.ensure(false);
    expect(updates).toEqual([]);
    ready = true;
    (agents[0] as { busy: boolean }).busy = true;
    service.ensure(false);
    expect(updates).toEqual([]);
    (agents[0] as { busy: boolean }).busy = false;
    service.ensure(false);
    expect(updates).toEqual([['a', { adapter: 'claude-cli' }]]);
  });

  it('says why when the room or the agent cannot be made (the office is full)', () => {
    const { service } = setup();
    const refusing = new ScratchService({
      folder: FOLDER,
      rooms: {
        list: () => [],
        createRoom: () => ({
          ok: true,
          room: {
            id: 'r',
            name: 'Scratch',
            folder: FOLDER,
            createdAt: 1,
            git: false,
            template: 'scratch',
            sort: 0,
          },
          existed: false,
        }),
      },
      agents: {
        list: () => [],
        createAgent: () => ({ ok: false, error: 'The office has room for 8 agents.' }),
        newSession: () => ({ ok: true }),
        updateAgent: () => ({ ok: true }),
      },
      cliReady: () => false,
      ensureFolder: () => undefined,
    });
    expect(refusing.ensure(false)).toEqual({
      ok: false,
      error: 'The office has room for 8 agents.',
    });
    expect(service.ensure(false).ok).toBe(true);
  });

  it('never throws: a folder that cannot be made is an error result', () => {
    const service = new ScratchService({
      folder: FOLDER,
      rooms: { list: () => [], createRoom: vi.fn() },
      agents: { list: () => [], createAgent: vi.fn(), newSession: vi.fn(), updateAgent: vi.fn() },
      cliReady: () => false,
      ensureFolder: () => {
        throw new Error('EPERM: operation not permitted');
      },
    });
    expect(service.ensure(false)).toEqual({ ok: false, error: 'EPERM: operation not permitted' });
  });

  it('only ever names its own folder (it never touches another folder)', () => {
    const { service, folders } = setup();
    service.ensure(true);
    service.ensure(true);
    expect(new Set(folders)).toEqual(new Set([FOLDER]));
  });
});

describe('the folder a new project is offered in', () => {
  const deps = (last: string, folders: string[]) => ({
    lastParent: () => last,
    documents: () => 'C:\\Users\\me\\Documents',
    isFolder: (p: string) => folders.includes(p),
  });

  it('is the last one used when it is still there', () => {
    expect(defaultProjectParent(deps('D:\\code', ['D:\\code']))).toBe('D:\\code');
  });

  it('is Documents on a first run, or when the last folder is gone, or is not a folder', () => {
    expect(defaultProjectParent(deps('', []))).toBe('C:\\Users\\me\\Documents');
    expect(defaultProjectParent(deps('D:\\gone', []))).toBe('C:\\Users\\me\\Documents');
    expect(defaultProjectParent(deps('  ', ['  ']))).toBe('C:\\Users\\me\\Documents');
  });
});
