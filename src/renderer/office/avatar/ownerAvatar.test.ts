import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The user's avatar is purely visual

const root = join(__dirname, '..', '..', '..', '..');

function strip(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

// the one thing the page may take from the preload API: the read-only subscription to the user's
// actions.
const SUBSCRIPTION = /window\.crew\??\.onOwnerAction\??\./g;

function avatarSources(): { name: string; code: string }[] {
  const dir = __dirname;
  const own = readdirSync(dir)
    .filter((n) => /\.(ts|tsx)$/.test(n) && !n.endsWith('.test.ts'))
    .map((n) => ({ name: `office/avatar/${n}`, code: strip(readFileSync(join(dir, n), 'utf8')) }));
  const more = [
    'src/shared/ownerAction.ts',
    'src/shared/ownerAvatar.ts',
    'src/renderer/office/ui/OwnerAvatarSettings.tsx',
  ].map((p) => ({ name: p, code: strip(readFileSync(join(root, p), 'utf8')) }));
  return [...own, ...more];
}

// Everything that starts, steers or answers an agent turn, or that talks to the main process.
const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  { name: 'the preload API object', pattern: /\bwindow\.crew\b|\bcrewApi\b/ },
  { name: 'Electron IPC', pattern: /\bipcRenderer\b|\bipcMain\b|\binvoke\s*\(/ },
  {
    name: 'a call that starts or steers a turn',
    pattern:
      /\b(sendMessage|broadcastMessage|startWorkflow|startHandoff|answerApproval|assignTask|sendBackReview|decideWorkflowGate|retryWorkflowStep|editRetryWorkflowStep|topUpWorkflowRun|armWorkflow|createAgent|addAgent|respawn\w*|runTurn|startTurn|interrupt\w*|stopAgent|setPermission\w*)\b/,
  },
  {
    name: 'the network or a process',
    pattern: /\bfetch\s*\(|\bXMLHttpRequest\b|\bchild_process\b|\bWebSocket\b/,
  },
  { name: 'a model call', pattern: /anthropic|\bclaude\b|\bopenai\b/i },
  { name: 'main process code', pattern: /from ['"][./]*(?:src\/)?main\// },
];

describe('the owner avatar starts nothing (zero-AI static guard)', () => {
  const sources = avatarSources();

  it('scans the avatar code, the shared action types and the settings section', () => {
    expect(sources.map((s) => s.name)).toEqual(
      expect.arrayContaining([
        'office/avatar/OwnerAvatar.ts',
        'office/avatar/OwnerAvatarHost.ts',
        'office/avatar/ownerReactions.ts',
        'src/shared/ownerAction.ts',
      ]),
    );
  });

  for (const { name, pattern } of FORBIDDEN) {
    it(`no avatar code uses ${name}`, () => {
      const hits = sources
        .filter((s) => pattern.test(s.code.replace(SUBSCRIPTION, 'SUBSCRIBE.')))
        .map((s) => s.name);
      expect(hits).toEqual([]);
    });
  }

  it('the preload tap touches exactly the six owner calls, and nothing else on the API', () => {
    const code = strip(readFileSync(join(root, 'src/preload/ownerTap.ts'), 'utf8'));
    const used = new Set([...code.matchAll(/\bapi\.(\w+)/g)].map((m) => m[1]));
    expect([...used].sort()).toEqual(
      [
        'answerApproval',
        'assignTask',
        'broadcastMessage',
        'sendMessage',
        'startHandoff',
        'startWorkflow',
      ].sort(),
    );
    // each is wrapped once: the original captured, then called inside the wrapper (never a
    // different call)
    for (const name of used) {
      expect(code.match(new RegExp(`api\\.${name}\\s*=`, 'g'))?.length, name).toBe(1);
    }
    expect(code).not.toMatch(/ipcRenderer|window\./);
  });

  it('the page hears about owner actions only through the read-only subscription', () => {
    const ipc = readFileSync(join(root, 'src/shared/ipc.ts'), 'utf8');
    expect(ipc).toMatch(/onOwnerAction\(listener: OwnerActionListener\): \(\) => void/);
    // an OwnerAction is a plain description: no function, no promise, nothing that could be called
    const action = strip(readFileSync(join(root, 'src/shared/ownerAction.ts'), 'utf8')).replace(
      /export type OwnerActionListener.*/,
      '',
    );
    expect(action).not.toMatch(/=>|Promise|function/);
    // and the only use of the preload API on the avatar's side is that subscription, once, in the
    // host
    const uses = sources.flatMap((s) => (s.code.match(SUBSCRIPTION) ? [s.name] : []));
    expect(uses).toEqual(['office/avatar/OwnerAvatarHost.ts']);
  });
});
