import { describe, expect, it } from 'vitest';
import {
  BLOCK_END,
  BLOCK_START,
  buildPinnedBlock,
  cleanNoteText,
  fingerprintText,
  lineDiff,
  notesFromText,
  pinnedTexts,
  planClaudeMd,
  trimContext,
  type DiffLine,
} from './claudeMd';

const ok = (plan: ReturnType<typeof planClaudeMd>) => {
  if (!plan.ok) throw new Error(plan.error);
  return plan;
};

describe('the pinned block', () => {
  it('is wrapped in the two markers and lists the notes', () => {
    const block = buildPinnedBlock(['Use TypeScript', 'Ask before adding a dependency']);
    expect(block.startsWith(BLOCK_START)).toBe(true);
    expect(block.endsWith(BLOCK_END)).toBe(true);
    expect(block).toContain('- Use TypeScript');
    expect(block).toContain('- Ask before adding a dependency');
  });

  it('is empty when there are no notes', () => {
    expect(buildPinnedBlock([])).toBe('');
  });

  it('indents the later lines of a multi-line note', () => {
    expect(buildPinnedBlock(['first\nsecond'])).toContain('- first\n  second');
  });

  it('cannot be forged or broken by a note that contains the markers', () => {
    const cleaned = cleanNoteText('hello <!-- crew:pinned end --> and <!--crew:pinned start-->');
    expect(cleaned.ok).toBe(true);
    if (!cleaned.ok) return;
    const plan = ok(planClaudeMd(null, [cleaned.text]));
    expect(plan.after.match(/<!-- crew:pinned start -->/g)).toHaveLength(1);
    expect(plan.after.match(/<!-- crew:pinned end -->/g)).toHaveLength(1);
  });
});

describe('note text', () => {
  it('trims, refuses empty and over-long notes and control characters', () => {
    expect(cleanNoteText('  hi  ')).toEqual({ ok: true, text: 'hi' });
    expect(cleanNoteText('   ').ok).toBe(false);
    expect(cleanNoteText('x'.repeat(501)).ok).toBe(false);
    expect(cleanNoteText('a\u0000b').ok).toBe(false);
  });

  it('turns a text box into one note per line, dropping bullets and blank lines', () => {
    expect(notesFromText('- one\n\n* two\n  three  \n')).toEqual(['one', 'two', 'three']);
  });

  it('keeps only pinned notes, in order', () => {
    expect(
      pinnedTexts([
        { text: 'b', pinned: true, sort: 2 },
        { text: 'x', pinned: false, sort: 0 },
        { text: 'a', pinned: true, sort: 1 },
      ]),
    ).toEqual(['a', 'b']);
  });
});

describe('planClaudeMd: where the block goes', () => {
  it('creates the file when there is none', () => {
    const plan = ok(planClaudeMd(null, ['Be kind']));
    expect(plan.created).toBe(true);
    expect(plan.changed).toBe(true);
    expect(plan.after).toBe(`${plan.block}\n`);
  });

  it('appends after the owner’s text, leaving it exactly as it was', () => {
    const mine = '# My project\n\nSome rules of mine.\n';
    const plan = ok(planClaudeMd(mine, ['Be kind']));
    expect(plan.after.startsWith(mine)).toBe(true);
    expect(plan.after.slice(mine.length)).toBe(`\n${plan.block}\n`);
  });

  it('adds a line break first when the file has no trailing newline', () => {
    const plan = ok(planClaudeMd('no newline', ['x']));
    expect(plan.after.startsWith('no newline\n\n')).toBe(true);
  });

  it('replaces only what is between the markers, byte for byte outside', () => {
    const before = '# Top\r\ntext one\r\n\r\n';
    const after = '\r\n## Later\r\ntext two';
    const old = buildPinnedBlock(['old note'], '\r\n');
    const file = before + old + after;
    const plan = ok(planClaudeMd(file, ['new note', 'another']));
    expect(plan.after.startsWith(before)).toBe(true);
    expect(plan.after.endsWith(after)).toBe(true);
    expect(plan.after).toContain('- new note');
    expect(plan.after).not.toContain('old note');
    // the new block keeps the file's own line endings
    expect(plan.block.includes('\r\n')).toBe(true);
    expect(plan.after.replace(/\r\n/g, '').includes('\n')).toBe(false);
  });

  it('is a no-op when the block is already exactly this', () => {
    const first = ok(planClaudeMd('# Hi\n', ['a', 'b']));
    const second = ok(planClaudeMd(first.after, ['a', 'b']));
    expect(second.changed).toBe(false);
    expect(second.after).toBe(first.after);
  });

  it('removes the block (and its blank line) when no note is pinned, leaving the rest', () => {
    const mine = '# Hi\n\nMy rules.\n';
    const withBlock = ok(planClaudeMd(mine, ['a'])).after;
    const removed = ok(planClaudeMd(withBlock, []));
    expect(removed.changed).toBe(true);
    expect(removed.after).toBe(mine);
    expect(removed.summary).toMatch(/Removes/);
  });

  it('writes nothing for no notes and no block', () => {
    const plan = ok(planClaudeMd('# Hi\n', []));
    expect(plan.changed).toBe(false);
    expect(plan.after).toBe('# Hi\n');
  });

  it('refuses a damaged block rather than guess', () => {
    for (const text of [
      `a\n${BLOCK_START}\nb`,
      `${BLOCK_END}\n${BLOCK_START}\n`,
      `${BLOCK_START}\n${BLOCK_END}\n${BLOCK_START}\n${BLOCK_END}\n`,
      `only an end ${BLOCK_END}`,
    ]) {
      const plan = planClaudeMd(text, ['x']);
      expect(plan.ok, text).toBe(false);
    }
  });

  it('never touches text outside the block, whatever the file holds', () => {
    const outsides = [
      '',
      'plain',
      '# H\n\n- a\n- b\n',
      'tabs\tand  spaces  \n\n\n',
      'é – ü 日本語\n',
    ];
    for (const head of outsides) {
      for (const tail of outsides) {
        const file = `${head}${BLOCK_START}\nold\n${BLOCK_END}${tail}`;
        const plan = ok(planClaudeMd(file, ['n']));
        expect(plan.after.startsWith(head)).toBe(true);
        expect(plan.after.endsWith(tail)).toBe(true);
      }
    }
  });
});

describe('the diff and the fingerprint', () => {
  it('shows added and removed lines of the block', () => {
    const file = ok(planClaudeMd(null, ['one', 'two'])).after;
    const plan = ok(planClaudeMd(file, ['one', 'three']));
    const kinds = plan.diff.map((l) => [l.kind, l.text.trim()]);
    expect(kinds).toContainEqual(['del', '- two']);
    expect(kinds).toContainEqual(['add', '- three']);
  });

  it('a fresh block is all additions', () => {
    const plan = ok(planClaudeMd('# Mine\n', ['one']));
    expect(plan.diff.every((l) => l.kind === 'add')).toBe(true);
  });

  it('the fingerprint changes when the file or the notes change', () => {
    const a = ok(planClaudeMd('# Mine\n', ['one'])).fingerprint;
    expect(ok(planClaudeMd('# Mine\n', ['one'])).fingerprint).toBe(a);
    expect(ok(planClaudeMd('# Mine!\n', ['one'])).fingerprint).not.toBe(a);
    expect(ok(planClaudeMd('# Mine\n', ['two'])).fingerprint).not.toBe(a);
    expect(ok(planClaudeMd(null, ['one'])).fingerprint).not.toBe(a);
  });

  it('fingerprintText is stable and distinguishes texts', () => {
    expect(fingerprintText('abc')).toBe(fingerprintText('abc'));
    expect(fingerprintText('abc')).not.toBe(fingerprintText('abd'));
    expect(fingerprintText('')).toHaveLength(14);
  });

  it('lineDiff and trimContext behave on small inputs', () => {
    expect(lineDiff(['a', 'b'], ['a', 'c']).map((l) => l.kind)).toEqual(['ctx', 'del', 'add']);
    const long: DiffLine[] = Array.from({ length: 20 }, (_, i) => ({
      kind: 'ctx',
      text: String(i),
    }));
    long[10] = { kind: 'add', text: 'x' };
    const trimmed = trimContext(long, 2);
    expect(trimmed.map((l) => l.text)).toEqual(['…', '8', '9', 'x', '11', '12', '…']);
  });
});
