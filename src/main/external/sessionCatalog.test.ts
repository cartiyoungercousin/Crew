import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  describeCatalogStats,
  emptyCatalogStats,
  findCatalogSession,
  folderState,
  geminiProjectHash,
  parseDesktopRecord,
  worktreeProject,
  readSessionPreview,
  scanCatalog,
  scanFolderSessions,
  scanFoundProjects,
  type CatalogRoots,
} from './sessionCatalog';
import { encodeProjectDir } from './transcriptPath';

// The session catalog reads three tools' own files, read-only.

const j = (o: unknown) => JSON.stringify(o);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);

let base: string;
let roots: CatalogRoots;
let projects: string;
let codexHome: string;
let geminiHome: string;

function touch(path: string, ageMs: number): void {
  const t = new Date(NOW - ageMs);
  utimesSync(path, t, t);
}

function folder(name: string): string {
  const dir = join(base, 'work', name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

interface ClaudeOptions {
  id: string;
  cwd: string;
  ageMs: number;
  title?: string;
  aiTitle?: string;
  entrypoint?: string;
  turns?: { prompt: string; reply: string }[];
}

function claudeSession(o: ClaudeOptions): string {
  const dir = join(projects, encodeProjectDir(o.cwd));
  mkdirSync(dir, { recursive: true });
  const lines: string[] = [];
  for (const [i, t] of (o.turns ?? [{ prompt: 'Hello there, fix it', reply: 'Done.' }]).entries()) {
    lines.push(
      j({
        type: 'user',
        cwd: o.cwd,
        entrypoint: o.entrypoint ?? 'cli',
        message: {
          role: 'user',
          content: i === 0 ? `<system-reminder>x</system-reminder>${t.prompt}` : t.prompt,
        },
      }),
    );
    lines.push(
      j({
        type: 'assistant',
        message: {
          role: 'assistant',
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: `t${i}`, name: 'Read', input: {} }],
        },
      }),
    );
    lines.push(
      j({
        type: 'user',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: `t${i}`, content: 'ok' }],
        },
      }),
    );
    lines.push(
      j({
        type: 'assistant',
        message: {
          role: 'assistant',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: t.reply }],
        },
      }),
    );
  }
  if (o.aiTitle) lines.push(j({ type: 'ai-title', aiTitle: o.aiTitle }));
  if (o.title) lines.push(j({ type: 'custom-title', customTitle: o.title }));
  const file = join(dir, `${o.id}.jsonl`);
  writeFileSync(file, lines.join('\n') + '\n');
  touch(file, o.ageMs);
  return file;
}

function codexSession(
  cwd: string,
  ageMs: number,
  id: string,
  prompt: string,
  reply: string,
): string {
  const day = join(codexHome, 'sessions', '2026', '11', '23');
  mkdirSync(day, { recursive: true });
  const fixture = readFileSync(
    join(__dirname, 'engines', 'fixtures', 'codex-rollout.jsonl'),
    'utf8',
  )
    .split('C:\\\\work\\\\demo')
    .join(cwd.replace(/\\/g, '\\\\'))
    .split('01a1c91a-13bd-7631-8adb-dda973c1960d')
    .join(id)
    .split('Make the sum test pass')
    .join(prompt);
  const file = join(day, `rollout-2026-11-23T10-00-00-${id}.jsonl`);
  writeFileSync(file, fixture.replace('"last_agent_message":"', `"last_agent_message":"${reply} `));
  touch(file, ageMs);
  return file;
}

function geminiSession(cwd: string, ageMs: number, id: string, prompt: string): string {
  const dir = join(geminiHome, '.gemini', 'tmp', geminiProjectHash(cwd), 'chats');
  mkdirSync(dir, { recursive: true });
  const fixture = readFileSync(join(__dirname, 'engines', 'fixtures', 'gemini-chat.jsonl'), 'utf8')
    .split('5a6b7c8d-1111-4222-8333-944455556666')
    .join(id)
    .split('Explain the build script')
    .join(prompt);
  const file = join(dir, `session-${id}.jsonl`);
  writeFileSync(file, fixture);
  touch(file, ageMs);
  return file;
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'crew-catalog-')));
  projects = join(base, 'claude', 'projects');
  codexHome = join(base, 'codex');
  geminiHome = join(base, 'home');
  mkdirSync(projects, { recursive: true });
  roots = { claudeProjects: projects, codexHome, geminiHome };
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const scan = (extra: Partial<Parameters<typeof scanCatalog>[0]> = {}) =>
  scanCatalog({ roots, now: NOW, windowMs: null, folder: null, ...extra });

describe('Claude Code sessions', () => {
  it('reads the title, folder, prompt and reply of a session', async () => {
    const shop = folder('shop');
    claudeSession({
      id: 'aaaa1111',
      cwd: shop,
      ageMs: 2 * HOUR,
      title: 'Prime gaps proof sketch',
      turns: [
        { prompt: 'Start with the proof sketch', reply: 'Here is the sketch.\nSecond line.' },
        { prompt: 'Now tighten the bound', reply: 'Tightened.\nMore detail follows.' },
      ],
    });
    const [s] = await scan();
    expect(s).toMatchObject({
      engine: 'claude-cli',
      sessionId: 'aaaa1111',
      folder: shop,
      title: 'Prime gaps proof sketch',
      untitled: false,
      turns: 2,
      lastPrompt: 'Now tighten the bound',
      lastReply: 'Tightened.',
    });
  });

  it('prefers the owner title, then the generated title, then the first prompt', async () => {
    const shop = folder('shop');
    claudeSession({ id: 'a1', cwd: shop, ageMs: HOUR, title: 'Mine', aiTitle: 'Generated' });
    claudeSession({ id: 'a2', cwd: shop, ageMs: 2 * HOUR, aiTitle: 'Generated one' });
    claudeSession({ id: 'a3', cwd: shop, ageMs: 3 * HOUR });
    const titles = Object.fromEntries((await scan()).map((s) => [s.sessionId, s.title]));
    expect(titles).toEqual({ a1: 'Mine', a2: 'Generated one', a3: 'Hello there, fix it' });
  });

  it("leaves out Crew's own sessions (print mode and known ids)", async () => {
    const shop = folder('shop');
    claudeSession({ id: 'own1', cwd: shop, ageMs: HOUR, entrypoint: 'sdk-cli' });
    claudeSession({ id: 'own2', cwd: shop, ageMs: HOUR });
    claudeSession({ id: 'mine', cwd: shop, ageMs: HOUR });
    const ids = (await scan({ isOwnSession: (id) => id === 'own2' })).map((s) => s.sessionId);
    expect(ids).toEqual(['mine']);
  });

  it('keeps only the sessions of the folder asked for (and below it)', async () => {
    const shop = folder('shop');
    const blog = folder('blog');
    claudeSession({ id: 's1', cwd: shop, ageMs: HOUR });
    claudeSession({ id: 'b1', cwd: blog, ageMs: HOUR });
    const ids = (await scan({ folder: shop })).map((s) => s.sessionId);
    expect(ids).toEqual(['s1']);
  });

  it('applies the age window when there is one', async () => {
    const shop = folder('shop');
    claudeSession({ id: 'new', cwd: shop, ageMs: DAY });
    claudeSession({ id: 'old', cwd: shop, ageMs: 40 * DAY });
    expect((await scan({ windowMs: 14 * DAY })).map((s) => s.sessionId)).toEqual(['new']);
    expect((await scan()).map((s) => s.sessionId)).toEqual(['new', 'old']);
  });

  it('does not count turns when the file is bigger than what it reads', async () => {
    const shop = folder('shop');
    const file = claudeSession({ id: 'big', cwd: shop, ageMs: HOUR });
    const end = j({
      type: 'assistant',
      message: {
        role: 'assistant',
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Done.' }],
      },
    });
    writeFileSync(
      file,
      readFileSync(file, 'utf8') + j({ type: 'x', pad: 'p'.repeat(400_000) }) + '\n' + end + '\n',
    );
    touch(file, HOUR);
    const [s] = await scan();
    expect(s?.turns).toBeNull();
    expect(s?.lastReply).toBe('Done.');
  });
});

describe('Codex and Gemini sessions', () => {
  it('reads a Codex rollout (folder, prompt, reply)', async () => {
    const demo = folder('demo');
    codexSession(demo, 3 * HOUR, 'cdx-1', 'Make the sum test pass', 'Fixed.');
    const [s] = await scan();
    expect(s).toMatchObject({
      engine: 'codex-cli',
      sessionId: 'cdx-1',
      folder: demo,
      title: 'Make the sum test pass',
    });
    expect(s?.lastPrompt).toBe('Now add a test for an empty list');
    expect(s?.turns).toBe(2);
    expect(s?.lastReply).toBeTruthy();
  });

  it('reads a Gemini chat whose folder is known by its hashed name', async () => {
    const demo = folder('demo');
    geminiSession(demo, 4 * HOUR, 'gem-1', 'Explain the build script');
    expect(await scan()).toHaveLength(0); // nothing says whose hash this is
    const [s] = await scan({ knownFolders: [demo] });
    expect(s).toMatchObject({ engine: 'gemini-cli', sessionId: 'gem-1', folder: demo });
    expect(s?.title).toBe('Explain the build script');
  });

  it("learns a Gemini folder from Gemini's own projects list", async () => {
    const demo = folder('demo');
    geminiSession(demo, 4 * HOUR, 'gem-9', 'Explain the build script');
    mkdirSync(join(geminiHome, '.gemini'), { recursive: true });
    writeFileSync(
      join(geminiHome, '.gemini', 'projects.json'),
      j({ projects: { [demo]: geminiProjectHash(demo) } }),
    );
    const [s] = await scan();
    expect(s).toMatchObject({ engine: 'gemini-cli', sessionId: 'gem-9', folder: demo });
  });

  it("learns Gemini's folders from the other engines in the same scan", async () => {
    const demo = folder('demo');
    codexSession(demo, HOUR, 'cdx-2', 'Make the sum test pass', 'ok');
    geminiSession(demo, 2 * HOUR, 'gem-2', 'Explain the build script');
    const engines = (await scan()).map((s) => s.engine).sort();
    expect(engines).toEqual(['codex-cli', 'gemini-cli']);
  });

  it('skips Codex headless runs and helper threads', async () => {
    const demo = folder('demo');
    const file = codexSession(demo, HOUR, 'cdx-3', 'Make the sum test pass', 'ok');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"source":"cli"', '"source":"exec"'));
    touch(file, HOUR);
    expect(await scan()).toHaveLength(0);
  });

  it('can be limited to some engines', async () => {
    const demo = folder('demo');
    claudeSession({ id: 'c1', cwd: demo, ageMs: HOUR });
    codexSession(demo, 2 * HOUR, 'cdx-4', 'Make the sum test pass', 'ok');
    expect((await scan({ engines: ['codex-cli'] })).map((s) => s.engine)).toEqual(['codex-cli']);
  });
});

describe('found projects', () => {
  it('groups engines per folder, newest first, with the newest titles', async () => {
    const shop = folder('shop');
    const demo = folder('demo');
    claudeSession({ id: 'c1', cwd: shop, ageMs: 2 * HOUR, title: 'Checkout rewrite' });
    claudeSession({ id: 'c2', cwd: shop, ageMs: 5 * HOUR, title: 'Fix tests' });
    claudeSession({ id: 'c3', cwd: shop, ageMs: 9 * HOUR, title: 'Third one' });
    codexSession(demo, 30 * 60_000, 'cdx-5', 'Make the sum test pass', 'ok');
    geminiSession(shop, 3 * HOUR, 'gem-5', 'Explain the build script');
    const found = await scanFoundProjects({ roots, now: NOW, knownFolders: [shop] });
    expect(found.map((f) => f.name)).toEqual(['demo', 'shop']);
    expect(found[1]).toMatchObject({
      engines: ['claude-cli', 'gemini-cli'],
      titles: ['Checkout rewrite', 'Explain the build script'],
      sessionCount: 4,
    });
  });

  it('drops folders that no longer exist, excluded folders and sessions older than 14 days', async () => {
    const shop = folder('shop');
    const gone = join(base, 'work', 'gone');
    claudeSession({ id: 'c1', cwd: shop, ageMs: DAY });
    claudeSession({ id: 'c2', cwd: gone, ageMs: HOUR });
    const scratch = folder('scratch');
    claudeSession({ id: 'c3', cwd: scratch, ageMs: HOUR });
    claudeSession({ id: 'c4', cwd: folder('ancient'), ageMs: 30 * DAY });
    const found = await scanFoundProjects({
      roots,
      now: NOW,
      exclude: (f) => f.endsWith('scratch'),
    });
    expect(found.map((f) => f.name)).toEqual(['shop']);
  });

  it('keeps a project macOS will not let Crew look at yet (Documents, Desktop, Downloads): not readable is not gone', async () => {
    const denied = (code: string) => () => Promise.reject(Object.assign(new Error(code), { code }));
    expect(await folderState('/Users/sam/Documents/shop', denied('EPERM'))).toBe('unreadable');
    expect(await folderState('/Users/sam/Documents/shop', denied('EACCES'))).toBe('unreadable');
    expect(await folderState('/Users/sam/Documents/shop', denied('ENOENT'))).toBe('gone');
    expect(await folderState(folder('here'))).toBe('there');

    // a session whose folder answers "not permitted" is still listed
    const shop = join(base, 'work', 'Documents', 'shop');
    claudeSession({ id: 'c1', cwd: shop, ageMs: HOUR, title: 'Checkout rewrite' });
    const stats = emptyCatalogStats();
    const found = await scanFoundProjects({
      roots,
      now: NOW,
      stats,
      folderState: async () => 'unreadable',
    });
    expect(found.map((f) => f.name)).toEqual(['shop']);
    expect(stats.foldersUnreadable).toBe(1);
  });

  it('files the sessions of a removed Claude worktree under the project it belonged to', async () => {
    expect(worktreeProject('/Users/sam/shop/.claude/worktrees/quiet-fox')).toBe('/Users/sam/shop');
    expect(worktreeProject('/Users/sam/shop/.claude/worktrees/quiet-fox/src')).toBe(
      '/Users/sam/shop',
    );
    expect(worktreeProject('C:\\work\\shop\\.claude\\worktrees\\quiet-fox')).toBe('C:\\work\\shop');
    expect(worktreeProject('/Users/sam/shop')).toBeNull();

    const shop = folder('shop');
    const removed = join(shop, '.claude', 'worktrees', 'quiet-fox');
    claudeSession({ id: 'w1', cwd: removed, ageMs: HOUR, title: 'Cart totals' });
    const stats = emptyCatalogStats();
    const found = await scanFoundProjects({ roots, now: NOW, stats });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: 'shop', titles: ['Cart totals'], sessionCount: 1 });
    expect(stats.worktreesFolded).toBe(1);
    // and the room for that project lists the session
    const list = await scanFolderSessions({ roots, now: NOW, folder: shop });
    expect(list.map((s) => s.sessionId)).toEqual(['w1']);
  });

  it('a pile of script runs does not push the real sessions off the list', async () => {
    const shop = folder('shop');
    const jobs = folder('jobs');
    for (let i = 0; i < 12; i++)
      claudeSession({ id: `job${i}`, cwd: jobs, ageMs: (i + 1) * 60_000, entrypoint: 'sdk-cli' });
    claudeSession({ id: 'mine', cwd: shop, ageMs: DAY, entrypoint: 'claude-desktop' });
    const stats = emptyCatalogStats();
    const sessions = await scanCatalog({
      roots,
      now: NOW,
      windowMs: 14 * DAY,
      folder: null,
      maxFiles: 5,
      stats,
    });
    expect(sessions.map((s) => s.sessionId)).toEqual(['mine']);
    expect(stats.claude).toMatchObject({ root: 'read', files: 13, scripted: 12 });
  });

  it('says in counts why a list is empty, without a path or any session text', async () => {
    const stats = emptyCatalogStats();
    rmSync(projects, { recursive: true, force: true });
    await scanFoundProjects({ roots, now: NOW, stats });
    expect(stats.claude.root).toBe('missing');
    const line = describeCatalogStats(stats);
    expect(line).toMatch(/projects folder missing/);
    expect(line).toMatch(/0 projects shown/);
    expect(line).not.toContain(base);
  });

  describe('the Claude app’s own session records', () => {
    // <app data>/claude-code-sessions/<a>/<b>/local_<id>.json, as the desktop app writes them
    // (made-up values)
    const record = (name: string, fields: Record<string, unknown>, ageMs = HOUR): string => {
      const dir = join(base, 'app', 'claude-code-sessions', 'aaaa', 'bbbb');
      mkdirSync(dir, { recursive: true });
      const file = join(dir, name);
      writeFileSync(file, j(fields));
      touch(file, ageMs);
      return file;
    };
    const withRecords = (): CatalogRoots => ({
      ...roots,
      desktopSessions: [join(base, 'app', 'claude-code-sessions'), join(base, 'not-there')],
    });

    it('lists a session known only from its record, with its title, folder and last activity', async () => {
      const shop = folder('shop');
      record('local_1111.json', {
        sessionId: 'local_1111',
        cliSessionId: 'cli-1111',
        cwd: shop,
        title: 'Checkout rewrite',
        lastActivityAt: NOW - 2 * HOUR,
        isArchived: false,
        promptAppendSnapshot: 'never kept',
      });
      const stats = emptyCatalogStats();
      const found = await scanFoundProjects({ roots: withRecords(), now: NOW, stats });
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({
        name: 'shop',
        titles: ['Checkout rewrite'],
        lastMs: NOW - 2 * HOUR,
      });
      expect(stats.records).toMatchObject({ files: 1, listed: 1 });

      const [entry] = await scanFolderSessions({ roots: withRecords(), now: NOW, folder: shop });
      expect(entry).toMatchObject({ sessionId: 'cli-1111', recordOnly: true, turns: null });
      expect(JSON.stringify(entry)).not.toContain('never kept');
      // nothing to preview: the record is not a conversation
      expect(await readSessionPreview(entry!)).toEqual({ messages: [], earlier: false });
    });

    it('leaves out archived, remote and too-old records, and everything that is not a local_ record', async () => {
      const shop = folder('shop');
      record('local_arch.json', { cliSessionId: 'a', cwd: shop, isArchived: true });
      record('local_ssh.json', { cliSessionId: 'b', cwd: 'ssh://box/home/sam/shop' });
      record('local_rel.json', { cliSessionId: 'c', cwd: 'home/sam/shop' });
      record('local_old.json', { cliSessionId: 'd', cwd: shop, lastActivityAt: NOW - 40 * DAY });
      record('local_gone.json', { cliSessionId: 'e', cwd: join(base, 'work', 'other-computer') });
      record('scheduled-tasks.json', { cliSessionId: 'f', cwd: shop });
      record('deleted_2222.json', { cliSessionId: 'g', cwd: shop });
      mkdirSync(join(base, 'app', 'claude-code-sessions', 'aaaa', 'bbbb', 'waiting-input'));
      const stats = emptyCatalogStats();
      expect(await scanFoundProjects({ roots: withRecords(), now: NOW, stats })).toEqual([]);
      expect(stats.records).toMatchObject({ files: 5, archived: 1, notLocal: 2, tooOld: 1 });
    });

    it('a session whose conversation file is on this computer is listed once, from the file', async () => {
      const shop = folder('shop');
      claudeSession({ id: 'cli-3333', cwd: shop, ageMs: HOUR, title: 'From the file' });
      record('local_3333.json', { cliSessionId: 'cli-3333', cwd: shop, title: 'From the record' });
      const stats = emptyCatalogStats();
      const list = await scanCatalog({
        roots: withRecords(),
        now: NOW,
        windowMs: null,
        folder: shop,
        stats,
      });
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ title: 'From the file' });
      expect(list[0]?.recordOnly).toBeUndefined();
      expect(stats.records.withTranscript).toBe(1);
    });

    it('reads a date written as text, and takes only what it needs from a record', () => {
      const parsed = parseDesktopRecord(
        j({
          cliSessionId: 'cli-4444',
          folderPlace: { cwd: '/Users/sam/shop' },
          title: '  Cart totals  ',
          lastActivityAt: '2026-11-24T10:00:00.000Z',
          permissionMode: 'x',
        }),
        'local_4444.json',
        (p) => p.startsWith('/'),
      );
      expect(parsed).toEqual({
        sessionId: 'cli-4444',
        folder: '/Users/sam/shop',
        title: 'Cart totals',
        lastMs: Date.UTC(2026, 10, 24, 10),
        archived: false,
      });
      expect(parseDesktopRecord('not json', 'local_x.json')).toBeNull();
      expect(parseDesktopRecord(j({ title: 'no folder' }), 'local_x.json')).toBeNull();
    });
  });

  it("lists a folder's sessions with no age limit", async () => {
    const shop = folder('shop');
    claudeSession({ id: 'a', cwd: shop, ageMs: DAY });
    claudeSession({ id: 'b', cwd: shop, ageMs: 200 * DAY });
    const list = await scanFolderSessions({ roots, now: NOW, folder: shop });
    expect(list.map((s) => s.sessionId)).toEqual(['a', 'b']);
  });
});

describe('preview and lookup', () => {
  it('finds a listed session again by engine, id and folder, never by a path', async () => {
    const shop = folder('shop');
    claudeSession({ id: 'a', cwd: shop, ageMs: DAY });
    const hit = await findCatalogSession(
      { roots, now: NOW },
      { engine: 'claude-cli', sessionId: 'a', folder: shop },
    );
    expect(hit?.sessionId).toBe('a');
    expect(
      await findCatalogSession(
        { roots, now: NOW },
        { engine: 'claude-cli', sessionId: 'zzz', folder: shop },
      ),
    ).toBeNull();
    expect(
      await findCatalogSession(
        { roots, now: NOW },
        { engine: 'codex-cli', sessionId: 'a', folder: shop },
      ),
    ).toBeNull();
  });

  it('returns the last messages of the conversation, oldest first, wrappers removed', async () => {
    const shop = folder('shop');
    claudeSession({
      id: 'a',
      cwd: shop,
      ageMs: HOUR,
      turns: [
        { prompt: 'First question', reply: 'First answer' },
        { prompt: 'Second question', reply: 'Second answer' },
      ],
    });
    const [entry] = await scan();
    const preview = await readSessionPreview(entry!);
    expect(preview.messages).toEqual([
      { role: 'user', text: 'First question' },
      { role: 'assistant', text: 'First answer' },
      { role: 'user', text: 'Second question' },
      { role: 'assistant', text: 'Second answer' },
    ]);
    expect(preview.earlier).toBe(false);
  });

  it('cuts a long conversation to its last 20 messages and says there is more before', async () => {
    const shop = folder('shop');
    const turns = Array.from({ length: 15 }, (_, i) => ({ prompt: `Q${i}`, reply: `A${i}` }));
    claudeSession({ id: 'a', cwd: shop, ageMs: HOUR, turns });
    const [entry] = await scan();
    const preview = await readSessionPreview(entry!);
    expect(preview.messages).toHaveLength(20);
    expect(preview.messages[0]).toEqual({ role: 'user', text: 'Q5' });
    expect(preview.earlier).toBe(true);
  });

  it('previews Codex and Gemini sessions too', async () => {
    const demo = folder('demo');
    codexSession(demo, HOUR, 'cdx-6', 'Make the sum test pass', 'ok');
    geminiSession(demo, 2 * HOUR, 'gem-6', 'Explain the build script');
    const all = await scan({ knownFolders: [demo] });
    for (const entry of all) {
      const preview = await readSessionPreview(entry);
      expect(preview.messages[0]?.role).toBe('user');
      expect(preview.messages.some((m) => m.role === 'assistant')).toBe(true);
    }
  });
});

describe('what it never reads', () => {
  it('does not follow a link that leads outside the projects folder', async () => {
    const shop = folder('shop');
    const outside = join(base, 'outside.jsonl');
    writeFileSync(
      outside,
      j({ type: 'user', cwd: shop, message: { role: 'user', content: 'secret' } }) + '\n',
    );
    const dir = join(projects, encodeProjectDir(shop));
    mkdirSync(dir, { recursive: true });
    try {
      symlinkSync(outside, join(dir, 'link.jsonl'), 'file');
    } catch {
      return; // links need a privilege on this machine: nothing to check
    }
    expect(await scan()).toHaveLength(0);
  });

  it('ignores the sessions folder with peer tokens, login files and anything that is not a session file', async () => {
    const shop = folder('shop');
    claudeSession({ id: 'ok', cwd: shop, ageMs: HOUR });
    const config = join(base, 'claude');
    mkdirSync(join(config, 'sessions'), { recursive: true });
    writeFileSync(join(config, 'sessions', '123.key'), 'token');
    writeFileSync(join(config, 'sessions', '123.json'), j({ cwd: shop }));
    writeFileSync(join(config, '.credentials.json'), j({ token: 'x' }));
    mkdirSync(join(codexHome), { recursive: true });
    writeFileSync(join(codexHome, 'auth.json'), j({ token: 'x' }));
    mkdirSync(join(geminiHome, '.gemini'), { recursive: true });
    writeFileSync(join(geminiHome, '.gemini', 'oauth_creds.json'), j({ token: 'x' }));
    writeFileSync(join(projects, 'stray.jsonl'), j({ cwd: shop }) + '\n'); // not inside a project folder
    expect((await scan()).map((s) => s.sessionId)).toEqual(['ok']);
  });

  it('survives missing folders for every engine', async () => {
    rmSync(projects, { recursive: true, force: true });
    expect(await scan()).toEqual([]);
    expect(await scanFoundProjects({ roots, now: NOW })).toEqual([]);
  });
});

describe('the catalog code is read-only', () => {
  // comments may say what is never touched; only the code is checked
  const code = readFileSync(join(__dirname, 'sessionCatalog.ts'), 'utf8')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '');

  it('imports only open, readdir and stat from the fs modules and opens files read-only', () => {
    const fsImports = [...code.matchAll(/import\s*\{([^}]*)\}\s*from\s*'node:fs(?:\/promises)?'/g)]
      .flatMap((m) => (m[1] ?? '').split(','))
      .map((n) => n.trim())
      .filter(Boolean);
    expect(fsImports.sort()).toEqual(['open', 'readdir', 'stat']);
    const opens = [...code.matchAll(/\bopen\(([^)]*)\)/g)].map((m) => m[1]);
    expect(opens.length).toBeGreaterThan(0);
    for (const args of opens) expect(args).toMatch(/,\s*'r'\s*$/);
  });

  it('never writes, spawns, reaches the network or names a credential or token file', () => {
    expect(code).not.toMatch(
      /\b(writeFile|appendFile|createWriteStream|writeSync|rename|unlink|truncate|copyFile|rm|rmdir|mkdir|symlink|chmod|utimes|lock)(Sync)?\s*\(/,
    );
    expect(code).not.toMatch(/'(?:w|a|r\+|w\+|a\+|wx|ax)'/);
    expect(code).not.toMatch(/\.credentials|auth\.json|oauth_creds|peerToken|\.key['"`]/);
    expect(code).not.toMatch(
      /child_process|spawn|fetch\(|https?:\/\/|net\.|setInterval|setTimeout|mintTicket|startTurn/,
    );
    // Claude's `sessions/` folder of peer tokens is never named
    const sessionsRefs = [...code.matchAll(/['"`]sessions['"`]/g)];
    expect(sessionsRefs).toHaveLength(1);
    expect(code).toMatch(/join\(o\.roots\.codexHome, 'sessions'\)/);
  });
});
