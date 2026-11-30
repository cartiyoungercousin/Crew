import { describe, expect, it } from 'vitest';
import type { AgentState } from './agent';
import {
  FirstMessage,
  ONE_BOX_MAX,
  RECENT_ROOMS,
  cleanSentence,
  deriveProjectName,
  guessTemplate,
  recentRooms,
  recentStatusText,
  uniqueProjectName,
} from './oneBox';
import { MAX_ROOM_NAME, projectSlug, type Room } from './rooms';

describe('deriveProjectName', () => {
  it('takes the first meaningful words and drops the lead-in, the verb and the small words', () => {
    expect(deriveProjectName('I want to build a recipe app that keeps my shopping list')).toBe(
      'Recipe app',
    );
    expect(deriveProjectName('Build a web app for tracking my reading')).toBe('Web app');
    expect(deriveProjectName('Can you please make me a personal budget tracker')).toBe(
      'Personal budget tracker',
    );
    expect(deriveProjectName("let's create a tiny CLI to rename photos")).toBe('Tiny CLI');
  });

  it('stops at punctuation and at the words that start the description', () => {
    expect(deriveProjectName('Habit tracker, with streaks and reminders')).toBe('Habit tracker');
    expect(deriveProjectName('A markdown notes app using SQLite')).toBe('Markdown notes app');
    expect(deriveProjectName('Chess engine. Fast. In Rust.')).toBe('Chess engine');
  });

  it('keeps at most four words', () => {
    expect(deriveProjectName('weather dashboard personal home screen widget prototype')).toBe(
      'Weather dashboard personal home',
    );
  });

  it('works on the first line only and ignores links', () => {
    expect(deriveProjectName('Photo gallery\nwith a lot of detail below')).toBe('Photo gallery');
    expect(deriveProjectName('https://example.com/x a clone of it')).toBe('Clone');
  });

  it('never returns an empty name, and never one longer than a room name', () => {
    expect(deriveProjectName('')).toBe('New project');
    expect(deriveProjectName('   ')).toBe('New project');
    expect(deriveProjectName('...')).toBe('New project');
    const long = deriveProjectName('x'.repeat(200));
    expect(long.length).toBeLessThanOrEqual(MAX_ROOM_NAME);
    expect(long.length).toBeGreaterThan(0);
  });

  it('falls back to the words as typed when the sentence is only small words', () => {
    expect(deriveProjectName('build a')).toBe('Build a');
    expect(deriveProjectName('make it')).not.toBe('');
  });

  it('gives a name whose folder slug is always safe', () => {
    for (const s of [
      'a clone of ../../etc/passwd',
      'CON',
      'nul game',
      'C:\\Windows\\System32 tool',
      '日本語のアプリ',
      'Recipe app!!! 🍕',
    ]) {
      const slug = projectSlug(deriveProjectName(s));
      expect(slug).toMatch(/^[a-z0-9-]+$/);
      expect(slug).not.toMatch(/^con$|^nul$/);
    }
  });
});

describe('guessTemplate (plain keyword rules, no AI)', () => {
  const cases: [string, ReturnType<typeof guessTemplate>][] = [
    ['A small app that keeps my recipes and builds a shopping list', 'web'],
    ['a landing page for my bakery', 'web'],
    ['React dashboard for sales numbers', 'web'],
    ['a script that renames the photos in a folder', 'script'],
    ['a python CLI to convert csv to json', 'script'],
    ['automate my weekly backup', 'script'],
    ['write a blog post about sourdough', 'writing'],
    ['draft a cover letter', 'writing'],
    ['an essay on the printing press', 'writing'],
    ['research the best laptops under 1000', 'research'],
    ['compare three note taking apps', 'research'],
    ['look into how solar panels are priced', 'research'],
    ['something fun', 'blank'],
    ['', 'blank'],
  ];
  for (const [sentence, template] of cases) {
    it(`"${sentence}" is ${template}`, () => {
      expect(guessTemplate(sentence)).toBe(template);
    });
  }

  it('lets a first word that names the work outright beat a keyword further on', () => {
    expect(guessTemplate('Research the best way to build a web app')).toBe('research');
    expect(guessTemplate('Write a script for my podcast')).toBe('writing');
  });

  it('matches whole words only', () => {
    expect(guessTemplate('a happy apple')).toBe('blank');
    expect(guessTemplate('Booking.com clone')).toBe('blank');
  });

  it('is case-insensitive and answers the same way every time', () => {
    expect(guessTemplate('A WEB APP')).toBe(guessTemplate('a web app'));
    expect(guessTemplate('ESSAY about cats')).toBe('writing');
  });

  it('breaks a tie in the order web, script, writing, research', () => {
    // one weight-3 keyword each for web ("web") and script ("python")
    expect(guessTemplate('web python')).toBe('web');
  });
});

describe('uniqueProjectName', () => {
  it('keeps a free name', () => {
    expect(uniqueProjectName('Recipe app', () => false)).toBe('Recipe app');
  });

  it('numbers a taken name, comparing as folder names', () => {
    const taken = new Set(['recipe-app', 'recipe-app-2']);
    expect(uniqueProjectName('Recipe app', (slug) => taken.has(slug))).toBe('Recipe app 3');
  });

  it('gives up after a long run without looping forever', () => {
    expect(uniqueProjectName('x', () => true)).toBe('x 99');
  });
});

describe('cleanSentence', () => {
  it('trims, keeps lines and refuses nothing', () => {
    expect(cleanSentence('  hello\r\nworld  ')).toBe('hello\nworld');
    expect(cleanSentence('   ')).toBeNull();
    expect(cleanSentence('')).toBeNull();
  });

  it('cuts a very long paste at the ceiling', () => {
    expect(cleanSentence('x'.repeat(ONE_BOX_MAX + 50))!.length).toBe(ONE_BOX_MAX);
  });
});

describe('FirstMessage: the first message of a project is one message', () => {
  it('gives the text out once, to the lead, and never again', () => {
    const first = new FirstMessage('lead-1', '  Build me a recipe app  ');
    expect(first.waiting).toBe(true);
    expect(first.take()).toEqual({ agentId: 'lead-1', text: 'Build me a recipe app' });
    expect(first.waiting).toBe(false);
    expect(first.take()).toBeNull();
    expect(first.take()).toBeNull();
  });

  it('has nothing to give for an empty sentence', () => {
    const first = new FirstMessage('lead-1', '   ');
    expect(first.waiting).toBe(false);
    expect(first.take()).toBeNull();
  });

  it('survives every path asking at once (intro end, fallback timer, retry): exactly one send', () => {
    const first = new FirstMessage('lead-1', 'go');
    const sent: string[] = [];
    const asks = [() => first.take(), () => first.take(), () => first.take(), () => first.take()];
    for (const ask of asks) {
      const m = ask();
      if (m) sent.push(`${m.agentId}:${m.text}`);
    }
    expect(sent).toEqual(['lead-1:go']);
  });
});

const room = (id: string, over: Partial<Room> = {}): Room => ({
  id,
  name: id,
  folder: `C:\\p\\${id}`,
  createdAt: 1000,
  git: false,
  template: 'blank',
  sort: 0,
  ...over,
});

const agent = (
  id: string,
  roomId: string,
  over: Partial<AgentState> & { ts?: number } = {},
): AgentState => {
  const { ts, ...rest } = over;
  return {
    config: { id, name: `Agent ${id}`, adapter: 'mock', roomId },
    visual: 'idle',
    busy: false,
    taskTitle: '',
    pendingApprovals: [],
    messages: ts === undefined ? [] : [{ id: `${id}-m`, role: 'user', text: 'x', ts }],
    ...rest,
  } as unknown as AgentState;
};

describe('recentRooms ("Continue where you left off")', () => {
  it('lists the rooms by latest activity, newest first, at most five', () => {
    const rooms = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, i) => room(id, { sort: i }));
    const agents = rooms.map((r, i) => agent(`ag-${r.id}`, r.id, { ts: 5000 + i * 100 }));
    const recents = recentRooms(rooms, agents);
    expect(recents).toHaveLength(RECENT_ROOMS);
    expect(recents.map((r) => r.room.id)).toEqual(['g', 'f', 'e', 'd', 'c']);
  });

  it('shows the latest task and the status of the room', () => {
    const rooms = [room('web')];
    const agents = [
      agent('lead', 'web', {
        ts: 4000,
        taskTitle: 'Add a login page',
        visual: 'editing',
        busy: true,
      }),
      agent('tester', 'web', { ts: 3000, taskTitle: 'Old task' }),
    ];
    const [one] = recentRooms(rooms, agents);
    expect(one).toMatchObject({
      task: 'Add a login page',
      status: 'working',
      agentName: 'Agent lead',
      agents: 2,
      lastActive: 4000,
    });
  });

  it('puts somebody waiting for you above an error above work above done above idle', () => {
    const r = [room('r')];
    const status = (...as: AgentState[]) => recentRooms(r, as)[0]!.status;
    expect(status(agent('a', 'r'))).toBe('idle');
    expect(status(agent('a', 'r', { visual: 'done' }))).toBe('done');
    expect(
      status(agent('a', 'r', { visual: 'done' }), agent('b', 'r', { visual: 'running' })),
    ).toBe('working');
    expect(
      status(agent('a', 'r', { visual: 'running' }), agent('b', 'r', { visual: 'error' })),
    ).toBe('error');
    expect(
      status(
        agent('a', 'r', { visual: 'error' }),
        agent('b', 'r', { visual: 'needs_approval', pendingApprovals: [{} as never] }),
      ),
    ).toBe('needs_you');
  });

  it('uses the room age when nobody has said anything, and says no task', () => {
    const [one] = recentRooms([room('quiet', { createdAt: 777 })], []);
    expect(one).toMatchObject({
      task: '',
      status: 'idle',
      agents: 0,
      lastActive: 777,
      agentId: null,
    });
  });

  it('leaves out the scratch room and terminal sessions', () => {
    const rooms = [room('scratch', { template: 'scratch' }), room('p')];
    const term = agent('t', 'p', { ts: 9999, taskTitle: 'terminal' });
    (term.config as { adapter: string }).adapter = 'external';
    const recents = recentRooms(rooms, [term, agent('a', 'scratch', { ts: 5 })]);
    expect(recents.map((r) => r.room.id)).toEqual(['p']);
    expect(recents[0]!.agents).toBe(0);
  });

  it('breaks a tie by the lobby order', () => {
    const rooms = [room('b', { sort: 2, createdAt: 10 }), room('a', { sort: 1, createdAt: 10 })];
    expect(recentRooms(rooms, []).map((r) => r.room.id)).toEqual(['a', 'b']);
  });

  it('has a plain word for every status', () => {
    expect(recentStatusText('needs_you')).toBe('Waiting for you');
    expect(recentStatusText('idle')).toBe('Idle');
  });
});
