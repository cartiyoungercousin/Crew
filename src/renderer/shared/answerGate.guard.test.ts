import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const renderer = join(import.meta.dirname, '..');

const PLUMBING = new Set([
  'house/agents/PresenceDirector.ts',
  'house/player/actions.ts',
  'office/OfficeController.ts',
  'office/devCrew.ts',
  'office/ui/dashboard/dashboardActions.ts',
]);

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

const code = (file: string) =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const name = (file: string) => relative(renderer, file).replace(/\\/g, '/');

describe('every answer goes through the gate', () => {
  const callers = sources(renderer).filter((f) => /\banswerApproval\(/.test(code(f)));

  it('finds the places that answer', () => {
    expect(callers.map(name)).toEqual(
      expect.arrayContaining([
        'house/ui/BoardPanel.tsx',
        'house/ui/ChatPanel.tsx',
        'house/ui/PlayerHud.tsx',
        'office/ui/ApprovalCard.tsx',
        'office/ui/dashboard/NeedsYou.tsx',
      ]),
    );
  });

  it('each of them asks the gate first', () => {
    for (const file of callers.filter((f) => !PLUMBING.has(name(f)))) {
      expect(code(file), name(file)).toMatch(/windowAnswerGate\.answer\(/);
    }
  });

  it('the bubbles, which the plumbing hands the call to, ask their own gate', () => {
    for (const bubble of [
      'office/scene/ApprovalBubble.ts',
      'house/labels/HouseApprovalBubble.ts',
    ]) {
      expect(code(join(renderer, bubble)), bubble).toMatch(/this\.gate\.answer\(id\)/);
    }
  });

  it('a held Y or N key in the house is one answer', () => {
    expect(code(join(renderer, 'house/ui/PlayerHud.tsx'))).toMatch(/e\.repeat/);
  });
});
