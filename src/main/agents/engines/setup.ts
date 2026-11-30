// "Is Codex installed and signed in?" Runs ONLY `codex --version` and `codex login status`.

import { ENGINE_INFO, type EngineStatus, type OtherEngineKind } from '@shared/engines';
import { parseVersion } from '../cli/setupCheck';
import { runFile, type RunFile } from '../cli/runFile';
import { locateEngine, type EngineLaunch, type LaunchDeps } from './launch';

const CHECK_TIMEOUT_MS = 20_000;

export interface EngineSetupDeps extends LaunchDeps {
  run?: RunFile;
}

export function parseCodexLoginStatus(
  code: number | null,
  output: string,
): { signedIn: boolean; authMethod: string | null } {
  if (code !== 0) return { signedIn: false, authMethod: null };
  if (/not logged in/i.test(output)) return { signedIn: false, authMethod: null };
  const method = /chatgpt/i.test(output) ? 'ChatGPT' : /api key/i.test(output) ? 'API key' : null;
  return { signedIn: true, authMethod: method };
}

const base = (engine: OtherEngineKind, extra: Partial<EngineStatus> = {}): EngineStatus => ({
  engine,
  installed: false,
  path: null,
  version: null,
  signedIn: false,
  ...extra,
});

export async function checkEngineSetup(
  engine: OtherEngineKind,
  deps: EngineSetupDeps = {},
): Promise<{ status: EngineStatus; launch: EngineLaunch | null }> {
  const run = deps.run ?? runFile;
  try {
    const found = await locateEngine(engine, deps);
    if (!found.found) {
      return { status: base(engine, found.error ? { error: found.error } : {}), launch: null };
    }
    if (!('launch' in found)) {
      return { status: base(engine, { path: found.path, error: found.error }), launch: null };
    }
    const launch = found.launch;
    const call = (args: string[]) =>
      run(launch.command, [...launch.prefixArgs, ...args], { timeoutMs: CHECK_TIMEOUT_MS });

    const version = await call(['--version']);
    if (version.spawnError || version.code !== 0) {
      return {
        status: base(engine, {
          path: launch.path,
          error: version.timedOut
            ? `Timed out running "${ENGINE_INFO[engine].binary} --version".`
            : `Could not run ${launch.path}${version.spawnError ? `: ${version.spawnError}` : '.'}`,
        }),
        launch: null,
      };
    }
    const status: EngineStatus = {
      engine,
      installed: true,
      path: launch.path,
      version: parseVersion(version.stdout + ' ' + version.stderr),
      signedIn: null,
      authMethod: null,
    };
    if (engine === 'codex-cli') {
      const login = await call(['login', 'status']);
      if (login.timedOut) status.error = 'Timed out running "codex login status".';
      // The status line may go to stderr; only the method word is kept
      const parsed = parseCodexLoginStatus(login.code, `${login.stdout}\n${login.stderr}`);
      status.signedIn = login.spawnError ? null : parsed.signedIn;
      status.authMethod = parsed.authMethod;
    }
    return { status, launch };
  } catch (error) {
    return {
      status: base(engine, { error: error instanceof Error ? error.message : String(error) }),
      launch: null,
    };
  }
}
