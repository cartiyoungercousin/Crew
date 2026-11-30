import { describe, expect, it } from 'vitest';
import {
  alwaysAllowButtonText,
  approvalCardQuestion,
  approvalQuestion,
  approvalQuestionText,
  describeAlwaysAllowKey,
} from './approvalText';

describe('approvalQuestion', () => {
  it('words each kind of request', () => {
    expect(approvalQuestionText({ tool: 'Bash', kind: 'command', target: 'npm test' })).toBe(
      'Run npm test?',
    );
    expect(
      approvalQuestionText({ tool: 'Write', kind: 'edit', target: 'C:\\ws\\src\\a.txt' }),
    ).toBe('Write a.txt?');
    expect(approvalQuestionText({ tool: 'Edit', kind: 'edit', target: '/ws/src/app.ts' })).toBe(
      'Edit app.ts?',
    );
    expect(
      approvalQuestionText({ tool: 'WebFetch', kind: 'web', target: 'https://example.com/a?b=1' }),
    ).toBe('Fetch example.com?');
    expect(approvalQuestionText({ tool: 'WebSearch', kind: 'web', target: 'cats' })).toBe(
      'Search the web for cats?',
    );
    expect(approvalQuestionText({ tool: 'Agent', kind: 'subagent', target: 'Research' })).toBe(
      'Delegate Research?',
    );
    expect(approvalQuestionText({ tool: 'Read', kind: 'read', target: 'C:\\secret.txt' })).toBe(
      'Read C:\\secret.txt?',
    );
    expect(approvalQuestionText({ tool: 'Zzz', kind: 'other', target: '' })).toBe('Use Zzz?');
  });

  it('shortens long commands and collapses whitespace', () => {
    const { subject } = approvalQuestion({
      tool: 'Bash',
      kind: 'command',
      target: 'echo   ' + 'x'.repeat(200),
    });
    expect(subject.length).toBeLessThanOrEqual(70);
    expect(subject.endsWith('…')).toBe(true);
    expect(subject).not.toContain('  ');
  });
});

describe('approvalCardQuestion', () => {
  it('does not repeat the text the card shows right under it', () => {
    expect(approvalCardQuestion({ tool: 'Bash', kind: 'command', target: 'npm test' })).toEqual({
      verb: 'Run this command?',
      subject: null,
    });
    expect(approvalCardQuestion({ tool: 'Read', kind: 'read', target: '/a/b.txt' }).subject).toBe(
      null,
    );
    expect(approvalCardQuestion({ tool: 'WebSearch', kind: 'web', target: 'cats' }).subject).toBe(
      null,
    );
  });

  it('keeps a short name where the block shows the long one', () => {
    expect(approvalCardQuestion({ tool: 'Edit', kind: 'edit', target: '/ws/src/app.ts' })).toEqual({
      verb: 'Edit',
      subject: 'app.ts',
    });
    expect(
      approvalCardQuestion({ tool: 'WebFetch', kind: 'web', target: 'https://example.com/a?b=1' }),
    ).toEqual({ verb: 'Fetch', subject: 'example.com' });
  });
});

describe('always-allow wording', () => {
  it('describes keys', () => {
    expect(describeAlwaysAllowKey('WebFetch(docs.example.com)')).toBe(
      'Fetch pages from docs.example.com',
    );
    expect(describeAlwaysAllowKey('Edit')).toMatch(/Edit files/);
    expect(describeAlwaysAllowKey('Bash')).toMatch(/except risky/);
    expect(describeAlwaysAllowKey('SomethingNew')).toBe('SomethingNew');
  });

  it('labels the button', () => {
    expect(alwaysAllowButtonText(null)).toBe('Always allow');
    expect(alwaysAllowButtonText('Edit')).toBe('Always allow edits');
    expect(alwaysAllowButtonText('WebFetch(example.com)')).toBe('Always allow example.com');
    expect(alwaysAllowButtonText('Bash')).toBe('Always allow commands');
  });
});
