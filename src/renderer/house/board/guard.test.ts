import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOUSE_CREW_FORBIDDEN, findDisallowedCrewCalls } from '@shared/house/crewAllowList';

const house = resolve(import.meta.dirname, '..');
const boardDir = join(house, 'board');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

const sources = [
  ...files(boardDir),
  join(house, 'ui', 'BoardPanel.tsx'),
  join(house, 'world', 'UpgradeMarkers.ts'),
];
const text = (file: string): string => stripComments(readFileSync(file, 'utf8'));
const rel = (file: string): string => relative(house, file).replace(/\\/g, '/');

describe('the house board starts nothing', () => {
  it('there are files to read (the guard is not vacuous)', () => {
    expect(sources.length).toBeGreaterThanOrEqual(7);
    expect(sources.map(rel)).toEqual(
      expect.arrayContaining(['board/BoardScreen.ts', 'board/boardRows.ts', 'ui/BoardPanel.tsx']),
    );
  });

  it('none touches window.crew, and every call it could name is on the house allow-list', () => {
    for (const file of sources) {
      expect(text(file), rel(file)).not.toMatch(/\bwindow\.crew\b/);
      expect(findDisallowedCrewCalls(readFileSync(file, 'utf8')), rel(file)).toEqual([]);
    }
  });

  it('none names a forbidden call, imports electron, reaches the network or says always-allow', () => {
    for (const file of sources) {
      const code = text(file);
      for (const name of HOUSE_CREW_FORBIDDEN)
        expect(code.includes(name), `${rel(file)} mentions ${name}`).toBe(false);
      expect(code, rel(file)).not.toMatch(
        /from ['"]electron['"]|ipcRenderer|child_process|XMLHttpRequest|fetch\(|WebSocket/,
      );
      expect(code, rel(file)).not.toMatch(
        /allow_always|alwaysAllow|listAlwaysAllow|revokeAlwaysAllow/,
      );
    }
  });

  it("Allow and Deny go through the player's actions (allow once or deny), nothing else answers an approval", () => {
    const panel = text(join(house, 'ui', 'BoardPanel.tsx'));
    expect(panel).toMatch(/from '..\/player\/actions'/);
    expect(panel).toMatch(/answerApproval\(row\.id, req\.requestId, 'allow_once'\)/);
    expect(panel).toMatch(/answerApproval\(row\.id, req\.requestId, 'deny'\)/);
    expect(panel).toMatch(/openInOffice\(row\.id\)/);
    // the question and the danger label come from the same shared text as the approval card
    expect(panel).toMatch(/dangerSentence\(req\.danger\)/);
    for (const file of sources.filter((f) => !f.endsWith('BoardPanel.tsx'))) {
      expect(text(file), rel(file)).not.toMatch(/answerApproval|openInOffice/);
    }
  });

  it('the board only reads agent state: no message, task or chat is touched', () => {
    for (const file of sources) {
      expect(text(file), rel(file)).not.toMatch(
        /\.messages\b|sendMessage|startTurn|assignTask|getMessages/,
      );
    }
  });
});

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}
