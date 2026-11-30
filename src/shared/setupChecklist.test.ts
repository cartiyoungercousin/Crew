import { describe, expect, it } from 'vitest';
import type { ExternalHooksStatus } from './external';
import {
  INSTALL_COMMAND_UNIX,
  INSTALL_COMMAND_WINDOWS,
  SIGN_IN_COMMAND,
  buildSetupChecklist,
  installCommandFor,
  requiredSetupNeeded,
  requiredSteps,
  setupReady,
  setupSummary,
} from './setupChecklist';
import type { CliStatus } from './state';

const cli = (over: Partial<CliStatus> = {}): CliStatus => ({
  installed: true,
  path: 'C:\\Users\\me\\.local\\bin\\claude.exe',
  version: '2.1.325',
  loggedIn: true,
  authMethod: 'claude.ai',
  ...over,
});

const hooks = (state: ExternalHooksStatus['state'], detail?: string): ExternalHooksStatus => ({
  state,
  settingsPath: 'C:\\Users\\me\\.claude\\settings.json',
  fileExists: true,
  installedEvents: [],
  command: 'node hook.js',
  ...(detail ? { detail } : {}),
});

const step = (steps: ReturnType<typeof buildSetupChecklist>, id: string) =>
  steps.find((s) => s.id === id)!;

describe('the three steps', () => {
  it('are always the same three, in order', () => {
    const steps = buildSetupChecklist({ cli: null, hooks: null, platform: 'win32' });
    expect(steps.map((s) => s.id)).toEqual(['cli', 'signin', 'hooks']);
  });

  it('are all "checking" until the first check has finished', () => {
    const steps = buildSetupChecklist({ cli: null, hooks: null, platform: 'win32' });
    expect(steps.map((s) => s.state)).toEqual(['checking', 'checking', 'checking']);
    expect(setupSummary(steps)).toBe('Checking…');
    expect(setupReady(steps)).toBe(false);
  });
});

describe('Claude Code found', () => {
  it('is done with the version', () => {
    const s = step(buildSetupChecklist({ cli: cli(), hooks: null, platform: 'win32' }), 'cli');
    expect(s).toMatchObject({ state: 'ok', detail: 'Version 2.1.325', fix: null });
  });

  it('is done without a version when the CLI printed none', () => {
    const s = step(
      buildSetupChecklist({ cli: cli({ version: null }), hooks: null, platform: 'win32' }),
      'cli',
    );
    expect(s).toMatchObject({ state: 'ok', detail: 'Found' });
  });

  it('is a todo with the install command for the platform and a Re-check', () => {
    const win = step(
      buildSetupChecklist({
        cli: cli({
          installed: false,
          path: null,
          version: null,
          loggedIn: false,
          authMethod: null,
        }),
        hooks: null,
        platform: 'win32',
      }),
      'cli',
    );
    expect(win.state).toBe('todo');
    expect(win.fix).toMatchObject({ command: INSTALL_COMMAND_WINDOWS, action: 'recheck' });
    const mac = step(
      buildSetupChecklist({
        cli: cli({ installed: false, loggedIn: false }),
        hooks: null,
        platform: 'darwin',
      }),
      'cli',
    );
    expect(mac.fix?.command).toBe(INSTALL_COMMAND_UNIX);
  });

  it('shows why when the check said why (a script shim, a timeout)', () => {
    const s = step(
      buildSetupChecklist({
        cli: cli({ installed: false, loggedIn: false, error: 'Only a script shim was found.' }),
        hooks: null,
        platform: 'win32',
      }),
      'cli',
    );
    expect(s.detail).toBe('Only a script shim was found.');
  });

  it('says it plainly when nothing was found, instead of repeating the title', () => {
    const s = step(
      buildSetupChecklist({
        cli: cli({
          installed: false,
          loggedIn: false,
          error: 'Claude Code was not found on this computer.',
        }),
        hooks: null,
        platform: 'win32',
      }),
      'cli',
    );
    expect(s.detail).toBe('Not found on this computer');
    const bare = step(
      buildSetupChecklist({
        cli: cli({ installed: false, loggedIn: false, error: undefined }),
        hooks: null,
        platform: 'win32',
      }),
      'cli',
    );
    expect(bare.detail).toBe('Not found on this computer');
  });

  it('picks the installer by platform', () => {
    expect(installCommandFor('win32')).toBe(INSTALL_COMMAND_WINDOWS);
    expect(installCommandFor('linux')).toBe(INSTALL_COMMAND_UNIX);
    expect(installCommandFor('darwin')).toBe(INSTALL_COMMAND_UNIX);
  });
});

describe('signed in', () => {
  it('is done and says how', () => {
    expect(
      step(buildSetupChecklist({ cli: cli(), hooks: null, platform: 'win32' }), 'signin'),
    ).toMatchObject({
      state: 'ok',
      detail: 'Signed in with claude.ai',
    });
    expect(
      step(
        buildSetupChecklist({ cli: cli({ authMethod: null }), hooks: null, platform: 'win32' }),
        'signin',
      ).detail,
    ).toBe('Signed in');
  });

  it('is a todo with the sign-in command when the CLI is there but nobody is signed in', () => {
    const s = step(
      buildSetupChecklist({
        cli: cli({ loggedIn: false, authMethod: null }),
        hooks: null,
        platform: 'win32',
      }),
      'signin',
    );
    expect(s.state).toBe('todo');
    expect(s.fix).toMatchObject({ command: SIGN_IN_COMMAND, action: 'recheck' });
    expect(s.fix?.text).toMatch(/never sees your login/);
  });

  it('waits (blocked, no fix of its own) until Claude Code is installed', () => {
    const s = step(
      buildSetupChecklist({
        cli: cli({ installed: false, loggedIn: false }),
        hooks: null,
        platform: 'win32',
      }),
      'signin',
    );
    expect(s).toMatchObject({ state: 'blocked', fix: null });
  });
});

describe('hooks for terminal sessions', () => {
  const state = (h: ExternalHooksStatus | null) =>
    step(buildSetupChecklist({ cli: cli(), hooks: h, platform: 'win32' }), 'hooks');

  it('is optional when not installed, with a button to the existing install preview', () => {
    const s = state(hooks('not_installed'));
    expect(s.state).toBe('optional');
    expect(s.fix).toMatchObject({ action: 'hooks' });
    expect(s.fix?.command).toBeUndefined();
  });

  it('is done when installed', () => {
    expect(state(hooks('installed')).state).toBe('ok');
  });

  it('is a todo when outdated, with the same preview button', () => {
    const s = state(hooks('outdated', 'one event is missing'));
    expect(s.state).toBe('todo');
    expect(s.fix?.action).toBe('hooks');
  });

  it('is a todo with the file’s own complaint when the settings file cannot be read', () => {
    const s = state(hooks('invalid', 'settings.json is not valid JSON'));
    expect(s.state).toBe('todo');
    expect(s.fix?.text).toBe('settings.json is not valid JSON');
    expect(s.fix?.action).toBe('recheck');
  });
});

describe('the verdict', () => {
  const steps = (c: CliStatus | null, h: ExternalHooksStatus | null = hooks('not_installed')) =>
    buildSetupChecklist({ cli: c, hooks: h, platform: 'win32' });

  it('is ready when Claude Code is found and signed in, whatever the hooks say', () => {
    expect(setupReady(steps(cli()))).toBe(true);
    expect(setupSummary(steps(cli()))).toBe('Claude Code is ready');
    expect(setupReady(steps(cli(), hooks('outdated')))).toBe(true);
  });

  it('counts what is left', () => {
    expect(setupSummary(steps(cli({ loggedIn: false })))).toBe('One step left');
    expect(setupSummary(steps(cli({ installed: false, loggedIn: false })))).toBe('2 steps left');
    expect(setupReady(steps(cli({ loggedIn: false })))).toBe(false);
  });

  it('does not say ready while the hooks are still being looked at, only while the CLI is', () => {
    expect(setupSummary(steps(cli(), null))).toBe('Claude Code is ready');
    expect(setupSummary(steps(null, null))).toBe('Checking…');
  });
});

describe('first-run gate', () => {
  const missing = cli({ installed: false, loggedIn: false, version: null });

  it('is not needed while the first check is still running', () => {
    expect(requiredSetupNeeded(null)).toBe(false);
  });

  it('is needed when Claude Code is missing or not signed in', () => {
    expect(requiredSetupNeeded(missing)).toBe(true);
    expect(requiredSetupNeeded(cli({ loggedIn: false }))).toBe(true);
  });

  it('is not needed once found and signed in', () => {
    expect(requiredSetupNeeded(cli())).toBe(false);
  });

  it('leads with only the two required steps, with the install command on the missing one', () => {
    const all = buildSetupChecklist({ cli: missing, hooks: null, platform: 'darwin' });
    const req = requiredSteps(all);
    expect(req.map((s) => s.id)).toEqual(['cli', 'signin']);
    expect(req[0]!.fix?.command).toBe(INSTALL_COMMAND_UNIX);
    expect(req[0]!.fix?.action).toBe('recheck');
  });
});

describe('signing in with the desktop app copy', () => {
  it('names the full path, since claude alone is not on PATH', async () => {
    const { signInCommandFor, isDesktopAppCopy } = await import('./setupChecklist');
    const mac = '/Users/me/Library/Application Support/Claude/claude-code/2.1.330/claude';
    const win = String.raw`C:\Users\me\AppData\Local\Claude-Data\claude_abc\claude-code\2.1.330\b1\claude.exe`;
    const status = (path: string) =>
      ({ installed: true, path, version: '2.1.330', loggedIn: false, authMethod: null }) as const;
    expect(isDesktopAppCopy(mac)).toBe(true);
    expect(isDesktopAppCopy('/opt/homebrew/bin/claude')).toBe(false);
    expect(signInCommandFor(status(mac), 'darwin')).toBe(`"${mac}" auth login`);
    expect(signInCommandFor(status(win), 'win32')).toBe(`& "${win}" auth login`);
    expect(signInCommandFor(status('/opt/homebrew/bin/claude'), 'darwin')).toBe(
      'claude auth login',
    );
  });
});

describe('a Claude Code that is installed but not on the terminal’s PATH', () => {
  // right after the native installer on a Mac
  const fresh = (shell: string, over: Partial<CliStatus> = {}) =>
    cli({
      path: '/Users/sam/.local/bin/claude',
      loggedIn: false,
      authMethod: null,
      notOnPath: { dir: '~/.local/bin', shell },
      ...over,
    });

  it('gives the sign-in command with the full path, so it works when pasted', async () => {
    const { signInCommandFor } = await import('./setupChecklist');
    expect(signInCommandFor(fresh('bash'), 'darwin')).toBe('~/.local/bin/claude auth login');
    // the bare name once the folder is on PATH
    expect(
      signInCommandFor(cli({ path: '/Users/sam/.local/bin/claude', loggedIn: false }), 'darwin'),
    ).toBe('claude auth login');
  });

  it('quotes a path with a space in it', async () => {
    const { signInCommandFor } = await import('./setupChecklist');
    const status = fresh('zsh', {
      path: '/Users/sam smith/.local/bin/claude',
      notOnPath: { dir: '/Users/sam smith/.local/bin', shell: 'zsh' },
    });
    expect(signInCommandFor(status, 'darwin')).toBe(
      '"/Users/sam smith/.local/bin/claude" auth login',
    );
  });

  it('offers the line that adds the folder to PATH, for the owner’s own shell', async () => {
    const { pathHintFor } = await import('./setupChecklist');
    expect(pathHintFor(fresh('bash'))?.command).toBe(
      `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bash_profile`,
    );
    expect(pathHintFor(fresh('zsh'))?.command).toBe(
      `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc`,
    );
    expect(pathHintFor(fresh('fish'))?.command).toBe('fish_add_path "$HOME/.local/bin"');
    expect(pathHintFor(fresh('bash'))?.text).toMatch(/~\/\.local\/bin is not on its PATH/);
    expect(pathHintFor(cli())).toBeNull();
  });

  it('the sign-in step carries both, and the install step says to wait for the installer', () => {
    const steps = buildSetupChecklist({ cli: fresh('bash'), hooks: null, platform: 'darwin' });
    const signin = steps.find((s) => s.id === 'signin');
    expect(signin?.fix?.command).toBe('~/.local/bin/claude auth login');
    expect(signin?.fix?.note).toMatch(/Optional/);
    expect(signin?.fix?.noteCommand).toContain('.bash_profile');

    const missing = buildSetupChecklist({
      cli: cli({
        installed: false,
        path: null,
        error: 'Claude Code was not found on this computer.',
        checked: [{ place: '/Users/sam/.local/bin/claude', found: false }],
      }),
      hooks: null,
      platform: 'darwin',
    });
    expect(missing[0]?.fix?.text).toMatch(/wait until it says it is done/);
    expect(missing[0]?.checked).toEqual([{ place: '/Users/sam/.local/bin/claude', found: false }]);
  });
});
