// The guided Claude Code setup

import type { ExternalHooksStatus } from './external';
import type { CliStatus } from './state';
import {
  ENGINE_INFO,
  OTHER_ENGINES,
  engineStatusReady,
  type EngineStatus,
  type EngineStatusMap,
  type OtherEngineKind,
} from './engines';

export type SetupStepId = 'cli' | 'signin' | 'hooks' | 'codex-cli' | 'gemini-cli';

export type SetupState = 'ok' | 'todo' | 'checking' | 'optional' | 'blocked';

export interface SetupFix {
  text: string;
  command?: string;
  /** A button the step offers instead of (or beside) a command */
  action?: 'recheck' | 'hooks';
  note?: string;
  noteCommand?: string;
}

export interface SetupStep {
  id: SetupStepId;
  title: string;
  state: SetupState;
  detail: string;
  fix: SetupFix | null;
  checked?: { place: string; found: boolean }[];
}

export interface SetupInput {
  cli: CliStatus | null;
  hooks: ExternalHooksStatus | null;
  platform: string;
  engines?: EngineStatusMap | undefined;
}

/** the documented native installers for Claude Code. They are shown to be copied; Crew runs neither. */
export const INSTALL_COMMAND_WINDOWS = 'irm https://claude.ai/install.ps1 | iex';
export const INSTALL_COMMAND_UNIX = 'curl -fsSL https://claude.ai/install.sh | bash';
export const SIGN_IN_COMMAND = 'claude auth login';

export const isDesktopAppCopy = (path: string | null | undefined): boolean =>
  !!path &&
  /[\\/]claude-code[\\/]/i.test(path) &&
  /([\\/]Claude-Data[\\/]|[\\/]Application Support[\\/]Claude[\\/]|[\\/]AnthropicClaude[\\/]|[\\/]Roaming[\\/]Claude[\\/])/i.test(
    path,
  );

export function signInCommandFor(cli: CliStatus, platform: string): string {
  if (!cli.path) return SIGN_IN_COMMAND;
  if (isDesktopAppCopy(cli.path)) {
    // PowerShell needs the call operator to run a quoted path
    if (platform === 'win32') {
      return /[$`“-„]/.test(cli.path)
        ? `& '${cli.path.replace(/['‘-‛]/g, (q) => q + q)}' auth login`
        : `& "${cli.path}" auth login`;
    }
    return `"${cli.path.replace(/(["\\$`])/g, '\\$1')}" auth login`;
  }
  if (!cli.notOnPath || platform === 'win32') return SIGN_IN_COMMAND;
  // ~/.local/bin/claude reads better than the full home path
  const name = cli.path.split('/').pop() ?? 'claude';
  const short = `${cli.notOnPath.dir}/${name}`;
  const plain = /^[A-Za-z0-9_@%+=:,./~-]+$/;
  if (plain.test(short)) return `${short} auth login`;
  return `"${cli.path.replace(/(["\\$`])/g, '\\$1')}" auth login`;
}

export function pathHintFor(cli: CliStatus): { text: string; command: string } | null {
  const missing = cli.notOnPath;
  if (!missing) return null;
  const dir = missing.dir.startsWith('~') ? `$HOME${missing.dir.slice(1)}` : missing.dir;
  const why = `Typing claude alone does not work in your terminal yet, because ${missing.dir} is not on its PATH.`;
  if (missing.shell === 'fish') {
    return {
      text: `${why} Optional: run this once to add it, then open a new terminal.`,
      command: `fish_add_path "${dir}"`,
    };
  }
  const file =
    missing.shell === 'bash'
      ? '~/.bash_profile'
      : missing.shell === 'zsh'
        ? '~/.zshrc'
        : '~/.profile';
  return {
    text: `${why} Optional: run this once to add it (it adds one line to ${file}), then open a new terminal.`,
    command: `echo 'export PATH="${dir}:$PATH"' >> ${file}`,
  };
}

export const installCommandFor = (platform: string): string =>
  platform === 'win32' ? INSTALL_COMMAND_WINDOWS : INSTALL_COMMAND_UNIX;

// "Signed in with claude.ai" / "Signed in".
const signedInText = (status: CliStatus): string =>
  status.authMethod ? `Signed in with ${status.authMethod}` : 'Signed in';

export function buildSetupChecklist(input: SetupInput): SetupStep[] {
  const { cli, hooks, platform } = input;

  // ---- 1. Claude Code found
  let found: SetupStep;
  if (cli === null) {
    found = {
      id: 'cli',
      title: 'Claude Code found',
      state: 'checking',
      detail: 'Looking…',
      fix: null,
    };
  } else if (cli.installed) {
    found = {
      id: 'cli',
      title: 'Claude Code found',
      state: 'ok',
      detail: cli.version ? `Version ${cli.version}` : 'Found',
      fix: null,
    };
  } else {
    found = {
      id: 'cli',
      title: 'Claude Code found',
      state: 'todo',
      // the check's default sentence repeats the title ("was not found")
      detail:
        cli.error && !/was not found on this computer/i.test(cli.error)
          ? cli.error
          : 'Not found on this computer',
      fix: {
        text: 'Run this in a terminal and wait until it says it is done (the download can take a few minutes), then check again. Crew does not run this for you.',
        command: installCommandFor(platform),
        action: 'recheck',
      },
      ...(cli.checked && cli.checked.length > 0 ? { checked: cli.checked } : {}),
    };
  }

  // ---- 2. signed in
  const pathHint = cli && platform !== 'win32' ? pathHintFor(cli) : null;
  let signed: SetupStep;
  if (cli === null) {
    signed = { id: 'signin', title: 'Signed in', state: 'checking', detail: 'Looking…', fix: null };
  } else if (!cli.installed) {
    signed = {
      id: 'signin',
      title: 'Signed in',
      state: 'blocked',
      detail: 'After Claude Code is installed',
      fix: null,
    };
  } else if (cli.loggedIn) {
    signed = {
      id: 'signin',
      title: 'Signed in',
      state: 'ok',
      detail: signedInText(cli),
      fix: null,
    };
  } else {
    signed = {
      id: 'signin',
      title: 'Signed in',
      state: 'todo',
      detail: cli.error ?? 'Not signed in yet',
      fix: {
        text: 'Run this in a terminal and follow the sign-in. Crew never sees your login.',
        command: signInCommandFor(cli, platform),
        action: 'recheck',
        ...(pathHint ? { note: pathHint.text, noteCommand: pathHint.command } : {}),
      },
    };
  }

  // ---- 3. hooks for terminal sessions (optional)
  let hook: SetupStep;
  if (hooks === null) {
    hook = {
      id: 'hooks',
      title: 'Terminal sessions',
      state: 'checking',
      detail: 'Looking…',
      fix: null,
    };
  } else if (hooks.state === 'installed') {
    hook = {
      id: 'hooks',
      title: 'Terminal sessions',
      state: 'ok',
      detail: 'Crew shows your terminal sessions',
      fix: null,
    };
  } else if (hooks.state === 'outdated') {
    hook = {
      id: 'hooks',
      title: 'Terminal sessions',
      state: 'todo',
      detail: 'Installed, but out of date',
      fix: {
        text: 'Preview the update, then install it. You see the exact change first.',
        action: 'hooks',
      },
    };
  } else if (hooks.state === 'invalid') {
    hook = {
      id: 'hooks',
      title: 'Terminal sessions',
      state: 'todo',
      detail: 'Crew cannot read Claude Code’s settings file',
      fix: {
        text: hooks.detail ?? 'Fix the settings file, then check again.',
        action: 'recheck',
      },
    };
  } else {
    hook = {
      id: 'hooks',
      title: 'Terminal sessions',
      state: 'optional',
      detail: 'Optional: shows Claude Code sessions you start in a terminal',
      fix: {
        text: 'Preview the change to Claude Code’s settings file, then install it.',
        action: 'hooks',
      },
    };
  }

  const others = input.engines ? OTHER_ENGINES.map((e) => engineStep(e, input.engines?.[e])) : [];
  return [found, signed, hook, ...others];
}

/** The commands shown (to copy; Crew runs neither) for the other engines */
export const ENGINE_COMMANDS: Record<OtherEngineKind, { install: string; signIn: string }> = {
  'codex-cli': { install: 'npm install -g @openai/codex', signIn: 'codex login' },
  'gemini-cli': { install: 'npm install -g @google/gemini-cli', signIn: 'gemini' },
};

/** One optional step per other engine: found and signed in, in one line */
function engineStep(engine: OtherEngineKind, status: EngineStatus | undefined): SetupStep {
  const info = ENGINE_INFO[engine];
  const commands = ENGINE_COMMANDS[engine];
  const title = `${info.label} (${info.maker})`;
  if (!status) return { id: engine, title, state: 'checking', detail: 'Looking…', fix: null };
  if (!status.installed) {
    return {
      id: engine,
      title,
      state: 'optional',
      detail: status.error && status.path ? status.error : 'Optional: not installed',
      fix: {
        text: `To use ${info.label} too, install it, open a new terminal, then check again. Crew does not run this for you.`,
        command: commands.install,
        action: 'recheck',
      },
    };
  }
  const version = status.version ? `Version ${status.version}` : 'Found';
  if (status.signedIn === false) {
    return {
      id: engine,
      title,
      state: 'todo',
      detail: `${version}, not signed in`,
      fix: {
        text: 'Run this in a terminal and sign in there. Crew never sees your login.',
        command: commands.signIn,
        action: 'recheck',
      },
    };
  }
  return {
    id: engine,
    title,
    state: 'ok',
    detail:
      status.signedIn === null
        ? `${version}. Crew can't check its sign-in; the first message will say if it is needed`
        : `${version}${status.authMethod ? `, signed in with ${status.authMethod}` : ', signed in'}`,
    fix: null,
  };
}

const isEngineStep = (s: SetupStep) => s.id === 'codex-cli' || s.id === 'gemini-cli';
const claudeRequired = (steps: readonly SetupStep[]) =>
  steps.filter((s) => s.id === 'cli' || s.id === 'signin');

// Claude Code's two required steps are done, or another engine is ready: agents can run.
export function setupReady(steps: readonly SetupStep[]): boolean {
  return (
    claudeRequired(steps).every((s) => s.state === 'ok') ||
    steps.some((s) => isEngineStep(s) && s.state === 'ok')
  );
}

export function setupSummary(steps: readonly SetupStep[]): string {
  const claude = claudeRequired(steps);
  if (claude.every((s) => s.state === 'ok')) return 'Claude Code is ready';
  const other = steps.find((s) => isEngineStep(s) && s.state === 'ok');
  if (other) return `${ENGINE_INFO[other.id as OtherEngineKind].label} is ready`;
  if (claude.some((s) => s.state === 'checking')) return 'Checking…';
  const left = claude.filter((s) => s.state !== 'ok').length;
  return left === 1 ? 'One step left' : `${left} steps left`;
}

export function requiredSetupNeeded(
  cli: CliStatus | null,
  engines?: EngineStatusMap | undefined,
): boolean {
  if (cli === null) return false;
  return !setupReady(buildSetupChecklist({ cli, hooks: null, platform: 'linux', engines }));
}

// The required steps only (found, signed in): what a first-run screen leads with.
export const requiredSteps = (steps: readonly SetupStep[]): SetupStep[] => claudeRequired(steps);

/** True when this engine can take a turn (re-exported for the checklist's callers) */
export { engineStatusReady };
