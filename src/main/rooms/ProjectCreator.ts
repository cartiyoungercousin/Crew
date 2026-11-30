import { mkdirSync, readdirSync, statSync, writeFileSync, type Stats } from 'node:fs';
import { basename, dirname, isAbsolute, join, parse, resolve } from 'node:path';
import {
  MAX_NAME_LENGTH,
  MAX_ROLE_LENGTH,
  PERMISSION_PROFILES,
  type NewAgentInput,
  type PermissionProfile,
} from '@shared/agent';
import {
  buildPinnedBlock,
  cleanNoteText,
  fingerprintText,
  MAX_NOTES_PER_ROOM,
} from '@shared/claudeMd';
import { MODEL_NAME_PATTERN } from '@shared/agentTemplates';
import { isEngine } from '@shared/engines';
import type { CreateAgentResult } from '@shared/ipc';
import {
  MAX_CREW,
  MAX_ROOM_NAME,
  NEW_PROJECT_ENGINES,
  type NewProjectEngine,
  PROJECT_TEMPLATE_IDS,
  projectSlug,
  projectTemplateById,
  type CreateProjectResult,
  type NewProjectCrewMember,
  type NewProjectInput,
  type ProjectPathInfo,
  type ProjectTemplateId,
  type Room,
} from '@shared/rooms';
import { isGitAvailable, isRepo, headCommit, runGit } from '../git/git';
import { log, logError } from '../log';
import type { NotesService } from './NotesService';
import type { RoomService } from './RoomService';

const MAX_PATH_LENGTH = 1000;
const COLOR = /^#[0-9a-f]{6}$/i;
const CHARACTER_ID = /^[a-z0-9][a-z0-9_-]{0,47}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

export const DISALLOWED_PROJECT_FOLDER =
  'Claude Code agents can’t work in a temp, scratch or Crew data folder. Pick a project folder.';

type Parsed = { ok: true; input: NewProjectInput } | { ok: false; error: string };

function label(
  value: unknown,
  what: string,
  max: number,
): { ok: true; text: string } | { ok: false; error: string } {
  if (typeof value !== 'string' || value.trim() === '')
    return { ok: false, error: `${what} is required.` };
  const text = value.trim();
  if (text.length > max) return { ok: false, error: `${what} must be at most ${max} characters.` };
  if (CONTROL.test(text)) return { ok: false, error: `${what} has invalid characters.` };
  return { ok: true, text };
}

function folderArg(
  value: unknown,
  what: string,
): { ok: true; path: string } | { ok: false; error: string } {
  if (
    typeof value !== 'string' ||
    value.trim() === '' ||
    value.length > MAX_PATH_LENGTH ||
    value.includes('\0') ||
    !isAbsolute(value.trim())
  ) {
    return { ok: false, error: `${what} must be a full folder path.` };
  }
  const path = resolve(value.trim());
  if (parse(path).root === path) return { ok: false, error: 'Pick a folder, not a whole drive.' };
  return { ok: true, path };
}

function parseMember(
  value: unknown,
): { ok: true; member: NewProjectCrewMember } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Bad crew member.' };
  }
  const raw = value as Record<string, unknown>;
  const name = label(raw.name, 'Name', MAX_NAME_LENGTH);
  if (!name.ok) return name;
  const role = label(raw.role, 'Role', MAX_ROLE_LENGTH);
  if (!role.ok) return role;
  if (typeof raw.color !== 'string' || !COLOR.test(raw.color)) {
    return { ok: false, error: 'Color must look like #1a2b3c.' };
  }
  let model: string | null = null;
  if (raw.model !== undefined && raw.model !== null && raw.model !== '') {
    if (typeof raw.model !== 'string' || !MODEL_NAME_PATTERN.test(raw.model)) {
      return { ok: false, error: 'Invalid model name.' };
    }
    model = raw.model;
  }
  if (!PERMISSION_PROFILES.includes(raw.permissionProfile as PermissionProfile)) {
    return { ok: false, error: 'Unknown permission profile.' };
  }
  let characterId: string | null = null;
  if (raw.characterId !== undefined && raw.characterId !== null) {
    if (typeof raw.characterId !== 'string' || !CHARACTER_ID.test(raw.characterId)) {
      return { ok: false, error: 'Invalid character.' };
    }
    characterId = raw.characterId;
  }
  const templateId =
    typeof raw.templateId === 'string' && raw.templateId.length <= 64 ? raw.templateId : 'custom';
  return {
    ok: true,
    member: {
      templateId,
      name: name.text,
      role: role.text,
      color: raw.color.toLowerCase(),
      model,
      permissionProfile: raw.permissionProfile as PermissionProfile,
      characterId,
    },
  };
}

/** Check the New project form from a window */
export function parseNewProject(value: unknown): Parsed {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Bad request.' };
  }
  const raw = value as Record<string, unknown>;
  const name = label(raw.name, 'The name', MAX_ROOM_NAME);
  if (!name.ok) return name;
  if (raw.startFrom !== 'new' && raw.startFrom !== 'existing') {
    return { ok: false, error: 'Choose a new folder or an existing one.' };
  }
  if (!(NEW_PROJECT_ENGINES as readonly unknown[]).includes(raw.engine))
    return { ok: false, error: 'Unknown engine.' };
  if (!PROJECT_TEMPLATE_IDS.includes(raw.template as ProjectTemplateId)) {
    return { ok: false, error: 'Unknown starter template.' };
  }
  if (typeof raw.gitInit !== 'boolean') return { ok: false, error: 'Bad request.' };
  if (!Array.isArray(raw.crew) || raw.crew.length === 0) {
    return { ok: false, error: 'Pick at least one agent.' };
  }
  if (raw.crew.length > MAX_CREW)
    return { ok: false, error: `The office has room for ${MAX_CREW} agents.` };
  const crew: NewProjectCrewMember[] = [];
  for (const item of raw.crew) {
    const member = parseMember(item);
    if (!member.ok) return member;
    crew.push(member.member);
  }
  const notesRaw = raw.notes === undefined ? [] : raw.notes;
  if (!Array.isArray(notesRaw) || notesRaw.length > MAX_NOTES_PER_ROOM) {
    return { ok: false, error: 'Too many notes.' };
  }
  const notes: string[] = [];
  for (const note of notesRaw) {
    const cleaned = cleanNoteText(typeof note === 'string' ? note : '');
    if (!cleaned.ok) return cleaned;
    notes.push(cleaned.text);
  }
  const input: NewProjectInput = {
    name: name.text,
    startFrom: raw.startFrom,
    gitInit: raw.gitInit,
    template: raw.template as ProjectTemplateId,
    engine: raw.engine as NewProjectEngine,
    crew,
    notes,
  };
  if (raw.startFrom === 'new') {
    const parent = folderArg(raw.parentFolder, 'The location');
    if (!parent.ok) return parent;
    input.parentFolder = parent.path;
  } else {
    const folder = folderArg(raw.existingFolder, 'The folder');
    if (!folder.ok) return folder;
    input.existingFolder = folder.path;
  }
  if (raw.isolate !== undefined) {
    if (typeof raw.isolate !== 'boolean') return { ok: false, error: 'Bad request.' };
    input.isolate = raw.isolate;
  }
  if (raw.claudeMdBlockHash !== undefined) {
    if (typeof raw.claudeMdBlockHash !== 'string' || raw.claudeMdBlockHash.length > 64) {
      return { ok: false, error: 'Bad request.' };
    }
    input.claudeMdBlockHash = raw.claudeMdBlockHash;
  }
  return { ok: true, input };
}

export interface ProjectFs {
  stat(path: string): Stats | null;
  readdir(path: string): string[];
  mkdir(path: string): void;
  writeNew(path: string, text: string): void;
}

export const realProjectFs: ProjectFs = {
  stat: (path) => {
    try {
      return statSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  },
  readdir: (path) => readdirSync(path),
  mkdir: (path) => void mkdirSync(path),
  writeNew: (path, text) => writeFileSync(path, text, { encoding: 'utf8', flag: 'wx' }),
};

export interface ProjectGit {
  isAvailable(): Promise<boolean>;
  isRepo(folder: string): Promise<boolean>;
  hasCommits(folder: string): Promise<boolean>;
  init(folder: string): Promise<{ ok: true } | { ok: false; error: string }>;
}

export const realProjectGit: ProjectGit = {
  isAvailable: isGitAvailable,
  isRepo,
  hasCommits: async (folder) => (await headCommit(folder)) !== null,
  init: async (folder) => {
    const result = await runGit(['init'], { cwd: folder });
    return result.code === 0
      ? { ok: true }
      : { ok: false, error: result.stderr.trim().split('\n')[0] || 'git init failed' };
  },
};

export interface ProjectCreatorOptions {
  rooms: RoomService;
  notes: NotesService;
  agents: {
    createAgentIsolated(raw: unknown): Promise<CreateAgentResult>;
    /** The user's own agents already in the room of this folder (0 when it has no room yet) */
    ownCount(folder: string): number;
  };
  /** The existing "no temp / scratchpad / Crew data folder" rule for a Claude Code agent's folder */
  isDisallowedFolder: (path: string) => boolean;
  maxAgents: number;
  fs?: ProjectFs;
  git?: ProjectGit;
}

type Resolved = { ok: true; folder: string; parent: string | null } | { ok: false; error: string };

export class ProjectCreator {
  private readonly fs: ProjectFs;
  private readonly git: ProjectGit;

  constructor(private readonly options: ProjectCreatorOptions) {
    this.fs = options.fs ?? realProjectFs;
    this.git = options.git ?? realProjectGit;
  }

  // Which folder the form means. Pure path work plus two stats; creates nothing.
  private resolveFolder(input: {
    name: string;
    startFrom: 'new' | 'existing';
    parentFolder?: string;
    existingFolder?: string;
  }): Resolved {
    if (input.startFrom === 'existing') {
      const folder = folderArg(input.existingFolder, 'The folder');
      if (!folder.ok) return folder;
      const stat = this.safeStat(folder.path);
      if (!stat || !stat.isDirectory()) return { ok: false, error: 'That folder is not there.' };
      return { ok: true, folder: folder.path, parent: null };
    }
    const parentArg = folderArg(input.parentFolder, 'The location');
    if (!parentArg.ok) return parentArg;
    const parentStat = this.safeStat(parentArg.path);
    if (!parentStat || !parentStat.isDirectory()) {
      return { ok: false, error: 'The location is not there. Choose a folder that exists.' };
    }
    const slug = projectSlug(input.name);
    const folder = join(parentArg.path, slug);
    // The slug has no separators and no dots, so this always holds; it is checked anyway because a
    // write follows.
    if (basename(folder) !== slug || dirname(folder) !== parentArg.path) {
      return { ok: false, error: 'That name cannot be used as a folder.' };
    }
    return { ok: true, folder, parent: parentArg.path };
  }

  private safeStat(path: string): Stats | null {
    try {
      return this.fs.stat(path);
    } catch {
      return null;
    }
  }

  async inspect(raw: unknown): Promise<ProjectPathInfo> {
    const base: ProjectPathInfo = {
      folder: '',
      exists: false,
      hasFiles: false,
      isGit: false,
      hasCommits: false,
      hasReadme: false,
      hasClaudeMd: false,
      disallowed: false,
      problem: null,
      roomId: null,
    };
    const value = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const name = typeof value.name === 'string' ? value.name : '';
    const startFrom = value.startFrom === 'existing' ? 'existing' : 'new';
    const resolved = this.resolveFolder({
      name,
      startFrom,
      ...(typeof value.parentFolder === 'string' ? { parentFolder: value.parentFolder } : {}),
      ...(typeof value.existingFolder === 'string' ? { existingFolder: value.existingFolder } : {}),
    });
    if (!resolved.ok) {
      // Before the user has picked anything there is nothing to complain about
      const picked = startFrom === 'new' ? value.parentFolder : value.existingFolder;
      return { ...base, problem: picked === undefined || picked === null ? null : resolved.error };
    }
    const folder = resolved.folder;
    const stat = this.safeStat(folder);
    const exists = stat !== null;
    let hasFiles = false;
    let hasReadme = false;
    let hasClaudeMd = false;
    if (exists && stat.isDirectory()) {
      try {
        const names = this.fs.readdir(folder);
        hasFiles = names.length > 0;
        hasReadme = names.some((n) => n.toLowerCase() === 'readme.md');
        hasClaudeMd = names.some((n) => n.toLowerCase() === 'claude.md');
      } catch {
        // unreadable: treated as having files, so Create refuses rather than guesses
        hasFiles = true;
      }
    } else if (exists) {
      return { ...base, folder, exists, problem: 'There is a file with that name.' };
    }
    const isGit = exists ? await this.git.isRepo(folder) : false;
    const hasCommits = isGit ? await this.git.hasCommits(folder) : false;
    const room = this.options.rooms
      .list()
      .find((r) => r.folder.toLowerCase() === folder.toLowerCase());
    return {
      ...base,
      folder,
      exists,
      hasFiles,
      isGit,
      hasCommits,
      hasReadme,
      hasClaudeMd,
      disallowed: this.options.isDisallowedFolder(folder),
      roomId: room?.id ?? null,
    };
  }

  async create(raw: unknown): Promise<CreateProjectResult> {
    const parsed = parseNewProject(raw);
    if (!parsed.ok) return parsed;
    const input = parsed.input;

    const resolved = this.resolveFolder(input);
    if (!resolved.ok) return resolved;
    const folder = resolved.folder;
    if (isEngine(input.engine) && this.options.isDisallowedFolder(folder)) {
      return { ok: false, error: DISALLOWED_PROJECT_FOLDER };
    }
    const inRoom = this.options.agents.ownCount(folder);
    if (inRoom + input.crew.length > this.options.maxAgents) {
      const space = Math.max(0, this.options.maxAgents - inRoom);
      return {
        ok: false,
        error: `A room holds ${this.options.maxAgents} agents; this one has space for ${space} more.`,
      };
    }
    const stat = this.safeStat(folder);
    if (input.startFrom === 'new' && stat) {
      if (!stat.isDirectory()) return { ok: false, error: 'There is a file with that name.' };
      let names: string[];
      try {
        names = this.fs.readdir(folder);
      } catch {
        return { ok: false, error: 'Crew could not look inside that folder.' };
      }
      if (names.length > 0) {
        return {
          ok: false,
          error:
            'That folder already exists and has files in it. Choose “Existing folder” to use it.',
        };
      }
    }
    // The user confirmed this exact CLAUDE.md block: check it is the one these notes make, before
    // anything is made
    const wantsClaudeMd = input.claudeMdBlockHash !== undefined;
    if (wantsClaudeMd) {
      if (input.notes.length === 0)
        return { ok: false, error: 'There are no notes to write to CLAUDE.md.' };
      if (fingerprintText(buildPinnedBlock(input.notes)) !== input.claudeMdBlockHash) {
        return {
          ok: false,
          error: 'The notes changed after you reviewed CLAUDE.md. Review them again.',
        };
      }
    }

    const notices: string[] = [];
    if (input.startFrom === 'new' && !stat) {
      try {
        this.fs.mkdir(folder);
      } catch (error) {
        logError('could not create the project folder:', error);
        return { ok: false, error: 'Crew could not create that folder.' };
      }
    }

    let isGit = await this.git.isRepo(folder);
    let initializedNow = false;
    if (input.gitInit && !isGit) {
      if (!(await this.git.isAvailable())) {
        notices.push('Git is not installed, so the folder has no repository.');
      } else {
        const result = await this.git.init(folder);
        if (result.ok) {
          isGit = true;
          initializedNow = true;
        } else notices.push(`git init did not work: ${result.error}`);
      }
    }
    const hasCommits = isGit ? await this.git.hasCommits(folder) : false;

    const template = projectTemplateById(input.template)!;
    // A README goes into a folder Crew just made (or one that is empty)
    const startedEmpty = input.startFrom === 'new' || this.folderIsEmpty(folder);
    if (startedEmpty) this.seedFile(folder, 'README.md', template.readme(input.name), notices);
    // The .gitignore goes with a repository Crew just started.
    if (initializedNow) this.seedFile(folder, '.gitignore', template.gitignore, notices);

    const made = this.options.rooms.createRoom({
      name: input.name,
      folder,
      git: isGit,
      template: input.template,
    });
    if (!made.ok) return made;
    const room: Room = made.room;

    if (input.notes.length > 0) this.options.notes.addMany(room.id, input.notes);
    let claudeMdWritten = false;
    if (wantsClaudeMd) {
      const written = this.options.notes.writeInitialClaudeMd(room);
      if (written.ok) claudeMdWritten = written.wrote;
      else notices.push(written.error);
    }

    const agentIds: string[] = [];
    const isolate = isGit && hasCommits && input.isolate !== false && isEngine(input.engine);
    for (const member of input.crew) {
      const request: NewAgentInput = {
        name: member.name,
        role: member.role,
        color: member.color,
        voice: null,
        adapter: input.engine,
        model: input.engine === 'claude-cli' ? member.model : null,
        permissionProfile: member.permissionProfile,
        workspacePath: folder,
        isolate,
        roomId: room.id,
        ...(member.characterId ? { characterId: member.characterId } : {}),
      };
      const result = await this.options.agents.createAgentIsolated(request);
      if (result.ok) {
        agentIds.push(result.agent.config.id);
        if (result.notice) notices.push(result.notice);
      } else {
        notices.push(`${member.name} could not be hired: ${result.error}`);
      }
    }
    log(`project created with ${agentIds.length} agents`);
    return { ok: true, room, agentIds, folder, notices, claudeMdWritten };
  }

  private folderIsEmpty(folder: string): boolean {
    try {
      return this.fs.readdir(folder).length === 0;
    } catch {
      return false;
    }
  }

  // Write a seed file only when the folder has none (any case), so an existing README is never
  // replaced
  private seedFile(folder: string, fileName: string, text: string, notices: string[]): void {
    try {
      const names = this.fs.readdir(folder);
      if (names.some((n) => n.toLowerCase() === fileName.toLowerCase())) {
        if (fileName === 'README.md')
          notices.push('The folder already had a README.md, so it was left as it is.');
        return;
      }
      this.fs.writeNew(join(folder, fileName), text);
    } catch (error) {
      logError(`could not write ${fileName}:`, error);
      notices.push(`Crew could not write ${fileName}.`);
    }
  }
}
