// Static guard for the Room panel (zero-AI

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const office = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const renderer = join(office, '..');

function filesIn(base: string, dir: string): string[] {
  return readdirSync(join(base, dir))
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f))
    .map((f) => `${dir}/${f}`);
}

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

const UI = filesIn(office, 'ui/roomStyle').map((f) => ['office', f] as const);
const SCENE = [...filesIn(office, 'scene/decor'), 'scene/decorSlots.ts'].map(
  (f) => ['office', f] as const,
);
const STORE = [['renderer', 'shared/roomStyleStore.ts'] as const];
const ALL = [...UI, ...SCENE, ...STORE];

const sources = new Map(
  ALL.map(([base, f]) => [
    f,
    strip(readFileSync(join(base === 'office' ? office : renderer, f), 'utf8')),
  ]),
);

const FREE_CALLS = ['get', 'onChanged', 'place', 'remove', 'move', 'turn', 'restore', 'setOption'];

describe('the Room panel is cosmetic', () => {
  it('guards the files it means to (an empty list would be a vacuous pass)', () => {
    expect(ALL.length).toBeGreaterThanOrEqual(12);
    for (const [file, text] of sources) expect(text.length, file).toBeGreaterThan(20);
    expect(sources.has('ui/roomStyle/RoomStylePanel.tsx')).toBe(true);
    expect(sources.has('ui/roomStyle/roomStyleFlow.ts')).toBe(true);
    expect(sources.has('scene/decor/RoomDecor.ts')).toBe(true);
    expect(sources.has('scene/decorSlots.ts')).toBe(true);
  });

  it('touches only window.crew.roomStyle (and the five free calls outside the flow)', () => {
    for (const [file, text] of sources) {
      const direct = [...text.matchAll(/\bcrew\s*\??\.\s*(\w+)/g)].map((m) => m[1]!);
      for (const name of direct)
        expect(name, `${file} calls window.crew.${name}`).toBe('roomStyle');
      const calls = [...text.matchAll(/\bcrew\s*\??\.\s*roomStyle\s*\??\.\s*(\w+)/g)].map(
        (m) => m[1]!,
      );
      for (const name of calls) {
        if (file === 'ui/roomStyle/roomStyleFlow.ts')
          expect(['buyLevel', 'buyDecor']).toContain(name);
        else expect(FREE_CALLS, `${file} calls roomStyle.${name}`).toContain(name);
      }
    }
  });

  it('cannot start a turn, message an agent, approve anything or reach Electron', () => {
    for (const [file, text] of sources)
      expect(text, file).not.toMatch(
        /sendMessage|createAgent|answerApproval|stopAgent|startTurn|mintTicket|runWorkflow|handoff|ipcRenderer|from 'electron'|child_process|\bfetch\s*\(/,
      );
  });

  it('keeps the scene side free of agents and characters', () => {
    for (const [file, text] of sources) {
      if (!file.startsWith('scene/')) continue;
      expect(text, file).not.toMatch(
        /agentStore|AgentState|character\/|CharacterActor|window\.crew/,
      );
    }
  });
});

describe('Beans are spent only through the confirm', () => {
  it('calls the two spending IPCs from one place: the spender in roomStyleFlow.ts', () => {
    const callers = [...sources]
      .filter(([, text]) => /\b(buyLevel|buyDecor)\s*\(/.test(text))
      .map(([file]) => file);
    expect(callers).toEqual(['ui/roomStyle/roomStyleFlow.ts']);
  });

  it('lets buttons only ask: `confirm` is called by the dialog and nowhere else', () => {
    for (const [file, text] of sources) {
      const confirms = text.match(/\bpurchaseFlow\.confirm\s*\(/g)?.length ?? 0;
      if (file === 'ui/roomStyle/PurchaseDialog.tsx') expect(confirms, file).toBe(1);
      else expect(confirms, file).toBe(0);
    }
    // the tabs ask
    expect(sources.get('ui/roomStyle/LevelTab.tsx')).toMatch(/purchaseFlow\.ask\(/);
    // (the Decorate tab asks through the tool that places decor in the room
    expect(sources.get('ui/roomStyle/decorTool.ts')).toMatch(/purchaseFlow\.ask\(/);
  });

  it('sends every spend with the price the dialog showed (the call carries the pending purchase)', () => {
    const flow = sources.get('ui/roomStyle/roomStyleFlow.ts')!;
    expect(flow).toMatch(/price: purchase\.price/g);
    expect(flow.match(/price: purchase\.price/g)).toHaveLength(2);
  });
});

describe('the Room panel does not explain what each level adds', () => {
  it('has no per-level descriptions: no list of the levels, no perk lines, no description under the next level', () => {
    for (const [file, text] of sources) {
      if (!file.startsWith('ui/roomStyle/')) continue;
      expect(text, file).not.toMatch(/What each level adds|LEVEL_PERKS|perkOf|rs-perk/);
    }
    const level = sources.get('ui/roomStyle/LevelTab.tsx')!;
    // the next level is its number, its short name and the button with the price
    expect(level).toMatch(/Next: Level \{next\.toLevel\}/);
    expect(level).toMatch(/levelName\(next\.toLevel\)/);
    expect(level).toMatch(/Level up · \{formatBeans\(next\.price\)\}/);
    // the functional lines stay: where a view or a mood opens
    expect(level).toMatch(/Opens at Level \{WINDOW_VIEW_LEVEL\}/);
    expect(level).toMatch(/Opens at Level \{LIGHT_MOOD_LEVEL\}/);
  });
});
