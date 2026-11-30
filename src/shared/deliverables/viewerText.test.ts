import { describe, expect, it } from 'vitest';
import { parseCsv, guessDelimiter, numericColumns } from './csv';
import { highlight, languageOf, MAX_HIGHLIGHT_CHARS } from './highlight';
import { inline, inlineText, parseMarkdown, type Block } from './markdown';
import { sizeText, agoText, newText, engineChip } from './format';

const join = (tokens: { s: string }[]): string => tokens.map((t) => t.s).join('');

describe('markdown blocks', () => {
  it('reads headings, paragraphs and rules', () => {
    const b = parseMarkdown('# Title\n\nFirst line\nsecond line.\n\n---\n\n### Small ###\n');
    expect(b.map((x) => x.t)).toEqual(['heading', 'para', 'hr', 'heading']);
    expect(b[0]).toMatchObject({ level: 1 });
    expect(b[3]).toMatchObject({ level: 3, c: [{ t: 'text', s: 'Small' }] });
    expect(inlineText((b[1] as Extract<Block, { t: 'para' }>).c)).toBe('First line second line.');
  });

  it('reads fenced code with its language, and keeps what is inside as it is', () => {
    const b = parseMarkdown(
      '```ts\nconst a = 1; // **not bold**\n# not a heading\n```\n\nafter\n\n~~~\nplain\n~~~',
    );
    expect(b[0]).toEqual({
      t: 'code',
      lang: 'ts',
      s: 'const a = 1; // **not bold**\n# not a heading',
    });
    expect(b[1]).toMatchObject({ t: 'para' });
    expect(b[2]).toEqual({ t: 'code', lang: '', s: 'plain' });
  });

  it('keeps an unclosed fence as code to the end', () => {
    expect(parseMarkdown('```\nline one\nline two')).toEqual([
      { t: 'code', lang: '', s: 'line one\nline two' },
    ]);
  });

  it('reads nested lists, numbering and task boxes', () => {
    const b = parseMarkdown(
      '- one\n  - nested a\n  - nested b\n- two\n\n3. third\n4. fourth\n\n- [x] done\n- [ ] todo',
    );
    const [bullets, numbered, tasks] = b as Extract<Block, { t: 'list' }>[];
    expect(bullets!.ordered).toBe(false);
    expect(bullets!.items).toHaveLength(2);
    expect(bullets!.items[0]!.blocks.map((x) => x.t)).toEqual(['para', 'list']);
    expect(numbered).toMatchObject({ ordered: true, start: 3 });
    expect(numbered!.items).toHaveLength(2);
    expect(tasks!.items.map((i) => i.task)).toEqual([true, false]);
  });

  it('reads a block quote with blocks inside', () => {
    const b = parseMarkdown('> quoted **text**\n> more\n>\n> - item');
    expect(b[0]!.t).toBe('quote');
    expect((b[0] as Extract<Block, { t: 'quote' }>).blocks.map((x) => x.t)).toEqual([
      'para',
      'list',
    ]);
  });

  it('reads a table with alignment, and pads short rows', () => {
    const b = parseMarkdown(
      '| Name | Count | Note |\n|:--|--:|:-:|\n| a | 1 |\n| b | 2 | `ok` |\n\ntext',
    );
    const table = b[0] as Extract<Block, { t: 'table' }>;
    expect(table.t).toBe('table');
    expect(table.align).toEqual(['left', 'right', 'center']);
    expect(table.head.map((c) => inlineText(c))).toEqual(['Name', 'Count', 'Note']);
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0]!.map((c) => inlineText(c))).toEqual(['a', '1', '']);
    expect(b[1]!.t).toBe('para');
  });

  it('does not take a lone pipe line for a table', () => {
    expect(parseMarkdown('a | b\nnot a delimiter row')[0]!.t).toBe('para');
  });

  it('stops nesting at a depth so a hostile text cannot recurse forever', () => {
    const deep = `${'> '.repeat(40)}x`;
    expect(() => parseMarkdown(deep)).not.toThrow();
    const lists = Array.from({ length: 40 }, (_, i) => `${'  '.repeat(i)}- n${i}`).join('\n');
    expect(() => parseMarkdown(lists)).not.toThrow();
  });

  it('reads an enormous text without running away', () => {
    const big = 'word '.repeat(600_000);
    const started = Date.now();
    parseMarkdown(big);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});

describe('markdown inline marks', () => {
  it('reads code, strong, emphasis and strikethrough, nested', () => {
    expect(inline('a **b _c_** `d` ~~e~~')).toEqual([
      { t: 'text', s: 'a ' },
      {
        t: 'strong',
        c: [
          { t: 'text', s: 'b ' },
          { t: 'em', c: [{ t: 'text', s: 'c' }] },
        ],
      },
      { t: 'text', s: ' ' },
      { t: 'code', s: 'd' },
      { t: 'text', s: ' ' },
      { t: 'del', c: [{ t: 'text', s: 'e' }] },
    ]);
  });

  it('does not take snake_case or a lone star for emphasis', () => {
    expect(inlineText(inline('use snake_case_names and 2 * 3 * 4'))).toBe(
      'use snake_case_names and 2 * 3 * 4',
    );
    expect(inline('snake_case_name').every((p) => p.t === 'text')).toBe(true);
  });

  it('reads links and images as data, and bare URLs as links; none is fetched', () => {
    const parts = inline(
      'see [the docs](https://example.com/a) and ![chart](./c.png) or https://example.org/x.',
    );
    expect(parts[1]).toMatchObject({ t: 'link', href: 'https://example.com/a' });
    expect(parts[3]).toEqual({ t: 'image', alt: 'chart', src: './c.png' });
    expect(parts[5]).toMatchObject({ t: 'link', href: 'https://example.org/x' });
    expect(inlineText(parts)).toBe('see the docs and chart or https://example.org/x.');
  });

  it('leaves HTML in the text as text: nothing here makes a tag', () => {
    const parts = inline('<script>alert(1)</script> <img src=x onerror=alert(1)>');
    expect(parts.every((p) => p.t === 'text')).toBe(true);
    expect(inlineText(parts)).toBe('<script>alert(1)</script> <img src=x onerror=alert(1)>');
  });

  it('honours backslash escapes, and a hard break by two spaces', () => {
    expect(inlineText(inline('\\*not em\\* and \\`not code\\`'))).toBe('*not em* and `not code`');
    expect(inline('one  \ntwo').map((p) => p.t)).toEqual(['text', 'br', 'text']);
  });

  it('leaves an unmatched mark as it is', () => {
    expect(inlineText(inline('a **b and `c'))).toBe('a **b and `c');
  });
});

describe('csv', () => {
  it('reads quotes, doubled quotes, line breaks inside a cell and CRLF', () => {
    const t = parseCsv('name,quote\r\n"Smith, J","He said ""hi"""\r\n"multi\nline",x\r\n');
    expect(t.rows).toEqual([
      ['name', 'quote'],
      ['Smith, J', 'He said "hi"'],
      ['multi\nline', 'x'],
    ]);
    expect(t.columns).toBe(2);
    expect(t.truncated).toBe(false);
  });

  it('guesses the separator', () => {
    expect(guessDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(guessDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t');
    expect(guessDelimiter('a|b\n1|2')).toBe('|');
    expect(guessDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(guessDelimiter('just one column')).toBe(',');
    expect(parseCsv('a;b\n1;2').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('stops at the row limit and says so, and skips blank lines and a byte order mark', () => {
    const text = `\uFEFFa,b\n\n${Array.from({ length: 50 }, (_, i) => `${i},x`).join('\n')}`;
    const t = parseCsv(text, 10);
    expect(t.rows).toHaveLength(10);
    expect(t.truncated).toBe(true);
    expect(t.rows[0]).toEqual(['a', 'b']);
    expect(parseCsv('a,b\n1,2', 10).truncated).toBe(false);
  });

  it('pads nothing and counts the widest row', () => {
    expect(parseCsv('a,b,c\n1\n1,2,3,4').columns).toBe(4);
  });

  it('finds the number columns', () => {
    const t = parseCsv('name,amount,share\nA,1200,12%\nB,45.5,8%\nC,,3%');
    expect(numericColumns(t)).toEqual([false, true, true]);
  });
});

describe('highlight', () => {
  it('always joins back to the input, for every language and for odd input', () => {
    const samples: [string | null, string][] = [
      [
        'ts',
        'const a: string = "x"; // note\nfunction f(n) { return n * 2.5 }\n/* block\n comment */',
      ],
      ['python', "def f(x):\n    return 'a' if x else None  # c"],
      ['bash', 'echo "hi" # c\nif [ -f x ]; then cd y; fi'],
      ['sql', "SELECT count(*) FROM t WHERE a = 'x' -- c"],
      ['json', '{"a": [1, 2.5e3, true, null], "b": "s\\"q"}'],
      ['html', '<div class="a" id=b><!-- c --><p>text</p><br/></div>'],
      ['diff', '--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n same'],
      ['yaml', 'key: value\nlist:\n  - true # c'],
      ['css', 'a { color: red; } /* c */'],
      ['rust', 'fn main() { let x = "s"; }'],
      ['go', 'func main() { x := `raw` }'],
      ['ts', '"unterminated'],
      ['json', '{"unterminated'],
      ['html', '<unterminated'],
      [null, 'plain text'],
      ['nonsense-language', 'x'],
    ];
    for (const [lang, code] of samples)
      expect(join(highlight(code, lang)), `${lang}: ${code}`).toBe(code);
  });

  it('names the kinds', () => {
    const kinds = (code: string, lang: string) =>
      highlight(code, lang)
        .filter((t) => t.k !== 'plain')
        .map((t) => `${t.k}:${t.s}`);
    expect(kinds('const a = "x" // c', 'ts')).toEqual(['kw:const', 'str:"x"', 'com:// c']);
    expect(kinds('{"k": 1, "v": true}', 'json')).toEqual([
      'key:"k"',
      'num:1',
      'key:"v"',
      'kw:true',
    ]);
    expect(kinds('<a href="x">', 'html')).toEqual(['tag:<a', 'key:href', 'str:"x"', 'tag:>']);
    expect(kinds('+add\n-del\n@@ x', 'diff')).toEqual(['add:+add\n', 'del:-del\n', 'tag:@@ x']);
    expect(kinds('doIt(1)', 'js')).toEqual(['fn:doIt', 'num:1']);
  });

  it('knows its languages by name and alias, and shows a huge text plain', () => {
    expect(languageOf('TypeScript')).toBe('js');
    expect(languageOf('ps1')).toBe('sh');
    expect(languageOf('json')).toBe('json');
    expect(languageOf('klingon')).toBeNull();
    expect(languageOf('')).toBeNull();
    expect(highlight('x'.repeat(MAX_HIGHLIGHT_CHARS + 1), 'ts')).toHaveLength(1);
  });
});

describe('words for sizes and times', () => {
  it('writes sizes and ages plainly', () => {
    expect(sizeText(0)).toBe('0 B');
    expect(sizeText(812)).toBe('812 B');
    expect(sizeText(3500)).toBe('3.4 KB');
    expect(sizeText(12 * 1024 * 1024)).toBe('12 MB');
    expect(sizeText(-1)).toBe('');
    const now = new Date(2026, 10, 24, 15).getTime();
    expect(agoText(now - 5_000, now)).toBe('just now');
    expect(agoText(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(agoText(now - 3 * 3_600_000, now)).toBe('3 h ago');
    expect(agoText(now - 30 * 3_600_000, now)).toBe('yesterday');
    expect(agoText(now - 3 * 86_400_000, now)).toBe('3 days ago');
    expect(agoText(now - 30 * 86_400_000, now)).toBe('25 Oct');
    expect(newText(1)).toBe('A new deliverable');
    expect(newText(3)).toBe('3 new deliverables');
    expect(engineChip('claude-cli')).toBe('Claude');
    expect(engineChip('codex-cli')).toBe('Codex');
    expect(engineChip('whatever')).toBe('whatever');
  });
});
