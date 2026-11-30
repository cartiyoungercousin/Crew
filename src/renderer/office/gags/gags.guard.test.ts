import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function strip(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function gagSources(): { name: string; code: string }[] {
  return readdirSync(__dirname)
    .filter((n) => /\.(ts|tsx)$/.test(n) && !/\.test\.ts$|\.testutil\.ts$/.test(n))
    .map((n) => ({
      name: `office/gags/${n}`,
      code: strip(readFileSync(join(__dirname, n), 'utf8')),
    }));
}

const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  { name: 'the preload API object', pattern: /\bwindow\.crew\b|\bcrewApi\b/ },
  { name: 'Electron IPC', pattern: /\bipcRenderer\b|\bipcMain\b|\binvoke\s*\(/ },
  {
    name: 'a call that starts or steers a turn',
    pattern:
      /\b(sendMessage|broadcastMessage|startWorkflow|startHandoff|answerApproval|assignTask|sendBackReview|decideWorkflowGate|retryWorkflowStep|topUpWorkflowRun|armWorkflow|createAgent|addAgent|respawn\w*|runTurn|startTurn|stopAgent|setPermission\w*|handoffArrived)\b/,
  },
  {
    name: 'the network or a process',
    pattern: /\bfetch\s*\(|\bXMLHttpRequest\b|\bchild_process\b|\bWebSocket\b/,
  },
  { name: 'a model call', pattern: /anthropic|\bclaude\b|\bopenai\b/i },
  { name: 'main process code', pattern: /from ['"][./]*(?:src\/)?main\// },
  { name: 'the settings store being written', pattern: /\bsettingsStore\.set\w*\(|\bsetSetting\b/ },
];

describe('the ambient gags start nothing (zero-AI static guard)', () => {
  const sources = gagSources();

  it('scans the director, the scheduler, the gags and their props', () => {
    expect(sources.map((s) => s.name)).toEqual(
      expect.arrayContaining([
        'office/gags/GagDirector.ts',
        'office/gags/gagScheduler.ts',
        'office/gags/seatedGags.ts',
        'office/gags/visitGags.ts',
        'office/gags/gagProps.ts',
        'office/gags/gagClips.ts',
      ]),
    );
  });

  it.each(FORBIDDEN)('no gag code uses $name', ({ pattern }) => {
    for (const source of sources) expect(pattern.test(source.code), source.name).toBe(false);
  });

  it('the scheduler and the maths import no three.js, no DOM and nothing from the app', () => {
    for (const name of ['gagScheduler.ts', 'gagMath.ts', 'gagRefs.ts']) {
      const code = strip(readFileSync(join(__dirname, name), 'utf8'));
      expect(code, name).not.toMatch(/from 'three'/);
      expect(code, name).not.toMatch(/\bdocument\b|\bwindow\b/);
    }
    const scheduler = strip(readFileSync(join(__dirname, 'gagScheduler.ts'), 'utf8'));
    expect(scheduler).not.toMatch(/Math\.random\(\)/); // seeded: the only default is the injected generator
  });

  it("the only visual hook the director may use on a character is the actor's own gag levers", () => {
    const director = strip(readFileSync(join(__dirname, 'GagDirector.ts'), 'utf8'));
    expect(director).not.toMatch(/\.setDisplay\(|\.setCharacter\(|\.setRig\(/);
  });
});
