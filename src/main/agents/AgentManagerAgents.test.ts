import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_AGENTS, type AgentConfig, type AgentState } from '@shared/agent';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { listAgents, loadRecentMessages, seedDefaultAgent } from '../storage/agents';
import { addAlwaysAllow, listAlwaysAllow } from '../storage/toolPermissions';
import type { Db } from '../storage';
import type { AgentAdapter } from './AgentAdapter';
import { AgentManager, slugify } from './AgentManager';
import { ManualScheduler } from './Scheduler';
import { UsageMeter } from './UsageMeter';
import { mintTicket } from './tickets';

let db: Db;
let clock: ManualScheduler;
let root: string;
let cliRoot: string;
let scoutId: string;
let manager: AgentManager;
let changes: AgentState[][];
let ensured: string[];
let ids: number;

const valid = {
  name: 'Writer',
  role: 'Drafts the docs',
  color: '#2fbf71',
  voice: null,
  adapter: 'mock',
  model: null,
  permissionProfile: 'ask',
} as const;

function makeManager(extra: Partial<ConstructorParameters<typeof AgentManager>[0]> = {}) {
  return new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: root,
    scheduler: clock,
    onEvent: () => {},
    onAgentsChanged: (list) => changes.push(list),
    ensureWorkspace: (path) => {
      ensured.push(path);
      mkdirSync(path, { recursive: true });
    },
    newAgentId: () => `agent${String(++ids).padStart(4, '0')}-0000-0000-0000-000000000000`,
    cli: { getCliPath: () => null },
    ...extra,
  });
}

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  root = mkdtempSync(join(tmpdir(), 'crew-agents-'));
  cliRoot = join(root, 'Projects');
  scoutId = seedDefaultAgent(db, root)!.id;
  clock = new ManualScheduler();
  changes = [];
  ensured = [];
  ids = 0;
  manager = makeManager();
});
afterEach(() => {
  manager.dispose();
  db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('slugify', () => {
  it('makes a folder-safe name', () => {
    expect(slugify('Data Wrangler')).toBe('data-wrangler');
    expect(slugify('  Ünï / ..\\ Bot!! ')).toBe('n-bot');
    expect(slugify('日本語')).toBe('agent');
    expect(slugify('')).toBe('agent');
    expect(slugify('CON')).toBe('con-agent');
    expect(slugify('a'.repeat(100))).toHaveLength(40);
  });
});

describe('createAgent: validation', () => {
  const bad = (patch: Record<string, unknown>) => manager.createAgent({ ...valid, ...patch });

  it('creates a valid agent', () => {
    const result = manager.createAgent(valid);
    expect(result).toMatchObject({ ok: true, agent: { visual: 'idle', busy: false } });
    expect(manager.list()).toHaveLength(2);
  });

  it('rejects anything that is not an object, and unknown fields', () => {
    for (const input of [null, undefined, 'x', 5, [], [valid]]) {
      expect(manager.createAgent(input)).toMatchObject({ ok: false });
    }
    expect(bad({ admin: true })).toMatchObject({
      ok: false,
      error: expect.stringContaining('admin'),
    });
    expect(manager.list()).toHaveLength(1);
  });

  it('name and role are required, 1 to 40 characters, single line', () => {
    expect(bad({ name: '' })).toMatchObject({ ok: false });
    expect(bad({ name: '   ' })).toMatchObject({ ok: false });
    expect(bad({ name: 'x'.repeat(41) })).toMatchObject({ ok: false });
    expect(bad({ name: 5 })).toMatchObject({ ok: false });
    expect(bad({ name: 'a\nb' })).toMatchObject({ ok: false });
    expect(bad({ role: '' })).toMatchObject({ ok: false });
    expect(bad({ role: 'y'.repeat(41) })).toMatchObject({ ok: false });
    expect(bad({ role: undefined })).toMatchObject({ ok: false });
    expect(bad({ name: 'x'.repeat(40), role: 'y'.repeat(40) })).toMatchObject({ ok: true });
  });

  it('trims the name and role', () => {
    const result = bad({ name: '  Ada  ', role: ' Coder ' });
    expect(result).toMatchObject({ ok: true, agent: { config: { name: 'Ada', role: 'Coder' } } });
  });

  it('color must be #rrggbb (and is stored in lower case)', () => {
    for (const color of ['red', '#fff', '#12345', '#1234567', 'ff0000', '#gggggg', 5, null]) {
      expect(bad({ color })).toMatchObject({ ok: false });
    }
    expect(bad({ color: '#AABBCC' })).toMatchObject({
      ok: true,
      agent: { config: { color: '#aabbcc' } },
    });
  });

  it('engine, model and permissions must be known values', () => {
    expect(bad({ adapter: 'gpt' })).toMatchObject({ ok: false });
    expect(bad({ adapter: undefined })).toMatchObject({ ok: false });
    expect(bad({ model: 'bad model; rm -rf' })).toMatchObject({ ok: false });
    expect(bad({ model: 5 })).toMatchObject({ ok: false });
    expect(bad({ permissionProfile: 'yolo' })).toMatchObject({ ok: false });
    expect(bad({ permissionProfile: 'edit_workspace' })).toMatchObject({ ok: false });
    expect(
      bad({ model: 'haiku', adapter: 'claude-cli', workspacePath: join(cliRoot, 'app') }),
    ).toMatchObject({
      ok: true,
      agent: { config: { model: 'haiku', adapter: 'claude-cli' } },
    });
  });

  it('permissions default to "ask"', () => {
    const { permissionProfile: _omitted, ...withoutProfile } = valid;
    void _omitted;
    expect(manager.createAgent(withoutProfile)).toMatchObject({
      ok: true,
      agent: { config: { permissionProfile: 'ask' } },
    });
    expect(bad({ permissionProfile: 'read_only' })).toMatchObject({
      ok: true,
      agent: { config: { permissionProfile: 'read_only' } },
    });
  });

  it('voice is a name or null (empty means the default)', () => {
    expect(bad({ voice: 'Microsoft Zira' })).toMatchObject({
      ok: true,
      agent: { config: { voice: 'Microsoft Zira' } },
    });
    expect(bad({ voice: '' })).toMatchObject({ ok: true, agent: { config: { voice: null } } });
    expect(bad({ voice: 'x'.repeat(201) })).toMatchObject({ ok: false });
    expect(bad({ voice: 5 })).toMatchObject({ ok: false });
  });

  it('allows at most 12 agents', () => {
    for (let i = manager.list().length; i < MAX_AGENTS; i++) {
      expect(bad({ name: `Agent ${i}` })).toMatchObject({ ok: true });
    }
    expect(manager.list()).toHaveLength(MAX_AGENTS);
    expect(bad({ name: 'One too many' })).toMatchObject({ ok: false });
    expect(manager.list()).toHaveLength(MAX_AGENTS);
    expect(listAgents(db, root)).toHaveLength(MAX_AGENTS);
  });
});

describe('createAgent: workspaces and storage', () => {
  it('a mock agent gets <workspace root>/<slug>-<first 8 of the id> and the folder is created', () => {
    const result = manager.createAgent(valid);
    if (!result.ok) throw new Error(result.error);
    const expected = join(root, 'writer-agent000');
    expect(result.agent.config.workspacePath).toBe(expected);
    expect(existsSync(expected)).toBe(true);
    expect(ensured).toContain(expected);
  });

  it('a Claude Code agent has no default folder: the owner must pick one', () => {
    const result = manager.createAgent({ ...valid, adapter: 'claude-cli', name: 'Data Wrangler' });
    expect(result).toEqual({ ok: false, error: 'Pick a project folder for this agent first.' });
    expect(manager.list().some((a) => a.config.name === 'Data Wrangler')).toBe(false);
  });

  describe('workspace rules (no temp or app-data folders for real agents)', () => {
    let tmpFolder: string;
    let guarded: AgentManager;
    beforeEach(() => {
      tmpFolder = join(root, 'Temp', 'job');
      guarded = makeManager({
        workspaceRules: { tmpdir: [join(root, 'Temp')], userData: join(root, 'userdata') },
      });
    });
    afterEach(() => guarded.dispose());

    it('refuses a temp folder, a scratchpad folder and the app data folder for Claude Code', () => {
      for (const workspacePath of [
        tmpFolder,
        join(cliRoot, 'scratchpad', 'p3ws'),
        join(root, 'userdata', 'workspaces', 'x'),
      ]) {
        expect(
          guarded.createAgent({ ...valid, adapter: 'claude-cli', workspacePath }),
        ).toMatchObject({ ok: false, error: expect.stringContaining('temporary') });
      }
      expect(guarded.list()).toHaveLength(1); // only Scout
    });

    it('accepts a project folder, and the mock agent is never restricted', () => {
      expect(
        guarded.createAgent({
          ...valid,
          adapter: 'claude-cli',
          workspacePath: join(cliRoot, 'ok'),
        }),
      ).toMatchObject({ ok: true });
      expect(guarded.createAgent({ ...valid, workspacePath: tmpFolder })).toMatchObject({
        ok: true,
      });
    });

    it('refuses to move an existing Claude Code agent into a temp folder', () => {
      const made = guarded.createAgent({
        ...valid,
        adapter: 'claude-cli',
        workspacePath: join(cliRoot, 'ok2'),
      });
      if (!made.ok) throw new Error(made.error);
      const result = guarded.updateAgent(made.agent.config.id, { workspacePath: tmpFolder });
      expect(result).toMatchObject({ ok: false });
      expect(guarded.get(made.agent.config.id)?.config.workspacePath).toBe(join(cliRoot, 'ok2'));
    });

    it('switching the mock Scout to Claude Code is refused until a real folder is picked', () => {
      expect(guarded.updateAgent(scoutId, { adapter: 'claude-cli' })).toMatchObject({ ok: false });
      expect(
        guarded.updateAgent(scoutId, { adapter: 'claude-cli', workspacePath: join(cliRoot, 'p') }),
      ).toMatchObject({ ok: true });
    });

    it('flags a stored Claude Code agent that already sits in a temp folder at startup', () => {
      db.run("UPDATE agents SET adapter = 'claude-cli', workspace_path = ? WHERE id = ?", [
        tmpFolder,
        scoutId,
      ]);
      const reloaded = makeManager({
        workspaceRules: { tmpdir: [join(root, 'Temp')], userData: join(root, 'userdata') },
      });
      expect(reloaded.get(scoutId)?.workspaceWarning).toContain('temporary');
      reloaded.dispose();
      // a good folder carries no warning
      db.run('UPDATE agents SET workspace_path = ? WHERE id = ?', [join(cliRoot, 'fine'), scoutId]);
      const fine = makeManager({
        workspaceRules: { tmpdir: [join(root, 'Temp')], userData: join(root, 'userdata') },
      });
      expect(fine.get(scoutId)?.workspaceWarning).toBeUndefined();
      fine.dispose();
    });
  });

  it('only the mock agent has a previewable default folder', () => {
    expect(manager.defaultWorkspaceFor('mock', 'Writer', null)).toBe(join(root, 'writer-xxxxxxxx'));
  });

  it('uses a folder the owner picked (resolved), creating it if needed', () => {
    const picked = join(root, 'my', 'folder');
    const result = manager.createAgent({ ...valid, workspacePath: picked });
    expect(result).toMatchObject({ ok: true, agent: { config: { workspacePath: picked } } });
    expect(existsSync(picked)).toBe(true);
  });

  it('refuses a relative path, a whole drive and an unwritable folder', () => {
    expect(manager.createAgent({ ...valid, workspacePath: 'relative/dir' })).toMatchObject({
      ok: false,
    });
    expect(manager.createAgent({ ...valid, workspacePath: root.slice(0, 3) })).toMatchObject({
      ok: false,
    });
    const failing = makeManager({
      ensureWorkspace: () => {
        throw new Error('disk full');
      },
    });
    expect(failing.createAgent(valid)).toMatchObject({
      ok: false,
      error: expect.stringContaining('disk full'),
    });
    expect(listAgents(db, root)).toHaveLength(1);
    failing.dispose();
  });

  it('saves the agent so it survives a restart, in creation order', () => {
    manager.createAgent({ ...valid, name: 'Second' });
    manager.createAgent({ ...valid, name: 'Third', color: '#ef5350' });
    manager.dispose();
    manager = makeManager();
    expect(manager.list().map((a) => a.config.name)).toEqual(['Scout', 'Second', 'Third']);
    expect(manager.list()[2]?.config).toMatchObject({ color: '#ef5350', adapter: 'mock' });
  });

  it('announces the new list (in desk order) to the windows', () => {
    manager.createAgent({ ...valid, name: 'Second' });
    expect(changes).toHaveLength(1);
    expect(changes[0]?.map((a) => a.config.name)).toEqual(['Scout', 'Second']);
  });

  it('gives the new agent its own working adapter; it still needs an owner ticket to run', () => {
    const result = manager.createAgent(valid);
    if (!result.ok) throw new Error(result.error);
    const id = result.agent.config.id;
    expect(manager.startTurn(id, 'hi', undefined)).toMatchObject({ ok: false });
    expect(manager.startTurn(id, 'hi', mintTicket('test'))).toMatchObject({ ok: true });
    expect(manager.get(id)?.busy).toBe(true);
    expect(manager.get(scoutId)?.busy).toBe(false);
  });

  it('never starts a turn by itself (nothing is sent on creation)', () => {
    const sends = vi.fn();
    const spyManager = makeManager({
      adapterFactory: (): AgentAdapter => ({
        send: sends,
        approve: () => {},
        stop: () => {},
        dispose: () => {},
      }),
    });
    spyManager.createAgent(valid);
    clock.runAll();
    expect(sends).not.toHaveBeenCalled();
    spyManager.dispose();
  });
});

describe('removeAgent', () => {
  function create(extra: Record<string, unknown> = {}): AgentState {
    const result = manager.createAgent({ ...valid, ...extra });
    if (!result.ok) throw new Error(result.error);
    return result.agent;
  }

  it('removes the agent from the manager and the database, chat included', () => {
    const agent = create();
    const id = agent.config.id;
    manager.startTurn(id, 'hello', mintTicket('test'));
    manager.stop(id);
    expect(loadRecentMessages(db, id, 10).length).toBeGreaterThan(0);

    expect(manager.removeAgent(id)).toEqual({ ok: true });
    expect(manager.has(id)).toBe(false);
    expect(manager.list().map((a) => a.config.name)).toEqual(['Scout']);
    expect(listAgents(db, root).map((a) => a.id)).toEqual([scoutId]);
    expect(loadRecentMessages(db, id, 10)).toEqual([]);
    expect(db.all('SELECT * FROM messages WHERE agent_id = ?', [id])).toEqual([]);
  });

  it('announces the shorter list, in order', () => {
    const a = create({ name: 'A' });
    create({ name: 'B' });
    changes = [];
    manager.removeAgent(a.config.id);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.map((x) => x.config.name)).toEqual(['Scout', 'B']);
  });

  it('is refused while the agent is busy, and nothing is deleted', () => {
    const id = create().config.id;
    manager.startTurn(id, 'work', mintTicket('test'));
    expect(manager.removeAgent(id)).toMatchObject({
      ok: false,
      error: expect.stringContaining('busy'),
    });
    expect(manager.has(id)).toBe(true);
    expect(listAgents(db, root)).toHaveLength(2);
    expect(changes).toHaveLength(1); // only the creation
  });

  it('is refused for an unknown id', () => {
    expect(manager.removeAgent('nope')).toMatchObject({ ok: false });
  });

  it('can be removed once its turn has ended', () => {
    const id = create().config.id;
    manager.startTurn(id, 'work', mintTicket('test'));
    manager.stop(id);
    expect(manager.get(id)?.busy).toBe(false);
    expect(manager.removeAgent(id)).toEqual({ ok: true });
  });

  it('disposes its adapter', () => {
    const disposed: string[] = [];
    const spyManager = makeManager({
      adapterFactory: (config: AgentConfig): AgentAdapter => ({
        send: () => {},
        approve: () => {},
        stop: () => {},
        dispose: () => void disposed.push(config.name),
      }),
    });
    const result = spyManager.createAgent({ ...valid, name: 'Temp' });
    if (!result.ok) throw new Error(result.error);
    spyManager.removeAgent(result.agent.config.id);
    expect(disposed).toEqual(['Temp']);
    spyManager.dispose();
  });

  it('forgets its always-allow rules when nobody else uses the workspace', () => {
    const agent = create({
      adapter: 'claude-cli',
      name: 'Solo',
      workspacePath: join(cliRoot, 'solo'),
    });
    addAlwaysAllow(db, agent.config.workspacePath, 'Edit');
    addAlwaysAllow(db, scoutWorkspace(), 'Bash'); // another folder: must stay
    manager.removeAgent(agent.config.id);
    expect(listAlwaysAllow(db, agent.config.workspacePath)).toEqual([]);
    expect(listAlwaysAllow(db, scoutWorkspace())).toEqual(['Bash']);
  });

  it('keeps the always-allow rules while another agent shares the workspace', () => {
    const shared = join(root, 'shared-folder');
    const a = create({ name: 'A', workspacePath: shared });
    const b = create({ name: 'B', workspacePath: shared });
    addAlwaysAllow(db, shared, 'Edit');
    manager.removeAgent(a.config.id);
    expect(listAlwaysAllow(db, shared)).toEqual(['Edit']); // B still works there
    manager.removeAgent(b.config.id);
    expect(listAlwaysAllow(db, shared)).toEqual([]); // the last one out forgets them
  });

  it('treats differently spelled paths to the same folder as shared (slashes, case on Windows)', () => {
    const a = create({ name: 'A', workspacePath: join(root, 'Same') });
    create({ name: 'B', workspacePath: join(root, 'Same') + '/' });
    addAlwaysAllow(db, join(root, 'Same'), 'Edit');
    manager.removeAgent(a.config.id);
    expect(listAlwaysAllow(db, join(root, 'Same'))).toEqual(['Edit']);
  });

  it('NEVER deletes anything on disk: the workspace folder and its files stay', () => {
    const folder = join(root, 'precious');
    const agent = create({ name: 'Keeper', workspacePath: folder });
    writeFileSync(join(folder, 'notes.txt'), 'do not delete');
    mkdirSync(join(folder, 'sub'));
    writeFileSync(join(folder, 'sub', 'deep.txt'), 'nor this');
    const defaultFolder = create({ name: 'Default Folder' }).config.workspacePath;
    writeFileSync(join(defaultFolder, 'x.txt'), 'x');

    expect(manager.removeAgent(agent.config.id)).toEqual({ ok: true });
    expect(manager.removeAgent(manager.list().at(-1)!.config.id)).toEqual({ ok: true });

    expect(readFileSync(join(folder, 'notes.txt'), 'utf8')).toBe('do not delete');
    expect(readFileSync(join(folder, 'sub', 'deep.txt'), 'utf8')).toBe('nor this');
    expect(existsSync(defaultFolder)).toBe(true);
    expect(readFileSync(join(defaultFolder, 'x.txt'), 'utf8')).toBe('x');
  });

  it('the source never calls a delete function for files', () => {
    const source = readFileSync(join(__dirname, 'AgentManager.ts'), 'utf8');
    expect(source).not.toMatch(/\b(rmSync|rmdirSync|unlinkSync|rm|unlink|rmdir)\s*\(/);
    expect(source).not.toMatch(/node:fs/);
  });

  it('the last agent can be removed (the office is just empty)', () => {
    expect(manager.removeAgent(scoutId)).toEqual({ ok: true });
    expect(manager.list()).toEqual([]);
  });

  it('removed agents stay removed after a restart', () => {
    const id = create().config.id;
    manager.removeAgent(id);
    manager.dispose();
    manager = makeManager();
    expect(manager.list().map((a) => a.config.name)).toEqual(['Scout']);
  });

  it('the slot a removed agent leaves can be filled again (ids are never reused)', () => {
    const first = create({ name: 'Again' }).config.id;
    manager.removeAgent(first);
    const second = create({ name: 'Again' }).config.id;
    expect(second).not.toBe(first);
  });
});

function scoutWorkspace(): string {
  return join(tmpdir(), 'crew-scout-elsewhere');
}

describe('getMessages', () => {
  it('returns the full chat history of one agent', () => {
    manager.startTurn(scoutId, 'hello', mintTicket('test'));
    expect(manager.getMessages(scoutId).map((m) => m.text)).toEqual(['hello']);
    expect(manager.getMessages('nope')).toEqual([]);
  });
});

describe('updateAgent: narration voice and mute (Phase 7)', () => {
  it('stores the voice and the mute flag, in memory and in the database', () => {
    const updates: AgentState[] = [];
    const m = makeManager({ onAgentUpdated: (a) => updates.push(a) });
    expect(m.get(scoutId)?.config).toMatchObject({ voice: null, voiceMuted: false });
    const result = m.updateAgent(scoutId, { voice: 'Microsoft Zira', voiceMuted: true });
    expect(result).toMatchObject({
      ok: true,
      agent: { config: { voice: 'Microsoft Zira', voiceMuted: true } },
    });
    expect(updates.at(-1)?.config).toMatchObject({ voice: 'Microsoft Zira', voiceMuted: true });
    expect(listAgents(db, root)[0]).toMatchObject({ voice: 'Microsoft Zira', voiceMuted: true });
    expect(m.updateAgent(scoutId, { voiceMuted: false })).toMatchObject({ ok: true });
    expect(m.get(scoutId)?.config).toMatchObject({ voice: 'Microsoft Zira', voiceMuted: false });
    expect(m.updateAgent(scoutId, { voice: null })).toMatchObject({ ok: true });
    expect(m.get(scoutId)?.config.voice).toBeNull();
    m.dispose();
  });

  it('can be changed while the agent is busy, but other settings still cannot', () => {
    expect(manager.startTurn(scoutId, 'demo', mintTicket('test'))).toMatchObject({ ok: true });
    expect(manager.get(scoutId)?.busy).toBe(true);
    expect(manager.updateAgent(scoutId, { voiceMuted: true })).toMatchObject({ ok: true });
    expect(manager.updateAgent(scoutId, { voice: 'Microsoft David' })).toMatchObject({ ok: true });
    expect(manager.updateAgent(scoutId, { model: 'haiku' })).toMatchObject({ ok: false });
    expect(manager.updateAgent(scoutId, { voiceMuted: true, model: 'haiku' })).toMatchObject({
      ok: false,
    });
    expect(manager.get(scoutId)?.busy).toBe(true);
  });

  it('rejects a bad voice or mute value', () => {
    expect(manager.updateAgent(scoutId, { voiceMuted: 'yes' })).toMatchObject({ ok: false });
    expect(manager.updateAgent(scoutId, { voice: 42 })).toMatchObject({ ok: false });
    expect(manager.get(scoutId)?.config.voiceMuted).toBe(false);
  });

  it('a voice-only change does not rebuild the adapter or forget the session', () => {
    const before = manager.get(scoutId)?.config.workspacePath;
    manager.updateAgent(scoutId, { voice: 'Microsoft Zira' });
    expect(manager.get(scoutId)?.config.workspacePath).toBe(before);
  });
});

describe('updateAgent: rename, role and accent colour', () => {
  it('stores the new name, role and colour, in memory, in the database and in the broadcast', () => {
    const updates: AgentState[] = [];
    const m = makeManager({ onAgentUpdated: (a) => updates.push(a) });
    const result = m.updateAgent(scoutId, {
      name: '  Pathfinder ',
      role: 'Maps the repo',
      color: '#8E9BEA',
    });
    expect(result).toMatchObject({
      ok: true,
      agent: { config: { name: 'Pathfinder', role: 'Maps the repo', color: '#8e9bea' } },
    });
    expect(updates.at(-1)?.config).toMatchObject({ name: 'Pathfinder', role: 'Maps the repo' });
    expect(listAgents(db, root)[0]).toMatchObject({
      name: 'Pathfinder',
      role: 'Maps the repo',
      color: '#8e9bea',
    });
    m.dispose();
  });

  it('is allowed while the agent is busy, and the running turn is not disturbed', () => {
    expect(manager.startTurn(scoutId, 'demo', mintTicket('test'))).toMatchObject({ ok: true });
    expect(manager.get(scoutId)?.busy).toBe(true);
    expect(manager.updateAgent(scoutId, { name: 'Busy Bee' })).toMatchObject({
      ok: true,
      agent: { config: { name: 'Busy Bee' }, busy: true },
    });
    expect(manager.updateAgent(scoutId, { role: '' })).toMatchObject({ ok: true });
    expect(manager.updateAgent(scoutId, { color: '#74b9e8' })).toMatchObject({ ok: true });
    expect(manager.get(scoutId)?.busy).toBe(true);
    expect(manager.get(scoutId)?.config.name).toBe('Busy Bee');
    // other settings still wait for the turn to end, even next to a rename
    expect(manager.updateAgent(scoutId, { name: 'Again', model: 'haiku' })).toMatchObject({
      ok: false,
    });
    expect(manager.get(scoutId)?.config.name).toBe('Busy Bee');
  });

  it('keeps the agent id, the workspace and the chat: only the label changes', () => {
    manager.startTurn(scoutId, 'hello', mintTicket('test'));
    const before = manager.get(scoutId)!;
    manager.updateAgent(scoutId, { name: 'Renamed' });
    const after = manager.get(scoutId)!;
    expect(after.config.id).toBe(scoutId);
    expect(after.config.workspacePath).toBe(before.config.workspacePath);
    expect(after.messages.length).toBe(before.messages.length);
  });

  it('allows duplicate names and answers with a soft warning', () => {
    const second = manager.createAgent({
      name: 'Maya',
      role: 'Writer',
      color: '#f6b26b',
      voice: null,
      adapter: 'mock',
      model: null,
      permissionProfile: 'ask',
    });
    expect(second.ok).toBe(true);
    const id = second.ok ? second.agent.config.id : '';
    const first = manager.get(scoutId)!.config.name;
    const result = manager.updateAgent(id, { name: first.toUpperCase() });
    expect(result).toMatchObject({
      ok: true,
      warning: `Another agent is already called ${first}.`,
    });
    expect(manager.get(id)?.config.name).toBe(first.toUpperCase());
    // keeping your own name is not a duplicate (once the other one is called something else)
    manager.updateAgent(id, { name: 'Maya' });
    expect(manager.updateAgent(scoutId, { name: first })).not.toHaveProperty('warning');
    // a role or colour change never warns
    expect(manager.updateAgent(id, { role: 'Editor' })).not.toHaveProperty('warning');
  });

  it('rejects an empty or invalid name, a too long role and a bad colour without changing anything', () => {
    const name = manager.get(scoutId)?.config.name;
    for (const bad of [
      { name: '   ' },
      { name: 'x'.repeat(41) },
      { name: 'tab\there' },
      { role: 'r'.repeat(61) },
      { role: 'new\nline' },
      { color: 'red' },
      { color: '#12345' },
      { name: 42 },
    ]) {
      expect(manager.updateAgent(scoutId, bad), JSON.stringify(bad)).toMatchObject({ ok: false });
    }
    expect(manager.get(scoutId)?.config.name).toBe(name);
  });
});

describe('setCharacter', () => {
  it('saves the roster character, broadcasts the updated agent and survives a restart', () => {
    const updates: AgentState[] = [];
    manager.dispose();
    manager = makeManager({ onAgentUpdated: (a) => updates.push(a) });
    expect(manager.list()[0]?.config.characterId).toBeNull();
    expect(manager.setCharacter(scoutId, 'shino')).toEqual({ ok: true });
    expect(updates.at(-1)?.config.characterId).toBe('shino');
    expect(listAgents(db, root)[0]?.characterId).toBe('shino');
    manager.dispose();
    manager = makeManager();
    expect(manager.list()[0]?.config.characterId).toBe('shino');
  });

  it('can clear it (the office then draws a new one) and is allowed while the agent is busy', () => {
    manager.setCharacter(scoutId, 'vivi');
    manager.startTurn(scoutId, 'hello', mintTicket('test'));
    expect(manager.get(scoutId)?.busy).toBe(true);
    expect(manager.setCharacter(scoutId, null)).toEqual({ ok: true });
    expect(manager.get(scoutId)?.config.characterId).toBeNull();
  });

  it('refuses unknown agents and ids that could never be a character folder', () => {
    expect(manager.setCharacter('nope', 'shino')).toMatchObject({ ok: false });
    for (const bad of ['', 'Has Space', '../x', 'UPPER', 'a'.repeat(60), 5, {}, undefined]) {
      expect(manager.setCharacter(scoutId, bad)).toMatchObject({ ok: false });
    }
    expect(manager.get(scoutId)?.config.characterId ?? null).toBeNull();
  });

  it('a new agent starts with no character', () => {
    const created = manager.createAgent(valid);
    expect(created).toMatchObject({ ok: true });
    if (created.ok) expect(created.agent.config.characterId ?? null).toBeNull();
  });

  it('records how the character was chosen: the owner by default, the random draw when the office says so', () => {
    expect(manager.setCharacter(scoutId, 'theo')).toEqual({ ok: true });
    expect(manager.get(scoutId)?.config.characterSource).toBe('owner');
    expect(listAgents(db, root)[0]?.characterSource).toBe('owner');
    expect(manager.setCharacter(scoutId, 'maya', 'random')).toEqual({ ok: true });
    expect(manager.get(scoutId)?.config.characterSource).toBe('random');
    expect(listAgents(db, root)[0]?.characterSource).toBe('random');
    // clearing the character clears the source with it
    expect(manager.setCharacter(scoutId, null, 'random')).toEqual({ ok: true });
    expect(manager.get(scoutId)?.config.characterSource).toBeNull();
    // only the two values
    expect(manager.setCharacter(scoutId, 'theo', 'someone')).toMatchObject({ ok: false });
    expect(manager.setCharacter(scoutId, 'theo', 5)).toMatchObject({ ok: false });
    expect(manager.get(scoutId)?.config.characterId ?? null).toBeNull();
  });

  it('a character chosen by the window when the agent is made is the random draw, not the owner', () => {
    const created = manager.createAgent({ ...valid, characterId: 'pug' });
    expect(created).toMatchObject({ ok: true });
    if (!created.ok) return;
    expect(created.agent.config).toMatchObject({ characterId: 'pug', characterSource: 'random' });
    const saved = listAgents(db, root).find((a) => a.id === created.agent.config.id);
    expect(saved).toMatchObject({ characterId: 'pug', characterSource: 'random' });
  });
});

describe('model, effort and permission mode (the composer pickers)', () => {
  const claude = () => {
    const made = manager.createAgent({
      ...valid,
      adapter: 'claude-cli',
      effort: 'high',
      permissionProfile: 'plan',
      workspacePath: join(cliRoot, 'pickers'),
    });
    if (!made.ok) throw new Error(made.error);
    return made.agent.config.id;
  };

  it('a new agent keeps its effort and mode, in memory and in the database', () => {
    const id = claude();
    expect(manager.get(id)?.config).toMatchObject({ effort: 'high', permissionProfile: 'plan' });
    expect(listAgents(db, root).find((a) => a.id === id)).toMatchObject({
      effort: 'high',
      permissionProfile: 'plan',
    });
  });

  it('changes the effort and mode; back to the default clears the stored effort', () => {
    const id = claude();
    expect(manager.updateAgent(id, { effort: 'max', permissionProfile: 'auto' })).toMatchObject({
      ok: true,
      agent: { config: { effort: 'max', permissionProfile: 'auto' } },
    });
    expect(listAgents(db, root).find((a) => a.id === id)).toMatchObject({ effort: 'max' });
    expect(manager.updateAgent(id, { effort: null })).toMatchObject({ ok: true });
    expect(listAgents(db, root).find((a) => a.id === id)?.effort).toBeUndefined();
  });

  it('refuses a level or a mode the engine does not have', () => {
    const id = claude();
    expect(manager.updateAgent(id, { effort: 'minimal' })).toMatchObject({ ok: false });
    expect(manager.updateAgent(id, { effort: 'turbo' })).toMatchObject({ ok: false });
    expect(manager.updateAgent(scoutId, { effort: 'high' })).toMatchObject({ ok: false });
    expect(
      manager.createAgent({
        ...valid,
        adapter: 'codex-cli',
        permissionProfile: 'plan',
        workspacePath: join(cliRoot, 'codex'),
      }),
    ).toMatchObject({ ok: false });
    expect(manager.get(id)?.config).toMatchObject({ effort: 'high', permissionProfile: 'plan' });
  });

  it('a new engine drops a mode and an effort it does not have, back to its own defaults', () => {
    const id = claude();
    expect(manager.updateAgent(id, { effort: 'max' })).toMatchObject({ ok: true });
    expect(manager.updateAgent(id, { adapter: 'codex-cli' })).toMatchObject({ ok: true });
    expect(manager.get(id)?.config).toMatchObject({
      adapter: 'codex-cli',
      permissionProfile: 'read_only',
      effort: null,
    });
  });

  it('is locked while the agent works', () => {
    expect(manager.startTurn(scoutId, 'demo', mintTicket('test'))).toMatchObject({ ok: true });
    expect(manager.updateAgent(scoutId, { permissionProfile: 'read_only' })).toMatchObject({
      ok: false,
    });
  });

  it('forgetting the agent forgets its effort row', () => {
    const id = claude();
    expect(manager.removeAgent(id)).toMatchObject({ ok: true });
    expect(db.all('SELECT key FROM settings WHERE key = ?', [`effort:${id}`])).toEqual([]);
  });
});
