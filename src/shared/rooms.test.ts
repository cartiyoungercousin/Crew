import { describe, expect, it } from 'vitest';
import { BUILTIN_AGENT_TEMPLATES, BUILTIN_TEMPLATE_IDS } from './agentTemplates';
import {
  PROJECT_TEMPLATES,
  MAX_DISMISSED_FOLDERS,
  agentsInRoom,
  filterRooms,
  findRoomForFolder,
  folderName,
  groupAgentsIntoRooms,
  hallwaySessionIds,
  initialRoom,
  moveOptions,
  isDefaultPracticeFolder,
  newProjectMissing,
  otherRoomsNeedingYou,
  projectSlug,
  roomOfAgent,
  roomTabs,
  summarizeRooms,
  toggleDismissedFolder,
  unclaimedSessions,
  type Room,
} from './rooms';

const room = (id: string, folder: string, name = id): Room => ({
  id,
  name,
  folder,
  createdAt: 1,
  git: false,
  template: 'blank',
  sort: 0,
});

describe('project folders', () => {
  it('makes a safe slug from any name', () => {
    expect(projectSlug('My Web App')).toBe('my-web-app');
    expect(projectSlug('  Café ☕ déjà vu  ')).toBe('cafe-deja-vu');
    expect(projectSlug('../../etc/passwd')).toBe('etc-passwd');
    expect(projectSlug('C:\\Windows\\System32')).toBe('c-windows-system32');
    expect(projectSlug('')).toBe('project');
    expect(projectSlug('日本語')).toBe('project');
    expect(projectSlug('CON')).toBe('con-project');
    expect(projectSlug('a'.repeat(100)).length).toBeLessThanOrEqual(48);
  });

  it('a slug is never a path: no separators, no dots, not hidden', () => {
    for (const name of ['a/b', 'a\\b', '..', '.hidden', 'x:y', 'a b/../c', '~/x', '$(rm -rf)']) {
      const slug = projectSlug(name);
      expect(slug, name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });

  it('names a folder by its last segment', () => {
    expect(folderName('C:\\Users\\me\\Projects\\shop')).toBe('shop');
    expect(folderName('/home/me/notes/')).toBe('notes');
  });
});

describe('starter templates', () => {
  it('are blank, web app, script, writing and research', () => {
    expect(PROJECT_TEMPLATES.map((t) => t.id)).toEqual([
      'blank',
      'web',
      'script',
      'writing',
      'research',
    ]);
  });

  it('only suggest crew that exist, and seed text that is plain prose with no code', () => {
    for (const t of PROJECT_TEMPLATES) {
      expect(t.crew.length, t.id).toBeGreaterThan(0);
      for (const id of t.crew) expect(BUILTIN_TEMPLATE_IDS, `${t.id}: ${id}`).toContain(id);
      const readme = t.readme('My project');
      expect(readme.startsWith('# My project\n'), t.id).toBe(true);
      expect(readme, t.id).not.toMatch(/```|function |import |<script/);
      expect(t.gitignore.endsWith('\n'), t.id).toBe(true);
      expect(t.gitignore, t.id).toContain('.env');
    }
  });

  it('a web template ignores node_modules, a script ignores caches', () => {
    expect(PROJECT_TEMPLATES.find((t) => t.id === 'web')!.gitignore).toContain('node_modules/');
    expect(PROJECT_TEMPLATES.find((t) => t.id === 'script')!.gitignore).toContain('__pycache__/');
  });
});

describe('agent templates', () => {
  it('ship seven built-ins with unique ids', () => {
    expect(BUILTIN_AGENT_TEMPLATES.map((t) => t.role)).toEqual([
      'Lead',
      'Builder',
      'Tester',
      'Reviewer',
      'Researcher',
      'Writer',
      'Organizer',
    ]);
    expect(new Set(BUILTIN_TEMPLATE_IDS).size).toBe(7);
  });

  it('the reviewer and the researcher are read-only, the others ask first', () => {
    const profile = (id: string) =>
      BUILTIN_AGENT_TEMPLATES.find((t) => t.id === id)!.permissionProfile;
    expect(profile('reviewer')).toBe('read_only');
    expect(profile('researcher')).toBe('read_only');
    for (const id of ['lead', 'builder', 'tester', 'writer', 'organizer']) {
      expect(profile(id)).toBe('ask');
    }
  });
});

describe('grouping agents into rooms (migration 17)', () => {
  it('a single folder is one room', () => {
    const rooms = groupAgentsIntoRooms([
      { id: 'a', adapter: 'claude-cli', workspace: 'C:\\code\\shop' },
      { id: 'b', adapter: 'claude-cli', workspace: 'C:/code/shop/' },
      { id: 'c', adapter: 'claude-cli', workspace: 'c:\\CODE\\shop' },
    ]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({ name: 'shop', agentIds: ['a', 'b', 'c'] });
  });

  it('different folders get separate rooms, in the order of the first agent', () => {
    const rooms = groupAgentsIntoRooms([
      { id: 'a', adapter: 'claude-cli', workspace: '/p/api' },
      { id: 'b', adapter: 'claude-cli', workspace: '/p/web' },
      { id: 'c', adapter: 'claude-cli', workspace: '/p/api' },
    ]);
    expect(rooms.map((r) => [r.name, r.agentIds])).toEqual([
      ['api', ['a', 'c']],
      ['web', ['b']],
    ]);
  });

  it('an agent in a worktree belongs to the room of the project it was made from', () => {
    const rooms = groupAgentsIntoRooms([
      { id: 'a', adapter: 'claude-cli', workspace: '/p/api.crew/a', worktreeOf: '/p/api' },
      { id: 'b', adapter: 'claude-cli', workspace: '/p/api.crew/b', worktreeOf: '/p/api' },
    ]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({ folder: '/p/api', git: true, agentIds: ['a', 'b'] });
  });

  it('practice agents in their private default folders share one Practice room', () => {
    const rooms = groupAgentsIntoRooms([
      {
        id: 'a',
        adapter: 'mock',
        workspace: 'C:\\Users\\me\\AppData\\crew\\workspaces\\scout-1a2b3c4d',
      },
      {
        id: 'b',
        adapter: 'mock',
        workspace: 'C:\\Users\\me\\AppData\\crew\\workspaces\\pixel-5e6f7a8b',
      },
      { id: 'c', adapter: 'claude-cli', workspace: 'C:\\code\\shop' },
    ]);
    expect(rooms.map((r) => [r.name, r.agentIds])).toEqual([
      ['Practice room', ['a', 'b']],
      ['shop', ['c']],
    ]);
  });

  it('a practice agent the owner pointed at a real folder is a project like any other', () => {
    const rooms = groupAgentsIntoRooms([{ id: 'a', adapter: 'mock', workspace: '/p/recipes' }]);
    expect(rooms[0]).toMatchObject({ name: 'recipes', practice: false });
    expect(isDefaultPracticeFolder('/x/workspaces/scout-1a2b3c4d')).toBe(true);
    expect(isDefaultPracticeFolder('/x/workspaces/scout')).toBe(false);
  });

  it('two different folders with the same name get different room names', () => {
    const rooms = groupAgentsIntoRooms([
      { id: 'a', adapter: 'claude-cli', workspace: '/a/app' },
      { id: 'b', adapter: 'claude-cli', workspace: '/b/app' },
    ]);
    expect(rooms.map((r) => r.name)).toEqual(['app', 'app 2']);
  });

  it('no agents, no rooms', () => {
    expect(groupAgentsIntoRooms([])).toEqual([]);
  });
});

describe('which room an agent is in', () => {
  const rooms = [room('r1', '/p/api'), room('r2', '/p/web')];
  const agent = (id: string, roomId: string | null, extra = {}) => ({
    config: {
      id,
      adapter: 'claude-cli' as const,
      roomId,
      workspacePath: '/p/api',
      ...extra,
    },
  });

  it('uses the agent’s own room', () => {
    expect(roomOfAgent(agent('a', 'r2'), rooms)).toBe('r2');
  });

  it('a terminal session belongs to the room that holds its folder', () => {
    const external = {
      config: {
        id: 't',
        adapter: 'external' as const,
        workspacePath: '/p/web/src',
        external: { cwd: '/p/web/src' },
      },
    };
    expect(roomOfAgent(external, rooms)).toBe('r2');
    expect(
      roomOfAgent({ config: { ...external.config, external: { cwd: '/elsewhere' } } }, rooms),
    ).toBeNull();
  });

  it('shows one room at a time (a terminal session nobody claims is in none), and everyone when there are no rooms', () => {
    const external = {
      config: {
        id: 't',
        adapter: 'external' as const,
        workspacePath: '/x',
        external: { cwd: '/x' },
      },
    };
    const all = [agent('a', 'r1'), agent('b', 'r2'), external];
    expect(agentsInRoom(all, rooms, 'r1').map((a) => a.config.id)).toEqual(['a']);
    expect(agentsInRoom(all, rooms, 'r2').map((a) => a.config.id)).toEqual(['b']);
    expect(agentsInRoom(all, [], null)).toHaveLength(3);
  });

  it('a terminal session inside a room folder, or put in a room by the owner, is in that room only', () => {
    const inFolder = {
      config: {
        id: 't1',
        adapter: 'external' as const,
        workspacePath: '/p/web/src',
        external: { cwd: '/p/web/src' },
      },
    };
    const putIn = {
      config: {
        id: 't2',
        adapter: 'external' as const,
        roomId: 'r1',
        workspacePath: '/x',
        external: { cwd: '/x' },
      },
    };
    const all = [inFolder, putIn];
    expect(agentsInRoom(all, rooms, 'r1').map((a) => a.config.id)).toEqual(['t2']);
    expect(agentsInRoom(all, rooms, 'r2').map((a) => a.config.id)).toEqual(['t1']);
  });

  it('finds the room of a folder: exact, else the deepest room that contains it', () => {
    const list = [room('a', '/p'), room('b', '/p/api')];
    expect(findRoomForFolder(list, '/p/api')?.id).toBe('b');
    expect(findRoomForFolder(list, '/p/api/src/deep')?.id).toBe('b');
    expect(findRoomForFolder(list, '/p/web')?.id).toBe('a');
    expect(findRoomForFolder(list, '/q')).toBeUndefined();
  });
});

describe('terminal sessions no room claims', () => {
  const rooms = [room('r1', '/p/api', 'api'), room('r2', '/p/web', 'web')];
  const session = (id: string, cwd: string, roomId?: string) => ({
    config: {
      id,
      adapter: 'external' as const,
      ...(roomId ? { roomId } : {}),
      workspacePath: cwd,
      external: { cwd },
    },
  });
  const own = {
    config: { id: 'o', adapter: 'claude-cli' as const, roomId: 'r1', workspacePath: '/p/api' },
  };

  it('lists them by folder, in the order they appeared, and never lists an own agent or a claimed session', () => {
    const agents = [
      session('a', '/q/notes'),
      own,
      session('b', '/p/web/src'),
      session('c', '/q/notes'),
      session('d', '/z/other'),
      session('e', '/elsewhere', 'r1'),
    ];
    const groups = unclaimedSessions(agents, rooms);
    expect(groups.map((g) => [g.name, g.agentIds, g.dismissed])).toEqual([
      ['notes', ['a', 'c'], false],
      ['other', ['d'], false],
    ]);
  });

  it('matches folders the way paths compare (case and separators on Windows)', () => {
    const groups = unclaimedSessions(
      [session('a', 'C:\\Q\\Notes'), session('b', 'c:/q/notes/')],
      rooms,
      [],
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]!.agentIds).toEqual(['a', 'b']);
  });

  it('there is nothing to claim when there are no rooms', () => {
    expect(unclaimedSessions([session('a', '/q')], [])).toEqual([]);
  });

  it('a dismissed folder stays in the list (the lobby) but not in the hallway chip', () => {
    const agents = [session('a', '/q/notes'), session('d', '/z/other')];
    const groups = unclaimedSessions(agents, rooms, ['/Q/notes/']);
    expect(groups.map((g) => g.dismissed)).toEqual([true, false]);
    expect(hallwaySessionIds(groups)).toEqual(['d']);
  });

  it('making a room for the folder claims the sessions', () => {
    const agents = [session('a', '/q/notes'), session('b', '/q/notes/deeper')];
    const made = [...rooms, room('r3', '/q/notes', 'notes')];
    expect(unclaimedSessions(agents, rooms)).toHaveLength(2);
    expect(unclaimedSessions(agents, made)).toEqual([]);
    expect(agentsInRoom(agents, made, 'r3').map((a) => a.config.id)).toEqual(['a', 'b']);
  });

  it('dismissing and bringing back a folder keeps one entry per folder, capped', () => {
    expect(toggleDismissedFolder([], '/q/notes', true)).toEqual(['/q/notes']);
    expect(toggleDismissedFolder(['/q/notes'], '/Q/NOTES/', true)).toEqual(['/Q/NOTES/']);
    expect(toggleDismissedFolder(['/q/notes', '/a'], '/q/notes', false)).toEqual(['/a']);
    const many = Array.from({ length: MAX_DISMISSED_FOLDERS }, (_, i) => `/f${i}`);
    const next = toggleDismissedFolder(many, '/new', true);
    expect(next).toHaveLength(MAX_DISMISSED_FOLDERS);
    expect(next.at(-1)).toBe('/new');
    expect(next).not.toContain('/f0');
  });
});

describe('the room map', () => {
  const rooms = [room('r1', '/p/api', 'api'), room('r2', '/p/web', 'web')];
  const mk = (id: string, roomId: string, needs = false) => ({
    needs,
    config: { id, adapter: 'claude-cli' as const, roomId, workspacePath: '/p' },
  });
  const agents = [mk('a', 'r1'), mk('b', 'r2', true), mk('c', 'r2')];

  it('counts agents and who needs the owner per room', () => {
    const summaries = summarizeRooms(rooms, agents, (a) => a.needs);
    expect(summaries.map((s) => [s.room.id, s.agents, s.needsYou])).toEqual([
      ['r1', 1, 0],
      ['r2', 2, 1],
    ]);
  });

  it('counts who is working (an agent that needs you counts as needing, not working)', () => {
    const busy = new Set(['a', 'b', 'c']);
    const summaries = summarizeRooms(
      rooms,
      agents,
      (a) => a.needs,
      (a) => busy.has(a.config.id),
    );
    expect(summaries.map((s) => [s.room.id, s.working, s.needsYou])).toEqual([
      ['r1', 1, 0],
      ['r2', 1, 1],
    ]);
  });

  it("a session's running helpers are agents of its room too, with the lead / helper split kept", () => {
    const helpers: Record<string, number> = { a: 8, c: 1 };
    const summaries = summarizeRooms(
      rooms,
      agents,
      (a) => a.needs,
      () => false,
      (a) => helpers[a.config.id] ?? 0,
    );
    expect(summaries.map((s) => [s.room.id, s.agents, s.leads, s.helpers])).toEqual([
      ['r1', 9, 1, 8],
      ['r2', 3, 2, 1],
    ]);
  });

  it('the badge counts only OTHER rooms that need you', () => {
    const summaries = summarizeRooms(rooms, agents, (a) => a.needs);
    expect(otherRoomsNeedingYou(summaries, 'r1')).toBe(1);
    expect(otherRoomsNeedingYou(summaries, 'r2')).toBe(0);
    expect(otherRoomsNeedingYou(summaries, null)).toBe(1);
  });

  it('gives the shown room and every room that needs you a tab, then fills in lobby order', () => {
    const many = Array.from({ length: 10 }, (_, i) => room(`r${i}`, `/p/${i}`));
    const summary = (r: Room, needsYou = 0) => ({
      room: r,
      agents: 1,
      leads: 1,
      helpers: 0,
      needsYou,
      working: 0,
    });
    const all = many.map((r) => summary(r, r.id === 'r8' ? 2 : 0));
    const { shown, hidden } = roomTabs(all, 'r9');
    expect(shown.map((s) => s.room.id)).toEqual(['r0', 'r1', 'r2', 'r3', 'r8', 'r9']);
    expect(hidden).toBe(4);
    expect(roomTabs(all.slice(0, 3), 'r0')).toMatchObject({ hidden: 0 });
    // more rooms need you than there are tabs: they all show
    const noisy = many.map((r) => summary(r, 1));
    expect(roomTabs(noisy, 'r0').shown).toHaveLength(10);
  });

  it('starts in the remembered room, else the first with agents, else the first', () => {
    const counts = new Map([['r2', 3]]);
    expect(initialRoom(rooms, counts, 'r1')).toBe('r1');
    expect(initialRoom(rooms, counts, 'gone')).toBe('r2');
    expect(initialRoom(rooms, new Map(), '')).toBe('r1');
    expect(initialRoom([], counts, 'r1')).toBeNull();
  });

  it('filters by every word in the name or folder', () => {
    expect(filterRooms(rooms, '').length).toBe(2);
    expect(filterRooms(rooms, 'we').map((r) => r.id)).toEqual(['r2']);
    expect(filterRooms(rooms, 'p api').map((r) => r.id)).toEqual(['r1']);
    expect(filterRooms(rooms, 'nothing')).toEqual([]);
  });
});

describe('what blocks Create', () => {
  const base = {
    name: 'Recipes',
    startFrom: 'new' as const,
    parentFolder: '/p',
    existingFolder: null,
    crewCount: 2,
    engine: 'claude-cli' as const,
  };

  it('is ready with a name, a place and a crew', () => {
    expect(newProjectMissing(base)).toBeNull();
  });

  it('says what is missing, in order', () => {
    expect(newProjectMissing({ ...base, name: ' ' })).toMatch(/name/);
    expect(newProjectMissing({ ...base, parentFolder: null })).toMatch(/where/);
    expect(newProjectMissing({ ...base, startFrom: 'existing', existingFolder: null })).toMatch(
      /folder/,
    );
    expect(newProjectMissing({ ...base, crewCount: 0 })).toMatch(/at least one/);
    expect(newProjectMissing({ ...base, crewCount: 9 })).toMatch(/room for 8/);
  });

  it('refuses a temp folder for Claude Code but not for the practice agents', () => {
    const info = { problem: null, disallowed: true, hasFiles: false, exists: false };
    expect(newProjectMissing({ ...base, pathInfo: info })).toMatch(/temp or app folder/);
    expect(newProjectMissing({ ...base, engine: 'mock', pathInfo: info })).toBeNull();
  });

  it('refuses a new folder that already has files', () => {
    const info = { problem: null, disallowed: false, hasFiles: true, exists: true };
    expect(newProjectMissing({ ...base, pathInfo: info })).toMatch(/already exists/);
    expect(
      newProjectMissing({ ...base, startFrom: 'existing', existingFolder: '/p/x', pathInfo: info }),
    ).toBeNull();
  });
});

describe('moving an agent to another room', () => {
  const rooms = [room('r1', '/p/api'), room('r2', '/p/web'), room('r3', '/p/docs')];
  const agent = (id: string, roomId: string, workspacePath = '/p/api', extra = {}) => ({
    config: { id, adapter: 'claude-cli' as const, roomId, workspacePath, ...extra },
  });

  it('lists every other room with its count, and says when the folders match', () => {
    const scout = agent('scout', 'r1');
    const crew = [scout, agent('a', 'r2', '/p/web'), agent('b', 'r2', '/p/web')];
    const options = moveOptions(scout, rooms, crew);
    expect(options.map((o) => [o.room.id, o.agents, o.full, o.sameFolder])).toEqual([
      ['r2', 2, false, false],
      ['r3', 0, false, false],
    ]);
  });

  it('a room with twelve of the owner’s agents is full at twelve; terminal sessions do not count', () => {
    const scout = agent('scout', 'r1');
    const crew = [
      scout,
      ...Array.from({ length: 12 }, (_, i) => agent(`w${i}`, 'r2', '/p/web')),
      { config: { id: 't', adapter: 'external' as const, roomId: 'r3', workspacePath: '/p/docs' } },
    ];
    const byId = Object.fromEntries(moveOptions(scout, rooms, crew).map((o) => [o.room.id, o]));
    expect(byId.r2?.full).toBe(true);
    expect(byId.r3?.full).toBe(false);
    expect(byId.r3?.agents).toBe(0);
  });

  it('an agent in a Crew worktree of the room’s repository already works in that project', () => {
    const worktree = agent('wt', 'r1', '/crew/worktrees/wt', { worktreeOf: '/p/web' });
    const [option] = moveOptions(
      worktree,
      [room('r1', '/p/api'), room('r2', '/p/web')],
      [worktree],
    );
    expect(option?.sameFolder).toBe(true);
  });
});
