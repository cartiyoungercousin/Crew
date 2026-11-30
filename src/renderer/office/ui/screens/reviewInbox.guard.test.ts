// static guard for the Review desk and Task inbox UI: it reads like
// src/main/agents/zeroAppAiCalls.test.ts

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

const FILES = [
  'ReviewDeskPanel.tsx',
  'ReviewActions.tsx',
  'ReviewDiffView.tsx',
  'TaskInboxPanel.tsx',
  'TaskCard.tsx',
  'ActionNote.tsx',
  'taskDnd.ts',
  'taskAssignDraft.ts',
  'taskLogic.ts',
  'reviewText.ts',
  'diffModel.ts',
  'useNow.ts',
];

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

const sources = new Map(FILES.map((f) => [f, strip(readFileSync(join(here, f), 'utf8'))]));
const all = [...sources.values()].join('\n');

const ALLOWED = new Set([
  'listReviews',
  'onReviewsChanged',
  'getReviewDiff',
  'acceptReview',
  'mergeWorktree',
  'sendBackReview',
  'discardReview',
  'previewRewind',
  'createTask',
  'updateTask',
  'deleteTask',
  'assignTask',
]);

const calls = (name: string): number =>
  (all.match(new RegExp(`window\\.crew\\s*\\.\\s*${name}\\b`, 'g')) ?? []).length;

describe('Review desk and Task inbox: the window.crew calls', () => {
  it('reads the files it guards', () => {
    for (const [file, text] of sources) expect(text.length, file).toBeGreaterThan(20);
  });

  it('only calls the methods it was meant to', () => {
    const used = new Set([...all.matchAll(/window\.crew\s*\.\s*(\w+)/g)].map((m) => m[1]!));
    expect([...used].filter((name) => !ALLOWED.has(name))).toEqual([]);
    // no other way to reach the bridge (a destructured or aliased window.crew)
    const bare = (all.match(/window\.crew\b/g) ?? []).length;
    const withMethod = (all.match(/window\.crew\s*\.\s*\w+/g) ?? []).length;
    expect(bare).toBe(withMethod);
  });

  it('uses every call it needs', () => {
    for (const name of [
      'getReviewDiff',
      'acceptReview',
      'mergeWorktree',
      'sendBackReview',
      'discardReview',
      'previewRewind',
      'createTask',
      'updateTask',
      'deleteTask',
      'assignTask',
    ]) {
      expect(calls(name), name).toBeGreaterThan(0);
    }
  });

  it('sends back and assigns from exactly one place each', () => {
    expect(calls('sendBackReview')).toBe(1);
    expect(calls('assignTask')).toBe(1);
  });

  it('never starts or mints a turn itself', () => {
    for (const [file, text] of sources) {
      expect(
        text.match(
          /sendMessage|startHandoff|broadcastMessage|mintTicket|startTurn|startWorkflow|runWorkflow|stopAgent/g,
        ) ?? [],
        file,
      ).toEqual([]);
    }
  });

  it('the drop handler only opens the confirm; it never calls main', () => {
    expect(sources.get('taskDnd.ts')).not.toMatch(/window\.crew/);
    expect(sources.get('taskDnd.ts')).toMatch(/openTaskAssign\(/);
  });
});

function enclosingHandler(source: string, index: number): string | null {
  const head = source.slice(0, index);
  const found = [...head.matchAll(/const (\w+) = (?:async )?\(\) =>/g)];
  return found.length > 0 ? found[found.length - 1]![1]! : null;
}

function callSites(name: string): { file: string; handler: string | null }[] {
  const out: { file: string; handler: string | null }[] = [];
  for (const [file, text] of sources) {
    for (const m of text.matchAll(new RegExp(`window\\.crew\\s*\\.\\s*${name}\\b`, 'g'))) {
      out.push({ file, handler: enclosingHandler(text, m.index) });
    }
  }
  return out;
}

function onlyFromButton(file: string, handler: string): void {
  const text = sources.get(file)!;
  const refs = [...text.matchAll(new RegExp(`\\b${handler}\\b`, 'g'))].length;
  const clicks = [...text.matchAll(new RegExp(`onClick=\\{[^}]*\\b${handler}\\b`, 'g'))].length;
  expect(clicks, `${handler} is wired to an onClick`).toBeGreaterThan(0);
  // its definition plus its onClick uses, and nothing else (no other function calls it)
  expect(refs, `${handler} is only referenced by its definition and onClick`).toBe(clicks + 1);
}

describe('changing calls sit behind a button', () => {
  const expectations: [string, string[]][] = [
    ['discardReview', ['confirmDiscard']],
    ['mergeWorktree', ['confirmMerge']],
    ['acceptReview', ['acceptPlain', 'confirmCommit']],
    ['sendBackReview', ['confirmSendBack']],
    ['assignTask', ['confirmAssign']],
  ];

  for (const [method, handlers] of expectations) {
    it(`${method} is inside ${handlers.join(' or ')}`, () => {
      const sites = callSites(method);
      expect(sites.length).toBeGreaterThan(0);
      for (const site of sites) {
        expect(handlers, `${method} in ${site.file}`).toContain(site.handler);
        onlyFromButton(site.file, site.handler!);
      }
    });
  }

  it('acceptReview is called once plainly (no commit) and once with a commit', () => {
    const text = sources.get('ReviewActions.tsx')!;
    expect(calls('acceptReview')).toBe(2);
    expect(text).toMatch(/acceptReview\(\{ reviewId: review\.id \}\)/);
    expect(text).toMatch(/commit: \{ message: commitMessage \}/);
  });

  it('a commit goes through the confirm step first', () => {
    const text = sources.get('ReviewActions.tsx')!;
    // the Accept button opens the confirm (go("commit")) when the box is ticked, it never commits
    // itself
    expect(text).toMatch(/commitChecked \? go\('commit'\) : void acceptPlain\(\)/);
  });

  it('the discard confirm button stays disabled until the preview has loaded', () => {
    const text = sources.get('ReviewActions.tsx')!;
    expect(text).toMatch(/preview\.kind === 'loading' \|\| preview\.kind === 'failed'/);
    expect(calls('previewRewind')).toBe(1);
  });
});
