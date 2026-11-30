import { describe, expect, it } from 'vitest';
import {
  alwaysAllowButtonText,
  approvalCardQuestion,
  approvalQuestion,
  approvalQuestionText,
  approvalReview,
  describeAlwaysAllowKey,
  SHOWS_CHARS,
  showHidden,
  toolLabel,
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
    ).toBe('Fetch example.com/a?b=1?');
    expect(
      approvalQuestionText({ tool: 'WebFetch', kind: 'web', target: 'https://example.com/' }),
    ).toBe('Fetch example.com?');
    expect(
      approvalQuestionText({
        tool: 'WebFetch',
        kind: 'web',
        target: 'https://example.com/' + 'a'.repeat(100),
      }),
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
    expect(
      approvalQuestionText({ tool: 'mcp__tracker__create_issue', kind: 'other', target: '' }),
    ).toBe('Use tracker: create issue?');
  });

  it('names a tool from an MCP server the way people say it', () => {
    expect(toolLabel('mcp__tracker__create_issue')).toBe('tracker: create issue');
    expect(toolLabel('mcp__my-server__list_all')).toBe('my server: list all');
    expect(toolLabel('Bash')).toBe('Bash');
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

  it('a tool with no target is not asked "on this"', () => {
    const ask = (target: string) =>
      approvalCardQuestion({ tool: 'mcp__tracker__create_issue', kind: 'other', target }).verb;
    expect(ask('')).toBe('Use tracker: create issue?');
    expect(ask('CREW-12')).toBe('Use tracker: create issue on this?');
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
    expect(describeAlwaysAllowKey('Bash')).toMatch(/still asks about what it sees as risky/);
    expect(describeAlwaysAllowKey('SomethingNew')).toBe('SomethingNew');
  });

  it('labels the button', () => {
    expect(alwaysAllowButtonText(null)).toBe('Always allow');
    expect(alwaysAllowButtonText('Edit')).toBe('Always allow edits');
    expect(alwaysAllowButtonText('WebFetch(example.com)')).toBe('Always allow example.com');
    expect(alwaysAllowButtonText('Bash')).toBe('Always allow commands');
  });
});

describe('approvalReview (what a short surface may offer)', () => {
  const command = (target: string, detail?: string) => ({
    kind: 'command' as const,
    target,
    ...(detail !== undefined ? { detail } : {}),
  });

  it('a short command shown whole stays one click', () => {
    for (const limit of Object.values(SHOWS_CHARS)) {
      expect(approvalReview(command('npm test'), limit)).toEqual({ review: false, note: '' });
    }
    expect(approvalReview(command('x'.repeat(70)), SHOWS_CHARS.bubble).review).toBe(false);
  });

  it('a command that had to be cut says so and asks for a review', () => {
    expect(approvalReview(command('x'.repeat(71)), SHOWS_CHARS.bubble)).toEqual({
      review: true,
      note: 'Too long to show here.',
    });
    // each surface has its own width: the same text fits a wider one
    const long = 'x'.repeat(150);
    expect(approvalReview(command(long), SHOWS_CHARS.row).review).toBe(true);
    expect(approvalReview(command(long), SHOWS_CHARS.board).review).toBe(true);
    expect(approvalReview(command(long), SHOWS_CHARS.chat).review).toBe(false);
    expect(approvalReview(command('x'.repeat(221)), SHOWS_CHARS.chat).review).toBe(true);
  });

  it('whitespace does not count towards the width, as the surfaces collapse it', () => {
    expect(approvalReview(command('echo' + ' '.repeat(40) + 'hi'), SHOWS_CHARS.bubble).review).toBe(
      false,
    );
  });

  it('a command of several lines is not shown whole on one line', () => {
    expect(approvalReview(command('cd a\nrm -rf b'), SHOWS_CHARS.chat)).toEqual({
      review: true,
      note: 'It runs more than one line.',
    });
    expect(approvalReview(command('npm test\n'), SHOWS_CHARS.bubble).review).toBe(false);
  });

  it('a request with detail (an edit, an unknown tool) cannot be answered from a short surface', () => {
    expect(
      approvalReview(
        { kind: 'edit', target: 'src/a.ts', detail: 'Replace\none\n\nwith\ntwo' },
        SHOWS_CHARS.bubble,
      ),
    ).toEqual({ review: true, note: 'There is more to see in the full card.' });
    expect(
      approvalReview({ kind: 'other', target: '', detail: '{}' }, SHOWS_CHARS.chat).review,
    ).toBe(true);
    // one that carries none (an older request) is judged by its target alone
    expect(approvalReview({ kind: 'edit', target: 'src/a.ts' }, SHOWS_CHARS.bubble).review).toBe(
      false,
    );
  });
});

describe('hidden characters', () => {
  it('are written out, and the surface asks for a review', () => {
    for (const [target, shown] of [
      ['echo \u202etxt', 'echo ‹U+202E›txt'],
      ['a\u200bb', 'a‹U+200B›b'],
      ['a\u0007b', 'a‹U+0007›b'],
      ['a\rb', 'a‹U+000D›b'],
      ['a\u2028b', 'a‹U+2028›b'],
      ['a\u{e0041}b', 'a‹U+E0041›b'],
    ] as const) {
      expect(showHidden(target)).toBe(shown);
      expect(approvalQuestion({ tool: 'Bash', kind: 'command', target }).subject).toBe(shown);
      expect(approvalReview({ kind: 'command', target }, SHOWS_CHARS.bubble)).toEqual({
        review: true,
        note: 'It has hidden characters.',
      });
    }
  });

  it('leave ordinary text alone: tabs, line breaks, accents, emoji', () => {
    const text = 'a\tb\r\nc\nd é 日本 👩‍💻 ❤️';
    expect(showHidden(text)).toBe(text);
  });
});
