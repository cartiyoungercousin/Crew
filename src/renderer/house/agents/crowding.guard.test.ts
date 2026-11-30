// Crowd handling is purely visual

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const strip = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const read = (...parts: string[]): string => strip(readFileSync(join(...parts), 'utf8'));
const src = resolve(__dirname, '..', '..', '..');

describe('crowding is visual only', () => {
  it('the pure planners know nothing about IPC, agents or turns', () => {
    for (const name of ['whoIsHome', 'capacity', 'queueSpots', 'renderBudget']) {
      const code = read(src, 'shared', 'home', `${name}.ts`);
      expect(code, name).not.toMatch(/window\.crew|sendMessage|mintTicket|ipcRenderer|startTurn/);
    }
  });

  it('the director calls only the calls it always did (an approval answer, open in the office)', () => {
    const code = read(__dirname, 'PresenceDirector.ts');
    const calls = [...code.matchAll(/window\.crew\.(\w+)/g)].map((m) => m[1]);
    expect(new Set(calls)).toEqual(new Set(['answerApproval', 'focusAgentInOffice']));
    expect(code).not.toMatch(/sendMessage|mintTicket|startTurn/);
  });

  it('Call home in the controller and in the panels sends nothing', () => {
    const controller = read(src, 'renderer', 'house', 'HouseController.ts');
    const at = controller.indexOf('callHome(agentId: string): void {');
    expect(at).toBeGreaterThan(0);
    const body = controller.slice(at, at + 400);
    expect(body).toMatch(/director\?\.callHome/);
    expect(body).not.toMatch(/window\.crew|sendMessage/);
    for (const panel of ['BoardPanel.tsx', 'ChatPanel.tsx']) {
      const code = read(src, 'renderer', 'house', 'ui', panel);
      expect(code, panel).toMatch(/controller\.callHome\(/);
    }
  });
});
