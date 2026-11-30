import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXTERNAL_HOOK_DIR } from '@shared/external';
import { shimFileName, shimPath, shimText, writeShim } from './hookShim';
import { externalHookCommand, isOurHook } from './claudeSettings';

const INPUT = {
  runtimePath: 'C:\\Crew\\node_modules\\electron\\dist\\electron.exe',
  scriptPath: 'C:\\Crew\\out\\main\\hook\\externalHook.js',
  endpointFile: 'C:\\Users\\me\\AppData\\Roaming\\crew\\endpoint.json',
  platform: 'win32' as const,
};

describe('the Windows shim', () => {
  const text = shimText(INPUT);
  const lines = text.split('\r\n');

  it('sets ELECTRON_RUN_AS_NODE itself and runs the script with Electron', () => {
    expect(lines).toContain('set "ELECTRON_RUN_AS_NODE=1"');
    expect(lines).toContain(
      '"C:\\Crew\\node_modules\\electron\\dist\\electron.exe" "C:\\Crew\\out\\main\\hook\\externalHook.js"',
    );
  });

  it('points CREW_ENDPOINT_FILE at the endpoint unless it is already set (tests)', () => {
    expect(lines).toContain(
      'if not defined CREW_ENDPOINT_FILE set "CREW_ENDPOINT_FILE=C:\\Users\\me\\AppData\\Roaming\\crew\\endpoint.json"',
    );
  });

  it('exits 0 without starting Electron when Crew is not running or the files are gone', () => {
    const endpointCheck = lines.indexOf('if not exist "%CREW_ENDPOINT_FILE%" exit /b 0');
    const electronCheck = lines.findIndex((l) =>
      l.startsWith('if not exist "C:\\Crew\\node_modules'),
    );
    const runLine = lines.findIndex((l) => l.startsWith('"C:\\Crew\\node_modules'));
    expect(endpointCheck).toBeGreaterThan(-1);
    expect(electronCheck).toBeGreaterThan(endpointCheck);
    expect(runLine).toBeGreaterThan(electronCheck);
    expect(lines.filter((l) => l === 'exit /b 0').length).toBeGreaterThan(0);
    expect(lines.at(-2)).toBe('exit /b 0'); // always success, whatever the script did
  });

  it('doubles percent signs and refuses quotes in paths', () => {
    const odd = shimText({ ...INPUT, scriptPath: 'C:\\100%\\hook.js' });
    expect(odd).toContain('"C:\\100%%\\hook.js"');
    expect(() => shimText({ ...INPUT, scriptPath: 'C:\\a"b.js' })).toThrow();
  });
});

describe('the POSIX shim', () => {
  const text = shimText({
    runtimePath: "/opt/Crew's/electron",
    scriptPath: '/opt/crew/out/main/hook/externalHook.js',
    endpointFile: '/home/me/.config/crew/endpoint.json',
    platform: 'linux',
  });

  it('sets the variable inline, quotes safely, exits 0 when Crew is not running', () => {
    expect(text.startsWith('#!/bin/sh\n')).toBe(true);
    expect(text).toContain(
      "ELECTRON_RUN_AS_NODE=1 '/opt/Crew'\\''s/electron' '/opt/crew/out/main/hook/externalHook.js'",
    );
    expect(text).toContain('[ -f "$CREW_ENDPOINT_FILE" ] || exit 0');
    expect(text.trimEnd().endsWith('exit 0')).toBe(true);
  });
});

describe('where the shim lives (the marker segment)', () => {
  it('is inside crew-external-hook, so the installed command carries the marker', () => {
    const path = shimPath('C:\\Users\\me\\AppData\\Roaming\\crew', 'win32');
    expect(path.replace(/\\/g, '/')).toContain(`/${EXTERNAL_HOOK_DIR}/`);
    expect(shimFileName('win32')).toBe('hook.cmd');
    expect(shimFileName('darwin')).toBe('hook.sh');
    expect(isOurHook({ command: externalHookCommand(path) })).toBe(true);
  });

  describe('on disk', () => {
    let dir: string;
    beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'crew-shim-test-'))));
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('writes the file and rewrites it with new paths', () => {
      const path = writeShim(dir, { ...INPUT, platform: process.platform });
      expect(statSync(path).isFile()).toBe(true);
      const first = readFileSync(path, 'utf8');
      writeShim(dir, {
        ...INPUT,
        platform: process.platform,
        scriptPath: INPUT.scriptPath.replace('C:\\Crew', 'D:\\Moved'),
      });
      expect(readFileSync(path, 'utf8')).not.toBe(first);
      expect(readFileSync(path, 'utf8')).toContain('Moved');
    });
  });
});
