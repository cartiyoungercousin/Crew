import { describe, expect, it } from 'vitest';
import { excerptOf, firstHeading, replyTitle } from './detect';
import { inline, parseMarkdown } from './markdown';

const LIMIT_MS = 1500;

function within<T>(run: () => T): T {
  const start = performance.now();
  const result = run();
  expect(performance.now() - start).toBeLessThan(LIMIT_MS);
  return result;
}

describe('a heading with a long run of spaces', () => {
  const text = `# a${' '.repeat(4000)}b`;

  it('is read in linear time as a heading', () => {
    const blocks = within(() => parseMarkdown(text));
    expect(blocks).toEqual([
      { t: 'heading', level: 1, c: [{ t: 'text', s: `a${' '.repeat(4000)}b` }] },
    ]);
  });

  it('gives its title in linear time', () => {
    // a title is read from the first 600 characters of the line: the far end of this one is not
    // seen
    expect(within(() => firstHeading(text))).toBe('a');
    expect(within(() => replyTitle(text, ''))).toBe('a');
  });
});

describe('marks that have no partner', () => {
  it.each([
    ['*a ', 20_000],
    ['**a ', 20_000],
    ['~~a ', 20_000],
    ['_a ', 20_000],
    ['[', 60_000],
    ['![', 60_000],
    ['[a](', 60_000],
    ['[\\]', 60_000],
  ])('%s repeated stays plain text and is read quickly', (unit, times) => {
    const text = unit.repeat(times);
    const blocks = within(() => parseMarkdown(text));
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ t: 'para' });
  });

  it('plain words of a long unpaired text come back whole', () => {
    const text = '*a '.repeat(30_000).trim();
    const out = within(() => inline(text));
    expect(out).toEqual([{ t: 'text', s: text }]);
  });

  it('web addresses glued to a word are not looked at again and again', () => {
    within(() => parseMarkdown(`a${'http://'.repeat(20_000)}`));
  });

  it('a long paragraph of short lines is read in linear time', () => {
    within(() => parseMarkdown('word\n'.repeat(60_000)));
    within(() => parseMarkdown('> word\n'.repeat(60_000)));
  });
});

describe('long lines in block starts', () => {
  it('a fence line with a long tail', () => {
    within(() => parseMarkdown(`\`\`\`${' '.repeat(30_000)}\`\n\`\`\`${'a'.repeat(30_000)}\``));
  });

  it('a table delimiter line with a long run of spaces', () => {
    within(() => parseMarkdown(`|${' '.repeat(30_000)}x\n-`));
  });
});

describe('titles and excerpts take the start of a line only', () => {
  it('a long line of brackets', () => {
    within(() => replyTitle('['.repeat(60_000), 'ask'));
    within(() => excerptOf(`# ${'x ['.repeat(30_000)}`, 300));
  });
});

describe('what ordinary text still gets', () => {
  it('headings', () => {
    expect(parseMarkdown('## Plan ##\n#hashtag\n####### seven\n#')).toEqual([
      { t: 'heading', level: 2, c: [{ t: 'text', s: 'Plan' }] },
      { t: 'para', c: [{ t: 'text', s: '#hashtag\n####### seven'.replace('\n', ' ') }] },
      { t: 'heading', level: 1, c: [] },
    ]);
  });

  it('fences keep their language', () => {
    expect(parseMarkdown('```TS extra\nlet a\n```')).toEqual([
      { t: 'code', lang: 'ts', s: 'let a' },
    ]);
    expect(parseMarkdown('``` a`b\nx')[0]).toMatchObject({ t: 'para' });
  });

  it('links, images, marks and addresses', () => {
    expect(inline('see [a *b*](http://x.y "t") and ![i](p.png) **s** ~~d~~ http://u.v/w.')).toEqual(
      [
        { t: 'text', s: 'see ' },
        {
          t: 'link',
          href: 'http://x.y',
          c: [
            { t: 'text', s: 'a ' },
            { t: 'em', c: [{ t: 'text', s: 'b' }] },
          ],
        },
        { t: 'text', s: ' and ' },
        { t: 'image', alt: 'i', src: 'p.png' },
        { t: 'text', s: ' ' },
        { t: 'strong', c: [{ t: 'text', s: 's' }] },
        { t: 'text', s: ' ' },
        { t: 'del', c: [{ t: 'text', s: 'd' }] },
        { t: 'text', s: ' ' },
        { t: 'link', href: 'http://u.v/w', c: [{ t: 'text', s: 'http://u.v/w' }] },
        { t: 'text', s: '.' },
      ],
    );
  });

  it('a hard break', () => {
    expect(inline('a  \nb')).toEqual([{ t: 'text', s: 'a' }, { t: 'br' }, { t: 'text', s: 'b' }]);
  });
});
