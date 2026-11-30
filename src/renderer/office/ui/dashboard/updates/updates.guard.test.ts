import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const rendererRoot = join(here, '..', '..', '..', '..');
const srcRoot = join(rendererRoot, '..');

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

const FILES = readdirSync(here).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f));
const sources = new Map(FILES.map((f) => [f, strip(readFileSync(join(here, f), 'utf8'))]));
const all = [...sources.values()].join('\n');
const read = (path: string): string => strip(readFileSync(path, 'utf8'));

describe('the update board: what it may ask main', () => {
  it('guards the files it means to (so an empty list is not a vacuous pass)', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(9);
    for (const [file, text] of sources) expect(text.length, file).toBeGreaterThan(20);
    for (const name of ['UpdateBoard.tsx', 'UpdateRow.tsx', 'updatesActions.ts', 'updatesData.ts'])
      expect(sources.has(name), name).toBe(true);
  });

  it('calls only listRuns on window.crew, and only updatesActions.ts touches it', () => {
    const used = new Set([...all.matchAll(/\bwindow\.crew\s*\??\.\s*(\w+)/g)].map((m) => m[1]!));
    expect([...used]).toEqual(['listRuns']);
    for (const [file, text] of sources) {
      if (file === 'updatesActions.ts') continue;
      expect(text, `${file} must not touch window.crew`).not.toMatch(/\bwindow\.crew\b/);
    }
    expect(sources.get('updatesActions.ts')!.match(/window\.crew\.listRuns\(/g)).toHaveLength(1);
    expect(all).not.toMatch(
      /window\s*\[|\bcrew\s*\[|=\s*window\.crew\s*[;,)]|\{[^}]*\}\s*=\s*window\.crew|ipcRenderer/,
    );
  });

  it('never answers an approval, stops, starts a turn, sends, hands off or changes anything', () => {
    for (const [file, text] of sources) {
      expect(text, file).not.toMatch(
        /answerApproval|stopAgent|sendMessage|broadcastMessage|startHandoff|startWorkflow|retryWorkflowStep|mintTicket|mintArmedTicket|startTurn|assignTask|createTask|updateTask|deleteTask|acceptReview|discardReview|sendBackReview|mergeWorktree|removeWorktree|saveGuardRule|rewind\(|createAgent|removeAgent|updateAgent|createProject|clearRunHistory|always_allow|allow_once|\bdeny\b/,
      );
    }
  });

  it('has no network, no process, no model SDK, no timer that could start anything', () => {
    expect(all).not.toMatch(
      /\bfetch\s*\(|XMLHttpRequest|WebSocket|child_process|\bspawn\b|@anthropic-ai|anthropic\.com/,
    );
  });

  it('a line only opens something to look at: the Run view, the Review desk or the chat', () => {
    const board = sources.get('UpdateBoard.tsx')!;
    expect(board).toMatch(/openRunView\(\{ agentId: t\.agentId, turnId: t\.turnId \}\)/);
    expect(board).toMatch(/openScreen\('reviews', \{ reviewId: t\.reviewId \}\)/);
    expect(board).toMatch(/onOpenChat\(t\.agentId\)/);
    // these three are the only things `activate` does
    const activate = board.slice(
      board.indexOf('const activate'),
      board.indexOf('// ---- the keyboard'),
    );
    expect([...activate.matchAll(/\b(open\w+|onOpenChat)\(/g)].map((m) => m[1]).sort()).toEqual([
      'onOpenChat',
      'openRunView',
      'openScreen',
    ]);
  });

  it('writes no setting but its own tab, in the window only', () => {
    expect(all).not.toMatch(/settingsStore|setSetting|\.set\(\s*'/);
    const state = sources.get('boardState.ts')!;
    expect([...state.matchAll(/localStorage\.(set|get)Item\(/g)]).toHaveLength(2);
  });
});

describe('the models are pure', () => {
  for (const name of ['updateBoard.ts', 'tokenStats.ts']) {
    it(`${name} has no clock, no DOM, no window, no timers, no network`, () => {
      const text = read(join(srcRoot, 'shared', name));
      expect(text).not.toMatch(
        /Date\.now|new Date\(\)|window\.|document\.|setTimeout|setInterval|requestAnimationFrame|fetch\(|process\.|require\(|from '\.\.\/renderer|from '\.\.\/main/,
      );
    });
  }

  it('the recorder extras are folded from the turn alone', () => {
    const text = read(join(srcRoot, 'shared', 'runRecord.ts'));
    expect(text).not.toMatch(/Date\.now|window\.|document\.|setTimeout|setInterval|fetch\(/);
  });
});

describe('the hover card strip and the run links stay read only', () => {
  it('the overlay strip and its hook call nothing on window.crew', () => {
    const strip1 = read(join(rendererRoot, 'overlay', 'monitor', 'RecentUpdates.tsx'));
    expect(strip1).not.toMatch(/window\.crew|answerApproval|stopAgent|sendMessage/);
    expect(strip1).not.toMatch(/onClick|<button/);
    expect(sources.get('agentRecent.ts')!).not.toMatch(/window\.crew/);
  });

  it('the Dashboard row and detail only open the Run view and its history', () => {
    const dash = join(here, '..');
    const row = read(join(dash, 'AgentRow.tsx'));
    const detail = read(join(dash, 'AgentDetail.tsx'));
    expect(row.match(/openRunView\(/g)).toHaveLength(1);
    expect(detail.match(/openRunView\(/g)).toHaveLength(1);
    expect(detail.match(/openRunHistory\(/g)).toHaveLength(1);
    for (const text of [row, detail]) {
      expect(text).not.toMatch(/window\.crew\.(?!x)/);
    }
  });

  it('the Run view header only reads the usage the turn recorded', () => {
    const text = read(join(rendererRoot, 'office', 'ui', 'runview', 'RunFlowView.tsx'));
    expect(text).toMatch(/usageLine\(turn\)/);
    expect(text).not.toMatch(/window\.crew\.(?!getRun|listRuns)/);
  });
});
