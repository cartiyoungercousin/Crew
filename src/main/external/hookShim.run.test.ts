// Runs the REAL shim file (as Claude Code would

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeShim } from './hookShim';

const isWin = process.platform === 'win32';

let base: string;
beforeEach(() => {
  // a space, an ampersand and a percent sign in the folder: the shim must quote all of them
  base = mkdtempSync(join(tmpdir(), 'crew shim & 100% '));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function setup(script: string, endpoint: boolean) {
  const userData = join(base, 'userData');
  mkdirSync(userData, { recursive: true });
  const scriptPath = join(base, 'hook script.js');
  writeFileSync(scriptPath, script);
  const endpointFile = join(userData, 'endpoint.json');
  if (endpoint) writeFileSync(endpointFile, '{}');
  return { userData, scriptPath, endpointFile };
}

function runShim(path: string) {
  const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' };
  const result = isWin
    ?
      spawnSync('cmd.exe', ['/d', '/s', '/c', `""${path}""`], {
        env,
        input: '{"hook_event_name":"PreToolUse"}',
        encoding: 'utf8',
        windowsVerbatimArguments: true,
        timeout: 20_000,
      })
    : spawnSync(path, [], { env, input: '{}', encoding: 'utf8', timeout: 20_000 });
  return { code: result.status, stdout: result.stdout.trim() };
}

describe('the installed shim, run for real', () => {
  it('exits 0 and prints nothing when Crew is not running (no endpoint file): the script is never started', () => {
    const f = setup('process.stdout.write("SHOULD NOT RUN"); process.exit(5);', false);
    const shim = writeShim(f.userData, {
      runtimePath: process.execPath,
      ...f,
      platform: process.platform,
    });
    expect(runShim(shim)).toEqual({ code: 0, stdout: '' });
  });

  it('exits 0 and prints nothing when the runtime it points at is gone (the app was moved or uninstalled)', () => {
    const f = setup('process.stdout.write("SHOULD NOT RUN");', true);
    const shim = writeShim(f.userData, {
      runtimePath: join(base, 'gone', isWin ? 'Crew.exe' : 'crew'),
      ...f,
      platform: process.platform,
    });
    expect(runShim(shim)).toEqual({ code: 0, stdout: '' });
  });

  it('exits 0 even when the script crashes with a non-zero code', () => {
    const f = setup('process.stderr.write("boom"); process.exit(7);', true);
    const shim = writeShim(f.userData, {
      runtimePath: process.execPath,
      ...f,
      platform: process.platform,
    });
    expect(runShim(shim)).toEqual({ code: 0, stdout: '' });
  });

  it('passes the script output through when Crew answers (the only way anything is printed)', () => {
    const f = setup(
      'process.stdout.write(process.env.ELECTRON_RUN_AS_NODE === "1" ? "ok" : "no");',
      true,
    );
    const shim = writeShim(f.userData, {
      runtimePath: process.execPath,
      ...f,
      platform: process.platform,
    });
    expect(runShim(shim)).toEqual({ code: 0, stdout: 'ok' });
  });
});
