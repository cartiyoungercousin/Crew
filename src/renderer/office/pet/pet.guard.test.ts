import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const office = join(dirname(fileURLToPath(import.meta.url)), '..');
const strip = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const filesIn = (dir: string): string[] =>
  readdirSync(join(office, dir))
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f))
    .map((f) => `${dir}/${f}`);

const PET = filesIn('pet');
const FX = filesIn('scene/themeFx');
const ALL = [...PET, ...FX];
const text = new Map(ALL.map((f) => [f, strip(readFileSync(join(office, f), 'utf8'))]));

describe('Ember is a cosmetic guest', () => {
  it('guards the files it means to', () => {
    expect(PET).toEqual(
      expect.arrayContaining([
        'pet/EmberFox.ts',
        'pet/PetHost.ts',
        'pet/emberBrain.ts',
        'pet/emberPose.ts',
        'pet/emberAnim.ts',
        'pet/busiest.ts',
      ]),
    );
    expect(FX).toContain('scene/themeFx/TreehouseFx.ts');
    for (const [file, t] of text) expect(t.length, file).toBeGreaterThan(50);
  });

  it('never joins the crowd: no walker is added, planned, moved, cancelled or re-ranked by him', () => {
    for (const [file, t] of text)
      expect(t, file).not.toMatch(
        /\bcrowd\s*(\?|!)?\.\s*(add|plan|teleport|remove|setPriority|setPinned|cancel|step)\b|new Crowd\b|SpotAllocator|\.reserve\(/,
      );
  });

  it('reads the crowd in one place only, and only its list of walkers', () => {
    const readers = [...text].filter(([, t]) => /\bcrowd\b/.test(t)).map(([f]) => f);
    expect(readers).toEqual(['pet/PetHost.ts']);
    const host = text.get('pet/PetHost.ts')!;
    const uses = [...host.matchAll(/\bcrowd\s*(?:\?|!)?\.\s*(\w+)/g)].map((m) => m[1]);
    expect(new Set(uses)).toEqual(new Set(['all']));
  });

  it('cannot start a turn, message an agent, approve anything or reach the bridge', () => {
    for (const [file, t] of text)
      expect(t, file).not.toMatch(
        /sendMessage|createAgent|answerApproval|stopAgent|startTurn|mintTicket|runWorkflow|handoff|ipcRenderer|from 'electron'|child_process|window\.crew|\bfetch\s*\(/,
      );
  });

  it('reads no agent text: the pet host sees a rank and a position, never what an agent says or does', () => {
    for (const f of ['pet/PetHost.ts', 'pet/emberBrain.ts', 'pet/busiest.ts', 'pet/EmberFox.ts']) {
      const t = text.get(f)!;
      expect(t, f).not.toMatch(/agentStore|AgentState|\.transcript|\.messages|\.lastEvent/);
    }
  });

});
