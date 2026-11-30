import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = resolve(__dirname, '..', '..');
const workflow = (() => {
  for (const base of [['public-template'], []]) {
    try {
      return readFileSync(
        join(repo, ...base, '.github', 'workflows', 'release.yml'),
        'utf8',
      ).replace(/\r\n/g, '\n');
    } catch {
      // try the next place
    }
  }
  return '';
})();

describe('the release workflow', () => {
  it('sets no secret value for a whole job (only whether it exists)', () => {
    expect(workflow).toContain('name: Release');
    // job level keys are indented 4 spaces and their entries 6; a step's env is deeper
    for (const block of workflow.match(/^ {4}env:\n(?: {6}.*\n)+/gm) ?? []) {
      for (const line of block.split('\n').filter((l) => l.includes('secrets.'))) {
        expect(line).toMatch(/: \$\{\{ secrets\.\w+ != '' \}\}$/);
      }
    }
    expect(workflow).not.toMatch(/^env:/m);
  });
});
