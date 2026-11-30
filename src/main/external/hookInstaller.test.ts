// Merge / unmerge / idempotency / preservation / invalid JSON / backups

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXTERNAL_EVENTS } from '@shared/external';
import {
  addEntries,
  externalHookCommand,
  inspectEntries,
  isOurHook,
  lineDiff,
  parseSettings,
  removeEntries,
  resolveSettingsPath,
  serializeSettings,
} from './claudeSettings';
import { ExternalHooksInstaller, timestamp } from './hookInstaller';

const COMMAND = 'C:/Users/me/AppData/Roaming/crew/crew-external-hook/hook.cmd';
const OTHER_COMMAND = 'D:/elsewhere/crew-external-hook/hook.cmd';

let dir: string;
let file: string;
let installer: ExternalHooksInstaller;
let command: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'crew-installer-test-'));
  file = join(dir, 'settings.json');
  command = COMMAND;
  installer = make();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function make() {
  let tick = 0;
  return new ExternalHooksInstaller({
    settingsPath: file,
    getCommand: () => command,
    now: () => new Date(2026, 10, 18, 14, 25, 30, tick++),
  });
}

const read = () => readFileSync(file, 'utf8');
interface Parsed {
  model?: string;
  permissions?: unknown;
  hooks: Record<string, unknown[]>;
}
const json = () => JSON.parse(read()) as Parsed;
const backups = () => readdirSync(dir).filter((n) => n.includes('.crew-backup-'));
const confirm = () => {
  const preview = installer.preview();
  if ('error' in preview) throw new Error(preview.error);
  return installer.install(preview.fingerprint);
};

const OWNER = {
  model: 'sonnet',
  permissions: { allow: ['Bash(npm test)'] },
  hooks: {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo owner-pre' }] }],
    Stop: [{ hooks: [{ type: 'command', command: 'notify-send done' }] }],
  },
  env: { A: '1' },
};

describe('where the settings live', () => {
  it('uses CLAUDE_CONFIG_DIR when set, else ~/.claude/settings.json', () => {
    expect(resolveSettingsPath({ CLAUDE_CONFIG_DIR: 'C:/cfg' }, 'C:/home')).toBe(
      join('C:/cfg', 'settings.json'),
    );
    expect(resolveSettingsPath({}, 'C:/home')).toBe(join('C:/home', '.claude', 'settings.json'));
    expect(resolveSettingsPath({ CLAUDE_CONFIG_DIR: '  ' }, 'C:/home')).toBe(
      join('C:/home', '.claude', 'settings.json'),
    );
  });
});

describe('the command', () => {
  it('uses forward slashes and quotes only when it must (PowerShell cannot run a quoted string)', () => {
    expect(externalHookCommand('C:\\Users\\me\\crew-external-hook\\hook.cmd')).toBe(
      'C:/Users/me/crew-external-hook/hook.cmd',
    );
    expect(externalHookCommand('C:\\Users\\Jo Smith\\crew-external-hook\\hook.cmd')).toBe(
      '"C:/Users/Jo Smith/crew-external-hook/hook.cmd"',
    );
    expect(() => externalHookCommand('C:\\a"b\\hook.cmd')).toThrow();
  });

  it('recognises its own hooks by the marker, and nothing else', () => {
    expect(isOurHook({ type: 'command', command: COMMAND })).toBe(true);
    expect(isOurHook({ type: 'command', command: '"C:\\x\\Crew-External-Hook\\hook.cmd"' })).toBe(
      true,
    );
    expect(isOurHook({ type: 'command', command: 'echo hi' })).toBe(false);
    expect(isOurHook({ type: 'command' })).toBe(false);
    expect(isOurHook(null)).toBe(false);
    expect(isOurHook('crew-external-hook')).toBe(false);
  });
});

describe('merge', () => {
  it('adds one group for each of the 10 events and touches nothing else', () => {
    const result = addEntries(structuredClone(OWNER), COMMAND);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const hooks = result.data.hooks as Record<string, unknown[]>;
    for (const event of EXTERNAL_EVENTS) expect(hooks[event]).toBeDefined();
    expect(
      Object.keys(hooks).filter((k) => !(EXTERNAL_EVENTS as readonly string[]).includes(k)),
    ).toEqual([]);
    // the user's hooks are exactly where they were, ours come after
    expect(hooks.PreToolUse![0]).toEqual(OWNER.hooks.PreToolUse[0]);
    expect(hooks.PreToolUse).toHaveLength(2);
    expect(hooks.Stop![0]).toEqual(OWNER.hooks.Stop[0]);
    // other keys untouched
    expect(result.data.model).toBe('sonnet');
    expect(result.data.permissions).toEqual(OWNER.permissions);
    expect(result.data.env).toEqual(OWNER.env);
  });

  it('only permission and tool events carry a matcher; PermissionRequest waits much longer', () => {
    const result = addEntries({}, COMMAND);
    if (!result.ok) throw new Error('unexpected');
    const hooks = result.data.hooks as Record<
      string,
      { matcher?: string; hooks: { timeout: number; type: string; command: string }[] }[]
    >;
    expect(hooks.PermissionRequest![0]).toEqual({
      matcher: '*',
      hooks: [{ type: 'command', command: COMMAND, timeout: 660 }],
    });
    expect(hooks.PreToolUse![0]!.matcher).toBe('*');
    expect(hooks.Stop![0]).toEqual({ hooks: [{ type: 'command', command: COMMAND, timeout: 5 }] });
    expect(hooks.Stop![0]).not.toHaveProperty('matcher');
    expect(hooks.SessionEnd![0]!.hooks[0]!.timeout).toBe(5);
  });

  it('refuses a hooks setting that is not an object, or an event that is not a list', () => {
    expect(addEntries({ hooks: [] }, COMMAND)).toMatchObject({ ok: false });
    expect(addEntries({ hooks: 'x' }, COMMAND)).toMatchObject({ ok: false });
    expect(addEntries({ hooks: { Stop: 'x' } }, COMMAND)).toMatchObject({ ok: false });
  });
});

describe('unmerge', () => {
  it('removes only our entries and restores the original object exactly', () => {
    const merged = addEntries(structuredClone(OWNER), COMMAND);
    if (!merged.ok) throw new Error('unexpected');
    const removed = removeEntries(merged.data);
    expect(removed).toMatchObject({ ok: true, removed: EXTERNAL_EVENTS.length });
    if (!removed.ok) return;
    expect(removed.data).toEqual(OWNER);
  });

  it('drops an emptied hooks key, keeps a group the owner shares with us', () => {
    const merged = addEntries({}, COMMAND);
    if (!merged.ok) throw new Error('unexpected');
    const removed = removeEntries(merged.data);
    if (!removed.ok) throw new Error('unexpected');
    expect(removed.data).toEqual({});

    const shared = {
      hooks: {
        Stop: [
          {
            hooks: [
              { type: 'command', command: 'mine' },
              { type: 'command', command: COMMAND },
            ],
          },
        ],
      },
    };
    const result = removeEntries(shared);
    if (!result.ok) throw new Error('unexpected');
    expect(result.data).toEqual({
      hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine' }] }] },
    });
  });

  it('is a no-op when nothing of ours is there', () => {
    const result = removeEntries(OWNER);
    expect(result).toMatchObject({ ok: true, removed: 0 });
    expect(result.ok && result.data).toBe(OWNER);
  });
});

describe('inspect', () => {
  it('reports not installed, installed, and outdated (moved path, missing events)', () => {
    expect(inspectEntries(OWNER, COMMAND).state).toBe('not_installed');
    const merged = addEntries({}, COMMAND);
    if (!merged.ok) throw new Error('unexpected');
    expect(inspectEntries(merged.data, COMMAND)).toMatchObject({ state: 'installed' });
    expect(inspectEntries(merged.data, OTHER_COMMAND)).toMatchObject({ state: 'outdated' });
    const partial = structuredClone(merged.data) as { hooks: Record<string, unknown> };
    delete partial.hooks.SessionEnd;
    const outdated = inspectEntries(partial, COMMAND);
    expect(outdated.state).toBe('outdated');
    expect(outdated.detail).toContain('SessionEnd');
  });
});

describe('formatting is preserved', () => {
  it.each([
    ['two spaces', '{\n  "a": 1\n}\n', 2],
    ['four spaces', '{\n    "a": 1\n}\n', 4],
    ['tabs', '{\n\t"a": 1\n}\n', '\t'],
  ])('keeps %s', (_name, text, indent) => {
    const parsed = parseSettings(text);
    if (!parsed.ok) throw new Error('unexpected');
    expect(parsed.format.indent).toBe(indent);
    expect(serializeSettings(parsed.data, parsed.format)).toBe(text);
  });

  it('keeps CRLF, a missing final newline and a BOM', () => {
    const text = '\uFEFF{\r\n  "a": 1\r\n}';
    const parsed = parseSettings(text);
    if (!parsed.ok) throw new Error('unexpected');
    expect(serializeSettings(parsed.data, parsed.format)).toBe(text);
  });
});

describe('install and uninstall on a real (temp) file', () => {
  it('creates the file (and folder) when there is none, without a backup', () => {
    rmSync(dir, { recursive: true, force: true });
    expect(installer.status()).toMatchObject({ state: 'not_installed', fileExists: false });
    const result = confirm();
    expect(result).toMatchObject({ ok: true, changed: true, backupPath: null });
    expect(existsSync(file)).toBe(true);
    expect(json().hooks.PermissionRequest).toBeDefined();
    expect(installer.status().state).toBe('installed');
  });

  it('backs up the original next to the file, then merges, leaving everything else alone', () => {
    const original = JSON.stringify(OWNER, null, 2) + '\n';
    writeFileSync(file, original);
    const preview = installer.preview();
    if ('error' in preview) throw new Error(preview.error);
    expect(preview.backupPath).toMatch(/settings\.json\.crew-backup-20261118-142530-\d{3}$/);
    expect(preview.diff).toContain('+');
    expect(preview.diff).toContain('crew-external-hook');
    expect(read()).toBe(original); // a preview writes nothing
    expect(backups()).toEqual([]);

    const result = installer.install(preview.fingerprint);
    expect(result).toMatchObject({ ok: true, changed: true });
    expect(backups()).toHaveLength(1);
    expect(readFileSync(join(dir, backups()[0]!), 'utf8')).toBe(original);
    const after = json();
    expect(after.model).toBe('sonnet');
    expect(after.permissions).toEqual(OWNER.permissions);
    expect(after.hooks.PreToolUse[0]).toEqual(OWNER.hooks.PreToolUse[0]);
    expect(after.hooks.Stop[0]).toEqual(OWNER.hooks.Stop[0]);
    expect(installer.status()).toMatchObject({
      state: 'installed',
      installedEvents: [...EXTERNAL_EVENTS],
    });
    // no temp file is left behind
    expect(readdirSync(dir).filter((n) => n.includes('.crew-tmp-'))).toEqual([]);
  });

  it('is idempotent: a second install changes nothing and writes no second backup', () => {
    writeFileSync(file, JSON.stringify(OWNER, null, 2) + '\n');
    confirm();
    const once = read();
    const again = confirm();
    expect(again).toMatchObject({ ok: true, changed: false, backupPath: null });
    expect(read()).toBe(once);
    expect(backups()).toHaveLength(1);
    const preview = installer.preview();
    expect('error' in preview ? '' : preview.diff).toBe('');
  });

  it('refuses invalid JSON and leaves the file and the folder untouched', () => {
    writeFileSync(file, '{ "model": "sonnet", ');
    expect(installer.status()).toMatchObject({ state: 'invalid' });
    const preview = installer.preview();
    expect(preview).toMatchObject({ error: expect.stringContaining('not valid JSON') });
    expect(installer.install('anything')).toMatchObject({ ok: false });
    expect(installer.uninstall()).toMatchObject({ ok: false });
    expect(read()).toBe('{ "model": "sonnet", ');
    expect(readdirSync(dir)).toEqual(['settings.json']);
  });

  it('refuses JSON that is not an object', () => {
    writeFileSync(file, '[1,2]');
    expect(installer.preview()).toMatchObject({ error: expect.any(String) });
    expect(read()).toBe('[1,2]');
  });

  it('refuses to install if the file changed after the preview', () => {
    writeFileSync(file, '{"a":1}');
    const preview = installer.preview();
    if ('error' in preview) throw new Error(preview.error);
    writeFileSync(file, '{"a":2}');
    expect(installer.install(preview.fingerprint)).toMatchObject({ ok: false });
    expect(read()).toBe('{"a":2}');
    expect(backups()).toEqual([]);
  });

  it('uninstall removes only our entries, backs up first, and the status re-checks', () => {
    const original = JSON.stringify(OWNER, null, 2) + '\n';
    writeFileSync(file, original);
    confirm();
    const result = installer.uninstall();
    expect(result).toMatchObject({ ok: true, changed: true });
    expect(backups()).toHaveLength(2); // one for the install, one for the uninstall
    expect(json()).toEqual(OWNER);
    expect(read()).toBe(original);
    expect(installer.status().state).toBe('not_installed');
    expect(installer.uninstall()).toMatchObject({ ok: true, changed: false });
  });

  it('a moved app shows as outdated; repair (install again) replaces the old entries only', () => {
    writeFileSync(file, JSON.stringify(OWNER, null, 2) + '\n');
    confirm();
    command = OTHER_COMMAND;
    const status = installer.status();
    expect(status.state).toBe('outdated');
    confirm();
    expect(installer.status().state).toBe('installed');
    const text = read();
    expect(text).toContain(OTHER_COMMAND);
    expect(text).not.toContain(COMMAND);
    expect(json().hooks.PreToolUse).toHaveLength(2); // the user's group + exactly one of ours
  });

  it('does not lose an owner hook that merely mentions nothing of ours', () => {
    writeFileSync(file, JSON.stringify(OWNER));
    confirm();
    installer.uninstall();
    expect(json().hooks.PreToolUse).toEqual(OWNER.hooks.PreToolUse);
  });

  it('a write failure changes nothing and cleans up', () => {
    writeFileSync(file, '{"a":1}');
    const failing = new ExternalHooksInstaller({
      settingsPath: file,
      getCommand: () => COMMAND,
      fs: {
        read: (p) => readFileSync(p, 'utf8'),
        write: (p, text) => {
          if (p.includes('crew-tmp')) throw new Error('disk full');
          writeFileSync(p, text);
        },
        rename: () => {
          throw new Error('should not rename');
        },
        remove: (p) => rmSync(p, { force: true }),
        mkdirp: () => {},
        resolve: (p) => p,
      },
    });
    const preview = failing.preview();
    if ('error' in preview) throw new Error(preview.error);
    expect(failing.install(preview.fingerprint)).toMatchObject({ ok: false });
    expect(read()).toBe('{"a":1}');
  });
});

describe('a settings file that is a link, or private', () => {
  it('changes the file the link leads to, never replaces the link', () => {
    const renames: [string, string][] = [];
    const likes: (string | undefined)[] = [];
    const real = '/home/me/dotfiles/settings.json';
    const linked = new ExternalHooksInstaller({
      settingsPath: '/home/me/.claude/settings.json',
      getCommand: () => command,
      fs: {
        read: () => '{"a":1}',
        write: (_path, _text, like) => void likes.push(like),
        rename: (from, to) => void renames.push([from, to]),
        remove: () => {},
        mkdirp: () => {},
        resolve: (p) => (p === '/home/me/.claude/settings.json' ? real : p),
      },
    });
    const preview = linked.preview();
    if ('error' in preview) throw new Error(preview.error);
    expect(linked.install(preview.fingerprint).ok).toBe(true);
    expect(renames).toEqual([[expect.stringContaining(real), real]]);
    expect(likes).toEqual([real, real]); // the backup and the new file keep its permissions
  });
});

describe('the diff', () => {
  it('is empty for equal text and marks added and removed lines', () => {
    expect(lineDiff('a\nb', 'a\nb')).toBe('');
    expect(lineDiff('a\nb\nc', 'a\nX\nc', 1)).toBe(' a\n-b\n+X\n c');
    const diff = lineDiff(
      ['1', '2', '3', '4', '5', '6', '7', '8'].join('\n'),
      ['1', '2', '3', '4', '5', '6', '7', '8', '9'].join('\n'),
      1,
    );
    expect(diff).toBe('…\n 8\n+9');
  });

  it('timestamps are sortable and filesystem safe', () => {
    expect(timestamp(new Date(2026, 0, 2, 3, 4, 5, 6))).toBe('20260102-030405-006');
  });
});
