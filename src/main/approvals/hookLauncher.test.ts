import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { launcherText, writeHookLauncher } from './hookLauncher';

describe('hook launcher', () => {
  it('sets ELECTRON_RUN_AS_NODE for the hook only and quotes paths with spaces and quotes', () => {
    const text = launcherText(
      '/Applications/My App/Crew.app/Contents/MacOS/Crew',
      "/a/it's/crewHook.js",
    );
    expect(text.startsWith('#!/bin/sh\n')).toBe(true);
    expect(text).toContain(
      `ELECTRON_RUN_AS_NODE=1 exec '/Applications/My App/Crew.app/Contents/MacOS/Crew' '/a/it'\\''s/crewHook.js' "$@"`,
    );
    expect(text).not.toMatch(/^export /m);
  });

  it('refuses a newline or an empty path', () => {
    expect(() => launcherText('/a\nb', '/c')).toThrow();
    expect(() => launcherText('/a', '')).toThrow();
  });

  it('writes an executable launcher on macOS and none on Windows', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-launcher-'));
    try {
      expect(writeHookLauncher(dir, 'x', 'C:\\Crew.exe', 'C:\\h.js', 'win32')).toBeNull();
      const exec = writeHookLauncher(join(dir, 'hooks'), 'crew-hook', '/r', '/s.js', 'darwin');
      expect(exec).toEqual({ command: join(dir, 'hooks', 'crew-hook.sh'), args: [] });
      expect(readFileSync(exec!.command, 'utf8')).toContain("exec '/r' '/s.js'");
      if (process.platform !== 'win32') expect(statSync(exec!.command).mode & 0o111).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
