import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { OtherEngineKind } from '@shared/engines';
import { ENGINE_INFO } from '@shared/engines';
import { runFile, type RunFile } from '../cli/runFile';

/** how to start an engine */
export interface EngineLaunch {
  command: string;
  prefixArgs: string[];
  /** What was found on disk (shown in setup) */
  path: string;
}

export interface LaunchDeps {
  platform?: NodeJS.Platform;
  override?: string | null;
  exists?: (path: string) => boolean;
  readText?: (path: string) => string;
  run?: RunFile;
}

const MAX_SHIM_BYTES = 16 * 1024;

export function shimTarget(shimPath: string, text: string): string | null {
  const cmd = /"%~?dp0%?\\?([^"%]+?\.(?:c|m)?js)"/i.exec(text);
  const sh = /"\$basedir\/([^"$]+?\.(?:c|m)?js)"/.exec(text);
  const rel = (cmd?.[1] ?? sh?.[1])?.replace(/^[\\/]+/, '');
  if (!rel) return null;
  const target = resolve(dirname(shimPath), rel);
  return target;
}

// Turn a found program into a launch: an .exe as it is, a shim as node + script.
export function resolveLaunch(
  path: string,
  deps: LaunchDeps & { nodePath: string | null },
): { ok: true; launch: EngineLaunch } | { ok: false; error: string } {
  const platform = deps.platform ?? process.platform;
  const exists = deps.exists ?? existsSync;
  const readText =
    deps.readText ?? ((p: string) => readFileSync(p, 'utf8').slice(0, MAX_SHIM_BYTES));
  const lower = path.toLowerCase();
  if (/\.(?:c|m)?js$/.test(lower)) {
    if (!deps.nodePath)
      return { ok: false, error: 'Node.js was not found, and this tool needs it.' };
    return { ok: true, launch: { command: deps.nodePath, prefixArgs: [path], path } };
  }
  const windowsScript = platform === 'win32' && /\.(cmd|bat)$/.test(lower);
  const extensionless = platform === 'win32' && !/\.[a-z0-9]+$/.test(lower);
  if (windowsScript || extensionless) {
    const shim = windowsScript ? path : exists(`${path}.cmd`) ? `${path}.cmd` : path;
    let text: string;
    try {
      text = readText(shim);
    } catch {
      return { ok: false, error: `Could not read ${shim}.` };
    }
    const target = shimTarget(shim, text);
    if (!target || !exists(target)) {
      return {
        ok: false,
        error: `Crew starts this tool without a shell, but ${shim} is not an npm shim it understands.`,
      };
    }
    const localNode = join(dirname(shim), 'node.exe');
    const node = exists(localNode) ? localNode : deps.nodePath;
    if (!node) return { ok: false, error: 'Node.js was not found, and this tool needs it.' };
    return { ok: true, launch: { command: node, prefixArgs: [target], path: shim } };
  }
  if (platform === 'win32' && /\.ps1$/.test(lower)) {
    return { ok: false, error: `Crew does not run PowerShell scripts as an agent (${path}).` };
  }
  return { ok: true, launch: { command: path, prefixArgs: [], path } };
}

async function which(name: string, platform: NodeJS.Platform, run: RunFile): Promise<string[]> {
  const result =
    platform === 'win32'
      ? await run('where.exe', [name], { timeoutMs: 5000 })
      : await run('which', ['-a', name], { timeoutMs: 5000 });
  if (result.code !== 0) return [];
  return result.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && isAbsolute(l));
}

export async function locateEngine(
  engine: OtherEngineKind,
  deps: LaunchDeps = {},
): Promise<
  | { found: false; error?: string }
  | { found: true; launch: EngineLaunch }
  | { found: true; error: string; path: string }
> {
  const platform = deps.platform ?? process.platform;
  const exists = deps.exists ?? ((p: string) => existsSync(p) && statSync(p).isFile());
  const run = deps.run ?? runFile;
  const binary = ENGINE_INFO[engine].binary;
  try {
    const candidates: string[] = [];
    const override = deps.override?.trim();
    if (override && exists(override)) candidates.push(override);
    candidates.push(...(await which(binary, platform, run)).filter((p) => exists(p)));
    if (candidates.length === 0) return { found: false };
    // On Windows a real .exe wins, then the .cmd shim npm writes
    const ordered =
      platform === 'win32'
        ? [
            ...candidates.filter((p) => /\.exe$/i.test(p)),
            ...candidates.filter((p) => /\.cmd$/i.test(p)),
            ...candidates.filter((p) => !/\.(exe|cmd)$/i.test(p)),
          ]
        : candidates;
    const needsNode = ordered.some((p) => !/\.exe$/i.test(p));
    const nodePath = needsNode
      ? ((await which('node', platform, run)).find((p) => exists(p)) ?? null)
      : null;
    let firstError: { error: string; path: string } | null = null;
    for (const path of override && exists(override) ? [override] : ordered) {
      const resolved = resolveLaunch(path, { ...deps, platform, exists, nodePath });
      if (resolved.ok) return { found: true, launch: resolved.launch };
      firstError ??= { error: resolved.error, path };
    }
    return firstError ? { found: true, ...firstError } : { found: false };
  } catch (error) {
    return { found: false, error: error instanceof Error ? error.message : String(error) };
  }
}
