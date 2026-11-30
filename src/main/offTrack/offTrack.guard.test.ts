// Off-track alerts are plain rules over events Crew already sees

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

const strip = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const FILES: [string, string][] = [
  ...readdirSync(here)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f): [string, string] => [`main/offTrack/${f}`, join(here, f)]),
  ['shared/offTrack.ts', join(root, 'shared', 'offTrack.ts')],
  ['shared/offTrackConfig.ts', join(root, 'shared', 'offTrackConfig.ts')],
  ['shared/offTrackView.ts', join(root, 'shared', 'offTrackView.ts')],
  ['renderer/shared/offTrackStore.ts', join(root, 'renderer', 'shared', 'offTrackStore.ts')],
];

const FORBIDDEN =
  /\bfetch\s*\(|XMLHttpRequest|WebSocket|child_process|\bspawn\b|\bexec(File|Sync)?\b|@anthropic-ai|anthropic\.com|mintTicket|mintArmedTicket|startTurn|sendMessage|\bsend\s*\(|buildArgs|node:net|node:http/;

describe('off-track alerts make no AI call, no request and start no turn', () => {
  it('guards the files it means to', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(5);
    for (const [name, path] of FILES)
      expect(strip(readFileSync(path, 'utf8')).length, name).toBeGreaterThan(50);
  });

  it('none of them can reach a model, the network, a process or a turn', () => {
    for (const [name, path] of FILES) {
      expect(strip(readFileSync(path, 'utf8')), name).not.toMatch(FORBIDDEN);
    }
  });

  it("the only call the renderer store makes besides reading is the owner's Dismiss", () => {
    const store = strip(readFileSync(join(root, 'renderer', 'shared', 'offTrackStore.ts'), 'utf8'));
    const used = new Set([...store.matchAll(/window\.crew\.(\w+)/g)].map((m) => m[1]));
    expect([...used].sort()).toEqual(['dismissOffTrack', 'listOffTrack', 'onOffTrackChanged']);
  });

  it('the tracker keeps no clock of its own', () => {
    for (const name of ['offTrack.ts', 'offTrackView.ts']) {
      expect(strip(readFileSync(join(root, 'shared', name), 'utf8')), name).not.toMatch(
        /Date\.now|performance\.now|new Date\(|setTimeout|setInterval/,
      );
    }
  });
});
