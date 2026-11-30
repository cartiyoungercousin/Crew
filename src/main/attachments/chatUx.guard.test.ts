// Guards for the chat UX work (attachments, the composer, panel chrome, the Chats view)

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', '..');
const sources = (dir: string): { name: string; code: string }[] =>
  readdirSync(dir)
    .filter((n) => /\.(ts|tsx)$/.test(n) && !/\.test\.ts$/.test(n))
    .map((n) => ({
      name: relative(src, join(dir, n)).replace(/\\/g, '/'),
      code: readFileSync(join(dir, n), 'utf8'),
    }));

const uiDirs = ['chat', 'chats', 'panelChrome'].map((d) =>
  join(src, 'renderer', 'office', 'ui', d),
);
const ui = uiDirs.flatMap(sources);
const main = sources(here);

describe('chat UX: attaching and arranging start nothing', () => {
  it('has the files it should (so the checks below are not vacuous)', () => {
    expect(ui.length).toBeGreaterThanOrEqual(20);
    expect(main.map((f) => f.name).sort()).toEqual([
      'main/attachments/attachmentsIpc.ts',
      'main/attachments/stageAttachments.ts',
      'main/attachments/turnAttachments.ts',
    ]);
  });

  it('the window code never mints a ticket, starts a turn, hands off, broadcasts or answers an approval itself', () => {
    for (const f of ui) {
      expect(f.code, f.name).not.toMatch(
        /mintTicket|mintArmedTicket|startTurn|broadcastMessage|startHandoff|startWorkflow|retryWorkflowStep|answerApproval|assignTask/,
      );
    }
  });

  it('a message goes through exactly one call in these folders: sendMessage, in sendDraft.ts, behind the owner key or click', () => {
    const calls = ui.filter((f) => /window\.crew\.sendMessage\(/.test(f.code));
    expect(calls.map((f) => f.name)).toEqual(['renderer/office/ui/chat/sendDraft.ts']);
    expect(calls[0]!.code.match(/window\.crew\.sendMessage\(/g)).toHaveLength(1);
    // and the queue goes through the queue's own door (queueActions), never around it
    for (const f of ui) expect(f.code, f.name).not.toMatch(/window\.crew\.queue\./);
  });

  it('the window code reaches main for files through one call, which stages and starts nothing', () => {
    const crewCalls = new Set(
      ui.flatMap((f) => [...f.code.matchAll(/window\.crew\.(\w+)/g)].map((m) => m[1]!)),
    );
    expect([...crewCalls].sort()).toEqual([
      'getPathForFile',
      'newSession',
      'sendMessage',
      'stageAttachments',
      'stopAgent',
      'updateAgent',
    ]);
  });

  it('nothing in these folders fetches, opens a socket or spawns a program', () => {
    for (const f of [...ui, ...main]) {
      expect(f.code, f.name).not.toMatch(
        /\bfetch\(|XMLHttpRequest|WebSocket|net\.request|child_process|\bspawn\(|execFile/,
      );
    }
  });
});

describe('chat UX: the main-process side', () => {
  it('imports no ticket and calls no manager: it copies and reads, nothing else', () => {
    for (const f of main) {
      expect(f.code, f.name).not.toMatch(
        /agents\/tickets|mintTicket|startTurn|\.send\(|getManager\(\)\./,
      );
    }
    const ipc = main.find((f) => f.name.endsWith('attachmentsIpc.ts'))!;
    expect(ipc.code.match(/ipcMain\.handle\(/g)).toHaveLength(1);
    // it may look an agent up (its folder) but never act on it
    expect(ipc.code).toMatch(/manager\.get\(agentId\)/);
  });

  it('ipc.ts mints exactly as many tickets as before this work (ten sites), and registers the staging handler without one', () => {
    const ipc = readFileSync(join(src, 'main', 'ipc.ts'), 'utf8');
    expect(ipc.match(/mintTicket\(/g)).toHaveLength(10);
    expect(ipc).toMatch(/registerAttachmentsIpc\(\{ getManager: deps\.getManager \}\)/);
  });

  it('the engines get attachments through their prompt and (Codex) --image only: no engine flag that widens access', () => {
    const codex = readFileSync(join(src, 'main', 'agents', 'engines', 'codex.ts'), 'utf8');
    expect(codex).not.toMatch(/'--add-dir'|'--include-directories'/);
    const claude = readFileSync(join(src, 'main', 'agents', 'cli', 'buildArgs.ts'), 'utf8');
    expect(claude).not.toMatch(/--add-dir/);
    const gemini = readFileSync(join(src, 'main', 'agents', 'engines', 'gemini.ts'), 'utf8');
    expect(gemini).not.toMatch(/--include-directories/);
  });
});
