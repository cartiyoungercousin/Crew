import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

// A hook can wait for the user for a long time: 24 hours (in seconds).
export const HOOK_TIMEOUT_SECONDS = 86_400;

const toForward = (path: string) => path.replace(/\\/g, '/');
const needsQuotes = (path: string) => /[^A-Za-z0-9_./:@+=-]/.test(path);
const quote = (path: string) => `"${toForward(path)}"`;

export interface HookExec {
  command: string;
  args: string[];
}

export type HookCommandSpec = HookExec | string;

/** The shell-form command line */
export function hookCommand(runtimePath: string, scriptPath: string): string {
  if (/["\n\r]/.test(runtimePath + scriptPath)) {
    throw new Error('The hook path contains characters that cannot be used in a command.');
  }
  const part = (p: string) => (needsQuotes(toForward(p)) ? quote(p) : toForward(p));
  return `${part(runtimePath)} ${quote(scriptPath)}`;
}

export function hookExec(runtimePath: string, scriptPath: string): HookExec {
  for (const p of [runtimePath, scriptPath]) {
    if (!p || /[\0\n\r]/.test(p)) {
      throw new Error('The hook path contains characters that cannot be used in a command.');
    }
  }
  return { command: runtimePath, args: [scriptPath] };
}

export const INSTRUCTIONS_HOOK_TIMEOUT_SECONDS = 10;

const runOf = (spec: HookCommandSpec) =>
  typeof spec === 'string' ? { command: spec } : { command: spec.command, args: spec.args };

export function hookSettings(
  spec: HookCommandSpec,
  options: { instructions?: HookCommandSpec } = {},
): object {
  return {
    hooks: {
      PreToolUse: [
        {
          matcher: '*',
          hooks: [
            { type: 'command', ...runOf(spec), timeout: HOOK_TIMEOUT_SECONDS, onFailure: 'block' },
          ],
        },
      ],
      ...(options.instructions
        ? {
            InstructionsLoaded: [
              {
                hooks: [
                  {
                    type: 'command',
                    ...runOf(options.instructions),
                    timeout: INSTRUCTIONS_HOOK_TIMEOUT_SECONDS,
                  },
                ],
              },
            ],
          }
        : {}),
    },
  };
}

const SAFE = /[^A-Za-z0-9_-]/g;
const PREFIX = 'crew-hook-';

export function hookSettingsFile(dir: string, agentId: string, turnId: string): string {
  return join(dir, `${PREFIX}${agentId.replace(SAFE, '_')}-${turnId.replace(SAFE, '_')}.json`);
}

export function removeStaleHookSettings(dir: string): number {
  let removed = 0;
  try {
    for (const name of readdirSync(dir)) {
      if (name.startsWith(PREFIX) && name.endsWith('.json')) {
        rmSync(join(dir, name), { force: true });
        removed++;
      }
    }
  } catch {
    // an unreadable temp folder is not worth failing over
  }
  return removed;
}
