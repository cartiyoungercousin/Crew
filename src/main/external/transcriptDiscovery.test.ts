import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanPrompt,
  describeTranscript,
  extractMeta,
  folderContains,
  inferActivity,
  linesOf,
  nativePath,
  readSubagents,
  readTeam,
  refreshSession,
  scanTranscripts,
  type DiscoveredSession,
} from './transcriptDiscovery';
import { encodeProjectDir, projectDirMayHold } from './transcriptPath';

// Discovery reads Claude Code's own files, read-only.

const j = (o: unknown) => JSON.stringify(o);
const user = (text: unknown, extra: Record<string, unknown> = {}) =>
  j({ type: 'user', message: { role: 'user', content: text }, ...extra });
const assistantText = (text: string, stop: string | null = 'end_turn') =>
  j({
    type: 'assistant',
    message: { role: 'assistant', stop_reason: stop, content: [{ type: 'text', text }] },
  });
const assistantTool = (id: string, name: string, input: Record<string, unknown>) =>
  j({
    type: 'assistant',
    message: {
      role: 'assistant',
      stop_reason: 'tool_use',
      content: [{ type: 'tool_use', id, name, input }],
    },
  });
const toolResult = (id: string) =>
  j({
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
  });

describe('project folder names', () => {
  it('encodes like Claude Code: every non-alphanumeric character becomes a dash', () => {
    expect(encodeProjectDir('C:\\Users\\you\\Documents\\Crew')).toBe(
      'C--Users-you-Documents-Crew',
    );
    expect(encodeProjectDir('C:\\Users\\you\\my-project\\.claude\\worktrees\\x')).toBe(
      'C--Users-you-my-project--claude-worktrees-x',
    );
    expect(encodeProjectDir('/home/me/my project')).toBe('-home-me-my-project');
  });

  it('matches the folder and folders below it, with either drive-letter case, and nothing else', () => {
    const folder = 'C:\\Users\\me\\Crew';
    expect(projectDirMayHold('C--Users-me-Crew', folder)).toBe(true);
    expect(projectDirMayHold('c--Users-me-Crew', folder)).toBe(true);
    expect(projectDirMayHold('C--Users-me-Crew-sub-dir', folder)).toBe(true);
    expect(projectDirMayHold('C--Users-me-Crew2', folder)).toBe(false);
    expect(projectDirMayHold('C--Users-me', folder)).toBe(false);
    expect(projectDirMayHold('C--Users-me-Crew', 'C:\\Users\\me\\Crew\\')).toBe(true); // trailing slash
    expect(projectDirMayHold('anything', '')).toBe(false);
  });

  it('compares only the first 200 characters of a name Claude Code had to shorten', () => {
    const folder = 'C:\\' + 'a'.repeat(250);
    const dir = encodeProjectDir(folder).slice(0, 200) + '-9f8e7d';
    expect(projectDirMayHold(dir, folder)).toBe(true);
    expect(projectDirMayHold('X' + dir.slice(1), folder)).toBe(false);
  });
});

describe('cleanPrompt (a session name from its first prompt)', () => {
  it('takes the first sentence, cut at a word, at most 32 characters', () => {
    expect(cleanPrompt('Fix the login bug in the checkout flow. Then add tests.')).toBe(
      'Fix the login bug in the…',
    );
    expect(cleanPrompt('add dark mode')).toBe('Add dark mode');
    expect(cleanPrompt('word '.repeat(30))?.length).toBeLessThanOrEqual(32);
  });

  it('drops wrappers, markdown, code, links and slash commands', () => {
    expect(cleanPrompt('<system-reminder>be nice</system-reminder>Refactor the parser')).toBe(
      'Refactor the parser',
    );
    expect(cleanPrompt('<ide_opened_file>a.ts</ide_opened_file> **Rename** `foo` to bar')).toBe(
      'Rename foo to bar',
    );
    expect(cleanPrompt('```js\nconsole.log(1)\n``` then explain')).toBe('Then explain');
    expect(cleanPrompt('see https://example.com/a/b for details')).toBe('See for details');
    expect(cleanPrompt('/clear')).toBeNull();
    expect(cleanPrompt('<command-name>/init</command-name>')).toBeNull();
    expect(cleanPrompt('[Request interrupted by user]')).toBeNull();
    expect(cleanPrompt('   \n ')).toBeNull();
    expect(cleanPrompt('...')).toBeNull();
  });

  it('never shows something that looks like a key or token', () => {
    const name = cleanPrompt('use sk-ant-api03-abcdefghijklmnop to call the api');
    expect(name).not.toMatch(/sk-ant/);
    expect(cleanPrompt('ghp_abcdefghijklmnopqrstuvwxyz0123456789 is my token')).not.toMatch(/ghp_/);
    expect(cleanPrompt('A'.repeat(40))).toBeNull();
  });
});

describe('linesOf', () => {
  it('drops a cut first line (read from mid-file) and a cut last line', () => {
    const bytes = Buffer.from('tail of a cut line\n{"a":1}\n{"b":2}\n{"c":');
    expect(linesOf(bytes, true, true)).toEqual(['{"a":1}', '{"b":2}']);
    expect(linesOf(Buffer.from('{"a":1}\n{"b":2}\n'), false, false)).toEqual([
      '{"a":1}',
      '{"b":2}',
    ]);
  });
});

describe('extractMeta', () => {
  it('reads cwd, entrypoint and the first real prompt (skipping meta lines and sidechains)', () => {
    const head = [
      j({ type: 'queue-operation', operation: 'enqueue' }),
      user('caveat text', { isMeta: true, cwd: 'C:\\p\\a' }),
      user('side work', { isSidechain: true }),
      user('Please speed up the build', { cwd: 'C:\\p\\a', entrypoint: 'cli' }),
      user('a second prompt'),
    ];
    expect(extractMeta(head, [])).toEqual({
      cwd: 'C:\\p\\a',
      entrypoint: 'cli',
      customTitle: null,
      aiTitle: null,
      firstPrompt: 'Please speed up the build',
    });
  });

  it('reads the prompt from text blocks and skips a tool result', () => {
    const head = [
      user([{ type: 'tool_result', tool_use_id: 'x', content: 'r' }]),
      user([{ type: 'text', text: 'Write the release notes' }], { cwd: '/w' }),
    ];
    expect(extractMeta(head, []).firstPrompt).toBe('Write the release notes');
  });

  it('the newest title wins: custom-title / agent-name over time, ai-title kept apart', () => {
    const head = [
      user('hello world', { cwd: '/w' }),
      j({ type: 'custom-title', customTitle: 'old name', sessionId: 's' }),
    ];
    const tail = [
      j({ type: 'ai-title', aiTitle: 'Generated title', sessionId: 's' }),
      j({ type: 'custom-title', customTitle: 'Billing rewrite', sessionId: 's' }),
      j({ type: 'agent-name', agentName: 'Billing rewrite', sessionId: 's' }),
    ];
    const meta = extractMeta(head, tail);
    expect(meta.customTitle).toBe('Billing rewrite');
    expect(meta.aiTitle).toBe('Generated title');
  });

  it('takes cwd from the tail when the head has none, and ignores garbage lines', () => {
    expect(extractMeta(['not json', '[1,2]', '{"type":'], [user('x', { cwd: '/late' })]).cwd).toBe(
      '/late',
    );
    expect(extractMeta([], []).cwd).toBeNull();
  });

  it('the folder the session works in now wins: a session that started in a scratch workspace and moved to a project', () => {
    const head = [user('hi', { cwd: '/scratch/workspace-1' })];
    const tail = [
      user('a', { cwd: '/scratch/workspace-1' }),
      user('b', { cwd: '/home/me/proof-project' }),
    ];
    expect(extractMeta(head, tail).cwd).toBe('/home/me/proof-project');
    expect(extractMeta(head, []).cwd).toBe('/scratch/workspace-1');
  });

  it('a Git Bash path (/c/Users/me/x) is read as the Windows path it is, on Windows', () => {
    if (process.platform === 'win32') {
      expect(nativePath('/c/Users/me/proof-project')).toBe('C:\\Users\\me\\proof-project');
      expect(nativePath('/d')).toBe('D:\\');
    }
    expect(nativePath('C:\\Users\\me')).toBe('C:\\Users\\me');
    expect(nativePath('/home/me/x')).toBe('/home/me/x');
  });
});

describe('inferActivity', () => {
  it('a finished turn is idle and carries the last reply', () => {
    const tail = [user('go'), assistantText('All done, tests pass.')];
    expect(inferActivity(tail, 1000)).toEqual({ state: 'idle', lastText: 'All done, tests pass.' });
  });

  it('a tool call just made is working; one with no result for a while is waiting; a very old one is idle', () => {
    const tail = [
      user('go'),
      assistantTool('t1', 'Bash', { command: 'npm test', secret: 'x'.repeat(10) }),
    ];
    const fresh = inferActivity(tail, 2000);
    expect(fresh).toMatchObject({
      state: 'working',
      tool: { id: 't1', name: 'Bash', input: { command: 'npm test' } },
    });
    expect(inferActivity(tail, 30_000)).toMatchObject({ state: 'waiting', tool: { id: 't1' } });
    expect(inferActivity(tail, 20 * 60_000)).toEqual({ state: 'idle' });
  });

  it('only a few short input fields are kept from a tool call', () => {
    const tail = [
      assistantTool('t1', 'Write', { file_path: 'C:\\p\\a.ts', content: 'SECRET BODY' }),
    ];
    const result = inferActivity(tail, 100);
    expect(JSON.stringify(result)).not.toContain('SECRET');
    expect(result).toMatchObject({ tool: { input: { file_path: 'C:\\p\\a.ts' } } });
  });

  it('a subagent call is working for as long as it runs, not waiting', () => {
    expect(
      inferActivity([assistantTool('t', 'Agent', { subagent_type: 'x' })], 5 * 60_000),
    ).toMatchObject({
      state: 'working',
    });
  });

  it('a tool result or a prompt just came in: working; a stale one: idle; an interrupt: idle', () => {
    expect(inferActivity([assistantTool('t', 'Bash', {}), toolResult('t')], 3000)).toEqual({
      state: 'working',
    });
    expect(inferActivity([user('go')], 30_000)).toEqual({ state: 'working' });
    expect(inferActivity([user('go')], 10 * 60_000)).toEqual({ state: 'idle' });
    expect(
      inferActivity([user([{ type: 'text', text: '[Request interrupted by user]' }])], 1000),
    ).toEqual({ state: 'idle', ended: { reason: 'stopped', at: 0 } });
  });

  it('a request that failed for good is an error, a plan limit is told apart, and a warning is a reply', () => {
    const at = '2026-12-21T15:00:00.000Z';
    const failed = (extra: Record<string, unknown>) =>
      j({
        type: 'assistant',
        timestamp: at,
        isApiErrorMessage: true,
        message: {
          model: '<synthetic>',
          stop_reason: 'stop_sequence',
          content: [{ type: 'text', text: 'API Error: 500 Internal server error' }],
        },
        ...extra,
      });
    expect(inferActivity([user('go'), failed({ error: 'server_error' })], 1000)).toEqual({
      state: 'idle',
      ended: {
        reason: 'error',
        at: Date.parse(at),
        message: 'API Error: 500 Internal server error',
      },
    });
    const limit = (status: string) =>
      failed({ error: 'rate_limit', quotaLimits: { status, resetsAt: 1_789_353_000 } });
    expect(inferActivity([user('go'), limit('rejected')], 1000)).toMatchObject({
      ended: { reason: 'error', limit: { status: 'rejected', resetsAt: 1_789_353_000_000 } },
    });
    expect(inferActivity([user('go'), limit('allowed_warning')], 1000)).toEqual({
      state: 'idle',
      lastText: 'API Error: 500 Internal server error',
    });
  });

  it('a reply still being written (no stop reason) is working', () => {
    expect(inferActivity([user('go'), assistantText('partial', null)], 2000)).toEqual({
      state: 'working',
    });
  });

  it('skips sidechain, meta and non-conversation lines', () => {
    const tail = [
      assistantText('the real end'),
      j({
        type: 'assistant',
        isSidechain: true,
        message: {
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 's', name: 'Bash', input: {} }],
        },
      }),
      j({ type: 'system', subtype: 'stop_hook_summary' }),
      user('caveat', { isMeta: true }),
      j({ type: 'attachment' }),
    ];
    expect(inferActivity(tail, 500)).toMatchObject({ state: 'idle', lastText: 'the real end' });
    expect(inferActivity([], 500)).toEqual({ state: 'idle' });
  });
});

describe('inferActivity: a finished turn reads as idle, never as waiting', () => {
  // The research saw tools show a session as "waiting" about a minute after its turn ended.
  const AGES = [500, 15_000, 65_000, 5 * 60_000];
  const each = (tail: string[]) => AGES.map((age) => inferActivity(tail, age).state);

  it('a reply with no stop reason, followed by the CLI end-of-turn line, is idle with its text', () => {
    for (const marker of ['turn_duration', 'stop_hook_summary']) {
      const tail = [
        user('fix it'),
        assistantTool('t1', 'Edit', { file_path: 'a.ts' }),
        toolResult('t1'),
        assistantText('All fixed.', null),
        j({ type: 'system', subtype: marker, durationMs: 42_000 }),
      ];
      expect(each(tail)).toEqual(['idle', 'idle', 'idle', 'idle']);
      expect(inferActivity(tail, 65_000)).toEqual({ state: 'idle', lastText: 'All fixed.' });
    }
  });

  it('an end-of-turn line from an earlier turn does not end the current one', () => {
    const tail = [
      assistantText('old answer'),
      j({ type: 'system', subtype: 'turn_duration' }),
      user('next task'),
      assistantText('thinking out loud', null),
    ];
    expect(inferActivity(tail, 2000).state).toBe('working');
  });

  it('an end-of-turn line never hides a call that still has no result', () => {
    const tail = [
      assistantTool('t1', 'Bash', { command: 'npm test' }),
      j({ type: 'system', subtype: 'stop_hook_summary' }),
    ];
    expect(inferActivity(tail, 20_000).state).toBe('waiting');
  });

  it('a slash command typed after the turn (its output is a user line) leaves the session idle', () => {
    const tail = [
      user('explain the parser'),
      assistantText('It reads one line at a time.'),
      user('<command-name>/cost</command-name>\n<command-message>cost</command-message>'),
      user('<local-command-stdout>Total cost: $0.12</local-command-stdout>'),
      j({ type: 'system', subtype: 'local_command' }),
    ];
    expect(each(tail)).toEqual(['idle', 'idle', 'idle', 'idle']);
    expect(inferActivity(tail, 15_000)).toMatchObject({
      lastText: 'It reads one line at a time.',
    });
  });

  it('a ! shell command that finished after the turn leaves it idle; one still running is working', () => {
    const done = [
      assistantText('Done.'),
      user('<bash-input>git status</bash-input>'),
      user('<bash-stdout>clean</bash-stdout><bash-stderr></bash-stderr>'),
    ];
    expect(each(done)).toEqual(['idle', 'idle', 'idle', 'idle']);
    const running = [assistantText('Done.'), user('<bash-input>npm run build</bash-input>')];
    expect(inferActivity(running, 2000).state).toBe('working');
  });

  it('end_turn stays idle at every age, and a real pending call still turns to waiting after 12 s', () => {
    expect(each([user('go'), assistantText('Finished.')])).toEqual([
      'idle',
      'idle',
      'idle',
      'idle',
    ]);
    const pending = [user('go'), assistantTool('t1', 'Bash', { command: 'rm -rf build' })];
    expect(inferActivity(pending, 5000).state).toBe('working');
    expect(inferActivity(pending, 15_000).state).toBe('waiting');
  });
});

describe('folderContains', () => {
  it('is the folder itself or below it, either slash, any case, never a sibling', () => {
    expect(folderContains('C:\\Work\\app', 'c:/work/app')).toBe(true);
    expect(folderContains('C:\\Work\\app', 'C:\\Work\\app\\src\\x')).toBe(true);
    expect(folderContains('C:\\Work\\app', 'C:\\Work\\app2')).toBe(false);
    expect(folderContains('', 'C:\\Work')).toBe(false);
  });
});

let root: string; // <config>/projects
let config: string;
const NOW = Date.UTC(2026, 10, 18, 12, 0, 0);

beforeEach(() => {
  config = mkdtempSync(join(tmpdir(), 'crew-discovery-'));
  root = join(config, 'projects');
  mkdirSync(root, { recursive: true });
});
afterEach(() => rmSync(config, { recursive: true, force: true }));

// A transcript for a session in `cwd`, modified `ageMin` minutes before NOW.
function transcript(
  cwd: string,
  id: string,
  lines: string[],
  ageMin = 2,
  entrypoint = 'cli',
): string {
  const dir = join(root, encodeProjectDir(cwd));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${id}.jsonl`);
  const first = j({
    type: 'user',
    cwd,
    entrypoint,
    sessionId: id,
    message: { role: 'user', content: 'Start the work now' },
  });
  writeFileSync(file, [first, ...lines].join('\n') + '\n');
  const when = new Date(NOW - ageMin * 60_000);
  utimesSync(file, when, when);
  return file;
}

const base = () => ({ root, configDir: config, now: NOW, cap: 16 });

describe('scanTranscripts', () => {
  it('finds recent sessions in the room folders (and folders below them), newest first', async () => {
    transcript('C:\\proj\\app', 'old', [assistantText('x')], 20);
    transcript('C:\\proj\\app', 'new', [assistantText('y')], 1);
    transcript('C:\\proj\\app\\packages\\ui', 'nested', [assistantText('z')], 5);
    transcript('C:\\proj\\other', 'elsewhere', [assistantText('q')], 1);
    const found = await scanTranscripts({ ...base(), folders: ['C:\\proj\\app'] });
    expect(found.map((s) => s.sessionId)).toEqual(['new', 'nested', 'old']);
    expect(found[0]).toMatchObject({
      cwd: 'C:\\proj\\app',
      activity: { state: 'idle', lastText: 'y' },
    });
  });

  it('with no folder filter every folder counts (for sessions no room holds)', async () => {
    transcript('C:\\proj\\app', 'a', [assistantText('x')]);
    transcript('C:\\other', 'b', [assistantText('x')]);
    const found = await scanTranscripts({ ...base(), folders: null });
    expect(found.map((s) => s.sessionId).sort()).toEqual(['a', 'b']);
  });

  it('finds a live Claude app session on a Mac: a scratch workspace and a real folder, spaces in the path and all', async () => {
    const scratch =
      '/Users/sam/Library/Application Support/Claude/scratch-workspaces/862dd7ad/8b4357b4/scratch-2026-12-01-7bd68e';
    const project = '/Users/sam/Documents/My Shop';
    transcript(scratch, 'mac-scratch', [assistantText('hello')], 1, 'claude-desktop');
    transcript(project, 'mac-project', [assistantText('done')], 2, 'claude-desktop');
    const everywhere = await scanTranscripts({ ...base(), folders: null });
    expect(everywhere.map((s) => s.sessionId)).toEqual(['mac-scratch', 'mac-project']);
    expect(everywhere[0]).toMatchObject({ cwd: scratch, activity: { lastText: 'hello' } });
    // with rooms only (the "ask" setting), the session in the room's folder is the one counted
    const inRoom = await scanTranscripts({ ...base(), folders: [project] });
    expect(inRoom.map((s) => s.sessionId)).toEqual(['mac-project']);
  });

  it('ignores transcripts older than 30 minutes and empty ones', async () => {
    transcript('C:\\proj\\app', 'stale', [assistantText('x')], 45);
    transcript('C:\\proj\\app', 'fresh', [assistantText('x')], 29);
    const found = await scanTranscripts({ ...base(), folders: null });
    expect(found.map((s) => s.sessionId)).toEqual(['fresh']);
  });

  it('checks the cwd the transcript states, not just the folder name', async () => {
    // "C:\proj\app-x" and "C:\proj\app\x" both encode to ...proj-app-x
    transcript('C:\\proj\\app-x', 'lookalike', [assistantText('x')]);
    const found = await scanTranscripts({ ...base(), folders: ['C:\\proj\\app'] });
    expect(found).toEqual([]);
  });

  it('caps the count to the newest', async () => {
    for (let i = 0; i < 6; i++) transcript('C:\\proj\\app', `s${i}`, [assistantText('x')], i + 1);
    const found = await scanTranscripts({ ...base(), cap: 3, folders: null });
    expect(found.map((s) => s.sessionId)).toEqual(['s0', 's1', 's2']);
  });

  it("leaves out Crew's own agents (print-mode entrypoint, or a session id Crew knows)", async () => {
    transcript('C:\\proj\\app', 'mine', [assistantText('x')], 1);
    transcript('C:\\proj\\app', 'print', [assistantText('x')], 1, 'sdk-cli');
    transcript('C:\\proj\\app', 'terminal', [assistantText('x')], 1);
    const found = await scanTranscripts({
      ...base(),
      folders: null,
      isOwnSession: (id) => id === 'mine',
    });
    expect(found.map((s) => s.sessionId)).toEqual(['terminal']);
  });

  it('a missing or unreadable projects folder gives an empty list, never an error', async () => {
    expect(await scanTranscripts({ ...base(), root: join(config, 'nope'), folders: null })).toEqual(
      [],
    );
  });

  it('only looks at .jsonl files directly in a project folder (subagent files are not sessions)', async () => {
    const file = transcript('C:\\proj\\app', 'main', [assistantText('x')]);
    const sub = join(file.replace(/\.jsonl$/, ''), 'subagents');
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, 'agent-1.jsonl'), user('side', { cwd: 'C:\\proj\\app' }) + '\n');
    const found = await scanTranscripts({ ...base(), folders: null });
    expect(found.map((s) => s.sessionId)).toEqual(['main']);
  });

  it('a big file is read by its head and tail only; the title in the tail is found', async () => {
    const padding = Array.from({ length: 20 }, () => assistantText('p'.repeat(60_000)));
    const lines = [
      ...padding,
      j({ type: 'custom-title', customTitle: 'Late title', sessionId: 'big' }),
      assistantText('end'),
    ];
    transcript('C:\\proj\\app', 'big', lines);
    const [found] = await scanTranscripts({ ...base(), folders: null });
    expect(found?.meta.customTitle).toBe('Late title');
    expect(found?.meta.firstPrompt).toBe('Start the work now');
  });

  it('never throws on a garbage transcript', async () => {
    const dir = join(root, 'C--junk');
    mkdirSync(dir);
    writeFileSync(join(dir, 'x.jsonl'), '\u0000\u0001 not json at all\n{{{\n');
    const when = new Date(NOW - 60_000);
    utimesSync(join(dir, 'x.jsonl'), when, when);
    expect(await scanTranscripts({ ...base(), folders: null })).toEqual([]);
  });
});

describe('subagents and teams', () => {
  it('lists running subagents with their type, name and description, not finished ones', async () => {
    const file = transcript('C:\\proj\\app', 'sess', [assistantText('x')]);
    const dir = join(file.replace(/\.jsonl$/, ''), 'subagents');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'agent-a.meta.json'),
      j({
        agentType: 'code-reviewer',
        name: 'Rita',
        description: 'Review the diff',
        toolUseId: 'tu1',
        finished: false,
      }),
    );
    writeFileSync(
      join(dir, 'agent-b.meta.json'),
      j({ agentType: 'Explore', toolUseId: 'tu2', finished: true }),
    );
    writeFileSync(join(dir, 'agent-c.meta.json'), 'not json');
    writeFileSync(
      join(dir, 'agent-a.jsonl'),
      user('PRIVATE sidechain text', { isSidechain: true }) + '\n',
    );
    const subs = await readSubagents(join(root, encodeProjectDir('C:\\proj\\app')), 'sess');
    expect(
      subs.map((x) => ({ ...x, startedAt: undefined, agentId: undefined, activity: undefined })),
    ).toEqual([
      { id: 'tu1', agentType: 'code-reviewer', name: 'Rita', description: 'Review the diff' },
    ]);
    // what it does now comes from its own (sidechain) transcript: it was just written to, so it is
    // working
    expect(subs[0]!.activity).toEqual({ state: 'working' });
    expect(JSON.stringify(subs)).not.toContain('PRIVATE');
    expect(await readSubagents(join(root, 'none'), 'sess')).toEqual([]);
  });

  // Shapes copied from a real desktop-app session (keys only): background and nested subagents, no
  // `name`
  const realMeta = (over: Record<string, unknown>) =>
    j({
      agentType: 'general-purpose',
      isBuiltIn: true,
      description: 'R1: loose-family request-game engine',
      toolUseId: 'toolu_017X',
      spawnDepth: 1,
      requestShape: 'background',
      requestNonInteractive: true,
      model: 'fable',
      pickedEffortModel: 'claude-opus-5-5',
      ...over,
    });

  it('shows background and nested subagents (requestShape background, spawnDepth 2) with model and start time', async () => {
    const file = transcript('C:\\proj\\app', 'real', [assistantText('x')]);
    const dir = join(file.replace(/\.jsonl$/, ''), 'subagents');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'agent-a8ec.meta.json'), realMeta({}));
    writeFileSync(join(dir, 'agent-a8ec.jsonl'), user('x', { isSidechain: true }) + '\n');
    writeFileSync(
      join(dir, 'agent-nest.meta.json'),
      realMeta({
        toolUseId: 'toolu_nest',
        description: 'Fetch a page',
        agentType: 'web-fetch',
        parentAgentId: 'a8ec',
        spawnDepth: 2,
        requestShape: 'foreground',
        model: undefined,
      }),
    );
    writeFileSync(join(dir, 'agent-done.meta.json'), realMeta({ toolUseId: 't3', finished: true }));
    const subs = await readSubagents(join(root, encodeProjectDir('C:\\proj\\app')), 'real');
    expect(subs.map((x) => x.id).sort()).toEqual(['toolu_017X', 'toolu_nest']);
    const bg = subs.find((x) => x.id === 'toolu_017X')!;
    expect(bg).toMatchObject({
      agentType: 'general-purpose',
      description: 'R1: loose-family request-game engine',
      model: 'fable',
      background: true,
    });
    expect(bg.startedAt).toBeGreaterThan(0);
    expect(subs.find((x) => x.id === 'toolu_nest')).toMatchObject({ parentAgentId: 'a8ec' });
  });

  it('a long-running subagent is not pushed out by many newer finished ones', async () => {
    const file = transcript('C:\\proj\\app', 'many', [assistantText('x')]);
    const dir = join(file.replace(/\.jsonl$/, ''), 'subagents');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'agent-old.meta.json'), realMeta({ toolUseId: 'old-runner' }));
    const older = new Date(Date.now() - 20 * 60_000);
    utimesSync(join(dir, 'agent-old.meta.json'), older, older);
    for (let i = 0; i < 40; i++) {
      writeFileSync(
        join(dir, `agent-done${i}.meta.json`),
        realMeta({ toolUseId: `done${i}`, finished: true }),
      );
    }
    const subs = await readSubagents(join(root, encodeProjectDir('C:\\proj\\app')), 'many');
    expect(subs.map((x) => x.id)).toEqual(['old-runner']);
  });

  it('a helper launched hours ago that waits quietly is shown; one that ends interrupted, finished or very old is not', async () => {
    const file = transcript('C:\\proj\\app', 'quiet', [assistantText('x')]);
    const dir = join(file.replace(/\.jsonl$/, ''), 'subagents');
    mkdirSync(dir, { recursive: true });
    const age = (names: string[], hours: number) => {
      const t = new Date(Date.now() - hours * 3600_000);
      for (const n of names) utimesSync(join(dir, n), t, t);
    };
    const own = (id: string, last: string) =>
      writeFileSync(
        join(dir, `agent-${id}.jsonl`),
        user('go', { isSidechain: true }) + '\n' + last + '\n',
      );
    writeFileSync(join(dir, 'agent-wait.meta.json'), realMeta({ toolUseId: 'waiting' }));
    // a helper that waits on a long command has that tool call open: quiet alone does not end it
    own('wait', assistantTool('c1', 'Bash', { command: 'sleep 9999' }));
    writeFileSync(join(dir, 'agent-stop.meta.json'), realMeta({ toolUseId: 'stopped' }));
    own('stop', user('[Request interrupted by user]', { isSidechain: true }));
    writeFileSync(join(dir, 'agent-fin.meta.json'), realMeta({ toolUseId: 'fin', finished: true }));
    own('fin', assistantText('done'));
    writeFileSync(join(dir, 'agent-old.meta.json'), realMeta({ toolUseId: 'ancient' }));
    own('old', assistantText('x'));
    age(
      ['agent-wait.meta.json', 'agent-wait.jsonl', 'agent-stop.meta.json', 'agent-stop.jsonl'],
      3,
    );
    age(['agent-fin.meta.json', 'agent-fin.jsonl'], 3);
    age(['agent-old.meta.json', 'agent-old.jsonl'], 30);
    const subs = await readSubagents(join(root, encodeProjectDir('C:\\proj\\app')), 'quiet');
    expect(subs.map((x) => x.id)).toEqual(['waiting']);
  });

  it('a finished helper counts as running while a background command of its own runs, or while it is mid-wake', async () => {
    const file = transcript('C:\\proj\\app', 'wake', [assistantText('x')]);
    const dir = join(file.replace(/\.jsonl$/, ''), 'subagents');
    mkdirSync(dir, { recursive: true });
    const side = (o: Record<string, unknown>) =>
      JSON.stringify({ isSidechain: true, timestamp: new Date().toISOString(), ...o });
    const start = (id: string) =>
      side({
        type: 'assistant',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'tool_use',
              id,
              name: 'Bash',
              input: { command: 'sleep 9999', description: 'Long job', run_in_background: true },
            },
          ],
        },
      });
    const started = (id: string, task: string) =>
      side({
        type: 'user',
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: id,
              content: `Command running in background with ID: ${task}. Output is being written to a file`,
            },
          ],
        },
      });
    const done = (task: string, id: string) =>
      side({
        type: 'user',
        message: {
          role: 'user',
          content: `<task-notification><task-id>${task}</task-id><tool-use-id>${id}</tool-use-id><status>completed</status></task-notification>`,
        },
      });
    const helper = (id: string, toolUseId: string, lines: string[], minutesAgo: number) => {
      writeFileSync(join(dir, `agent-${id}.meta.json`), realMeta({ toolUseId, finished: true }));
      writeFileSync(join(dir, `agent-${id}.jsonl`), lines.join('\n') + '\n');
      const t = new Date(Date.now() - minutesAgo * 60_000);
      for (const n of [`agent-${id}.meta.json`, `agent-${id}.jsonl`])
        utimesSync(join(dir, n), t, t);
    };
    helper('run', 'has-command', [start('c1'), started('c1', 'bg1')], 180);
    helper('ended', 'commands-done', [start('c2'), started('c2', 'bg2'), done('bg2', 'c2')], 180);
    helper(
      'awake',
      'just-woke',
      [side({ type: 'assistant', message: { role: 'assistant', content: [] } })],
      1,
    );
    helper(
      'idle',
      'plain-finished',
      [side({ type: 'assistant', message: { role: 'assistant', content: [] } })],
      180,
    );
    const subs = await readSubagents(join(root, encodeProjectDir('C:\\proj\\app')), 'wake');
    expect(subs.map((x) => x.id).sort()).toEqual(['has-command', 'just-woke']);
  });

  it('a helper with no transcript of its own yet is shown by its meta file; a missing folder is fine', async () => {
    const file = transcript('C:\\proj\\app', 'fresh', [assistantText('x')]);
    const dir = join(file.replace(/\.jsonl$/, ''), 'subagents');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'agent-n.meta.json'), realMeta({ toolUseId: 'brand-new' }));
    const subs = await readSubagents(join(root, encodeProjectDir('C:\\proj\\app')), 'fresh');
    expect(subs.map((x) => x.id)).toEqual(['brand-new']);
    expect(await readSubagents(join(root, encodeProjectDir('C:\\proj\\app')), 'nofolder')).toEqual(
      [],
    );
  });

  it('reads the agent-team members from <config>/teams/session-<first 8>/config.json', async () => {
    const dir = join(config, 'teams', 'session-abcdef12');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'config.json'),
      j({
        members: [
          { name: 'lead', agentId: 'x', agentType: 'team-lead' },
          { name: 'researcher', agentId: 'y', agentType: 'Explore', tmuxPaneId: '%3' },
          { agentId: 'no-name' },
          'junk',
        ],
      }),
    );
    expect(await readTeam(config, 'abcdef12-3456-7890')).toEqual([
      { name: 'lead', agentType: 'team-lead' },
      { name: 'researcher', agentType: 'Explore' },
    ]);
    expect(await readTeam(config, 'ffffffff-0000')).toEqual([]);
  });
});

describe('refreshSession and describeTranscript', () => {
  it('re-reads status from the file: working becomes waiting as time passes, then idle on a reply', async () => {
    const file = transcript(
      'C:\\proj\\app',
      'live',
      [assistantTool('t1', 'Bash', { command: 'npm test' })],
      0,
    );
    const [first] = await scanTranscripts({ ...base(), now: NOW - 3000, folders: null });
    expect(first?.activity.state).toBe('working');
    const later = await refreshSession(
      { root, configDir: config, now: NOW + 20_000 },
      first as DiscoveredSession,
    );
    expect(later?.activity.state).toBe('waiting');
    writeFileSync(
      file,
      [user('x', { cwd: 'C:\\proj\\app' }), assistantText('finished')].join('\n') + '\n',
    );
    const done = await refreshSession(
      { root, configDir: config, now: NOW + 21_000 },
      first as DiscoveredSession,
    );
    expect(done?.activity).toMatchObject({ state: 'idle', lastText: 'finished' });
    rmSync(file);
    expect(
      await refreshSession({ root, configDir: config, now: NOW }, first as DiscoveredSession),
    ).toBeNull();
  });

  it('describes a hook session only through a path inside projects/', async () => {
    const file = transcript('C:\\proj\\app', 'hooked', [
      j({ type: 'custom-title', customTitle: 'My session' }),
    ]);
    const found = await describeTranscript(root, config, 'hooked', file);
    expect(found?.meta.customTitle).toBe('My session');
    const outside = join(config, 'elsewhere.jsonl');
    writeFileSync(outside, user('x', { cwd: '/w' }) + '\n');
    expect(await describeTranscript(root, config, 'x', outside)).toBeNull();
    expect(
      await describeTranscript(root, config, 'x', join(config, '.credentials.json')),
    ).toBeNull();
  });
});

describe('helpers that are easy to miss', () => {
  const stamp = (file: string, ageSec: number) => {
    const when = new Date(NOW - ageSec * 1000);
    utimesSync(file, when, when);
  };
  const helperDir = (sess: string, ageMin = 2) => {
    const file = transcript('C:\\proj\\app', sess, [assistantText('done')], ageMin);
    const dir = join(file.replace(/\.jsonl$/, ''), 'subagents');
    mkdirSync(dir, { recursive: true });
    return { file, dir, project: join(root, encodeProjectDir('C:\\proj\\app')) };
  };

  it('looks at the most recently written helpers when there are more than it reads, never the alphabet first', async () => {
    const { dir, project } = helperDir('many');
    for (let n = 0; n < 230; n++) {
      const id = `agent-${String(n).padStart(4, '0')}`;
      writeFileSync(join(dir, `${id}.meta.json`), j({ toolUseId: `tu${n}` }));
      writeFileSync(join(dir, `${id}.jsonl`), user('x', { isSidechain: true }) + '\n');
      stamp(join(dir, `${id}.jsonl`), 3600 + n); // the highest numbers are the oldest
    }
    // alphabetically last, but written a second ago
    writeFileSync(join(dir, 'agent-zzzz.meta.json'), j({ toolUseId: 'tu-live' }));
    writeFileSync(join(dir, 'agent-zzzz.jsonl'), user('x', { isSidechain: true }) + '\n');
    stamp(join(dir, 'agent-zzzz.jsonl'), 1);
    const subs = await readSubagents(project, 'many', 12, NOW);
    expect(subs[0]?.id).toBe('tu-live');
    // 460+ small files: slow on Windows disks (about 5 s here), well past vitest's default 5 s
  }, 30_000);

  it('puts working helpers before ones that started later and stopped', async () => {
    const { dir, project } = helperDir('order');
    writeFileSync(join(dir, 'agent-old.meta.json'), j({ toolUseId: 'old' }));
    writeFileSync(join(dir, 'agent-old.jsonl'), user('x', { isSidechain: true }) + '\n');
    stamp(join(dir, 'agent-old.jsonl'), 5);
    for (let n = 0; n < 14; n++) {
      writeFileSync(join(dir, `agent-n${n}.meta.json`), j({ toolUseId: `n${n}` }));
      writeFileSync(
        join(dir, `agent-n${n}.jsonl`),
        user('[Request interrupted by user]', { isSidechain: true }) + '\n',
      );
      stamp(join(dir, `agent-n${n}.jsonl`), 60);
    }
    const subs = await readSubagents(project, 'order', 12, NOW);
    expect(subs.map((x) => x.id)).toContain('old');
    expect(subs[0]?.id).toBe('old');
  });

  it('shows a helper whose meta file is not written yet, or is half written', async () => {
    const { dir, project } = helperDir('race');
    writeFileSync(join(dir, 'agent-nometa.jsonl'), user('x', { isSidechain: true }) + '\n');
    stamp(join(dir, 'agent-nometa.jsonl'), 5);
    writeFileSync(join(dir, 'agent-half.meta.json'), '{"agentType":"Expl');
    writeFileSync(join(dir, 'agent-half.jsonl'), user('x', { isSidechain: true }) + '\n');
    stamp(join(dir, 'agent-half.jsonl'), 5);
    writeFileSync(join(dir, 'agent-junk.meta.json'), 'not json');
    const subs = await readSubagents(project, 'race', 12, NOW);
    expect(subs.map((x) => x.agentId).sort()).toEqual(['half', 'nometa']);
  });

  it('finds a session whose lead has been quiet for hours while its helpers write', async () => {
    const { dir } = helperDir('quiet', 180);
    writeFileSync(join(dir, 'agent-w.meta.json'), j({ toolUseId: 'w1', description: 'Work' }));
    writeFileSync(join(dir, 'agent-w.jsonl'), user('x', { isSidechain: true }) + '\n');
    stamp(join(dir, 'agent-w.jsonl'), 20);
    helperDir('gone', 180); // no helpers: really quiet
    const found = await scanTranscripts({ ...base(), folders: null });
    expect(found.map((s) => s.sessionId)).toEqual(['quiet']);
    expect(found[0]?.subagents.map((x) => x.id)).toEqual(['w1']);
    expect(found[0]?.mtimeMs).toBeGreaterThanOrEqual(NOW);
  });
});
