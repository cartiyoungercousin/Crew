import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOOK_TIMEOUT_SECONDS,
  hookCommand,
  hookSettings,
  hookSettingsFile,
  removeStaleHookSettings,
} from './hookSettings';

describe('hookCommand', () => {
  it('uses forward slashes and quotes the script, but not a plain runtime path', () => {
    expect(
      hookCommand(
        'C:\\Users\\me\\Crew\\node_modules\\electron\\dist\\electron.exe',
        'C:\\Users\\me\\Crew\\out\\main\\hook\\crewHook.js',
      ),
    ).toBe(
      'C:/Users/me/Crew/node_modules/electron/dist/electron.exe "C:/Users/me/Crew/out/main/hook/crewHook.js"',
    );
  });

  it('quotes paths with spaces', () => {
    expect(
      hookCommand('C:\\Program Files\\Crew\\Crew.exe', 'C:\\Program Files\\Crew\\hook.js'),
    ).toBe('"C:/Program Files/Crew/Crew.exe" "C:/Program Files/Crew/hook.js"');
  });

  it('refuses paths that could break out of the quotes', () => {
    expect(() => hookCommand('C:/a.exe', 'C:/x" && calc "y.js')).toThrow();
    expect(() => hookCommand('C:/a\n.exe', 'C:/h.js')).toThrow();
  });
});

describe('hookSettings', () => {
  it('registers one PreToolUse hook for every tool that blocks on failure and waits up to a day', () => {
    expect(hookSettings('cmd')).toEqual({
      hooks: {
        PreToolUse: [
          {
            matcher: '*',
            hooks: [{ type: 'command', command: 'cmd', timeout: 86400, onFailure: 'block' }],
          },
        ],
      },
    });
    expect(HOOK_TIMEOUT_SECONDS).toBe(86400);
  });
});

describe('settings files', () => {
  it('names the file per agent and turn with only safe characters', () => {
    expect(hookSettingsFile('C:\\tmp', 'a-1', 'turn-x-2')).toMatch(/crew-hook-a-1-turn-x-2\.json$/);
    expect(hookSettingsFile('/tmp', '../evil', 'a b')).toMatch(/crew-hook-___evil-a_b\.json$/);
  });

  it('removeStaleHookSettings deletes only our leftovers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-test-'));
    try {
      writeFileSync(join(dir, 'crew-hook-a-t.json'), '{}');
      writeFileSync(join(dir, 'crew-hook-b-t.json'), '{}');
      writeFileSync(join(dir, 'other.json'), '{}');
      writeFileSync(join(dir, 'crew-hook-notes.txt'), '');
      expect(removeStaleHookSettings(dir)).toBe(2);
      expect(existsSync(join(dir, 'other.json'))).toBe(true);
      expect(existsSync(join(dir, 'crew-hook-notes.txt'))).toBe(true);
      expect(existsSync(join(dir, 'crew-hook-a-t.json'))).toBe(false);
      expect(removeStaleHookSettings(join(dir, 'missing'))).toBe(0); // no throw
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('hookSettings with the InstructionsLoaded hook', () => {
  it('is exactly the same PreToolUse entry without the option (and without the new key)', () => {
    const plain = hookSettings('cmd') as { hooks: Record<string, unknown> };
    expect(Object.keys(plain.hooks)).toEqual(['PreToolUse']);
    expect(hookSettings('cmd', {})).toEqual(plain);
  });

  it('adds an observation-only hook next to PreToolUse and leaves the fail-closed entry untouched', () => {
    const plain = hookSettings({ command: 'electron', args: ['crewHook.js'] }) as {
      hooks: { PreToolUse: unknown };
    };
    const both = hookSettings(
      { command: 'electron', args: ['crewHook.js'] },
      { instructions: { command: 'electron', args: ['instructionsHook.js'] } },
    ) as {
      hooks: {
        PreToolUse: unknown;
        InstructionsLoaded: { hooks: Record<string, unknown>[] }[];
      };
    };
    expect(both.hooks.PreToolUse).toEqual(plain.hooks.PreToolUse);
    const [entry] = both.hooks.InstructionsLoaded;
    expect(entry!.hooks).toEqual([
      { type: 'command', command: 'electron', args: ['instructionsHook.js'], timeout: 10 },
    ]);
    // it cannot block: no onFailure, and a short timeout
    expect(entry!.hooks[0]).not.toHaveProperty('onFailure');
  });
});
