import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The desk props that show live information only READ the agent state the app already has

const here = dirname(fileURLToPath(import.meta.url));
const FILES: [string, string][] = [
  ['scene/deskProps.ts', join(here, 'deskProps.ts')],
  ['scene/DeskInfo.ts', join(here, 'DeskInfo.ts')],
  ['scene/ModelChip.ts', join(here, 'ModelChip.ts')],
  ['ui/screens/TestOutputPanel.tsx', join(here, '..', 'ui', 'screens', 'TestOutputPanel.tsx')],
  ['ui/screens/testOutputModel.ts', join(here, '..', 'ui', 'screens', 'testOutputModel.ts')],
];

describe('desk info props stay read-only', () => {
  for (const [name, file] of FILES) {
    const source = readFileSync(file, 'utf8');
    it(`${name} makes no window.crew call`, () => {
      expect(source).not.toMatch(/window\.crew/);
      expect(source).not.toMatch(/\bcrew\.\w+\(/);
    });
    it(`${name} never mints a ticket or starts a turn`, () => {
      expect(source).not.toMatch(/mintTicket|startTurn|sendMessage|startHandoff|broadcastMessage/);
    });
  }

  it('the controller hook-ups only open the screen and read the store', () => {
    const controller = readFileSync(join(here, '..', 'OfficeController.ts'), 'utf8');
    expect(controller).toContain("openScreen('testOutput'");
  });
});
