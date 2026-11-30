// Static guard for the Beans UI (zero-AI, like src/main/agents/zeroAppAiCalls.test.ts)

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HOUSE_CREW_ALLOWLIST, findDisallowedCrewCalls } from '@shared/house/crewAllowList';

const renderer = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function filesIn(dir: string): string[] {
  return readdirSync(join(renderer, dir))
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.(test|testutil)\.ts$/.test(f))
    .map((f) => `${dir}/${f}`);
}

const FILES = [
  ...filesIn('shared/beans'),
  ...filesIn('office/ui/beans'),
  'office/scene/BeanJar.ts',
  'office/scene/GainFx.ts',
  'overlay/scene/gains.ts',
];

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

const sources = new Map(FILES.map((f) => [f, strip(readFileSync(join(renderer, f), 'utf8'))]));

// the only window.crew calls the Beans UI makes
const ECONOMY_READS = [
  'getWallet',
  'getLedger',
  'onWalletChanged',
  'onLedgerAppended',
  'listAchievements',
  'getUpkeep',
  'getRank',
  'onRankChanged',
] as const;

describe('the Beans UI reads the economy and nothing else', () => {
  it('guards the files it means to (so an empty list is not a vacuous pass)', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(15);
    for (const [file, text] of sources) expect(text.length, file).toBeGreaterThan(20);
    expect(sources.has('shared/beans/beansStore.ts')).toBe(true);
    expect(sources.has('office/ui/beans/WalletPanel.tsx')).toBe(true);
  });

  it('calls only the eight economy reads on window.crew, and only the store does it', () => {
    for (const [file, text] of sources) {
      const used = [...text.matchAll(/\bcrew\s*\??\.\s*(\w+)/g)].map((m) => m[1]!);
      if (file !== 'shared/beans/beansStore.ts') {
        expect(used, `${file} must not touch window.crew`).toEqual([]);
        continue;
      }
      for (const name of used) expect(ECONOMY_READS as readonly string[], name).toContain(name);
      expect(new Set(used).size).toBe(ECONOMY_READS.length);
    }
  });

  it('stays inside the house allow-list too (the chip is drawn in the house HUD)', () => {
    for (const [file, text] of sources) expect(findDisallowedCrewCalls(text), file).toEqual([]);
    for (const name of ECONOMY_READS) expect(HOUSE_CREW_ALLOWLIST).toContain(name);
  });

  it('never reaches the API another way: no alias, destructure, bracket or Electron import', () => {
    for (const [file, text] of sources) {
      expect(text, file).not.toMatch(
        /window\s*\[|\bcrew\s*\[|=\s*window\.crew\s*[;,)]|\{[^}]*\}\s*=\s*window\.crew|ipcRenderer|from\s+['"]electron['"]/,
      );
    }
  });

  it('cannot start or send anything', () => {
    for (const [file, text] of sources) {
      expect(text, file).not.toMatch(
        /sendMessage|startHandoff|broadcastMessage|mintTicket|startTurn|assignTask|runWorkflow|startWorkflow|stopAgent|removeAgent|answerApproval|createAgent|buyItem|upgradeTier|buyExpansion/,
      );
    }
  });

  it('pays nothing and spends nothing: no call that moves Beans exists in these files', () => {
    for (const [file, text] of sources) {
      expect(text, file).not.toMatch(
        /ledger\.append|adjustWallet|insertLedgerRow|EconomyService|HomeService/,
      );
    }
  });
});
