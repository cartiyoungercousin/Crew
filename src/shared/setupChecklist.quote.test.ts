import { describe, expect, it } from 'vitest';
import { signInCommandFor } from './setupChecklist';

const status = (path: string) =>
  ({ installed: true, path, version: '2.1.330', loggedIn: false, authMethod: null }) as const;

describe('the sign-in line for the desktop app copy keeps odd folder names literal', () => {
  it('escapes $ and backticks for sh and zsh, so the shell does not run or expand them', () => {
    const mac = '/Users/a$b/My `x`/Library/Application Support/Claude/claude-code/2.1.330/claude';
    expect(signInCommandFor(status(mac), 'darwin')).toBe(
      '"/Users/a\\$b/My \\`x\\`/Library/Application Support/Claude/claude-code/2.1.330/claude" auth login',
    );
  });

  it('uses single quotes in PowerShell when the path has a $ or a backtick', () => {
    const win = String.raw`C:\Users\a$b\AppData\Local\Claude-Data\claude_abc\claude-code\2.1.330\claude.exe`;
    expect(signInCommandFor(status(win), 'win32')).toBe(`& '${win}' auth login`);
  });
});
