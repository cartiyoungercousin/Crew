// The zero-AI guard for the house chat (Crew House: direct chat from the house)

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOUSE_CREW_ALLOWLIST,
  HOUSE_CREW_FORBIDDEN,
  findDisallowedCrewCalls,
} from '@shared/house/crewAllowList';

const house = resolve(import.meta.dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

const all = files(house);
const rel = (f: string): string => relative(house, f).replace(/\\/g, '/');
const text = (f: string): string => stripComments(readFileSync(f, 'utf8'));

describe('the house chat sends only what the owner typed', () => {
  it('there are files to read (the guard is not vacuous)', () => {
    expect(all.length).toBeGreaterThan(80);
    expect(all.map(rel)).toEqual(
      expect.arrayContaining(['chat/chatActions.ts', 'chat/prompts.ts', 'ui/ChatPanel.tsx']),
    );
  });

  it('only chat/chatActions.ts calls sendMessage, once, and only the chat panel imports it', () => {
    const callers = all.filter((f) => /\bsendMessage\b/.test(text(f)));
    expect(callers.map(rel)).toEqual(['chat/chatActions.ts']);
    expect(text(callers[0] as string).match(/window\.crew\.sendMessage\(/g)).toHaveLength(1);
    expect(HOUSE_CREW_ALLOWLIST as readonly string[]).toContain('sendMessage');
    const importers = all.filter((f) => /chatActions['"]/.test(text(f)));
    expect(importers.map(rel)).toEqual(['ui/ChatPanel.tsx']);
  });

  it('chatActions trims first and sends nothing empty, and takes no ticket', () => {
    const code = text(join(house, 'chat', 'chatActions.ts'));
    expect(code).toMatch(/cleanMessage\(text\)/);
    expect(code).toMatch(/if \(message === null\) return/);
    expect(code).not.toMatch(/ticket|confirm|mint|token/i);
    expect(
      findDisallowedCrewCalls(readFileSync(join(house, 'chat', 'chatActions.ts'), 'utf8')),
    ).toEqual([]);
  });

  it('the panel sends from its own message box: one call, in a handler, never in an effect or a timer', () => {
    const panel = text(join(house, 'ui', 'ChatPanel.tsx'));
    expect(panel.match(/sendChat\(/g)).toHaveLength(1);
    expect(panel).toMatch(/const send = async \(\)/);
    expect(panel).toMatch(/onClick=\{\(\) => void send\(\)\}/);
    expect(panel).toMatch(/e\.key === 'Enter' && !e\.shiftKey/);
    const effects = [
      ...panel.matchAll(/useEffect\(\s*\(\)\s*=>\s*\{[\s\S]*?\n {2}\}, \[[^\]]*\]\);/g),
    ];
    for (const m of effects) expect(m[0]).not.toMatch(/sendChat|send\(\)/);
    expect(panel).not.toMatch(/setTimeout|setInterval/);
  });

  it('nothing in the house calls a still-forbidden call on window.crew, or names a ticket or a turn start', () => {
    expect(HOUSE_CREW_FORBIDDEN as readonly string[]).toEqual(
      expect.arrayContaining(['getMessages', 'broadcastMessage', 'stopAgent', 'removeAgent']),
    );
    for (const f of all) {
      expect(findDisallowedCrewCalls(readFileSync(f, 'utf8')), rel(f)).toEqual([]);
      expect(text(f), rel(f)).not.toMatch(/mintTicket|spendTicket|startTurn|mintConfirm/);
    }
  });
  it('the prompts, the list and the controller only open the panel: none imports what sends', () => {
    for (const name of [
      'chat/prompts.ts',
      'chat/chatLogic.ts',
      'ui/PromptToast.tsx',
      'HouseController.ts',
    ]) {
      const code = text(join(house, name));
      expect(code, name).not.toMatch(/sendChat|chatActions|crew\.sendMessage/);
    }
  });

  it('an approval answered in the panel is allow once or deny, with the same danger text, never always-allow', () => {
    const panel = text(join(house, 'ui', 'ChatPanel.tsx'));
    expect(panel).toMatch(/answerApproval\(agentId, request\.requestId, 'allow_once'\)/);
    expect(panel).toMatch(/answerApproval\(agentId, request\.requestId, 'deny'\)/);
    expect(panel).toMatch(/dangerSentence\(/);
    for (const f of all)
      expect(text(f), rel(f)).not.toMatch(
        /allow_always|alwaysAllow|listAlwaysAllow|revokeAlwaysAllow/,
      );
  });

  it('the panel reads messages from the shared agent store, not from main', () => {
    const panel = text(join(house, 'ui', 'ChatPanel.tsx'));
    expect(panel).toMatch(/useAgent\(/);
    expect(panel).not.toMatch(/window\.crew|getMessages/);
  });
});

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}
