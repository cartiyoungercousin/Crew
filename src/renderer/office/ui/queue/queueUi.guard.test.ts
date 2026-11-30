// Static guard for the queue's windows (zero-AI, like the Dashboard's).

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const rendererRoot = join(here, '..', '..', '..');

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}
const read = (path: string): string => strip(readFileSync(path, 'utf8'));
const FILES = readdirSync(here).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f));
const sources = new Map(FILES.map((f) => [f, read(join(here, f))]));

describe('the queue windows', () => {
  it('guards the files it means to', () => {
    expect([...sources.keys()].sort()).toEqual([
      'QueueList.tsx',
      'QueueOptions.tsx',
      'queueActions.ts',
      'queueText.ts',
    ]);
  });

  it('only queueActions.ts and the store touch window.crew, and only the queue API', () => {
    for (const [file, text] of sources) {
      if (file === 'queueActions.ts') continue;
      expect(text, file).not.toMatch(/\bwindow\.crew\b/);
    }
    const store = read(join(rendererRoot, 'shared', 'queueStore.ts'));
    const used = (text: string) =>
      [...text.matchAll(/window\.crew\.(\w+)(?:\.(\w+))?/g)].map((m) => `${m[1]}.${m[2] ?? ''}`);
    expect(used(store).sort()).toEqual(['queue.list', 'queue.onChanged']);
    const methods = new Set(
      [...sources.get('queueActions.ts')!.matchAll(/queue\(\)\.(\w+)\(/g)].map((m) => m[1]),
    );
    expect([...methods].sort()).toEqual([
      'clearFinished',
      'duplicate',
      'enqueue',
      'move',
      'pause',
      'pauseAfterCurrent',
      'pin',
      'remove',
      'reorder',
      'resume',
      'runNow',
      'sendNow',
      'setConfig',
      'update',
    ]);
  });

  it('nothing in them sends a message, mints a ticket, hands off, or touches an approval, a workflow or an agent', () => {
    for (const [file, text] of sources) {
      expect(text, file).not.toMatch(
        /sendMessage|broadcastMessage|startHandoff|startWorkflow|retryWorkflowStep|answerApproval|stopAgent|mintTicket|mintArmedTicket|startTurn|removeAgent|createAgent|updateAgent|ipcRenderer|\bfetch\s*\(/,
      );
    }
  });

  it('the composer reaches the queue only through sendOrQueue, stopAndSendNow and the edit save', () => {
    const chat = read(join(rendererRoot, 'office', 'ui', 'ChatPanel.tsx'));
    expect(chat.match(/\benqueueMessage\(/g)).toHaveLength(1);
    expect(chat.match(/\bstopAndSend\(/g)).toHaveLength(1);
    expect(chat.match(/\bupdateQueued\(/g)).toHaveLength(1);
    expect(chat.match(/window\.crew\.sendMessage\(/g)).toHaveLength(1);
    // Enter queues or sends; only Ctrl/Alt+Enter stops
    expect(chat).toMatch(
      /if \(e\.ctrlKey \|\| e\.altKey \|\| e\.metaKey\) void stopAndSendNow\(\)/,
    );
  });

  it('the Dashboard and the desk badge only read the queue', () => {
    const dir = join(rendererRoot, 'office', 'ui', 'dashboard');
    const dash = read(join(dir, 'Dashboard.tsx'));
    expect(dash).toMatch(/useQueue\(\)/);
    expect(dash).not.toMatch(/queueActions|window\.crew/);
    const controller = read(join(rendererRoot, 'office', 'OfficeController.ts'));
    expect(controller).toMatch(/queueStore\.subscribe\(/);
    expect(controller).not.toMatch(/queueActions|window\.crew\.queue/);
    const tray = read(join(rendererRoot, 'office', 'scene', 'DeskTray.ts'));
    expect(tray).not.toMatch(/window\.crew|queueActions/);
  });
});
