import { describe, expect, it } from 'vitest';
import { approvalDetail, clipDetail, DETAIL_MAX } from './detail';

describe('approvalDetail', () => {
  it('Write shows the content, with how long it is', () => {
    const detail = approvalDetail('Write', { file_path: 'a.ts', content: 'export const a = 1;\n' });
    expect(detail).toContain('Writes 20 characters');
    expect(detail).toContain('export const a = 1;');
    expect(approvalDetail('Write', { file_path: 'a.ts', content: '' })).toBe('An empty file');
  });

  it('Edit shows the old and the new text', () => {
    const detail = approvalDetail('Edit', {
      file_path: 'a.ts',
      old_string: 'const a = 1;',
      new_string: 'const a = 2;',
    })!;
    expect(detail).toMatch(/^Replace\nconst a = 1;\n\nwith\nconst a = 2;$/);
    expect(approvalDetail('Edit', { old_string: 'x', new_string: 'y', replace_all: true })).toMatch(
      /^Replace every match of/,
    );
  });

  it('MultiEdit shows each change, and says how many are left out', () => {
    const edits = Array.from({ length: 7 }, (_, i) => ({
      old_string: `o${i}`,
      new_string: `n${i}`,
    }));
    const detail = approvalDetail('MultiEdit', { file_path: 'a.ts', edits })!;
    expect(detail).toContain('Change 1 of 7');
    expect(detail).toContain('Change 5 of 7');
    expect(detail).not.toContain('Change 6 of 7');
    expect(detail).toContain('2 more changes not shown');
  });

  it('NotebookEdit shows the cell and its new source', () => {
    const detail = approvalDetail('NotebookEdit', {
      notebook_path: 'n.ipynb',
      cell_id: 'c3',
      cell_type: 'code',
      new_source: 'print(1)',
    })!;
    expect(detail).toMatch(/^Replace code cell c3:\nprint\(1\)$/);
    expect(approvalDetail('NotebookEdit', { edit_mode: 'delete', cell_id: 'c3' })).toBe(
      'Delete cell c3',
    );
  });

  it('a tool Crew does not know shows its input, which has no other place on the card', () => {
    const detail = approvalDetail('mcp__tracker__create_issue', {
      title: 'Fix the login',
      labels: ['bug'],
    })!;
    expect(detail).toContain('"title": "Fix the login"');
    expect(detail).toContain('"labels"');
    expect(approvalDetail('mcp__x__ping', {})).toBe('It sent no details.');
  });

  it('a request that the one-line target already says has no detail', () => {
    for (const [tool, input] of [
      ['Bash', { command: 'npm test' }],
      ['PowerShell', { command: 'ls' }],
      ['Read', { file_path: 'a.ts' }],
      ['WebFetch', { url: 'https://example.com' }],
      ['WebSearch', { query: 'x' }],
      ['Agent', { description: 'look around' }],
    ] as const) {
      expect(approvalDetail(tool, input), tool).toBeUndefined();
    }
  });

  it('hides secrets the way the log does', () => {
    const detail = approvalDetail('Write', {
      file_path: '.env',
      content: 'API_KEY=sk-ant-abcdefghijklmnop1234\nPORT=3000\nauthorization: Bearer abcdef123456',
    })!;
    expect(detail).not.toContain('abcdefghijklmnop1234');
    expect(detail).not.toContain('abcdef123456');
    expect(detail).toContain('PORT=3000');
    const mcp = approvalDetail('mcp__x__call', { password: 'hunter2hunter2', note: 'hi' })!;
    expect(mcp).not.toContain('hunter2');
    expect(mcp).toContain('"note": "hi"');
  });

  it('cuts a huge file to a card-sized text and says how much is not shown', () => {
    const detail = approvalDetail('Write', {
      file_path: 'big.txt',
      content: 'line\n'.repeat(200_000),
    })!;
    expect(detail.length).toBeLessThanOrEqual(DETAIL_MAX);
    expect(detail).toMatch(/more characters not shown$/);
    const edit = approvalDetail('Edit', {
      old_string: 'a '.repeat(50_000),
      new_string: 'b '.repeat(50_000),
    })!;
    expect(edit.length).toBeLessThanOrEqual(DETAIL_MAX);
    expect(edit).toContain('with\n'); // the second half still shows
    expect(clipDetail('short')).toBe('short');
  });

  it('never throws on odd input', () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(approvalDetail('mcp__x__y', loop)).toBeUndefined();
    expect(approvalDetail('Write', null)).toBeUndefined();
    expect(approvalDetail('Edit', { old_string: 5 })).toBeUndefined();
    expect(approvalDetail('MultiEdit', { edits: 'no' })).toBeUndefined();
  });
});
