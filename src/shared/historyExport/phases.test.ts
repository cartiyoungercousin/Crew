import { describe, expect, it } from 'vitest';
import { EventScript } from '../runFixture';
import { condenseTurn, tallyTitle } from './phases';
import { DAY, record, richTurn } from './exportFixture';

const ROOT = 'C:\\Users\\maria\\code\\billing';

const titles = (turn: ReturnType<typeof richTurn>) => condenseTurn(turn, ROOT).map((p) => p.title);

describe('condensing a turn into phases', () => {
  it('folds reads and searches, lists edits, and keeps tests, approvals and helpers apart', () => {
    expect(titles(richTurn())).toEqual([
      'Read 6 files, 3 searches',
      'Edited session.ts, session.test.ts, login.tsx (+1 more)',
      'Ran tests ✗ 2 failed',
      'Approved: npm install left-pad (you)',
      'Denied: rm -rf build (you)',
      'Helper agent: Check how other pages redirect',
      'Ran tests ✓ passed',
    ]);
  });

  it('gives a helper its own branch of phases and tones every phase', () => {
    const phases = condenseTurn(richTurn(), ROOT);
    const helper = phases.find((p) => p.kind === 'helper');
    expect(helper?.children?.map((c) => c.title)).toEqual([
      'Read home.tsx',
      'Fetched developer.mozilla.org/en-US/docs/Web/API/Location/href',
    ]);
    expect(phases.map((p) => p.tone)).toEqual([
      'ok',
      'ok',
      'failed',
      'approval',
      'approval',
      'helper',
      'ok',
    ]);
  });

  it('shows paths relative to the project and drops a URL query', () => {
    const phases = condenseTurn(richTurn(), ROOT);
    expect(phases[0]?.reads[1]).toBe('src/auth/session.ts');
    expect(phases[1]?.writes).toEqual([
      'src/auth/session.ts',
      'tests/session.test.ts',
      'src/auth/login.tsx',
      'src/ui/theme.css',
    ]);
    expect(JSON.stringify(phases)).not.toContain('utm=1');
    expect(JSON.stringify(phases)).not.toContain('maria');
  });

  it('names a single read, a single search and a single command by what they were', () => {
    const s = new EventScript('a', 't', DAY).start('x');
    s.tool('Read', 'read', `${ROOT}\\src\\a.ts`);
    s.tool('Bash', 'command', 'npm run build');
    s.tool('Grep', 'read', 'TODO');
    s.push('turn_end', { reason: 'done' });
    expect(titles(record(s))).toEqual(['Read a.ts', 'Ran npm run build', 'Searched for "TODO"']);
  });

  it('counts a file read twice once, and merges consecutive commands', () => {
    const s = new EventScript('a', 't', DAY).start('x');
    for (const f of ['a.ts', 'a.ts', 'b.ts']) s.tool('Read', 'read', f);
    s.tool('Bash', 'command', 'git status');
    s.tool('Bash', 'command', 'git diff');
    s.push('turn_end', { reason: 'done' });
    const phases = condenseTurn(record(s), null);
    expect(phases.map((p) => p.title)).toEqual(['Read 2 files', 'Ran 2 commands']);
    expect(phases[1]?.detail).toBe('git status · git diff');
  });

  it('keeps a failed step apart, with its first error line', () => {
    const s = new EventScript('a', 't', DAY).start('x');
    s.tool('Bash', 'command', 'npm run build', { ok: false, error: 'Exit code 2\nTS2304: x' });
    s.tool('Edit', 'edit', 'src/a.ts', { ok: false, error: 'file changed on disk' });
    s.push('turn_end', { reason: 'error' });
    const phases = condenseTurn(record(s), null);
    expect(phases.map((p) => p.title)).toEqual(['Ran npm run build ✗ exit 2', 'Edit failed: a.ts']);
    expect(phases[0]?.detail).toBe('TS2304: x');
    expect(phases.every((p) => p.tone === 'failed')).toBe(true);
  });

  it('folds a very long turn: plain runs merge, what mattered stays, the rest is cut with "+N more"', () => {
    const s = new EventScript('a', 't', DAY).start('x');
    for (let i = 0; i < 60; i++) {
      s.tool('Read', 'read', `f${i}.ts`);
      s.tool('Edit', 'edit', `g${i}.ts`);
      if (i % 10 === 5) s.tool('Bash', 'command', 'npm test', { ok: false, error: 'x' });
    }
    s.push('turn_end', { reason: 'done' });
    const turn = record(s);
    const folded = condenseTurn(turn, null, 12);
    expect(folded.length).toBeLessThanOrEqual(12);
    expect(folded.some((p) => p.kind === 'mixed')).toBe(true);
    expect(folded.filter((p) => p.tone === 'failed').length).toBeGreaterThan(0);
    const cut = condenseTurn(turn, null, 4);
    expect(cut.at(-1)?.title).toMatch(/^\+\d+ more phases$/);
    expect(cut).toHaveLength(4);
  });

  it('marks a step that never reported back in a finished turn', () => {
    const s = new EventScript('a', 't', DAY).start('x');
    s.begin('Bash', 'command', 'sleep 100');
    s.push('turn_end', { reason: 'stopped' });
    expect(titles(record(s))).toEqual(['Run sleep 100 (never finished)']);
  });

  it('folds the same test result or approval repeated in a row into one phase with a count', () => {
    const s = new EventScript('a', 't', DAY).start('x');
    for (let i = 0; i < 3; i++) {
      const id = s.tool('Bash', 'command', 'npm test', { output: 'Tests 4 passed (4)' });
      s.push('test_result', { toolUseId: id, command: 'npm test', passed: true });
    }
    for (let i = 0; i < 2; i++) {
      const a = s.ask('Edit', 'edit', 'src/a.ts', 'allow_once');
      s.begin('Edit', 'edit', 'src/a.ts', undefined, a.toolUseId);
      s.finish(a.toolUseId);
    }
    s.push('turn_end', { reason: 'done' });
    expect(titles(record(s))).toEqual(['Ran tests ✓ passed ×3', 'Approved: Edit a.ts (you) ×2']);
  });

  it('does not say a failure twice: an error mark right after the failed step is dropped, a lone one stays', () => {
    const s = new EventScript('a', 't', DAY).start('x');
    s.tool('Bash', 'command', 'npm run build', { ok: false, error: 'Exit code 2\nboom' });
    s.push('error', { message: 'boom' });
    s.tool('Read', 'read', 'a.ts');
    s.push('error', { message: 'the connection dropped' });
    s.push('turn_end', { reason: 'error' });
    expect(titles(record(s))).toEqual([
      'Ran npm run build ✗ exit 2',
      'Read a.ts',
      'Error: the connection dropped',
    ]);
  });

  it('says what a folded run held', () => {
    expect(
      tallyTitle({
        reads: ['a', 'b'],
        searches: 1,
        lists: 0,
        edits: ['c'],
        commands: 3,
        webs: 0,
        tools: 0,
      }),
    ).toBe('Read 2 files, 1 search, edited 1 file, ran 3 commands');
  });
});
