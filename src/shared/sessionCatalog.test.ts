import { describe, expect, it } from 'vitest';
import {
  FOUND_MAX,
  FOUND_SHOWN,
  connectLabel,
  enginesLine,
  exchangeLine,
  firstLine,
  groupFoundProjects,
  initialTicks,
  isActiveNow,
  isClaudeScratchFolder,
  isPreticked,
  looksStillOpen,
  recencyLabel,
  sessionsUpTo,
  turnsLabel,
  visibleProjects,
  type CatalogSession,
} from './sessionCatalog';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// local time on purpose: "today" and "yesterday" are calendar days on the user's computer
const NOW = new Date(2026, 10, 24, 15, 0, 0).getTime();
const at = (daysAgo: number, hour: number) =>
  new Date(2026, 10, 24 - daysAgo, hour, 0, 0).getTime();

function session(over: Partial<CatalogSession> & { folder: string }): CatalogSession {
  return {
    engine: 'claude-cli',
    sessionId: Math.random().toString(36).slice(2),
    title: 'A session',
    untitled: false,
    mtimeMs: NOW - HOUR,
    turns: null,
    lastPrompt: null,
    lastReply: null,
    ...over,
  };
}

describe('recencyLabel', () => {
  it('says active now, today, yesterday and N days ago', () => {
    expect(recencyLabel(NOW - 2 * MIN, NOW)).toBe('active now');
    expect(recencyLabel(at(0, 9), NOW)).toBe('today');
    expect(recencyLabel(at(1, 23), NOW)).toBe('yesterday');
    expect(recencyLabel(at(3, 1), NOW)).toBe('3 days ago');
    expect(recencyLabel(at(13, 10), NOW)).toBe('13 days ago');
  });

  it('goes on in weeks, months and years for the Sessions list', () => {
    expect(recencyLabel(at(14, 10), NOW)).toBe('2 weeks ago');
    expect(recencyLabel(at(45, 10), NOW)).toBe('6 weeks ago');
    expect(recencyLabel(at(100, 10), NOW)).toBe('3 months ago');
    expect(recencyLabel(at(400, 10), NOW)).toBe('a year ago');
    expect(recencyLabel(at(800, 10), NOW)).toBe('2 years ago');
  });

  it('active now is the last five minutes only', () => {
    expect(isActiveNow(NOW - 4 * MIN, NOW)).toBe(true);
    expect(isActiveNow(NOW - 6 * MIN, NOW)).toBe(false);
  });
});

describe('groupFoundProjects', () => {
  const exists = () => true;

  it('groups by folder (either slash, any case) and merges the engines', () => {
    const rows = groupFoundProjects(
      [
        session({ folder: 'C:\\Work\\Shop', engine: 'claude-cli', mtimeMs: NOW - HOUR }),
        session({ folder: 'c:/work/shop', engine: 'codex-cli', mtimeMs: NOW - 2 * HOUR }),
        session({ folder: 'C:\\Work\\Shop', engine: 'gemini-cli', mtimeMs: NOW - 3 * HOUR }),
        session({ folder: 'C:\\Work\\Shop', engine: 'claude-cli', mtimeMs: NOW - 4 * HOUR }),
      ],
      { now: NOW, exists },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      folder: 'C:\\Work\\Shop',
      name: 'Shop',
      engines: ['claude-cli', 'codex-cli', 'gemini-cli'],
      sessionCount: 4,
    });
    expect(enginesLine(rows[0]!.engines)).toBe('Claude Code · Codex · Gemini');
  });

  it('keeps the newest one or two session titles and skips untitled stand-ins', () => {
    const rows = groupFoundProjects(
      [
        session({ folder: '/w/a', title: 'Newest', mtimeMs: NOW - HOUR }),
        session({
          folder: '/w/a',
          title: 'Untitled session',
          untitled: true,
          mtimeMs: NOW - 2 * HOUR,
        }),
        session({ folder: '/w/a', title: 'Second', mtimeMs: NOW - 3 * HOUR }),
        session({ folder: '/w/a', title: 'Third', mtimeMs: NOW - 4 * HOUR }),
      ],
      { now: NOW, exists },
    );
    expect(rows[0]?.titles).toEqual(['Newest', 'Second']);
  });

  it('drops sessions older than 14 days and folders that are gone', () => {
    const rows = groupFoundProjects(
      [
        session({ folder: '/w/fresh', mtimeMs: NOW - 13 * DAY }),
        session({ folder: '/w/stale', mtimeMs: NOW - 15 * DAY }),
        session({ folder: '/w/gone', mtimeMs: NOW - HOUR }),
      ],
      { now: NOW, exists: (f) => f !== '/w/gone' },
    );
    expect(rows.map((r) => r.folder)).toEqual(['/w/fresh']);
  });

  it('sorts by the most recent session and caps the list', () => {
    const many = Array.from({ length: FOUND_MAX + 10 }, (_, i) =>
      session({ folder: `/w/p${i}`, mtimeMs: NOW - (i + 1) * MIN * 10 }),
    );
    const rows = groupFoundProjects([...many].reverse(), { now: NOW, exists });
    expect(rows).toHaveLength(FOUND_MAX);
    expect(rows[0]?.folder).toBe('/w/p0');
    expect(rows[1]?.folder).toBe('/w/p1');
  });

  it('says whether a folder already has a room', () => {
    const rows = groupFoundProjects(
      [session({ folder: '/w/a' }), session({ folder: '/w/b', mtimeMs: NOW - 2 * HOUR })],
      { now: NOW, exists, hasRoom: (f) => f === '/w/a' },
    );
    expect(rows.map((r) => r.hasRoom)).toEqual([true, false]);
  });
});

describe('ticks and the main button', () => {
  const p = (lastMs: number) => ({ folder: `/w/${lastMs}`, lastMs });

  it('ticks the folders touched in the last 24 hours and no others', () => {
    expect(isPreticked({ lastMs: NOW - 23 * HOUR }, NOW)).toBe(true);
    expect(isPreticked({ lastMs: NOW - 25 * HOUR }, NOW)).toBe(false);
    const ticks = initialTicks(
      [
        {
          ...p(NOW - HOUR),
          folder: 'C:\\Work\\A',
          name: 'A',
          engines: [],
          titles: [],
          sessionCount: 1,
          hasRoom: false,
        },
        {
          ...p(NOW - 3 * DAY),
          folder: 'C:\\Work\\B',
          name: 'B',
          engines: [],
          titles: [],
          sessionCount: 1,
          hasRoom: false,
        },
      ],
      NOW,
    );
    expect([...ticks]).toEqual(['c:/work/a']);
  });

  it('labels the one primary button by how many are ticked', () => {
    expect(connectLabel([], NOW)).toBe('Connect');
    expect(connectLabel([p(NOW - HOUR)], NOW)).toBe('Connect 1 active project');
    expect(connectLabel([p(NOW - HOUR), p(NOW - 2 * HOUR)], NOW)).toBe('Connect 2 active projects');
    expect(connectLabel([p(NOW - HOUR), p(NOW - 5 * DAY)], NOW)).toBe('Connect 2 projects');
  });

  it('shows about eight rows until Show more', () => {
    const rows = Array.from({ length: 12 }, (_, i) => i);
    expect(visibleProjects(rows, false)).toHaveLength(FOUND_SHOWN);
    expect(visibleProjects(rows, true)).toHaveLength(12);
  });
});

describe('still open in another window', () => {
  it('a session written to in the last ten minutes, or one live in Crew, asks first', () => {
    expect(looksStillOpen(NOW - 9 * MIN, NOW)).toBe(true);
    expect(looksStillOpen(NOW - 11 * MIN, NOW)).toBe(false);
    expect(looksStillOpen(NOW - DAY, NOW, true)).toBe(true);
  });
});

describe('Claude app scratch workspaces', () => {
  it('are never offered as projects', () => {
    expect(
      isClaudeScratchFolder(
        'C:\\Users\\me\\AppData\\Roaming\\Claude-Data\\scratch-workspaces\\abc',
      ),
    ).toBe(true);
    expect(isClaudeScratchFolder('C:\\Users\\me\\Documents\\Crew')).toBe(false);
    expect(isClaudeScratchFolder('C:\\Users\\me\\scratch-workspaces\\x')).toBe(false);
  });

  it('are recognised on a Mac and in the app’s other data folders too', () => {
    const mac =
      '/Users/sam/Library/Application Support/Claude/scratch-workspaces/862dd7ad/8b4357b4/scratch-2026-12-01-7bd68e';
    expect(isClaudeScratchFolder(mac)).toBe(true);
    expect(
      isClaudeScratchFolder('C:\\Users\\me\\AppData\\Roaming\\Claude\\scratch-workspaces\\a\\b'),
    ).toBe(true);
    expect(
      isClaudeScratchFolder(
        'C:\\Users\\me\\AppData\\Local\\Claude-Data\\claude_abc\\scratch-workspaces\\a',
      ),
    ).toBe(true);
    expect(isClaudeScratchFolder('/home/sam/.config/Claude/scratch-workspaces/a')).toBe(true);
    // a project that only looks similar is still a project
    expect(isClaudeScratchFolder('/Users/sam/Documents/Claude/scratch-workspaces-notes')).toBe(
      false,
    );
    expect(isClaudeScratchFolder('/Users/sam/Library/Application Support/Claude/notes')).toBe(
      false,
    );
  });
});

describe('the Sessions list', () => {
  it('pages by 30 and always shows at least the first page', () => {
    const list = Array.from({ length: 75 }, (_, i) => i);
    expect(sessionsUpTo(list, 1)).toHaveLength(30);
    expect(sessionsUpTo(list, 2)).toHaveLength(60);
    expect(sessionsUpTo(list, 3)).toHaveLength(75);
    expect(sessionsUpTo(list, 0)).toHaveLength(30);
  });

  it('counts turns only when it knows them', () => {
    expect(turnsLabel(null)).toBeNull();
    expect(turnsLabel(0)).toBeNull();
    expect(turnsLabel(1)).toBe('1 turn');
    expect(turnsLabel(12)).toBe('12 turns');
  });

  it('shows the last exchange as one line', () => {
    expect(exchangeLine({ lastPrompt: 'Fix it', lastReply: 'Fixed.' })).toBe('Fix it  →  Fixed.');
    expect(exchangeLine({ lastPrompt: 'Fix it', lastReply: null })).toBe('Fix it');
    expect(exchangeLine({ lastPrompt: null, lastReply: null })).toBeNull();
  });
});

describe('firstLine', () => {
  it('takes the first non-empty line and cuts it', () => {
    expect(firstLine('\n\n  Hello there\nmore')).toBe('Hello there');
    expect(firstLine('x'.repeat(300), 20)).toHaveLength(20);
    expect(firstLine('')).toBe('');
  });
});
