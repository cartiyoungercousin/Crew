import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The lively office is purely visual

function strip(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function sources(): { name: string; code: string }[] {
  return readdirSync(__dirname)
    .filter((n) => /\.(ts|tsx)$/.test(n) && !/\.test\.ts$|\.testutil\.ts$/.test(n))
    .map((n) => ({
      name: `office/lively/${n}`,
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

describe('the lively office starts nothing (zero-AI static guard)', () => {
  const all = sources();

  it('scans the director, the scheduler, the playback, the spots, the clips and the props', () => {
    expect(all.map((s) => s.name)).toEqual(
      expect.arrayContaining([
        'office/lively/ActivityDirector.ts',
        'office/lively/activityScheduler.ts',
        'office/lively/activityPlayback.ts',
        'office/lively/activitySpots.ts',
        'office/lively/activityCatalog.ts',
        'office/lively/activityClips.ts',
        'office/lively/activityProps.ts',
        'office/lively/helperMicro.ts',
      ]),
    );
  });

  it.each(FORBIDDEN)('no lively-office code uses $name', ({ pattern }) => {
    for (const source of all) expect(pattern.test(source.code), source.name).toBe(false);
  });

  it('the scheduler, the playback, the catalog and the spots import no three.js and no DOM, and the scheduler is seeded', () => {
    for (const name of [
      'activityScheduler.ts',
      'activityPlayback.ts',
      'activityCatalog.ts',
      'activitySpots.ts',
      'helperMicro.ts',
    ]) {
      const code = strip(readFileSync(join(__dirname, name), 'utf8'));
      expect(code, name).not.toMatch(/from 'three'/);
      expect(code, name).not.toMatch(/\bdocument\.|\bwindow\.|typeof (?:window|document)\b/);
    }
    const scheduler = strip(readFileSync(join(__dirname, 'activityScheduler.ts'), 'utf8'));
    expect(scheduler).not.toMatch(/Math\.random\(\)/);
    expect(scheduler).not.toMatch(/Date\.now|performance\.now/); // no clock of its own
  });

  it('the director never sets what an agent displays and never loads or swaps a character', () => {
    const director = strip(readFileSync(join(__dirname, 'ActivityDirector.ts'), 'utf8'));
    expect(director).not.toMatch(/\.setDisplay\(|\.setCharacter\(|\.setRig\(|\.setConfig\(/);
  });

  it('the actor’s activity hooks do not change the visual state the label shows', () => {
    const actor = strip(
      readFileSync(join(__dirname, '..', 'character', 'CharacterActor.ts'), 'utf8'),
    );
    const start = actor.indexOf('startActivity(spec: RunSpec)');
    const end = actor.indexOf('private abortLife');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const hooks = actor.slice(start, end);
    expect(hooks).not.toMatch(/this\.visual\s*=|\.setDisplay\(|this\.label\.set/);
  });
});
