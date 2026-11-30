import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

// The scans below read every renderer file; under a busy full-suite run that takes longer than 5 s
vi.setConfig({ testTimeout: 60_000 });

const here = dirname(fileURLToPath(import.meta.url));
const rendererDir = join(here, '..', '..');
const sharedDir = join(here, '..', '..', '..', 'shared');

const cache = new Map<string, string>();
const read = (path: string): string => {
  let text = cache.get(path);
  if (text === undefined) cache.set(path, (text = readFileSync(path, 'utf8')));
  return text;
};
const ui = (name: string) => join(here, name);

const listed = new Map<string, string[]>();
function sources(dir: string): string[] {
  const hit = listed.get(dir);
  if (hit) return hit;
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(path);
  }
  return out;
}

const BOARD_DRAWING = [
  ui('WorkflowBoardCanvas.tsx'),
  ui('WorkflowBoardCards.tsx'),
  ui('WorkflowBoardTray.tsx'),
  ui('WorkflowReplayBar.tsx'),
  ui('AlarmClock.tsx'),
  ui('AgentSticker.tsx'),
  ui('BoardFlourish.tsx'),
  ui('WorkflowOutlineEditor.tsx'),
  ui('WorkflowStepForm.tsx'),
  ui('WorkflowTriggerEditor.tsx'),
  ui('workflowKinds.ts'),
  join(here, '..', 'scene', 'whiteboardFx.ts'),
  join(here, '..', 'scene', 'alarmClockDraw.ts'),
  join(sharedDir, 'workflowBoardLayout.ts'),
  join(sharedDir, 'workflowEditorModel.ts'),
  join(sharedDir, 'workflowRunTrail.ts'),
  join(sharedDir, 'workflowRunTimeline.ts'),
  join(sharedDir, 'workflowAlarm.ts'),
  join(sharedDir, 'workflowTriggerOptions.ts'),
];

const TURN_CALLS = [
  'startWorkflow',
  'retryWorkflowStep',
  'editRetryWorkflowStep',
  'topUpWorkflowRun',
  'sendMessage',
  'assignTask',
  'sendBackReview',
  'broadcastMessage',
  'startHandoff',
];

const callsIn = (text: string): string[] =>
  [...text.matchAll(/window\.crew\s*\.\s*([A-Za-z]+)/g)].map((m) => m[1]!);

describe('the whiteboard board cannot mint tickets', () => {
  it('finds the files', () => {
    for (const file of BOARD_DRAWING) expect(read(file).length, file).toBeGreaterThan(100);
  });

  it('the files that draw and edit the board never touch the main process', () => {
    for (const file of BOARD_DRAWING) {
      const text = read(file);
      expect(callsIn(text), relative(rendererDir, file)).toEqual([]);
      expect(text, relative(rendererDir, file)).not.toMatch(
        /ipcRenderer|from '\.\.\/\.\.\/\.\.\/main/,
      );
    }
  });

  it('no renderer file knows how to mint a ticket or start a turn', () => {
    for (const file of sources(rendererDir)) {
      const text = read(file);
      expect(text, relative(rendererDir, file)).not.toMatch(
        /mintTicket|mintArmedTicket|\.startTurn\(/,
      );
    }
  });

  it('the shared editor model and the board layout are pure: no Node, DOM or clock', () => {
    for (const file of BOARD_DRAWING.filter(
      (f) => f.includes(`${sharedDir}`) || f.endsWith('workflowEditorModel.ts'),
    )) {
      const text = read(file);
      expect(text, file).not.toMatch(
        /from 'node:|from 'electron'|document\.|window\.|Date\.now|Math\.random|performance\./,
      );
    }
  });

  it('only the run dialog starts a run, and only the run controls and gates spend turns on a retry or a top-up', () => {
    const starts: string[] = [];
    const others: Record<string, string[]> = {};
    for (const file of sources(rendererDir)) {
      const text = read(file);
      const name = relative(rendererDir, file).replace(/\\/g, '/');
      for (const call of callsIn(text)) {
        if (call === 'startWorkflow') starts.push(name);
        else if (TURN_CALLS.includes(call)) (others[call] ??= []).push(name);
      }
    }
    expect([...new Set(starts)]).toEqual(['office/ui/WorkflowRunDialog.tsx']);
    expect([...new Set(others['retryWorkflowStep'] ?? [])]).toEqual([
      'office/ui/WorkflowRunControls.tsx',
    ]);
    expect([...new Set(others['editRetryWorkflowStep'] ?? [])]).toEqual([
      'office/ui/WorkflowRunControls.tsx',
    ]);
    expect([...new Set(others['topUpWorkflowRun'] ?? [])]).toEqual(['office/ui/WorkflowGate.tsx']);
  });

  it('the board and its host call only these main-process functions, none of which starts a turn by itself', () => {
    const files = [
      ui('WorkflowBoard.tsx'),
      ui('WorkflowBoardView.tsx'),
      ui('WorkflowBoardOverview.tsx'),
      ui('WorkflowGallery.tsx'),
      ui('WorkflowRunHistory.tsx'),
      ui('WorkflowRunPanel.tsx'),
      ui('workflowSession.ts'),
      ui('workflowEffects.ts'),
      ui('workflowBoardState.ts'),
    ];
    const calls = new Set<string>();
    for (const file of files) for (const call of callsIn(read(file))) calls.add(call);
    expect([...calls].sort()).toEqual(
      [
        'getWorkflowReplay',
        'installWorkflowTemplate',
        'listWorkflowHistory',
        'pauseAllWorkflows',
        'rearmAllWorkflows',
        'saveWorkflow',
        'stopAllWorkflows',
      ].sort(),
    );
    for (const call of calls) expect(TURN_CALLS, call).not.toContain(call);
  });

  it('a replay reads recorded events and nothing else: no run control, no gate, no arming', () => {
    const view = read(ui('WorkflowBoardView.tsx'));
    const bar = read(ui('WorkflowReplayBar.tsx'));
    expect(callsIn(bar)).toEqual([]);
    expect(callsIn(view).filter((c) => c !== 'getWorkflowReplay')).toEqual([]);
    expect(view).toMatch(/getWorkflowReplay/);
    expect(read(join(sharedDir, 'workflowHistory.ts'))).toMatch(/turnsToReplay: 0/);
  });

  it('the editors always show the gate in front of a git step, and never offer reply text as a condition', () => {
    const form = read(ui('WorkflowStepForm.tsx'));
    expect(form).toMatch(/Always behind your gate/);
    const fields = read(ui('WorkflowFields.tsx'));
    expect(fields).toMatch(/Never what\s+an\s+agent\s+said/);
    expect(fields).not.toMatch(/value=\{['"]reply['"]\}|fact: 'reply'/);
  });
});
