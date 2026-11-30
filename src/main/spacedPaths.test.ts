import { describe, expect, it } from 'vitest';
import { hookCommand, hookExec, hookSettings } from './approvals/hookSettings';
import { externalHookCommand } from './external/claudeSettings';
import { shimPath, shimText } from './external/hookShim';
import { hookScriptPath } from './packagedPaths';

const INSTALL = 'C:\\Users\\Ann Lee\\AppData\\Local\\Programs\\Crew';
const RUNTIME = `${INSTALL}\\Crew.exe`;
const MAIN_DIR = `${INSTALL}\\resources\\app.asar\\out\\main`;
const UNPACKED_DIR = `${INSTALL}\\resources\\app.asar.unpacked\\out\\main\\hook`;

describe('approval hook (--settings) with a spaced install path', () => {
  const script = hookScriptPath(MAIN_DIR, 'crewHook');

  it('runs the script from app.asar.unpacked, not from inside the archive', () => {
    expect(script).toBe(`${UNPACKED_DIR}\\crewHook.js`);
  });

  it('exec form keeps each path as one untouched value (no shell, no quoting)', () => {
    expect(hookExec(RUNTIME, script)).toEqual({ command: RUNTIME, args: [script] });
  });

  it('writes command and args (not a command line) into the settings file', () => {
    const settings = hookSettings(hookExec(RUNTIME, script)) as {
      hooks: { PreToolUse: { matcher: string; hooks: Record<string, unknown>[] }[] };
    };
    expect(settings.hooks.PreToolUse[0]?.matcher).toBe('*');
    expect(settings.hooks.PreToolUse[0]?.hooks[0]).toEqual({
      type: 'command',
      command: RUNTIME,
      args: [script],
      timeout: 86400,
      onFailure: 'block',
    });
    // the JSON text (what the CLI reads) round-trips the paths exactly
    const parsed = JSON.parse(JSON.stringify(settings)) as typeof settings;
    expect(parsed.hooks.PreToolUse[0]?.hooks[0]?.args).toEqual([script]);
  });

  it('a plain command string is still accepted (and has no args)', () => {
    const settings = hookSettings('echo hi') as {
      hooks: { PreToolUse: { hooks: Record<string, unknown>[] }[] };
    };
    const entry = settings.hooks.PreToolUse[0]?.hooks[0];
    expect(entry).toMatchObject({ command: 'echo hi' });
    expect(entry).not.toHaveProperty('args');
  });

  it('refuses empty paths and line breaks', () => {
    expect(() => hookExec('', 'x.js')).toThrow();
    expect(() => hookExec('C:/a.exe', 'C:/x\n.js')).toThrow();
  });

  it('the shell-form fallback quotes both paths and uses forward slashes', () => {
    expect(hookCommand(RUNTIME, script)).toBe(
      '"C:/Users/Ann Lee/AppData/Local/Programs/Crew/Crew.exe" ' +
        '"C:/Users/Ann Lee/AppData/Local/Programs/Crew/resources/app.asar.unpacked/out/main/hook/crewHook.js"',
    );
  });
});

describe('terminal-session hook shim with a spaced install path', () => {
  const script = hookScriptPath(MAIN_DIR, 'externalHook');
  const endpointFile = 'C:\\Users\\Ann Lee\\AppData\\Roaming\\crew\\endpoint.json';

  it('the Windows shim quotes the program and the unpacked script as whole values', () => {
    const lines = shimText({
      runtimePath: RUNTIME,
      scriptPath: script,
      endpointFile,
      platform: 'win32',
    }).split('\r\n');
    expect(lines).toContain(`"${RUNTIME}" "${UNPACKED_DIR}\\externalHook.js"`);
    expect(lines).toContain(`if not exist "${RUNTIME}" exit /b 0`);
    expect(lines).toContain(`if not exist "${UNPACKED_DIR}\\externalHook.js" exit /b 0`);
    expect(lines).toContain(
      `if not defined CREW_ENDPOINT_FILE set "CREW_ENDPOINT_FILE=${endpointFile}"`,
    );
  });

  it('the POSIX shim single-quotes every path', () => {
    const text = shimText({
      runtimePath: '/Applications/Crew App/Crew.app/Contents/MacOS/Crew',
      scriptPath:
        '/Applications/Crew App/Crew.app/Contents/Resources/app.asar.unpacked/out/main/hook/externalHook.js',
      endpointFile: '/Users/ann lee/Library/Application Support/crew/endpoint.json',
      platform: 'darwin',
    });
    expect(text).toContain(
      "ELECTRON_RUN_AS_NODE=1 '/Applications/Crew App/Crew.app/Contents/MacOS/Crew' " +
        "'/Applications/Crew App/Crew.app/Contents/Resources/app.asar.unpacked/out/main/hook/externalHook.js'",
    );
    expect(text).toContain("'/Users/ann lee/Library/Application Support/crew/endpoint.json'");
  });

  it('the command stored in settings.json quotes the shim path (forward slashes)', () => {
    const shim = shimPath('C:\\Users\\Ann Lee\\AppData\\Roaming\\crew', 'win32');
    expect(externalHookCommand(shim)).toBe(
      '"C:/Users/Ann Lee/AppData/Roaming/crew/crew-external-hook/hook.cmd"',
    );
  });
});
