import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const FILES = readdirSync(here).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f));
const strip = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const sources = new Map(FILES.map((f) => [f, strip(readFileSync(join(here, f), 'utf8'))]));
const all = [...sources.values()].join('\n');
const shared = strip(
  readFileSync(join(here, '..', '..', '..', '..', 'shared', 'awayRecap.ts'), 'utf8'),
);

describe('the recap', () => {
  it('guards the files it means to', () => {
    expect(FILES).toEqual(expect.arrayContaining(['RecapCard.tsx', 'useAwayRecap.ts']));
  });
  it('asks main for nothing but the recorded turns', () => {
    expect(all).not.toMatch(/\bwindow\.crew\b/);
    const withoutResumeRead = all.replace(
      /import \{ limitResumesNow \} from '[^']*queueStore';/,
      '',
    );
    expect(all).toContain('limitResumesNow');
    expect(withoutResumeRead).not.toMatch(/mintTicket|sendMessage|approve|queue|\bplay\w*\(/i);
  });
  it('waits for every other card of its corner, and moves aside when one opens (not on a slow poll)', () => {
    const card = sources.get('RecapCard.tsx')!;
    for (const [file, id] of [
      ['WhatsNewCard.tsx', 'whats-new'],
      ['ProOffer.tsx', 'pro-offer'],
    ] as const) {
      expect(readFileSync(join(here, '..', file), 'utf8')).toContain(`data-testid="${id}"`);
      expect(card).toContain(`[data-testid="${id}"]`);
    }
    expect(card).toMatch(/new MutationObserver\(/);
    expect(card).toMatch(/useLayoutEffect\(/);
  });
  it('never reads a reply, a title or a preview', () => {
    expect(shared).not.toMatch(/\.reply\b|\.title\b|\.tokens\b|preview/i);
    expect(all).not.toMatch(/\.reply\b|\.title\b|preview/i);
  });
});
