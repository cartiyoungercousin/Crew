import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPinnedBlock, fingerprintText, BLOCK_START } from '@shared/claudeMd';
import { MAX_ROOMS, projectTemplateById } from '@shared/rooms';
import type { CreateAgentResult } from '@shared/ipc';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { listAgents, insertAgent } from '../storage/agents';
import { countAgentsInRoom } from '../storage/rooms';
import type { Db } from '../storage';
import { NotesService, realFileOps, type FileOps } from './NotesService';
import { ProjectCreator, parseNewProject, type ProjectGit } from './ProjectCreator';
import { RoomService } from './RoomService';
import { PERMISSION_PROFILES } from '@shared/agent';
import { TemplateService } from './TemplateService';
// Real git and child processes are slow on Windows under a busy full-suite run; give these tests
// room.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let db: Db;
let dir: string;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  dir = mkdtempSync(join(tmpdir(), 'crew-rooms-'));
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const agentCounts = new Map<string, number>();
const makeRooms = () =>
  new RoomService({
    db,
    onChanged: () => undefined,
    agentCount: (id) => agentCounts.get(id) ?? 0,
  });

const crewMember = (name: string, extra = {}) => ({
  templateId: 'lead',
  name,
  role: 'Lead',
  color: '#f28b82',
  model: null,
  permissionProfile: 'ask' as const,
  characterId: null,
  ...extra,
});

describe('RoomService', () => {
  it('makes one room per folder and gives the lobby unique names', () => {
    const rooms = makeRooms();
    const a = rooms.createRoom({
      name: 'App',
      folder: join(dir, 'a'),
      git: false,
      template: 'blank',
    });
    const same = rooms.createRoom({
      name: 'Other',
      folder: join(dir, 'a'),
      git: false,
      template: 'web',
    });
    const b = rooms.createRoom({ name: 'App', folder: join(dir, 'b'), git: true, template: 'web' });
    expect(a.ok && same.ok && b.ok).toBe(true);
    if (!a.ok || !same.ok || !b.ok) return;
    expect(same.existed).toBe(true);
    expect(same.room.id).toBe(a.room.id);
    expect(b.room.name).toBe('App 2');
    expect(rooms.list().map((r) => r.sort)).toEqual([0, 1]);
  });

  it('refuses bad names and too many rooms', () => {
    const rooms = makeRooms();
    expect(rooms.createRoom({ name: '  ', folder: dir, git: false, template: 'blank' }).ok).toBe(
      false,
    );
    expect(
      rooms.createRoom({ name: 'x'.repeat(61), folder: dir, git: false, template: 'blank' }).ok,
    ).toBe(false);
    for (let i = 0; i < MAX_ROOMS; i++) {
      expect(
        rooms.createRoom({
          name: `r${i}`,
          folder: join(dir, `f${i}`),
          git: false,
          template: 'blank',
        }).ok,
      ).toBe(true);
    }
    expect(
      rooms.createRoom({ name: 'one more', folder: join(dir, 'x'), git: false, template: 'blank' })
        .ok,
    ).toBe(false);
  });

  it('renames a room', () => {
    const rooms = makeRooms();
    const made = rooms.createRoom({ name: 'Old', folder: dir, git: false, template: 'blank' });
    if (!made.ok) throw new Error('no room');
    expect(rooms.rename(made.room.id, 'New name')).toEqual({ ok: true });
    expect(rooms.get(made.room.id)?.name).toBe('New name');
    expect(rooms.rename(made.room.id, '').ok).toBe(false);
    expect(rooms.rename('missing', 'x').ok).toBe(false);
  });

  it('removes an EMPTY room: rows only, the folder and its files stay', () => {
    const folder = join(dir, 'proj');
    mkdirSync(folder);
    writeFileSync(join(folder, 'keep.txt'), 'mine');
    const rooms = makeRooms();
    const made = rooms.createRoom({ name: 'P', folder, git: false, template: 'blank' });
    if (!made.ok) throw new Error('no room');
    const notes = new NotesService({
      db,
      getRoom: (id) => rooms.get(id),
      onChanged: () => undefined,
    });
    notes.save({ roomId: made.room.id, text: 'a note' });

    agentCounts.set(made.room.id, 2);
    expect(rooms.remove(made.room.id)).toMatchObject({ ok: false });
    expect(rooms.get(made.room.id)).not.toBeNull();

    agentCounts.set(made.room.id, 0);
    expect(rooms.remove(made.room.id)).toEqual({ ok: true });
    expect(rooms.get(made.room.id)).toBeNull();
    expect(db.all('SELECT * FROM room_notes')).toEqual([]);
    expect(readFileSync(join(folder, 'keep.txt'), 'utf8')).toBe('mine');
  });

  it('finds or makes the room of an agent’s folder; practice agents share one room', () => {
    const rooms = makeRooms();
    const a = rooms.resolveFor({ adapter: 'claude-cli', workspacePath: join(dir, 'api') });
    const b = rooms.resolveFor({ adapter: 'claude-cli', workspacePath: join(dir, 'api') });
    const inside = rooms.resolveFor({
      adapter: 'claude-cli',
      workspacePath: join(dir, 'api', 'sub'),
    });
    const copy = rooms.resolveFor({
      adapter: 'claude-cli',
      workspacePath: join(dir, 'api.crew', 'nova'),
      worktreeOf: join(dir, 'api'),
    });
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(inside).toBe(a);
    expect(copy).toBe(a);
    const p1 = rooms.resolveFor({
      adapter: 'mock',
      workspacePath: join(dir, 'workspaces', 'scout-1a2b3c4d'),
    });
    const p2 = rooms.resolveFor({
      adapter: 'mock',
      workspacePath: join(dir, 'workspaces', 'pixel-5e6f7a8b'),
    });
    expect(p1).toBe(p2);
    expect(rooms.list().map((r) => r.name)).toEqual(['api', 'Practice room']);
  });

  it('puts a saved agent with no room into the room of its folder at start', () => {
    insertAgent(db, {
      id: 'a1',
      name: 'Nova',
      role: 'Lead',
      color: '#f28b82',
      voice: null,
      voiceMuted: false,
      workspacePath: join(dir, 'proj'),
      model: null,
      adapter: 'claude-cli',
      permissionProfile: 'ask',
    });
    const rooms = makeRooms();
    expect(rooms.assignOrphans()).toBe(1);
    const [room] = rooms.list();
    expect(listAgents(db, dir)[0]?.roomId).toBe(room?.id);
    expect(rooms.assignOrphans()).toBe(0);
    expect(countAgentsInRoom(db, room!.id)).toBe(1);
  });
});

describe('TemplateService', () => {
  const input = {
    name: 'Docs',
    role: 'Writer',
    permissionProfile: 'ask',
    model: 'sonnet',
    instructions: 'Write short docs.',
    character: 'people',
  };

  it('saves, edits and deletes the owner’s own templates', () => {
    const changes = vi.fn();
    const templates = new TemplateService({ db, onChanged: changes });
    const saved = templates.save(input);
    if (!saved.ok) throw new Error(saved.error);
    expect(saved.template).toMatchObject({ name: 'Docs', builtin: false, character: 'people' });
    expect(templates.list()).toHaveLength(1);
    const edited = templates.save({ ...input, name: 'Docs 2' }, saved.template.id);
    expect(edited).toMatchObject({ ok: true });
    expect(templates.list()[0]?.name).toBe('Docs 2');
    expect(templates.delete(saved.template.id)).toEqual({ ok: true });
    expect(templates.list()).toEqual([]);
    expect(changes).toHaveBeenCalledTimes(3);
  });

  it('gives back every permission mode as it was saved', () => {
    const templates = new TemplateService({ db, onChanged: () => undefined });
    for (const permissionProfile of PERMISSION_PROFILES) {
      const saved = templates.save({ ...input, permissionProfile });
      if (!saved.ok) throw new Error(saved.error);
      expect(templates.list().at(-1)?.permissionProfile).toBe(permissionProfile);
    }
    db.run("UPDATE agent_templates SET permission_profile = 'root'");
    expect(templates.list()[0]?.permissionProfile).toBe('read_only');
  });

  it('never changes or deletes a built-in and validates every field', () => {
    const templates = new TemplateService({ db, onChanged: () => undefined });
    expect(templates.save(input, 'lead').ok).toBe(false);
    expect(templates.delete('lead').ok).toBe(false);
    expect(templates.save({ ...input, name: '' }).ok).toBe(false);
    expect(templates.save({ ...input, permissionProfile: 'root' }).ok).toBe(false);
    expect(templates.save({ ...input, character: 'robot' }).ok).toBe(false);
    expect(templates.save({ ...input, model: 'x y' }).ok).toBe(false);
    expect(templates.save({ ...input, instructions: 'x'.repeat(2001) }).ok).toBe(false);
    expect(templates.save('nope').ok).toBe(false);
  });
});

describe('NotesService', () => {
  function setup() {
    const rooms = makeRooms();
    const folder = join(dir, 'proj');
    mkdirSync(folder);
    const made = rooms.createRoom({ name: 'P', folder, git: false, template: 'blank' });
    if (!made.ok) throw new Error('no room');
    const notes = new NotesService({
      db,
      getRoom: (id) => rooms.get(id),
      onChanged: () => undefined,
    });
    return { rooms, room: made.room, folder, notes };
  }

  it('adds, edits, pins and deletes notes without writing any file', () => {
    const { room, folder, notes } = setup();
    const a = notes.save({ roomId: room.id, text: 'Use tabs' });
    if (!a.ok) throw new Error(a.error);
    notes.save({ roomId: room.id, text: 'Ask first' });
    expect(notes.save({ roomId: room.id, id: a.note.id, text: 'Use spaces' })).toMatchObject({
      ok: true,
    });
    expect(notes.save({ roomId: room.id, id: a.note.id, pinned: false })).toMatchObject({
      ok: true,
    });
    expect(notes.list(room.id).map((n) => [n.text, n.pinned])).toEqual([
      ['Use spaces', false],
      ['Ask first', true],
    ]);
    expect(notes.delete(room.id, a.note.id)).toEqual({ ok: true });
    expect(notes.list(room.id)).toHaveLength(1);
    expect(readdirSync(folder)).toEqual([]); // nothing was written to the project
  });

  it('refuses empty notes, notes in another room and unknown rooms', () => {
    const { room, notes } = setup();
    expect(notes.save({ roomId: room.id, text: '  ' }).ok).toBe(false);
    expect(notes.save({ roomId: 'nope', text: 'x' }).ok).toBe(false);
    const n = notes.save({ roomId: room.id, text: 'x' });
    if (!n.ok) throw new Error();
    expect(notes.save({ roomId: 'other', id: n.note.id, text: 'y' }).ok).toBe(false);
    expect(notes.delete('other', n.note.id).ok).toBe(false);
  });

  it('previews the change and writes only on a matching fingerprint', () => {
    const { room, folder, notes } = setup();
    notes.save({ roomId: room.id, text: 'Use TypeScript' });
    const path = join(folder, 'CLAUDE.md');
    writeFileSync(path, '# Mine\n\nMy own rules.\n');

    const preview = notes.previewClaudeMd(room.id);
    if (!preview.ok) throw new Error(preview.error);
    expect(preview.changed).toBe(true);
    expect(preview.created).toBe(false);
    expect(preview.diff.some((l) => l.kind === 'add' && l.text.includes('Use TypeScript'))).toBe(
      true,
    );
    // previewing wrote nothing
    expect(readFileSync(path, 'utf8')).toBe('# Mine\n\nMy own rules.\n');

    expect(notes.writeClaudeMd(room.id, 'not it').ok).toBe(false);
    expect(notes.writeClaudeMd(room.id, undefined).ok).toBe(false);
    expect(readFileSync(path, 'utf8')).toBe('# Mine\n\nMy own rules.\n');

    expect(notes.writeClaudeMd(room.id, preview.fingerprint)).toMatchObject({
      ok: true,
      wrote: true,
    });
    const text = readFileSync(path, 'utf8');
    expect(text.startsWith('# Mine\n\nMy own rules.\n')).toBe(true);
    expect(text).toContain(BLOCK_START);
    expect(text).toContain('- Use TypeScript');
    // no temporary file is left behind, and nothing else appeared
    expect(readdirSync(folder)).toEqual(['CLAUDE.md']);

    // writing again is a no-op
    const again = notes.previewClaudeMd(room.id);
    if (!again.ok) throw new Error(again.error);
    expect(again.changed).toBe(false);
    expect(notes.writeClaudeMd(room.id, again.fingerprint)).toMatchObject({
      ok: true,
      wrote: false,
    });
  });

  it('writes CLAUDE.md into a project folder that is a junction / link to the real folder', () => {
    const rooms = makeRooms();
    const real = join(dir, 'real-proj');
    mkdirSync(real);
    const linked = join(dir, 'linked-proj');
    try {
      symlinkSync(real, linked, 'junction'); // a junction needs no special right on Windows
    } catch {
      return;
    }
    const made = rooms.createRoom({ name: 'L', folder: linked, git: false, template: 'blank' });
    if (!made.ok) throw new Error('no room');
    const notes = new NotesService({
      db,
      getRoom: (id) => rooms.get(id),
      onChanged: () => undefined,
    });
    notes.save({ roomId: made.room.id, text: 'Use TypeScript' });
    const preview = notes.previewClaudeMd(made.room.id);
    if (!preview.ok) throw new Error(preview.error);
    expect(notes.writeClaudeMd(made.room.id, preview.fingerprint)).toMatchObject({
      ok: true,
      wrote: true,
    });
    expect(readFileSync(join(real, 'CLAUDE.md'), 'utf8')).toContain('- Use TypeScript');
  });

  it('refuses a write when the file changed after the owner looked at it', () => {
    const { room, folder, notes } = setup();
    notes.save({ roomId: room.id, text: 'n' });
    const path = join(folder, 'CLAUDE.md');
    writeFileSync(path, 'one\n');
    const preview = notes.previewClaudeMd(room.id);
    if (!preview.ok) throw new Error();
    writeFileSync(path, 'one\nsomething added meanwhile\n');
    expect(notes.writeClaudeMd(room.id, preview.fingerprint)).toMatchObject({ ok: false });
    expect(readFileSync(path, 'utf8')).toBe('one\nsomething added meanwhile\n');
    // and when the notes change
    const second = notes.previewClaudeMd(room.id);
    if (!second.ok) throw new Error();
    notes.save({ roomId: room.id, text: 'another' });
    expect(notes.writeClaudeMd(room.id, second.fingerprint).ok).toBe(false);
  });

  it('creates CLAUDE.md when there is none, and never writes anywhere else', () => {
    const { room, folder, notes } = setup();
    notes.save({ roomId: room.id, text: 'a' });
    const preview = notes.previewClaudeMd(room.id);
    if (!preview.ok) throw new Error();
    expect(preview.created).toBe(true);
    expect(notes.writeClaudeMd(room.id, preview.fingerprint)).toMatchObject({
      ok: true,
      wrote: true,
    });
    expect(readdirSync(folder)).toEqual(['CLAUDE.md']);
    expect(readdirSync(dir)).toEqual(['proj']);
  });

  it('refuses a damaged block and a missing folder', () => {
    const { room, folder, notes } = setup();
    notes.save({ roomId: room.id, text: 'a' });
    writeFileSync(join(folder, 'CLAUDE.md'), `${BLOCK_START}\nno end\n`);
    expect(notes.previewClaudeMd(room.id)).toMatchObject({ ok: false });
    rmSync(folder, { recursive: true, force: true });
    expect(notes.writeClaudeMd(room.id, 'x')).toMatchObject({ ok: false });
  });

  it('does not write through a link or onto a folder', () => {
    const { room, folder, notes } = setup();
    notes.save({ roomId: room.id, text: 'a' });
    const target = join(dir, 'elsewhere.txt');
    writeFileSync(target, 'precious');
    try {
      symlinkSync(target, join(folder, 'CLAUDE.md'));
    } catch {
      // creating a link needs a privilege on some Windows setups: the folder case below still runs
      rmSync(join(folder, 'CLAUDE.md'), { force: true });
    }
    if (existsSync(join(folder, 'CLAUDE.md'))) {
      expect(notes.previewClaudeMd(room.id)).toMatchObject({ ok: false });
      expect(readFileSync(target, 'utf8')).toBe('precious');
      rmSync(join(folder, 'CLAUDE.md'), { force: true });
    }
    mkdirSync(join(folder, 'CLAUDE.md'));
    expect(notes.previewClaudeMd(room.id)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/not a file/),
    });
  });

  it('a failing write leaves the original untouched', () => {
    const rooms = makeRooms();
    const folder = join(dir, 'p2');
    mkdirSync(folder);
    const made = rooms.createRoom({ name: 'P2', folder, git: false, template: 'blank' });
    if (!made.ok) throw new Error();
    const files: FileOps = {
      ...realFileOps,
      writeAtomic: () => {
        throw new Error('disk full');
      },
    };
    const notes = new NotesService({
      db,
      getRoom: (id) => rooms.get(id),
      onChanged: () => undefined,
      files,
    });
    notes.save({ roomId: made.room.id, text: 'a' });
    writeFileSync(join(folder, 'CLAUDE.md'), 'orig\n');
    const preview = notes.previewClaudeMd(made.room.id);
    if (!preview.ok) throw new Error();
    expect(notes.writeClaudeMd(made.room.id, preview.fingerprint)).toMatchObject({ ok: false });
    expect(readFileSync(join(folder, 'CLAUDE.md'), 'utf8')).toBe('orig\n');
  });
});

describe('ProjectCreator', () => {
  const hired: Record<string, unknown>[] = [];
  let seq = 0;

  function creator(
    options: { git?: Partial<ProjectGit>; own?: number; disallowed?: (p: string) => boolean } = {},
  ) {
    const rooms = makeRooms();
    const notes = new NotesService({
      db,
      getRoom: (id) => rooms.get(id),
      onChanged: () => undefined,
    });
    const git: ProjectGit = {
      isAvailable: async () => true,
      isRepo: async (folder) => existsSync(join(folder, '.git')),
      hasCommits: async () => false,
      init: async (folder) => {
        mkdirSync(join(folder, '.git'));
        return { ok: true };
      },
      ...options.git,
    };
    const projects = new ProjectCreator({
      rooms,
      notes,
      agents: {
        createAgentIsolated: async (raw): Promise<CreateAgentResult> => {
          hired.push(raw as Record<string, unknown>);
          const id = `agent-${++seq}`;
          return { ok: true, agent: { config: { id } } as never };
        },
        ownCount: () => options.own ?? 0,
      },
      isDisallowedFolder: options.disallowed ?? (() => false),
      maxAgents: 8,
      git,
    });
    return { projects, rooms, notes };
  }

  const form = (extra: Record<string, unknown> = {}) => ({
    name: 'My Web App',
    startFrom: 'new',
    parentFolder: dir,
    gitInit: true,
    template: 'web',
    engine: 'mock',
    crew: [crewMember('Nova'), crewMember('Forge', { templateId: 'builder', role: 'Builder' })],
    notes: [],
    ...extra,
  });

  beforeEach(() => {
    hired.length = 0;
  });

  it('makes the folder, seeds README and .gitignore, starts git, makes the room and hires the crew', async () => {
    const { projects, rooms } = creator();
    const result = await projects.create(
      form({ crew: [crewMember('Nova', { characterId: 'pug' }), crewMember('Forge')] }),
    );
    if (!result.ok) throw new Error(result.error);
    const folder = join(dir, 'my-web-app');
    expect(result.folder).toBe(folder);
    expect(readdirSync(folder).sort()).toEqual(['.git', '.gitignore', 'README.md']);
    expect(readFileSync(join(folder, 'README.md'), 'utf8')).toBe(
      projectTemplateById('web')!.readme('My Web App'),
    );
    expect(readFileSync(join(folder, '.gitignore'), 'utf8')).toBe(
      projectTemplateById('web')!.gitignore,
    );
    expect(rooms.list()).toHaveLength(1);
    expect(result.room).toMatchObject({ name: 'My Web App', folder, git: true, template: 'web' });
    expect(result.agentIds).toHaveLength(2);
    expect(hired).toHaveLength(2);
    expect(hired[0]).toMatchObject({
      name: 'Nova',
      adapter: 'mock',
      workspacePath: folder,
      roomId: result.room.id,
      isolate: false,
      characterId: 'pug',
    });
    // only the one folder appeared next to the others
    expect(readdirSync(dir)).toEqual(['my-web-app']);
  });

  it('without git it makes no repository and no .gitignore', async () => {
    const { projects } = creator();
    const result = await projects.create(form({ gitInit: false }));
    if (!result.ok) throw new Error(result.error);
    expect(readdirSync(result.folder)).toEqual(['README.md']);
    expect(result.room.git).toBe(false);
  });

  it('a new project inside ANOTHER repository gets its own git init, and is never isolated in the outer one', async () => {
    let inits = 0;
    const { projects } = creator({
      git: {
        // the real `git rev-parse --is-inside-work-tree`: yes for any folder under the outer
        // repository
        isRepo: async () => true,
        // HEAD resolves to the outer repository's commit, until the folder has a (still empty)
        // repository of its own
        hasCommits: async (folder) => !existsSync(join(folder, '.git')),
        init: async (folder) => {
          inits++;
          mkdirSync(join(folder, '.git'));
          return { ok: true };
        },
      },
    });
    const result = await projects.create(form({ engine: 'claude-cli' }));
    if (!result.ok) throw new Error(result.error);
    expect(inits).toBe(1);
    expect(readdirSync(result.folder).sort()).toEqual(['.git', '.gitignore', 'README.md']);
    // a fresh repository has no commit yet: nothing to make a worktree from
    expect(hired.every((h) => h['isolate'] === false)).toBe(true);
    const plain = await projects.create(
      form({ name: 'Plain', gitInit: false, engine: 'claude-cli' }),
    );
    if (!plain.ok) throw new Error(plain.error);
    expect(plain.room.git).toBe(false);
    expect(hired.every((h) => h['isolate'] === false)).toBe(true);
  });

  it('a missing git program is a notice, not a failure', async () => {
    const { projects } = creator({ git: { isAvailable: async () => false } });
    const result = await projects.create(form());
    if (!result.ok) throw new Error(result.error);
    expect(result.notices.join(' ')).toMatch(/Git is not installed/);
    expect(existsSync(join(result.folder, '.git'))).toBe(false);
    expect(result.agentIds).toHaveLength(2);
  });

  it('a name can never put the folder anywhere but inside the location', async () => {
    const { projects } = creator();
    const result = await projects.create(form({ name: '../../escape' }));
    if (!result.ok) throw new Error(result.error);
    expect(result.folder).toBe(join(dir, 'escape'));
    expect(readdirSync(dir)).toEqual(['escape']);
  });

  it('refuses a new folder that has files, and changes nothing', async () => {
    const { projects, rooms } = creator();
    mkdirSync(join(dir, 'my-web-app'));
    writeFileSync(join(dir, 'my-web-app', 'mine.txt'), 'mine');
    const result = await projects.create(form());
    expect(result).toMatchObject({ ok: false });
    expect(readdirSync(join(dir, 'my-web-app'))).toEqual(['mine.txt']);
    expect(rooms.list()).toEqual([]);
    expect(hired).toHaveLength(0);
  });

  it('uses an empty folder that is already there', async () => {
    const { projects } = creator();
    mkdirSync(join(dir, 'my-web-app'));
    const result = await projects.create(form());
    expect(result.ok).toBe(true);
  });

  it('refuses a missing location without creating anything', async () => {
    const { projects, rooms } = creator();
    const result = await projects.create(form({ parentFolder: join(dir, 'not', 'there') }));
    expect(result).toMatchObject({ ok: false });
    expect(readdirSync(dir)).toEqual([]);
    expect(rooms.list()).toEqual([]);
  });

  it('refuses a temp, scratch or app folder for Claude Code, but not for the practice agents', async () => {
    const { projects, rooms } = creator({ disallowed: () => true });
    const real = await projects.create(form({ engine: 'claude-cli' }));
    expect(real).toMatchObject({
      ok: false,
      error: expect.stringMatching(/temp, scratch or Crew data/),
    });
    expect(readdirSync(dir)).toEqual([]);
    expect(rooms.list()).toEqual([]);
    const practice = await projects.create(form());
    expect(practice.ok).toBe(true);
  });

  it('refuses a crew the office has no room for, before touching the disk', async () => {
    const { projects } = creator({ own: 7 });
    const result = await projects.create(form());
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringMatching(/space for 1 more/),
    });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('an existing folder keeps every file; nothing is seeded into a folder that has files', async () => {
    const folder = join(dir, 'old-project');
    mkdirSync(folder);
    writeFileSync(join(folder, 'main.py'), 'print(1)');
    const { projects } = creator();
    const result = await projects.create(
      form({
        startFrom: 'existing',
        existingFolder: folder,
        parentFolder: undefined,
        gitInit: false,
      }),
    );
    if (!result.ok) throw new Error(result.error);
    expect(readdirSync(folder)).toEqual(['main.py']);
    expect(readFileSync(join(folder, 'main.py'), 'utf8')).toBe('print(1)');
    expect(result.room.folder).toBe(folder);
  });

  it('an existing folder that already is a repository is not re-initialised and gets no .gitignore', async () => {
    const folder = join(dir, 'repo');
    mkdirSync(join(folder, '.git'), { recursive: true });
    writeFileSync(join(folder, 'a.txt'), 'a');
    const init = vi.fn(async () => ({ ok: true as const }));
    const { projects } = creator({ git: { init, hasCommits: async () => true } });
    const result = await projects.create(
      form({
        startFrom: 'existing',
        existingFolder: folder,
        parentFolder: undefined,
        engine: 'claude-cli',
      }),
    );
    if (!result.ok) throw new Error(result.error);
    expect(init).not.toHaveBeenCalled();
    expect(readdirSync(folder).sort()).toEqual(['.git', 'a.txt']);
    expect(hired[0]).toMatchObject({ isolate: true });
  });

  it('a second project in the same existing folder joins the room it already has', async () => {
    const folder = join(dir, 'shared');
    mkdirSync(folder);
    const { projects, rooms } = creator();
    const body = form({ startFrom: 'existing', existingFolder: folder, parentFolder: undefined });
    const one = await projects.create(body);
    const two = await projects.create({ ...body, crew: [crewMember('Probe')] });
    if (!one.ok || !two.ok) throw new Error();
    expect(two.room.id).toBe(one.room.id);
    expect(rooms.list()).toHaveLength(1);
  });

  it('writes CLAUDE.md only with the fingerprint of exactly these notes, and pins them on the corkboard', async () => {
    const { projects, notes } = creator();
    const texts = ['Use TypeScript', 'Ask before adding a dependency'];
    const result = await projects.create(
      form({ notes: texts, claudeMdBlockHash: fingerprintText(buildPinnedBlock(texts)) }),
    );
    if (!result.ok) throw new Error(result.error);
    expect(result.claudeMdWritten).toBe(true);
    const text = readFileSync(join(result.folder, 'CLAUDE.md'), 'utf8');
    expect(text).toBe(`${buildPinnedBlock(texts)}\n`);
    expect(notes.list(result.room.id).map((n) => n.text)).toEqual(texts);
  });

  it('notes without a confirmation are only pinned: no CLAUDE.md', async () => {
    const { projects, notes } = creator();
    const result = await projects.create(form({ notes: ['One'] }));
    if (!result.ok) throw new Error(result.error);
    expect(result.claudeMdWritten).toBe(false);
    expect(existsSync(join(result.folder, 'CLAUDE.md'))).toBe(false);
    expect(notes.list(result.room.id)).toHaveLength(1);
  });

  it('a confirmation for different text is refused before anything is made', async () => {
    const { projects, rooms } = creator();
    const result = await projects.create(
      form({
        notes: ['Different'],
        claudeMdBlockHash: fingerprintText(buildPinnedBlock(['Original'])),
      }),
    );
    expect(result).toMatchObject({ ok: false });
    expect(readdirSync(dir)).toEqual([]);
    expect(rooms.list()).toEqual([]);
  });

  it('adds its block to the end of an existing CLAUDE.md and keeps the owner’s text', async () => {
    const folder = join(dir, 'with-claude');
    mkdirSync(folder);
    writeFileSync(join(folder, 'CLAUDE.md'), '# Mine\n\nKeep this.\n');
    const { projects } = creator();
    const texts = ['Pinned'];
    const result = await projects.create(
      form({
        startFrom: 'existing',
        existingFolder: folder,
        parentFolder: undefined,
        notes: texts,
        claudeMdBlockHash: fingerprintText(buildPinnedBlock(texts)),
      }),
    );
    if (!result.ok) throw new Error(result.error);
    const text = readFileSync(join(folder, 'CLAUDE.md'), 'utf8');
    expect(text.startsWith('# Mine\n\nKeep this.\n')).toBe(true);
    expect(text).toContain('- Pinned');
  });

  it('inspect reads what is at the place and creates nothing', async () => {
    const { projects } = creator();
    mkdirSync(join(dir, 'my-web-app'));
    writeFileSync(join(dir, 'my-web-app', 'README.md'), 'hi');
    const info = await projects.inspect({
      name: 'My Web App',
      startFrom: 'new',
      parentFolder: dir,
    });
    expect(info).toMatchObject({
      folder: join(dir, 'my-web-app'),
      exists: true,
      hasFiles: true,
      hasReadme: true,
      isGit: false,
      problem: null,
    });
    const nothing = await projects.inspect({
      name: 'x',
      startFrom: 'new',
      parentFolder: join(dir, 'gone'),
    });
    expect(nothing.problem).toMatch(/not there/);
    const unpicked = await projects.inspect({ name: 'x', startFrom: 'new' });
    expect(unpicked.problem).toBeNull();
    expect(readdirSync(dir)).toEqual(['my-web-app']);
  });
});

describe('parseNewProject', () => {
  const good = {
    name: 'P',
    startFrom: 'new',
    parentFolder: tmpdir(),
    gitInit: true,
    template: 'blank',
    engine: 'mock',
    crew: [crewMember('Nova')],
    notes: [],
  };

  it('accepts a good form', () => {
    expect(parseNewProject(good)).toMatchObject({ ok: true });
  });

  it('refuses every bad field', () => {
    const bad: Record<string, unknown>[] = [
      { ...good, name: '' },
      { ...good, startFrom: 'cloud' },
      { ...good, engine: 'gpt' },
      { ...good, template: 'game' },
      { ...good, gitInit: 'yes' },
      { ...good, parentFolder: 'relative/path' },
      { ...good, parentFolder: undefined },
      { ...good, crew: [] },
      { ...good, crew: Array.from({ length: 9 }, (_, i) => crewMember(`A${i}`)) },
      { ...good, crew: [crewMember('N', { color: 'red' })] },
      { ...good, crew: [crewMember('N', { permissionProfile: 'root' })] },
      { ...good, crew: [crewMember('N', { characterId: '../x' })] },
      { ...good, crew: [crewMember('N', { model: 'a b' })] },
      { ...good, notes: ['ok', ''] },
      { ...good, notes: 'one' },
      { ...good, claudeMdBlockHash: 5 },
    ];
    for (const value of bad)
      expect(parseNewProject(value).ok, JSON.stringify(value).slice(0, 80)).toBe(false);
    expect(parseNewProject(null).ok).toBe(false);
    expect(parseNewProject([]).ok).toBe(false);
  });

  it('refuses a whole drive as a folder', () => {
    expect(
      parseNewProject({ ...good, parentFolder: process.platform === 'win32' ? 'C:\\' : '/' }).ok,
    ).toBe(false);
  });
});

describe('git init through the real git wrapper', () => {
  it('starts a repository in a new folder (skipped when git is missing)', async () => {
    try {
      execFileSync('git', ['--version'], { stdio: 'ignore' });
    } catch {
      return;
    }
    const rooms = makeRooms();
    const notes = new NotesService({
      db,
      getRoom: (id) => rooms.get(id),
      onChanged: () => undefined,
    });
    const projects = new ProjectCreator({
      rooms,
      notes,
      agents: {
        createAgentIsolated: async () => ({ ok: true, agent: { config: { id: 'x' } } as never }),
        ownCount: () => 0,
      },
      isDisallowedFolder: () => false,
      maxAgents: 8,
    });
    const result = await projects.create({
      name: 'Real Repo',
      startFrom: 'new',
      parentFolder: dir,
      gitInit: true,
      template: 'script',
      engine: 'mock',
      crew: [crewMember('Nova')],
      notes: [],
    });
    if (!result.ok) throw new Error(result.error);
    expect(existsSync(join(result.folder, '.git'))).toBe(true);
    expect(result.room.git).toBe(true);
    expect(readFileSync(join(result.folder, '.gitignore'), 'utf8')).toContain('__pycache__/');
  });
});
