// the shim that Claude Code runs for every installed hook event.

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXTERNAL_HOOK_DIR, ENDPOINT_FILE_ENV } from '@shared/external';

export interface ShimInput {
  runtimePath: string;
  // out/main/hook/externalHook.js
  scriptPath: string;
  endpointFile: string;
  platform: NodeJS.Platform;
}

export function shimFileName(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'hook.cmd' : 'hook.sh';
}

export function shimDir(userDataDir: string): string {
  return join(userDataDir, EXTERNAL_HOOK_DIR);
}

export function shimPath(userDataDir: string, platform: NodeJS.Platform): string {
  return join(shimDir(userDataDir), shimFileName(platform));
}

function assertSafe(path: string): void {
  if (/["\n\r\0]/.test(path)) throw new Error(`Cannot use this path in the hook shim: ${path}`);
}

/** The shim's text. Pure, so tests can check it without touching the disk. */
export function shimText(input: ShimInput): string {
  const { runtimePath, scriptPath, endpointFile, platform } = input;
  for (const p of [runtimePath, scriptPath, endpointFile]) assertSafe(p);

  if (platform === 'win32') {
    // In a batch file a percent sign must be doubled; quotes protect & ^ ( ) and spaces.
    const q = (p: string) => `"${p.replace(/%/g, '%%')}"`;
    return [
      '@echo off',
      'rem Written by Crew at every start. Do not edit: it is rewritten.',
      `if not defined ${ENDPOINT_FILE_ENV} set "${ENDPOINT_FILE_ENV}=${endpointFile.replace(/%/g, '%%')}"`,
      `if not exist "%${ENDPOINT_FILE_ENV}%" exit /b 0`,
      `if not exist ${q(runtimePath)} exit /b 0`,
      `if not exist ${q(scriptPath)} exit /b 0`,
      'set "ELECTRON_RUN_AS_NODE=1"',
      `${q(runtimePath)} ${q(scriptPath)}`,
      'exit /b 0',
      '',
    ].join('\r\n');
  }

  const q = (p: string) => `'${p.replace(/'/g, `'\\''`)}'`;
  return [
    '#!/bin/sh',
    '# Written by Crew at every start. Do not edit: it is rewritten.',
    `[ -n "$${ENDPOINT_FILE_ENV}" ] || ${ENDPOINT_FILE_ENV}=${q(endpointFile)}`,
    `export ${ENDPOINT_FILE_ENV}`,
    `[ -f "$${ENDPOINT_FILE_ENV}" ] || exit 0`,
    `[ -x ${q(runtimePath)} ] || exit 0`,
    `[ -f ${q(scriptPath)} ] || exit 0`,
    `ELECTRON_RUN_AS_NODE=1 ${q(runtimePath)} ${q(scriptPath)}`,
    'exit 0',
    '',
  ].join('\n');
}

export function writeShim(userDataDir: string, input: ShimInput): string {
  const path = shimPath(userDataDir, input.platform);
  mkdirSync(shimDir(userDataDir), { recursive: true });
  writeFileSync(path, shimText(input), 'utf8');
  if (input.platform !== 'win32') chmodSync(path, 0o755);
  return path;
}
