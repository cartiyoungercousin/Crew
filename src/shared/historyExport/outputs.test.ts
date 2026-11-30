// the four outputs, checked as a developer who opens them would

import { describe, expect, it } from 'vitest';
import type { RunTurn } from '../runRecord';
import { EventScript } from '../runFixture';
import { buildExport } from './build';
import { DAY, ctx, record, richTurn, shortTurn } from './exportFixture';
import { toHtml } from './html';
import { toMarkdown } from './markdown';
import { buildMermaid, fitMermaid, toMermaid } from './mermaid';
import { drawSvg, headingOf, layoutFlow, pngPlan, svgDataUrl } from './svg';
import type { ExportModel } from './types';

const SHAPES: Record<string, string> = { '[': ']', '[[': ']]', '(': ')', '([': '])', '{{': '}}' };
const NODE =
  /^\s*([A-Za-z][A-Za-z0-9]*)(\[\[|\(\[|\{\{|\[|\()"([^"]*)"(\]\]|\]\)|\}\}|\]|\))(?::::([a-z]+))?$/;
const EDGE = /^\s*([A-Za-z][A-Za-z0-9]*) (-->|-\.->|==>)(?:\|"([^"]*)"\|)? ([A-Za-z][A-Za-z0-9]*)$/;
const RESERVED = new Set([
  'end',
  'graph',
  'subgraph',
  'flowchart',
  'class',
  'style',
  'click',
  'default',
  'direction',
  'linkStyle',
  'classDef',
]);

// Returns what is wrong with a flowchart's text, or an empty list.
export function mermaidProblems(text: string): string[] {
  const problems: string[] = [];
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  if (lines[0] !== 'flowchart TD') problems.push('does not start with flowchart TD');
  const nodes = new Set<string>();
  const classes = new Set<string>();
  const edges: [string, string][] = [];
  let depth = 0;
  const safeLabel = (label: string, where: string): void => {
    const bare = label.replace(/<br\/>/g, '').replace(/#(?:[a-z]+|\d+);/g, '');
    if (/["[\]{}|`<>;%\\#]/.test(bare)) problems.push(`unsafe label (${where}): ${label}`);
  };
  for (const line of lines.slice(1)) {
    let m: RegExpExecArray | null;
    if (/^\s*classDef [a-z]+ /.test(line)) {
      classes.add(line.trim().split(' ')[1] as string);
    } else if ((m = /^\s*subgraph ([A-Za-z][A-Za-z0-9]*)\["([^"]*)"\]$/.exec(line))) {
      depth++;
      if (RESERVED.has(m[1] as string)) problems.push(`reserved id ${m[1]}`);
      nodes.add(m[1] as string);
      safeLabel(m[2] as string, 'subgraph');
    } else if (line.trim() === 'end') {
      depth--;
    } else if ((m = NODE.exec(line))) {
      const [, id, open, label, close, cls] = m as unknown as string[];
      if (SHAPES[open as string] !== close) problems.push(`mismatched shape brackets: ${line}`);
      if (nodes.has(id as string)) problems.push(`duplicate id ${id}`);
      if (RESERVED.has(id as string)) problems.push(`reserved id ${id}`);
      nodes.add(id as string);
      if (cls && !classes.has(cls)) problems.push(`unknown class ${cls}`);
      safeLabel(label as string, id as string);
    } else if ((m = EDGE.exec(line))) {
      edges.push([m[1] as string, m[4] as string]);
      if (m[3]) safeLabel(m[3], 'edge');
    } else problems.push(`cannot read: ${line}`);
  }
  if (depth !== 0) problems.push(`unbalanced subgraphs (${depth})`);
  for (const [a, b] of edges) {
    if (!nodes.has(a)) problems.push(`edge from unknown ${a}`);
    if (!nodes.has(b)) problems.push(`edge to unknown ${b}`);
  }
  return problems;
}

export function svgProblems(svg: string): string[] {
  const problems: string[] = [];
  const stack: string[] = [];
  const tag = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tag.exec(svg))) {
    const between = svg.slice(last, m.index);
    if (/</.test(between)) problems.push(`stray < before index ${m.index}`);
    last = m.index + m[0].length;
    if (m[4] === '/') continue;
    if (m[1] === '/') {
      if (stack.pop() !== m[2]) problems.push(`mismatched </${m[2]}>`);
    } else stack.push(m[2] as string);
  }
  if (/</.test(svg.slice(last))) problems.push('trailing garbage');
  if (stack.length > 0) problems.push(`unclosed: ${stack.join(',')}`);
  // tags and their attributes (text between tags is inert once escaped)
  for (const t of svg.matchAll(/<([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*\/?>/g)) {
    if (/^(script|foreignObject|image|use|a|iframe|link)$/i.test(t[1] as string))
      problems.push(`active or external element <${t[1]}>`);
    for (const a of (t[2] as string).matchAll(/\s([\w:-]+)="([^"]*)"/g)) {
      const value = (a[2] as string)
        .replace('http://www.w3.org/2000/svg', '')
        .replace(/url\(#[\w-]+\)/g, '');
      if (/^on/i.test(a[1] as string) || /href/i.test(a[1] as string))
        problems.push(`attribute ${a[1]}`);
      if (/https?:|javascript:|url\(/i.test(value)) problems.push(`external value in ${a[1]}`);
    }
  }
  return problems;
}

function modelOf(turns: RunTurn[], over = {}): ExportModel {
  return buildExport(turns, ctx(over));
}

const TRICKY = [
  'Fix "the" login',
  'Use [brackets] and (parens) and {braces} | pipes',
  'Run `npm test` then ```code``` too',
  'line one\nline two\r\nline three',
  '<script>alert("x")</script><img src=x onerror=alert(1)>',
  'A --> B; end; subgraph X["y"]; %%{init: {"theme":"dark"}}%%',
  '# Heading\n- list\n| a | b |\n[link](http://evil.example/x) ![i](http://evil.example/p.png)',
  'ünïcödé ✓ ✗ 😀 \u202Eevil\u202C and \u0000 null',
  `${'very long '.repeat(80)}end`,
  "it's a 100% 'quoted' & ampersand #hash ; semi",
];

describe('Mermaid output', () => {
  it('is valid for an ordinary export', () => {
    const model = modelOf([
      richTurn(),
      shortTurn({
        agentId: 'agent-2',
        turnId: 'b',
        agentName: 'Sam',
        start: DAY + 3600_000,
        prompt: 'review',
      }),
    ]);
    const text = toMermaid(model);
    expect(mermaidProblems(text)).toEqual([]);
    expect(text.startsWith('flowchart TD\n')).toBe(true);
    for (const cls of ['ok', 'failed', 'approval', 'helper'])
      expect(text).toContain(`classDef ${cls} `);
    // a subgraph per turn, an outer one per agent when several worked, a dotted branch for the
    // helper
    expect(text.match(/subgraph turn\d/g)).toHaveLength(2);
    expect(text.match(/subgraph lane\d/g)).toHaveLength(2);
    expect(text).toContain('-.->');
  });

  it.each(TRICKY)('is valid for the prompt %#', (prompt) => {
    const text = toMermaid(modelOf([richTurn({ prompt })]));
    expect(mermaidProblems(text)).toEqual([]);
    expect(text).not.toContain('<script');
    expect(text.replaceAll('<br/>', '')).not.toContain('<');
  });

  it('keeps a long prompt to about 120 characters', () => {
    const model = modelOf([richTurn({ prompt: 'word '.repeat(200) })]);
    const line = toMermaid(model)
      .split('\n')
      .find((l) => l.includes('You asked')) as string;
    expect(line.length).toBeLessThan(260);
    expect(model.turns[0]?.prompt.length).toBeLessThanOrEqual(120);
    expect(model.turns[0]?.prompt.endsWith('…')).toBe(true);
  });

  it('draws a hand-off between agents and an empty scope', () => {
    const a = shortTurn({
      agentId: 'agent-1',
      turnId: 'a',
      agentName: 'Maria',
      start: DAY,
      prompt: 'w',
      edits: ['src/api.ts'],
    });
    const b = shortTurn({
      agentId: 'agent-2',
      turnId: 'b',
      agentName: 'Sam',
      start: DAY + 900_000,
      prompt: 'r',
      reads: ['src/api.ts'],
    });
    const text = toMermaid(modelOf([a, b]));
    expect(text).toMatch(/==>\|"used api.ts"\|/);
    expect(mermaidProblems(text)).toEqual([]);
    expect(mermaidProblems(toMermaid(modelOf([])))).toEqual([]);
  });

  it('draws a hand-off from a turn that changed a file without a step of its own (found live)', () => {
    const wrote = shortTurn({
      agentId: 'agent-1',
      turnId: 'a',
      agentName: 'Maria',
      start: DAY,
      prompt: 'w',
      edits: ['src/api.ts'],
    });
    const a = { ...wrote, steps: [] };
    const b = shortTurn({
      agentId: 'agent-2',
      turnId: 'b',
      agentName: 'Sam',
      start: DAY + 900_000,
      prompt: 'r',
      reads: ['src/api.ts'],
    });
    const model = modelOf([a, b]);
    expect(model.handoffs).toEqual([
      { fromTurn: 0, fromPhase: null, toTurn: 1, toPhase: 0, files: ['api.ts'] },
    ]);
    const text = toMermaid(model);
    expect(mermaidProblems(text)).toEqual([]);
    expect(text).toMatch(/t0r ==>\|"used api.ts"\| t1n1/);
    const layout = layoutFlow(model);
    expect(layout.links).toHaveLength(1);
    expect(svgProblems(drawSvg(model, layout, { theme: 'light', background: true }))).toEqual([]);
  });

  it('fits a size limit by drawing the first turns', () => {
    const turns = Array.from({ length: 60 }, (_, i) =>
      richTurn({ turnId: `t${i}`, start: DAY + i * 600_000 }),
    );
    const model = modelOf(turns);
    expect(buildMermaid(model).text.length).toBeGreaterThan(40_000);
    const fit = fitMermaid(model);
    expect(fit.text.length).toBeLessThanOrEqual(40_000);
    expect(fit.edges).toBeLessThanOrEqual(400);
    expect(fit.shownTurns).toBeLessThan(60);
    expect(mermaidProblems(fit.text)).toEqual([]);
  });
});

describe('Markdown report', () => {
  const model = modelOf([
    richTurn(),
    shortTurn({
      agentId: 'agent-2',
      turnId: 'b',
      agentName: 'Sam',
      start: DAY + 3600_000,
      prompt: 'review',
    }),
  ]);
  const md = toMarkdown(model);

  it('has the title, scope, dates, totals, the flowchart and a block per prompt', () => {
    expect(md.startsWith('# Crew history: Billing\n')).toBe(true);
    expect(md).toContain('Last 7 days · 24 Nov 2026');
    expect(md).toContain('| Turns | Time | Tokens | Files changed | Test runs | Your decisions |');
    expect(md).toContain('```mermaid\nflowchart TD');
    expect(md.match(/^### /gm)).toHaveLength(2);
    for (const label of [
      '**Asked:**',
      '**Did:**',
      '**Changed:**',
      '**Checks:**',
      '**Decisions:**',
      '**Result:**',
    ])
      expect(md).toContain(label);
    expect(md).toContain('### 09:41 · Maria');
    expect(md).toContain('- Ran tests ✗ 2 failed');
    expect(md).toContain('  - Read home.tsx');
    expect(md).toContain('**Checks:** ✗ npm test: 2 failed · ✓ npm test: passed');
  });

  it('leaves a section out when it has nothing to say', () => {
    const quiet = toMarkdown(
      modelOf([
        shortTurn({ agentId: 'a', turnId: 'q', agentName: 'Q', start: DAY, prompt: 'nothing' }),
      ]),
    );
    expect(quiet).not.toContain('**Checks:**');
    expect(quiet).not.toContain('**Decisions:**');
  });

  it('embeds only the flowchart that fits and says so', () => {
    const big = modelOf(
      Array.from({ length: 60 }, (_, i) => richTurn({ turnId: `t${i}`, start: DAY + i * 600_000 })),
    );
    const text = toMarkdown(big);
    expect(text).toMatch(/The flowchart shows the first \d+ of 60 turns/);
    expect(text.match(/^### /gm)).toHaveLength(60);
  });

  it.each(TRICKY)('cannot be changed by the prompt %#', (prompt) => {
    const text = toMarkdown(modelOf([richTurn({ prompt })]));
    const asked = text.split('\n').find((l) => l.startsWith('**Asked:**')) as string;
    expect(asked).not.toMatch(/<(?!br)/);
    expect(asked).not.toMatch(/(^|[^\\])\[[^\]]*\]\(/);
    expect(asked.includes('\n')).toBe(false);
    // no line of the report became a heading, a table row or a list item because of the prompt
    expect(
      text.split('\n').filter((l) => /^(#{1,3} |\| |- )/.test(l) && /evil|Heading|\| a \|/.test(l)),
    ).toEqual([]);
  });

  it('says it was not written by an AI and names what it holds', () => {
    expect(md).toContain('No file contents and no replies');
  });
});

describe('SVG flowchart', () => {
  const model = modelOf([
    richTurn(),
    shortTurn({
      agentId: 'agent-2',
      turnId: 'b',
      agentName: 'Sam',
      start: DAY + 3600_000,
      prompt: 'review',
    }),
  ]);

  it('is well formed and holds no script, link or image', () => {
    for (const theme of ['light', 'dark', 'auto'] as const) {
      const svg = drawSvg(model, layoutFlow(model, { chrome: true }), {
        theme,
        background: true,
        heading: headingOf(model),
      });
      expect(svgProblems(svg)).toEqual([]);
    }
    expect(drawSvg(model, layoutFlow(model), { theme: 'auto', background: false })).toContain(
      'prefers-color-scheme: dark',
    );
    expect(drawSvg(model, layoutFlow(model), { theme: 'light', background: false })).not.toContain(
      'prefers-color-scheme',
    );
  });

  it.each(TRICKY)('is well formed for the prompt %#', (prompt) => {
    const m = modelOf([richTurn({ prompt })]);
    const svg = drawSvg(m, layoutFlow(m), { theme: 'auto', background: false });
    expect(svgProblems(svg)).toEqual([]);
  });

  it('places every box inside the picture without overlap', () => {
    const layout = layoutFlow(model, { chrome: true });
    const nodes = layout.cards.flatMap((c) => c.nodes);
    expect(nodes.length).toBeGreaterThan(10);
    for (const n of nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.x + n.w).toBeLessThanOrEqual(layout.width);
      expect(n.y + n.h).toBeLessThanOrEqual(layout.height);
    }
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i]!;
        const b = nodes[j]!;
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart, `${a.lines[0]} / ${b.lines[0]}`).toBe(true);
      }
    for (const c of layout.cards)
      for (const n of c.nodes) {
        expect(n.x).toBeGreaterThanOrEqual(c.x);
        expect(n.x + n.w).toBeLessThanOrEqual(c.x + c.w);
        expect(n.y + n.h).toBeLessThanOrEqual(c.y + c.h);
      }
  });

  it('gives each agent a column and links a hand-off across them', () => {
    const a = shortTurn({
      agentId: 'agent-1',
      turnId: 'a',
      agentName: 'Maria',
      start: DAY,
      prompt: 'w',
      edits: ['src/api.ts'],
    });
    const b = shortTurn({
      agentId: 'agent-2',
      turnId: 'b',
      agentName: 'Sam',
      start: DAY + 900_000,
      prompt: 'r',
      reads: ['src/api.ts'],
    });
    const layout = layoutFlow(modelOf([a, b]));
    expect(layout.heads.map((h) => h.label)).toEqual(['Maria', 'Sam']);
    expect(layout.links).toHaveLength(1);
    expect(layout.cards[1]!.x).toBeGreaterThan(layout.cards[0]!.x + layout.cards[0]!.w);
  });

  it('limits the height for a huge scope and says how many turns it left out', () => {
    const big = modelOf(
      Array.from({ length: 40 }, (_, i) => richTurn({ turnId: `t${i}`, start: DAY + i * 600_000 })),
    );
    const layout = layoutFlow(big, { chrome: true, maxHeight: 4000 });
    expect(layout.height).toBeLessThanOrEqual(4000);
    expect(layout.shownTurns).toBeGreaterThanOrEqual(1);
    expect(layout.hiddenTurns).toBe(40 - layout.shownTurns);
    const svg = drawSvg(big, layout, { theme: 'light', background: true, heading: headingOf(big) });
    expect(svg).toContain(`showing the first ${layout.shownTurns} of 40 turns`);
    const plan = pngPlan(layout);
    expect(plan.width).toBeLessThanOrEqual(4096);
    expect(plan.height).toBeLessThanOrEqual(4096);
    expect(plan.scale).toBeGreaterThan(0.9);
  });

  it('draws many turns as compact cards: one summary node each, still linked and inside the picture', () => {
    const many = Array.from({ length: 9 }, (_, i) =>
      i % 3 === 2
        ? shortTurn({
            agentId: 'agent-2',
            turnId: `s${i}`,
            agentName: 'Sam',
            start: DAY + i * 3_600_000,
            prompt: `read ${i}`,
            reads: ['src/api.ts'],
          })
        : richTurn({ turnId: `t${i}`, start: DAY + i * 3_600_000 }),
    );
    const m = modelOf(many);
    const compact = layoutFlow(m);
    const full = layoutFlow(m, { compact: false });
    expect(compact.height).toBeLessThan(full.height * 0.6);
    expect(compact.links).toEqual([]);
    for (const card of compact.cards) {
      const did = card.nodes.filter((n) => n.caption === 'Did');
      expect(did.length).toBeLessThanOrEqual(1);
      for (const n of card.nodes) expect(n.x + n.w).toBeLessThanOrEqual(card.x + card.w);
    }
    expect(layoutFlow(modelOf(many.slice(0, 3))).cards[0]!.nodes.length).toBeGreaterThan(5);
    expect(svgProblems(drawSvg(m, compact, { theme: 'light', background: true }))).toEqual([]);
  });

  it('turns into a data URL an image can show', () => {
    expect(
      svgDataUrl('<svg xmlns="http://www.w3.org/2000/svg"/>').startsWith(
        'data:image/svg+xml;charset=utf-8,',
      ),
    ).toBe(true);
  });
});

describe('HTML report', () => {
  const html = toHtml(
    modelOf([
      richTurn(),
      shortTurn({
        agentId: 'agent-2',
        turnId: 'b',
        agentName: 'Sam',
        start: DAY + 3600_000,
        prompt: 'review',
      }),
    ]),
  );

  it('is one offline file: no script, link, import, image or URL', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html.replace(/url\(#[\w-]+\)/g, '')).not.toMatch(
      /<script|<link|<img|<iframe|@import|url\(|\bsrc=|\bhref=|<[^>]*\son\w+=/i,
    );
    expect(html.replace('http://www.w3.org/2000/svg', '')).not.toMatch(/https?:\/\//);
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('Figtree');
    expect(html).toContain('<svg ');
    expect(html).toContain('<title>Crew history: Billing</title>');
  });

  it('holds the same facts as the Markdown', () => {
    for (const text of [
      'Ran tests ✗ 2 failed',
      'Approved: npm install left-pad (you)',
      'Denied: rm -rf build (you)',
      'Helper agent: Check how other pages redirect',
      'src/auth/session.ts',
    ])
      expect(html).toContain(text);
  });

  it.each(TRICKY)('escapes the prompt %#', (prompt) => {
    const out = toHtml(modelOf([richTurn({ prompt })]));
    expect(out).not.toContain('<script');
    expect(out).not.toMatch(/<img/i);
    expect(out).not.toMatch(/<[^>]*\sonerror=/i);
    expect(svgProblems(/<svg [\s\S]*<\/svg>/.exec(out)![0])).toEqual([]);
  });

  it('is calm about nothing to show', () => {
    expect(toHtml(modelOf([]))).toContain('Nothing was recorded for this range.');
  });
});

describe('privacy', () => {
  function leaky(): RunTurn {
    const s = new EventScript('agent-1', 'leak', DAY).start(
      'Deploy with API_KEY=hunter2hunter2 and token sk-abcdefghijklmnopqrstuvwx to https://user:pw12345@host.example/x',
    );
    s.tool(
      'Bash',
      'command',
      'curl -H "Authorization: Bearer abcdef123456" https://api.example/x?token=zzzzzz',
    );
    s.tool('Read', 'read', 'C:\\Users\\maria\\.ssh\\id_rsa');
    s.say('Here is the secret ghp_abcdefghijklmnopqrstuvwxyz0123 for you');
    s.push('turn_end', { reason: 'done' });
    const turn = record(s);
    // data stored before masking existed (or by an older build) must still come out masked
    turn.steps[0]!.input =
      'curl -H "Authorization: Bearer abcdef123456" --password hunter2hunter2 /srv/key.pem';
    turn.steps[0]!.label = 'Run curl -u admin:SuperSecret123456 api';
    turn.prompt = 'Deploy with API_KEY=hunter2hunter2 and token sk-abcdefghijklmnopqrstuvwx';
    return turn;
  }

  it('keeps secrets, file contents and the owner’s user name out of every output', () => {
    const model = buildExport([leaky()], ctx());
    const all = [
      toMermaid(model),
      toMarkdown(model),
      toHtml(model),
      drawSvg(model, layoutFlow(model), { theme: 'light', background: true }),
    ].join('\n');
    for (const secret of [
      'hunter2hunter2',
      'sk-abcdefghijklmnopqrstuvwx',
      'abcdef123456',
      'pw12345',
      'zzzzzz',
      'ghp_abcdef',
      'SuperSecret123456',
    ])
      expect(all, secret).not.toContain(secret);
    expect(all).not.toContain('maria');
    expect(all).toContain('***');
  });

  it('never carries a reply unless asked, in any output', () => {
    const model = buildExport([richTurn()], ctx());
    const all = [toMermaid(model), toMarkdown(model), toHtml(model)].join('\n');
    expect(all).not.toContain('flaky test');
    const withReplies = buildExport([richTurn()], ctx(), { includeReplies: true });
    expect(toMarkdown(withReplies)).toContain('**Reply (preview):**');
    expect(toHtml(withReplies)).toContain('Reply (preview)');
    expect(toMarkdown(withReplies)).toContain('short reply previews');
  });

  it('masks a reply preview that was stored unmasked', () => {
    const turn = richTurn();
    for (const s of turn.steps)
      if (s.type === 'message') s.label = 'Use sk-abcdefghijklmnopqrstuvwx now';
    const model = buildExport([turn], ctx(), { includeReplies: true });
    expect(toMarkdown(model)).not.toContain('sk-abcdefghijklmnopqrstuvwx');
  });
});
