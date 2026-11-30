import { describe, expect, it } from 'vitest';
import { readOnlyNote, replyElsewhereNote, sessionHome } from './external';

describe('where a watched session really runs', () => {
  it('names the Claude app, VS Code or the terminal from the transcript entrypoint', () => {
    expect(sessionHome('claude-desktop').where).toBe('in the Claude app');
    expect(sessionHome('claude-vscode').where).toBe('in VS Code');
    expect(sessionHome('cli').where).toBe('in your terminal');
    expect(sessionHome(undefined).where).toBe('in your terminal');
    expect(sessionHome(null).where).toBe('in your terminal');
  });

  it('the read-only line and the next step use it', () => {
    expect(readOnlyNote('claude-desktop')).toBe('Read-only: this session runs in the Claude app');
    expect(replyElsewhereNote('claude-desktop')).toBe('Reply in the Claude app.');
    expect(replyElsewhereNote('claude-vscode')).toBe('Reply in VS Code.');
    expect(replyElsewhereNote('cli')).toBe('Reply in your terminal.');
  });
});
