// Project rooms (UTILITY_PASS B7) and the New project flow.

import { comparablePath, pathSegments } from './paths';
import { MAX_AGENTS_PER_ROOM, type AdapterKind, type PermissionProfile } from './agent';
import type { CharacterPreference } from './agentTemplates';

export const MAX_ROOMS = 50;
export const MAX_ROOM_NAME = 60;

export interface Room {
  id: string;
  name: string;
  folder: string;
  createdAt: number;
  // The folder is a git repository (a hint stored when the room is made; git itself stays the
  // truth)
  git: boolean;
  template: string;
  sort: number;
  goal?: string | null;
  // A soft daily figure for the tokens Crew saw the room use (roomGoal.ts).
  dailyBudget?: number | null;
}

export const PROJECT_TEMPLATE_IDS = ['blank', 'web', 'script', 'writing', 'research'] as const;
export type ProjectTemplateId = (typeof PROJECT_TEMPLATE_IDS)[number];

export interface ProjectTemplate {
  id: ProjectTemplateId;
  label: string;
  blurb: string;
  crew: readonly string[];
  // What goes in README.md when the folder has none: a heading and a prompt to fill in. No code.
  readme: (name: string) => string;
  // What goes in .gitignore when the folder has none and git is on.
  gitignore: string;
}

const COMMON_IGNORE = ['.DS_Store', 'Thumbs.db', '*.log', '.env', '.env.*', '!.env.example'];

const lines = (...parts: readonly (string | readonly string[])[]): string =>
  parts.flat().join('\n') + '\n';

export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  {
    id: 'blank',
    label: 'Blank',
    blurb: 'An empty folder and one lead.',
    crew: ['lead'],
    readme: (name) => lines(`# ${name}`, '', 'What is this project for? Write it here.'),
    gitignore: lines(COMMON_IGNORE),
  },
  {
    id: 'web',
    label: 'Web app',
    blurb: 'A lead, a builder and a tester.',
    crew: ['lead', 'builder', 'tester'],
    readme: (name) =>
      lines(
        `# ${name}`,
        '',
        'A web app. Say what it should do and who it is for.',
        '',
        '## Run it',
        '',
        'Fill this in once there is something to run.',
      ),
    gitignore: lines(
      'node_modules/',
      'dist/',
      'build/',
      '.next/',
      '.vite/',
      'coverage/',
      COMMON_IGNORE,
    ),
  },
  {
    id: 'script',
    label: 'Script',
    blurb: 'A lead and a builder for a small tool.',
    crew: ['lead', 'builder'],
    readme: (name) =>
      lines(
        `# ${name}`,
        '',
        'A script or small command-line tool. Say what goes in and what comes out.',
        '',
        '## Usage',
        '',
        'Fill this in once there is something to run.',
      ),
    gitignore: lines('__pycache__/', '*.pyc', '.venv/', 'venv/', 'node_modules/', COMMON_IGNORE),
  },
  {
    id: 'writing',
    label: 'Writing',
    blurb: 'A writer and an organizer for drafts.',
    crew: ['writer', 'organizer'],
    readme: (name) =>
      lines(
        `# ${name}`,
        '',
        'What are you writing, and who is it for?',
        '',
        '## Notes',
        '',
        'Voice, length and anything the writer should keep in mind.',
      ),
    gitignore: lines('*.tmp', '~$*', '.~lock.*#', COMMON_IGNORE),
  },
  {
    id: 'research',
    label: 'Research',
    blurb: 'A researcher and a writer for findings.',
    crew: ['researcher', 'writer'],
    readme: (name) =>
      lines(
        `# ${name}`,
        '',
        'What do you want to find out?',
        '',
        '## Sources',
        '',
        'Papers, links and folders to look through.',
      ),
    gitignore: lines('.ipynb_checkpoints/', '*.tmp', COMMON_IGNORE),
  },
];

export const projectTemplateById = (id: string): ProjectTemplate | undefined =>
  PROJECT_TEMPLATES.find((t) => t.id === id);

const RESERVED_FOLDER_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;

export function projectSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  if (!slug) return 'project';
  return RESERVED_FOLDER_NAMES.test(slug) ? `${slug}-project` : slug;
}

export function folderName(path: string): string {
  const parts = pathSegments(path.trim());
  return parts.length === 0 ? path.trim() : parts[parts.length - 1]!;
}

export const NEW_PROJECT_ENGINES = ['claude-cli', 'codex-cli', 'mock'] as const;
export type NewProjectEngine = Extract<AdapterKind, 'claude-cli' | 'codex-cli' | 'mock'>;

export const MAX_CREW = 8;

export interface NewProjectCrewMember {
  templateId: string;
  name: string;
  role: string;
  /** "#rrggbb" */
  color: string;
  model: string | null;
  permissionProfile: PermissionProfile;
  characterId: string | null;
  character?: CharacterPreference;
}

export interface NewProjectInput {
  name: string;
  // 'new' makes `<parentFolder>/<slug>`; 'existing' uses `existingFolder` as it is.
  startFrom: 'new' | 'existing';
  parentFolder?: string;
  existingFolder?: string;
  gitInit: boolean;
  template: ProjectTemplateId;
  engine: NewProjectEngine;
  // Each starter agent in its own git worktree (only for an existing repository with commits;
  // default on).
  isolate?: boolean;
  crew: NewProjectCrewMember[];
  notes: string[];
  /** Present = the user confirmed THIS exact CLAUDE.md block (its fingerprintText) */
  claudeMdBlockHash?: string;
}

export interface NewProjectResult {
  ok: true;
  room: Room;
  /** the agents that were hired, in crew order */
  agentIds: string[];
  folder: string;
  notices: string[];
  // CLAUDE.md was written (the exact text the user confirmed).
  claudeMdWritten: boolean;
}
export type CreateProjectResult = NewProjectResult | { ok: false; error: string };

export interface ProjectPathInfo {
  folder: string;
  exists: boolean;
  hasFiles: boolean;
  isGit: boolean;
  /** A git repository with at least one commit (so each agent may have its own branch) */
  hasCommits: boolean;
  hasReadme: boolean;
  hasClaudeMd: boolean;
  disallowed: boolean;
  /** set when the parent folder is missing or not a folder, or the name is unusable */
  problem: string | null;
  roomId: string | null;
}

// What still blocks Create, as one sentence for a tooltip.
export function newProjectMissing(input: {
  name: string;
  startFrom: 'new' | 'existing';
  parentFolder: string | null;
  existingFolder: string | null;
  crewCount: number;
  pathInfo?: Pick<ProjectPathInfo, 'problem' | 'disallowed' | 'hasFiles' | 'exists'> | null;
  engine: NewProjectEngine;
}): string | null {
  if (input.name.trim() === '') return 'Give the project a name.';
  if (input.name.trim().length > MAX_ROOM_NAME)
    return `The name can be at most ${MAX_ROOM_NAME} characters.`;
  if (input.startFrom === 'new' && input.parentFolder === null) return 'Choose where it goes.';
  if (input.startFrom === 'existing' && input.existingFolder === null) return 'Choose the folder.';
  if (input.crewCount === 0) return 'Pick at least one agent.';
  if (input.crewCount > MAX_CREW) return `The office has room for ${MAX_CREW} agents.`;
  const info = input.pathInfo;
  if (info?.problem) return info.problem;
  if (info?.disallowed && input.engine !== 'mock')
    return 'Claude Code agents can’t work in a temp or app folder.';
  if (input.startFrom === 'new' && info?.exists && info.hasFiles)
    return 'That folder already exists and has files in it.';
  return null;
}

export function isDefaultPracticeFolder(path: string): boolean {
  const parts = pathSegments(path);
  const last = parts[parts.length - 1] ?? '';
  return parts[parts.length - 2]?.toLowerCase() === 'workspaces' && /-[0-9a-f]{8}$/.test(last);
}

export interface RoomableAgent {
  id: string;
  adapter: string;
  workspace: string;
  worktreeOf?: string | null;
}

export interface PlannedRoom {
  folder: string;
  name: string;
  agentIds: string[];
  git: boolean;
  practice: boolean;
}

export const projectFolderOf = (agent: Pick<RoomableAgent, 'workspace' | 'worktreeOf'>): string =>
  agent.worktreeOf ? agent.worktreeOf : agent.workspace;

const dirOf = (path: string): string => {
  const cleaned = path.replace(/[\\/]+$/, '');
  const at = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
  return at <= 0 ? cleaned : cleaned.slice(0, at);
};

export function groupAgentsIntoRooms(agents: readonly RoomableAgent[]): PlannedRoom[] {
  const rooms = new Map<string, PlannedRoom>();
  const usedNames = new Map<string, number>();
  const unique = (name: string): string => {
    const n = (usedNames.get(name.toLowerCase()) ?? 0) + 1;
    usedNames.set(name.toLowerCase(), n);
    return n === 1 ? name : `${name} ${n}`;
  };
  for (const agent of agents) {
    const practice = agent.adapter === 'mock' && isDefaultPracticeFolder(agent.workspace);
    const folder = practice ? dirOf(agent.workspace) : projectFolderOf(agent);
    const key = practice ? '\u0000practice' : comparablePath(folder);
    let room = rooms.get(key);
    if (!room) {
      room = {
        folder,
        name: unique(practice ? 'Practice room' : folderName(folder)),
        agentIds: [],
        git: Boolean(agent.worktreeOf),
        practice,
      };
      rooms.set(key, room);
    }
    room.agentIds.push(agent.id);
    if (agent.worktreeOf) room.git = true;
  }
  return [...rooms.values()];
}

export function findRoomForFolder<T extends Pick<Room, 'folder'>>(
  rooms: readonly T[],
  folder: string,
): T | undefined {
  const key = comparablePath(folder);
  const exact = rooms.find((r) => comparablePath(r.folder) === key);
  if (exact) return exact;
  let best: T | undefined;
  for (const room of rooms) {
    const base = comparablePath(room.folder);
    if (
      base !== '' &&
      key.startsWith(base + '/') &&
      (!best || base.length > comparablePath(best.folder).length)
    )
      best = room;
  }
  return best;
}

export interface RoomedAgent {
  config: {
    id: string;
    adapter: AdapterKind;
    roomId?: string | null;
    workspacePath: string;
    worktreeOf?: string;
    external?: { cwd: string };
  };
}

export function roomOfAgent(
  agent: RoomedAgent,
  rooms: readonly Pick<Room, 'id' | 'folder'>[],
): string | null {
  const own = agent.config.roomId;
  if (own && rooms.some((r) => r.id === own)) return own;
  if (agent.config.adapter === 'external' && agent.config.external) {
    return findRoomForFolder(rooms, agent.config.external.cwd)?.id ?? null;
  }
  return null;
}

export function agentsInRoom<T extends RoomedAgent>(
  agents: readonly T[],
  rooms: readonly Pick<Room, 'id' | 'folder'>[],
  currentRoomId: string | null,
): T[] {
  if (rooms.length === 0 || currentRoomId === null) return [...agents];
  return agents.filter((a) => roomOfAgent(a, rooms) === currentRoomId);
}

export interface UnclaimedFolder {
  /** The sessions' working directory, as the first of them reported it */
  folder: string;
  /** comparablePath(folder): what dismissals and grouping match on */
  key: string;
  name: string;
  agentIds: string[];
  dismissed: boolean;
}

export const MAX_DISMISSED_FOLDERS = 100;

/** The terminal sessions no room claims, grouped by their folder, in the order they first appeared */
export function unclaimedSessions<T extends RoomedAgent>(
  agents: readonly T[],
  rooms: readonly Pick<Room, 'id' | 'folder'>[],
  dismissedFolders: readonly string[] = [],
): UnclaimedFolder[] {
  if (rooms.length === 0) return [];
  const dismissed = new Set(dismissedFolders.map(comparablePath));
  const groups = new Map<string, UnclaimedFolder>();
  for (const agent of agents) {
    if (agent.config.adapter !== 'external' || !agent.config.external) continue;
    if (roomOfAgent(agent, rooms) !== null) continue;
    const folder = agent.config.external.cwd;
    const key = comparablePath(folder);
    let group = groups.get(key);
    if (!group) {
      group = {
        folder,
        key,
        name: folderName(folder),
        agentIds: [],
        dismissed: dismissed.has(key),
      };
      groups.set(key, group);
    }
    group.agentIds.push(agent.config.id);
  }
  return [...groups.values()];
}

export const hallwaySessionIds = (folders: readonly UnclaimedFolder[]): string[] =>
  folders.filter((f) => !f.dismissed).flatMap((f) => f.agentIds);

export function toggleDismissedFolder(
  dismissed: readonly string[],
  folder: string,
  on: boolean,
): string[] {
  const key = comparablePath(folder);
  const rest = dismissed.filter((d) => comparablePath(d) !== key);
  return (on ? [...rest, folder] : rest).slice(-MAX_DISMISSED_FOLDERS);
}

export interface RoomSummary {
  room: Room;
  agents: number;
  leads: number;
  helpers: number;
  needsYou: number;
  working: number;
}

export function summarizeRooms<T extends RoomedAgent>(
  rooms: readonly Room[],
  agents: readonly T[],
  needs: (agent: T) => boolean,
  working: (agent: T) => boolean = () => false,
  helpers: (agent: T) => number = () => 0,
): RoomSummary[] {
  return rooms.map((room) => {
    const inRoom = agents.filter((a) => roomOfAgent(a, rooms) === room.id);
    const helperCount = inRoom.reduce((sum, a) => sum + helpers(a), 0);
    return {
      room,
      agents: inRoom.length + helperCount,
      leads: inRoom.length,
      helpers: helperCount,
      needsYou: inRoom.filter(needs).length,
      working: inRoom.filter((a) => !needs(a) && working(a)).length,
    };
  });
}

// How many rooms OTHER than the current one have somebody waiting for the user (the lobby icon's
// badge).
export const otherRoomsNeedingYou = (
  summaries: readonly RoomSummary[],
  currentRoomId: string | null,
): number => summaries.filter((s) => s.room.id !== currentRoomId && s.needsYou > 0).length;

export const MAX_ROOM_TABS = 6;

export function roomTabs(
  summaries: readonly RoomSummary[],
  currentRoomId: string | null,
  max: number = MAX_ROOM_TABS,
): { shown: RoomSummary[]; hidden: number } {
  const must = new Set(
    summaries.filter((s) => s.room.id === currentRoomId || s.needsYou > 0).map((s) => s.room.id),
  );
  const keep = new Set(must);
  for (const s of summaries) {
    if (keep.size >= Math.max(max, must.size)) break;
    keep.add(s.room.id);
  }
  const shown = summaries.filter((s) => keep.has(s.room.id));
  return { shown, hidden: summaries.length - shown.length };
}

/** Which room to show on start */
export function initialRoom(
  rooms: readonly Room[],
  agentCounts: ReadonlyMap<string, number>,
  remembered: string,
): string | null {
  if (rooms.length === 0) return null;
  if (rooms.some((r) => r.id === remembered)) return remembered;
  return (rooms.find((r) => (agentCounts.get(r.id) ?? 0) > 0) ?? rooms[0]!).id;
}

export function filterRooms<T extends Pick<Room, 'name' | 'folder'>>(
  rooms: readonly T[],
  query: string,
): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rooms];
  return rooms.filter((r) => {
    const hay = `${r.name} ${r.folder}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export interface MoveOption {
  room: Room;
  agents: number;
  full: boolean;
  sameFolder: boolean;
}

// Every room an agent could move to (all but its own), with how full it is and whether the folders
// match
export function moveOptions<T extends RoomedAgent>(
  agent: T,
  rooms: readonly Room[],
  agents: readonly T[],
): MoveOption[] {
  const own = roomOfAgent(agent, rooms);
  const mine = [agent.config.workspacePath, agent.config.worktreeOf].filter(
    (p): p is string => p !== undefined && p !== '',
  );
  return rooms
    .filter((r) => r.id !== own)
    .map((room) => {
      const count = agents.filter(
        (a) => a.config.adapter !== 'external' && roomOfAgent(a, rooms) === room.id,
      ).length;
      return {
        room,
        agents: count,
        full: count >= MAX_AGENTS_PER_ROOM,
        sameFolder: mine.some((p) => comparablePath(p) === comparablePath(room.folder)),
      };
    });
}
