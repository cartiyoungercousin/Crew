import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { EngineStatus, OtherEngineKind } from '@shared/engines';
import { parseVersion } from '../cli/setupCheck';
import { runFile, type RunFile } from '../cli/runFile';
import { locateEngine, type EngineLaunch, type LaunchDeps } from './launch';

const CHECK_TIMEOUT_MS = 20_000;

export interface EngineSetupDeps extends LaunchDeps {
  run?: RunFile;
  home?: string;
  env?: NodeJS.ProcessEnv;
  fileExists?: (path: string) => boolean;
}

// `codex login status`: exit 0 = signed in; the method word from "Logged in using ChatGPT" / "...
// an API key"
export function parseCodexLoginStatus(
  code: number | null,
  output: string,
): { signedIn: boolean; authMethod: string | null } {
  if (code !== 0) return { signedIn: false, authMethod: null };
  if (/not logged in/i.test(output)) return { signedIn: false, authMethod: null };
  const method = /chatgpt/i.test(output) ? 'ChatGPT' : /api key/i.test(output) ? 'API key' : null;
  return { signedIn: true, authMethod: method };
}

export function geminiSignIn(
  env: NodeJS.ProcessEnv,
  home: string,
  fileExists: (path: string) => boolean,
): { signedIn: boolean | null; authMethod: string | null } {
  const set = (name: string) =>
    typeof env[name] === 'string' && (env[name] as string).trim() !== '';
  if (set('GOOGLE_GENAI_USE_VERTEXAI') || set('GOOGLE_CLOUD_PROJECT'))
    return { signedIn: true, authMethod: 'Vertex AI' };
  if (set('GEMINI_API_KEY') || set('GOOGLE_API_KEY'))
    return { signedIn: true, authMethod: 'API key' };
  const dir = join(env.GEMINI_CLI_HOME?.trim() || home, '.gemini');
  if (fileExists(join(dir, 'oauth_creds.json')))
    return { signedIn: true, authMethod: 'Google sign-in' };
  if (!fileExists(join(dir, 'settings.json')) && !fileExists(dir))
    return { signedIn: false, authMethod: null };
  return { signedIn: null, authMethod: null };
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
            ? `Timed out running "${engine === 'codex-cli' ? 'codex' : 'gemini'} --version".`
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
    } else {
      const parsed = geminiSignIn(
        deps.env ?? process.env,
        deps.home ?? homedir(),
        deps.fileExists ?? existsSync,
      );
      status.signedIn = parsed.signedIn;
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
