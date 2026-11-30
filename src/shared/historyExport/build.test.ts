import { describe, expect, it } from 'vitest';
import { buildExport, inferHandoffs, MAX_EXPORT_TURNS, safeColor } from './build';
import { DAY, ctx, richTurn, shortTurn } from './exportFixture';
import { fileName, relativePath, relativeText, shortNames } from './paths';
import { clip, codeSpan, mdText, mermaidText, plainLine, wrapLines } from './text';

const ROOT = 'C:\\Users\\maria\\code\\billing';

describe('the export model', () => {
  it('condenses a turn and carries its facts', () => {
    const model = buildExport([richTurn()], ctx({ scope: 'turn', name: 'Fix the login redirect' }));
    const t = model.turns[0]!;
    expect(t.prompt).toBe('Fix the login redirect on Safari');
    expect(t.changed).toEqual([
      'src/auth/session.ts',
      'tests/session.test.ts',
      'src/auth/login.tsx',
      'src/ui/theme.css',
    ]);
    expect(t.checks).toEqual([
      { ok: false, text: '✗ npm test: 2 failed' },
      { ok: true, text: '✓ npm test: passed' },
    ]);
    expect(t.decisions).toEqual([
      'Approved: npm install left-pad (you)',
      'Denied: rm -rf build (you)',
    ]);
    expect(t.result).toBe('Finished · 24 s · 162k tokens');
    expect(t.tokens).toBe(1200 + 150_000 + 8000 + 2500);
    expect(t.color).toBe('#f28b82');
    expect(model.totals).toMatchObject({
      turns: 1,
      tokens: 161_700,
      measured: 1,
      files: 4,
      testRuns: 2,
      failedTestRuns: 1,
      decisions: 2,
    });
  });

  it('puts turns oldest first, one lane per agent, and totals them', () => {
    const a = richTurn({ turnId: 'a', start: DAY + 7200_000 });
    const b = shortTurn({
      agentId: 'agent-2',
      turnId: 'b',
      agentName: 'Sam',
      start: DAY,
      prompt: 'x',
    });
    const c = richTurn({ turnId: 'c', start: DAY + 9000_000 });
    const model = buildExport([a, b, c], ctx());
    expect(model.turns.map((t) => t.agentName)).toEqual(['Sam', 'Maria', 'Maria']);
    expect(model.lanes.map((l) => [l.agentName, l.turns])).toEqual([
      ['Sam', [0]],
      ['Maria', [1, 2]],
    ]);
    expect(model.totals.turns).toBe(3);
    expect(model.totals.files).toBe(4 + 0);
  });

  it('keeps the newest turns and says how many were left out', () => {
    const turns = Array.from({ length: MAX_EXPORT_TURNS + 5 }, (_, i) =>
      shortTurn({
        agentId: 'agent-1',
        turnId: `t${i}`,
        agentName: 'Maria',
        start: DAY + i * 60_000,
        prompt: `p${i}`,
      }),
    );
    const model = buildExport(turns, ctx({ omitted: 3 }));
    expect(model.turns).toHaveLength(MAX_EXPORT_TURNS);
    expect(model.omitted).toBe(8);
    expect(model.turns[0]?.prompt).toBe('p5');
  });

  it('carries a reply preview only when asked', () => {
    const off = buildExport([richTurn()], ctx());
    const on = buildExport([richTurn()], ctx(), { includeReplies: true });
    expect(off.turns[0]?.reply).toBeUndefined();
    expect(JSON.stringify(off)).not.toContain('The redirect now keeps');
    expect(on.turns[0]?.reply).toBe(
      'The redirect now keeps the path. I also fixed the flaky test.',
    );
  });

  it('reads a hand-off from the files: one agent wrote, another read it afterwards', () => {
    const a = shortTurn({
      agentId: 'agent-1',
      turnId: 'a',
      agentName: 'Maria',
      start: DAY,
      prompt: 'write',
      edits: [`${ROOT}\\src\\api.ts`],
    });
    const b = shortTurn({
      agentId: 'agent-2',
      turnId: 'b',
      agentName: 'Sam',
      start: DAY + 600_000,
      prompt: 'review',
      reads: [`${ROOT}\\src\\api.ts`],
    });
    const model = buildExport([a, b], ctx());
    expect(model.handoffs).toEqual([
      { fromTurn: 0, fromPhase: 0, toTurn: 1, toPhase: 0, files: ['api.ts'] },
    ]);
    // the same agent reading its own file is not a hand-off, nor is a read before the write
    expect(buildExport([a, { ...b, agentId: 'agent-1' }], ctx()).handoffs).toEqual([]);
    const early = shortTurn({
      agentId: 'agent-2',
      turnId: 'e',
      agentName: 'Sam',
      start: DAY - 600_000,
      prompt: 'early',
      reads: [`${ROOT}\\src\\api.ts`],
    });
    expect(inferHandoffs(buildExport([early, a], ctx()).turns)).toEqual([]);
  });

  it('only writes a plain hex colour', () => {
    expect(safeColor('#aBc')).toBe('#aBc');
    expect(safeColor('#f28b82')).toBe('#f28b82');
    expect(safeColor('red')).toBeUndefined();
    expect(safeColor('#f00;background:url(x)')).toBeUndefined();
    const model = buildExport([richTurn()], ctx({ colors: { 'agent-1': 'red"onload="x' } }));
    expect(model.turns[0]?.color).toBeUndefined();
  });
});

describe('text and path helpers', () => {
  it('plainLine drops control and bidi characters and collapses whitespace', () => {
    expect(plainLine('a\u202Eb\u0000c\n\n  d\t e\u200b')).toBe('abc d e');
  });

  it('clip cuts by code point with an ellipsis', () => {
    expect(clip('abcdef', 4)).toBe('abc…');
    expect(Array.from(clip('😀😀😀😀😀', 3))).toHaveLength(3);
    expect(clip('short', 10)).toBe('short');
  });

  it('wrapLines wraps, cuts long words and marks what was left over', () => {
    expect(wrapLines('one two three four', 8, 5)).toEqual(['one two', 'three', 'four']);
    expect(wrapLines('x'.repeat(20), 8, 5)).toEqual(['xxxxxxxx', 'xxxxxxxx', 'xxxx']);
    const cut = wrapLines('aaa bbb ccc ddd eee', 7, 2);
    expect(cut).toHaveLength(2);
    expect(cut[1]?.endsWith('…')).toBe(true);
  });

  it('mermaidText leaves nothing a label could end on', () => {
    const out = mermaidText('a "q" [b] {c} (d) |e| `f` <g> ;h %%i #j \\k\nline');
    expect(out.replace(/#\w+;/g, '')).not.toMatch(/["[\]{}|`<>;%\\\n#]/);
    expect(out).toContain('#quot;q#quot;');
    expect(out).toContain('#35;j');
  });

  it('mdText and codeSpan make HTML and Markdown inert', () => {
    expect(mdText('<script>x</script> *b* _i_ [l](u) `c` | t')).toBe(
      '&lt;script&gt;x&lt;/script&gt; \\*b\\* \\_i\\_ \\[l\\](u) \\`c\\` \\| t',
    );
    expect(mdText('# not a heading')).toBe('\\# not a heading');
    expect(codeSpan('a`b')).toBe('``a`b``');
    expect(codeSpan('`x`')).toBe('`` `x` ``');
  });

  it('shows paths relative to the project and hides the user name', () => {
    expect(relativePath(`${ROOT}\\src\\a.ts`, ROOT)).toBe('src/a.ts');
    expect(relativePath('c:/users/maria/code/billing/src/a.ts', ROOT)).toBe('src/a.ts');
    expect(relativePath('C:\\Users\\maria\\notes\\todo.md', ROOT)).toBe('~/notes/todo.md');
    expect(relativePath('/home/maria/x/y.ts', null)).toBe('~/x/y.ts');
    expect(relativePath('./src/a.ts', ROOT)).toBe('src/a.ts');
    expect(relativeText(`cat ${ROOT}\\src\\a.ts && cd ${ROOT}`, ROOT)).toBe('cat src/a.ts && cd .');
    expect(fileName('a/b/c.ts')).toBe('c.ts');
    expect(shortNames(['api/index.ts', 'ui/index.ts', 'a.ts'])).toEqual([
      'api/index.ts',
      'ui/index.ts',
      'a.ts',
    ]);
  });
});
