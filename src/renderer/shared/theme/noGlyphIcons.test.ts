import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const rendererDir = join(here, '..', '..');

const FORBIDDEN = /\p{Extended_Pictographic}|[⠀-⣿■-◿×✓✕✗⚠]/u;

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx|css)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(path);
  }
  return out;
}

describe('no emoji or glyph icons in the renderer', () => {
  for (const file of sources(rendererDir)) {
    const name = relative(rendererDir, file).replace(/\\/g, '/');
    it(name, () => {
      const hits = readFileSync(file, 'utf8')
        .split('\n')
        .map((line, i) => ({ line: line.trim(), n: i + 1 }))
        .filter(({ line }) => FORBIDDEN.test(line));
      expect(hits.map((h) => `${h.n}: ${h.line}`)).toEqual([]);
    });
  }
});
