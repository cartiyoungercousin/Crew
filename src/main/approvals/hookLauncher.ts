import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HookExec } from './hookSettings';

const sq = (p: string) => `'${p.replace(/'/g, `'\\''`)}'`;

export function launcherText(runtimePath: string, scriptPath: string): string {
  for (const p of [runtimePath, scriptPath]) {
    if (!p || /[\0\n\r]/.test(p)) {
      throw new Error('The hook path contains characters that cannot be used in a command.');
    }
  }
  return [
    '#!/bin/sh',
    '# Written by Crew at every start. Do not edit: it is rewritten.',
    `ELECTRON_RUN_AS_NODE=1 exec ${sq(runtimePath)} ${sq(scriptPath)} "$@"`,
    '',
  ].join('\n');
}

export function writeHookLauncher(
  dir: string,
  name: string,
  runtimePath: string,
  scriptPath: string,
  platform: NodeJS.Platform = process.platform,
): HookExec | null {
  if (platform === 'win32') return null;
  const text = launcherText(runtimePath, scriptPath);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}.sh`);
  writeFileSync(file, text, 'utf8');
  chmodSync(file, 0o755);
  return { command: file, args: [] };
}
