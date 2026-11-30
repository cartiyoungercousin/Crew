import { describe, expect, it } from 'vitest';
import {
  EMPTY_HISTORY,
  HISTORY_LIMIT,
  backTarget,
  backText,
  forwardTarget,
  goBack,
  goForward,
  normalizePlace,
  panelLabel,
  placeKey,
  placeLabel,
  samePlace,
  updateCurrent,
  visit,
  type NavHistory,
  type NavPlace,
  type PlaceNames,
} from './navHistory';

const place = (over: Partial<NavPlace> = {}): NavPlace => ({
  view: 'office',
  roomId: 'atlas',
  all: false,
  sub: null,
  panels: [],
  ...over,
});

const walk = (...places: NavPlace[]): NavHistory =>
  places.reduce((h, p) => visit(h, p), EMPTY_HISTORY);

const names: PlaceNames = {
  room: (id) => ({ atlas: 'Atlas site', ledger: 'Ledger API' })[id] ?? null,
  view: (id) => ({ office: 'Office', board: 'Board', dashboard: 'Dashboard' })[id] ?? id,
};

describe('visiting places', () => {
  it('the first place is the current one and there is nowhere to go back to', () => {
    const h = visit(EMPTY_HISTORY, place());
    expect(h.current).toEqual(place());
    expect(h.back).toEqual([]);
    expect(backTarget(h)).toBeNull();
    expect(goBack(h)).toBeNull();
  });

  it('a new place pushes the old one', () => {
    const h = walk(place(), place({ view: 'board' }));
    expect(h.current?.view).toBe('board');
    expect(h.back.map((p) => p.view)).toEqual(['office']);
    expect(backTarget(h)?.view).toBe('office');
  });

  it('visiting the place you are at changes nothing, and keeps what is new about it', () => {
    const a = walk(place(), place({ view: 'board' }));
    const same = visit(a, place({ view: 'board', scroll: 120 }));
    expect(same.back).toEqual(a.back);
    expect(same.current?.scroll).toBe(120);
    // a later visit without a scroll keeps the one it had
    expect(visit(same, place({ view: 'board' })).current?.scroll).toBe(120);
  });

  it('the project, the scope, the sub-state and the panels each make a different place', () => {
    const base = place();
    expect(samePlace(base, place({ roomId: 'ledger' }))).toBe(false);
    expect(samePlace(base, place({ all: true }))).toBe(false);
    expect(samePlace(base, place({ sub: 'modules' }))).toBe(false);
    expect(samePlace(base, place({ panels: ['settings'] }))).toBe(false);
    expect(samePlace(base, place({ scroll: 9 }))).toBe(true);
  });

  it('the detail of a panel is not part of the place (switching turns in the Run view is one place)', () => {
    const one = place({ panels: ['runs|a:t1'] });
    const two = place({ panels: ['runs|b:t9'] });
    expect(samePlace(one, two)).toBe(true);
    const h = walk(place(), one, two);
    expect(h.back).toHaveLength(1);
    // the newest detail is what Back would reopen
    expect(h.current?.panels).toEqual(['runs|b:t9']);
  });

  it('panels are sorted and de-duplicated, so the order they opened in does not matter', () => {
    const a = normalizePlace(place({ panels: ['workflows', 'screen:reviews', 'workflows'] }));
    expect(a.panels).toEqual(['screen:reviews', 'workflows']);
    expect(placeKey(a)).toBe(placeKey(place({ panels: ['screen:reviews', 'workflows'] })));
  });
});

describe('no loops', () => {
  it('Office, Board, Office, Board never grows past one step', () => {
    let h = walk(place());
    for (let i = 0; i < 12; i++) {
      h = visit(h, place({ view: i % 2 === 0 ? 'board' : 'office' }));
      expect(h.back.length).toBeLessThanOrEqual(1);
    }
  });

  it('visiting a place from earlier drops everything above it', () => {
    const office = place();
    const board = place({ view: 'board' });
    const dash = place({ view: 'dashboard' });
    const settings = place({ view: 'dashboard', panels: ['settings'] });
    let h = walk(office, board, dash, settings);
    expect(h.back).toHaveLength(3);
    h = visit(h, board);
    expect(h.back.map((p) => p.view)).toEqual(['office']);
    expect(h.current?.view).toBe('board');
    // the place it came from can be reached again with Forward
    expect(forwardTarget(h)?.panels).toEqual(['settings']);
  });

  it('A, B, A leaves no step back from A, and Forward returns to B', () => {
    const a = place();
    const b = place({ view: 'board' });
    const h = walk(a, b, a);
    expect(backTarget(h)).toBeNull();
    expect(forwardTarget(h)?.view).toBe('board');
  });
});

describe('limits', () => {
  it('keeps the newest HISTORY_LIMIT places', () => {
    let h = walk(place({ roomId: 'r0' }));
    for (let i = 1; i < HISTORY_LIMIT + 25; i++) h = visit(h, place({ roomId: `r${i}` }));
    expect(h.back).toHaveLength(HISTORY_LIMIT);
    expect(h.back[0]!.roomId).toBe('r24');
    expect(h.back.at(-1)!.roomId).toBe(`r${HISTORY_LIMIT + 23}`);
    expect(h.current!.roomId).toBe(`r${HISTORY_LIMIT + 24}`);
  });

  it('forward is limited too', () => {
    let h = walk(place({ roomId: 'r0' }));
    for (let i = 1; i < HISTORY_LIMIT + 5; i++) h = visit(h, place({ roomId: `r${i}` }));
    for (let i = 0; i < HISTORY_LIMIT; i++) h = goBack(h)!.history;
    expect(h.forward.length).toBeLessThanOrEqual(HISTORY_LIMIT);
  });
});

describe('going back and forward', () => {
  it('Back returns the exact place, with its scroll, and Forward returns', () => {
    const board = place({ view: 'board', roomId: 'ledger', scroll: 340 });
    const dash = place({ view: 'dashboard', sub: 'modules' });
    let h = walk(place(), board, dash);
    const back = goBack(h)!;
    expect(back.place).toEqual(board);
    expect(back.place.scroll).toBe(340);
    h = back.history;
    expect(h.current).toEqual(board);
    expect(h.forward[0]).toEqual(dash);
    const fwd = goForward(h)!;
    expect(fwd.place).toEqual(dash);
    expect(fwd.history.back.at(-1)).toEqual(board);
    expect(goForward(fwd.history)).toBeNull();
  });

  it('a new visit after Back clears Forward', () => {
    let h = walk(place(), place({ view: 'board' }));
    h = goBack(h)!.history;
    expect(h.forward).toHaveLength(1);
    h = visit(h, place({ view: 'dashboard' }));
    expect(h.forward).toEqual([]);
  });

  it('Back walks the whole stack and then stops', () => {
    let h = walk(place(), place({ view: 'board' }), place({ view: 'dashboard' }));
    const seen: string[] = [];
    for (let m = goBack(h); m; m = goBack(h)) {
      seen.push(m.place.view);
      h = m.history;
    }
    expect(seen).toEqual(['board', 'office']);
  });

  it('skips places that are no longer valid, and drops them', () => {
    const h = walk(
      place({ roomId: 'atlas' }),
      place({ roomId: 'gone' }),
      place({ roomId: 'ledger' }),
    );
    const valid = (p: NavPlace) => p.roomId !== 'gone';
    expect(backTarget(h, valid)?.roomId).toBe('atlas');
    const moved = goBack(h, valid)!;
    expect(moved.place.roomId).toBe('atlas');
    expect(moved.history.back).toEqual([]);
    expect(goBack(walk(place({ roomId: 'gone' }), place()), valid)).toBeNull();
  });

  it('updateCurrent changes the scroll without making a place', () => {
    const h = updateCurrent(walk(place(), place({ view: 'board' })), { scroll: 55 });
    expect(h.back).toHaveLength(1);
    expect(h.current?.scroll).toBe(55);
    expect(updateCurrent(EMPTY_HISTORY, { scroll: 1 })).toBe(EMPTY_HISTORY);
  });
});

describe('the words on the Back button', () => {
  it('names the real previous place', () => {
    expect(placeLabel(place(), names)).toBe('Atlas site office');
    expect(placeLabel(place({ view: 'dashboard', all: true }), names)).toBe('Dashboard');
    expect(placeLabel(place({ view: 'dashboard', sub: 'modules' }), names)).toBe(
      'Dashboard: Modules',
    );
    expect(placeLabel(place({ view: 'board' }), names)).toBe('Atlas site board');
    expect(placeLabel(place({ view: 'board', all: true }), names)).toBe('Board: all projects');
    expect(backText(placeLabel(place(), names))).toBe('Back to Atlas site office');
  });

  it('a place with a panel is called after the panel', () => {
    expect(placeLabel(place({ panels: ['screen:reviews'] }), names)).toBe('Reviews');
    expect(placeLabel(place({ panels: ['runs|a:t'] }), names)).toBe('Run view');
    expect(panelLabel('settings')).toBe('Settings');
    expect(panelLabel('mystery')).toBe('where you were');
  });

  it('falls back to the view alone when the project is gone or there is none', () => {
    expect(placeLabel(place({ roomId: 'gone' }), names)).toBe('Office');
    expect(placeLabel(place({ view: 'board', roomId: null }), names)).toBe('Board');
  });
});
