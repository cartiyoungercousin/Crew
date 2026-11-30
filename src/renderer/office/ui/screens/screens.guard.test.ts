import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ui = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Every non-test file of this change (paths relative to office/ui) */
const FILES = [
  'GuardRulesSettings.tsx',
  'guardText.ts',
  'RewindDialog.tsx',
  'rewindText.ts',
  'useSnapshots.ts',
  'WorktreeSection.tsx',
  'worktreeText.ts',
  'hireNotice.ts',
  'screens/CollisionCards.tsx',
  'screens/HireNotice.tsx',
  'screens/collisionText.ts',
  '../scene/GuardBubble.ts',
  '../character/bump.ts',
];

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

const read = (file: string): string => strip(readFileSync(join(ui, file), 'utf8'));
const sources = new Map(FILES.map((f) => [f, read(f)]));
const all = [...sources.values()].join('\n');

const ALLOWED = new Set([
  'listGuardRules',
  'saveGuardRule',
  'deleteGuardRule',
  'toggleGuardRule',
  'onGuardRulesChanged',
  'recentGuardBlocks',
  'listSnapshots',
  'onSnapshotsChanged',
  'previewRewind',
  'rewind',
  'listCollisions',
  'onCollisionsChanged',
  'dismissCollision',
  'pauseAgentForCollision',
  'handFileTo',
  'inspectProject',
  'listWorktrees',
  'removeWorktree',
  'onWorktreesChanged',
]);

const callsOf = (text: string, name: string): number =>
  (text.match(new RegExp(`window\\.crew\\s*\\.\\s*${name}\\b`, 'g')) ?? []).length;

describe('the small screens: the window.crew calls', () => {
  it('reads the files it guards', () => {
    for (const [file, text] of sources) expect(text.length, file).toBeGreaterThan(20);
  });

  it('only calls the methods it was meant to', () => {
    const used = new Set([...all.matchAll(/window\.crew\s*\.\s*(\w+)/g)].map((m) => m[1]!));
    expect([...used].filter((name) => !ALLOWED.has(name))).toEqual([]);
    // and does not reach the API some other way (an alias, a destructure, a bracket)
    expect(all).not.toMatch(
      /window\s*\[|\bcrew\s*\[|=\s*window\.crew\s*[;,)]|\{[^}]*\}\s*=\s*window\.crew/,
    );
  });

  it('never starts or sends anything', () => {
    for (const [file, text] of sources) {
      expect(text, file).not.toMatch(
        /sendMessage|startHandoff|broadcastMessage|mintTicket|startTurn|sendBackReview|assignTask|runWorkflow|startWorkflow|stopAgent|answerApproval/,
      );
    }
  });

  it('the hire form (the dialog, its form helpers and its folder hooks) only adds inspectProject and the explicit isolate flag', () => {
    const modal = read('NewAgentModal.tsx');
    const hook = read('useWorkspaceChoice.ts');
    const form = read('newAgentForm.ts');
    const used = new Set(
      [modal, hook, form].flatMap((t) =>
        [...t.matchAll(/window\.crew\s*\.\s*(\w+)/g)].map((m) => m[1]!),
      ),
    );
    expect([...used].sort()).toEqual(
      ['createAgent', 'defaultWorkspace', 'inspectProject', 'pickWorkspaceFolder'].sort(),
    );
    // the dialog hands the hook's explicit choice to the request; the hook sends it only while the
    // row is shown
    expect(modal).toMatch(/isolate:\s*ownBranch\.isolate/);
    expect(hook).toMatch(/row\.show\s*\?\s*on\s*:\s*undefined/);
    expect(form).toMatch(/isolate:\s*choices\.isolate/);
    for (const text of [modal, hook, form]) {
      expect(text).not.toMatch(/sendMessage|startHandoff|broadcastMessage|mintTicket|startTurn/);
    }
  });
});

function functionBody(text: string, name: string): string {
  const start = text.search(new RegExp(`const ${name} = async`));
  expect(start, `${name} is declared`).toBeGreaterThanOrEqual(0);
  const open = text.indexOf('{', text.indexOf('=>', start));
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error(`${name} is not closed`);
}

describe('destructive calls sit behind a confirm button', () => {
  it('rewind is called once, inside confirmRewind, which only the Rewind button reaches', () => {
    const dialog = sources.get('RewindDialog.tsx')!;
    expect(callsOf(all, 'rewind')).toBe(1);
    expect(callsOf(dialog, 'rewind')).toBe(1);
    expect(functionBody(dialog, 'confirmRewind')).toMatch(/window\.crew\.rewind\(/);
    // the declaration plus exactly one use, and that use is a click handler of a danger button
    const uses = [...dialog.matchAll(/confirmRewind/g)].length;
    expect(uses).toBe(2);
    expect(dialog).toMatch(
      /className="danger"[\s\S]{0,200}onClick=\{\(\) => void confirmRewind\(\)\}/,
    );
    // the function itself refuses to run without a picked point and a preview on screen
    expect(functionBody(dialog, 'confirmRewind')).toMatch(
      /if \(!picked \|\| !preview \|\| busy\) return;/,
    );
  });

  it('removeWorktree is called once, inside submitRemove, reached only from the two confirm buttons', () => {
    const section = sources.get('WorktreeSection.tsx')!;
    expect(callsOf(all, 'removeWorktree')).toBe(1);
    expect(functionBody(section, 'submitRemove')).toMatch(/window\.crew\.removeWorktree\(/);
    const uses = [...section.matchAll(/submitRemove\(/g)].length;
    expect(uses).toBe(2);
    const clicks = [...section.matchAll(/onClick=\{\(\) => void submitRemove\((true|false)\)\}/g)];
    expect(clicks.map((m) => m[1])).toEqual(['true', 'false']);
    // `force` is sent only from the "Throw away" step, after the dirty refusal
    expect(section).toMatch(/\{ force: true \}/);
    expect([...section.matchAll(/force:\s*true/g)]).toHaveLength(1);
    expect(section).toMatch(/result\.code === 'dirty' && !force/);
  });

  it('pausing an agent from a collision card is only reachable from its confirm button', () => {
    const cards = sources.get('screens/CollisionCards.tsx')!;
    expect(callsOf(cards, 'pauseAgentForCollision')).toBe(1);
    expect(cards).toMatch(
      /onClick=\{\(\) =>\s*void run\(\(id\) => window\.crew\.pauseAgentForCollision\(id, stopTarget\.id\)\)\s*\}/,
    );
    // the buttons that start the confirm only set state
    expect(cards).toMatch(/onClick=\{\(\) => setStopping\(id\)\}/);
  });

  it('deleting a guard rule goes through the inline confirm', () => {
    const settings = sources.get('GuardRulesSettings.tsx')!;
    expect(callsOf(settings, 'deleteGuardRule')).toBe(1);
    expect(settings).toMatch(/Delete this rule\?/);
    expect(settings).toMatch(/onClick=\{\(\) => void remove\(rule\)\}/);
    // the trash button only opens the confirm
    expect(settings).toMatch(/onDelete=\{\(\) => \{\s*setConfirmDelete\(rule\.id\);/);
  });
});

describe('the guard bubble and the bump never touch the app', () => {
  it('draw only: no window.crew at all', () => {
    expect(sources.get('../scene/GuardBubble.ts')!).not.toMatch(/window\.crew/);
    expect(sources.get('../character/bump.ts')!).not.toMatch(/window\.crew/);
  });
});
