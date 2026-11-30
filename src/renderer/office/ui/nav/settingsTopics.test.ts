import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SETTINGS_TOPICS } from './settingsTopics';

const here = dirname(fileURLToPath(import.meta.url));
const office = join(here, '..', '..');

function headings(): Set<string> {
  const found = new Set<string>();
  const dirs = [join(office, 'ui'), join(office, 'ui', 'audio'), join(office, 'pro')];
  for (const dir of dirs) {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.tsx')) continue;
      const source = readFileSync(join(dir, file), 'utf8');
      for (const m of source.matchAll(/className="setting-title"[^>]*>\s*([^<{]+?)\s*</g))
        found.add(m[1]!.replace(/&amp;/g, '&'));
    }
  }
  return found;
}

describe('the palette’s Settings entries', () => {
  const real = headings();

  it('name sections that really exist, word for word (so "Settings: Sound" scrolls somewhere)', () => {
    expect(real.size).toBeGreaterThan(10);
    const missing = SETTINGS_TOPICS.map((t) => t.title).filter((t) => !real.has(t));
    expect(missing).toEqual([]);
  });

  it('list each section once', () => {
    const titles = SETTINGS_TOPICS.map((t) => t.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('mark what only the illustrated office has', () => {
    const crewOnly = SETTINGS_TOPICS.filter((t) => t.crewOnly === true).map((t) => t.title);
    expect(crewOnly).toEqual([
      'Sound',
      'Your music',
      'Characters',
      'Your avatar',
      'Desk buddies',
      'Graphics',
    ]);
  });
});
