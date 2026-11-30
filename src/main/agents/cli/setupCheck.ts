// "Is Claude Code installed and logged in?" Runs ONLY `claude --version` and `claude auth status`

import type { CliStatus } from '@shared/state';
import { locateClaudeReport, type CheckedPlace, type LocateDeps } from './locateClaude';
import { runFile, type RunFile } from './runFile';

const CHECK_TIMEOUT_MS = 15_000;

const notInstalled = (error?: string, path: string | null = null): CliStatus => ({
  installed: false,
  path,
  version: null,
  loggedIn: false,
  authMethod: null,
  ...(error ? { error } : {}),
});

export function parseVersion(stdout: string): string | null {
  const match = /\d+\.\d+\.\d+\S*/.exec(stdout);
  return match ? match[0] : null;
}

export function parseAuthStatus(
  exitCode: number | null,
  stdout: string,
): { loggedIn: boolean; authMethod: string | null } {
  let json: unknown = null;
  try {
    json = JSON.parse(stdout);
  } catch {
    // not JSON
  }
  const record =
    typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : null;
  const method =
    record && typeof record.authMethod === 'string' && record.authMethod.trim() !== ''
      ? record.authMethod.trim()
      : null;
  const authMethod = method !== null && method.toLowerCase() !== 'none' ? method : null;
  const loggedIn =
    exitCode === 0 &&
    record !== null &&
    record.loggedIn !== false &&
    (authMethod !== null || record.loggedIn === true);
  return { loggedIn, authMethod: loggedIn ? authMethod : null };
}

/** Check one specific executable */
export async function checkCliAt(path: string, run: RunFile = runFile): Promise<CliStatus> {
  if (process.platform === 'win32' && /\.(cmd|bat|ps1)$/i.test(path)) {
    return notInstalled(
      'Crew can only launch claude.exe directly, but only a script shim was found. Install the native Claude Code (claude.exe) or point Crew at claude.exe.',
      path,
    );
  }

  const version = await run(path, ['--version'], { timeoutMs: CHECK_TIMEOUT_MS });
  if (version.spawnError || version.code !== 0) {
    return notInstalled(
      version.timedOut
        ? 'Timed out running "claude --version".'
        : `Could not run "${path} --version"${version.spawnError ? `: ${version.spawnError}` : '.'}`,
      path,
    );
  }

  const auth = await run(path, ['auth', 'status'], { timeoutMs: CHECK_TIMEOUT_MS });
  const parsed = parseAuthStatus(auth.code, auth.stdout);
  const status: CliStatus = {
    installed: true,
    path,
    version: parseVersion(version.stdout),
    loggedIn: parsed.loggedIn,
    authMethod: parsed.authMethod,
  };
  if (auth.timedOut) status.error = 'Timed out running "claude auth status".';
  else if (auth.spawnError) status.error = auth.spawnError;
  return status;
}

const MAX_CHECKED = 60;

function withChecked(status: CliStatus, checked: readonly CheckedPlace[]): CliStatus {
  const room = Math.max(0, MAX_CHECKED - checked.filter((c) => c.found).length);
  let missing = 0;
  return { ...status, checked: checked.filter((c) => c.found || missing++ < room) };
}

export async function checkClaudeSetup(
  deps: LocateDeps & { run?: RunFile } = {},
): Promise<CliStatus> {
  try {
    const { candidates: paths, checked } = await locateClaudeReport(deps);
    if (paths.length === 0) {
      return withChecked(notInstalled('Claude Code was not found on this computer.'), checked);
    }
    // The first copy that runs wins
    let first: CliStatus | null = null;
    for (const path of paths) {
      const status = await checkCliAt(path, deps.run ?? runFile);
      if (status.installed) return status;
      first ??= status;
    }
    return withChecked(
      first ?? notInstalled('Claude Code was not found on this computer.'),
      checked,
    );
  } catch (error) {
    return notInstalled(error instanceof Error ? error.message : String(error));
  }
}
