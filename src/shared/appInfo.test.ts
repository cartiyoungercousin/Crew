import { describe, expect, it } from 'vitest';
import { summarizeCli } from './appInfo';

describe('summarizeCli', () => {
  const base = { installed: true, path: 'C:/claude.exe', version: '2.1.325', loggedIn: true };

  it('covers every state in one short line', () => {
    expect(summarizeCli(null)).toBe('Claude Code: not checked yet');
    expect(
      summarizeCli({
        ...base,
        installed: false,
        path: null,
        version: null,
        loggedIn: false,
        authMethod: null,
      }),
    ).toBe('Claude Code: not found');
    expect(summarizeCli({ ...base, loggedIn: false, authMethod: null })).toBe(
      'Claude Code 2.1.325: installed, not logged in',
    );
    expect(summarizeCli({ ...base, authMethod: 'claude.ai' })).toBe(
      'Claude Code 2.1.325: installed, logged in (claude.ai)',
    );
    expect(summarizeCli({ ...base, version: null, authMethod: null })).toBe(
      'Claude Code: installed, logged in',
    );
  });
});
