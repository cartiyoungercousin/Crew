import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..', '..', '..');

function strip(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const FILES = [
  'src/shared/animationReactions.ts',
  'src/renderer/office/character/reactionClips.ts',
  'src/renderer/office/character/reactionPlayback.ts',
  'src/renderer/office/character/reactionDirector.ts',
  'src/renderer/office/character/animal/animalReactions.ts',
];

const sources = FILES.map((name) => ({
  name,
  code: strip(readFileSync(join(root, name), 'utf8')),
}));

const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  { name: 'the preload API object', pattern: /\bwindow\.crew\b|\bcrewApi\b/ },
  { name: 'Electron IPC', pattern: /\bipcRenderer\b|\bipcMain\b|\binvoke\s*\(/ },
  {
    name: 'a call that starts or steers a turn',
    pattern:
      /\b(sendMessage|broadcastMessage|startWorkflow|startHandoff|answerApproval|assignTask|sendBackReview|decideWorkflowGate|retryWorkflowStep|editRetryWorkflowStep|topUpWorkflowRun|armWorkflow|createAgent|addAgent|respawn\w*|runTurn|startTurn|interrupt\w*|stopAgent|setPermission\w*|handoffArrived)\b/,
  },
  {
    name: 'the network or a process',
    pattern: /\bfetch\s*\(|\bXMLHttpRequest\b|\bchild_process\b|\bWebSocket\b/,
  },
  { name: 'a model call', pattern: /anthropic|\bclaude\b|\bopenai\b/i },
  { name: 'main process code', pattern: /from ['"][./]*(?:src\/)?main\// },
];

describe('event reactions start nothing (zero-AI static guard)', () => {
  it('scans the shared rules, the clips, the playback, the director and the animal forms', () => {
    expect(sources.every((s) => s.code.length > 200)).toBe(true);
  });

  for (const { name, pattern } of FORBIDDEN) {
    it(`no reaction code uses ${name}`, () => {
      expect(sources.filter((s) => pattern.test(s.code)).map((s) => s.name)).toEqual([]);
    });
  }

  it('the hand-over high-five asks the director; it sends nothing itself beyond what the animation already did', () => {
    const animator = strip(
      readFileSync(join(root, 'src/renderer/office/handoff/HandoffAnimator.ts'), 'utf8'),
    );
    // the one `arrived` call (the existing acknowledgement) and the optional high-five hook
    expect(animator).not.toMatch(/ipcRenderer|invoke\s*\(|fetch\s*\(/);
    expect(animator).not.toMatch(/window\.crew/);
  });
});
