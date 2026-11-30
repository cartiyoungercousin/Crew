// Where the user has been

export interface NavPlace {
  view: string;
  roomId: string | null;
  all: boolean;
  sub: string | null;
  panels: readonly string[];
  scroll?: number;
}

export interface NavHistory {
  // Oldest first; the last entry is where Back goes.
  back: readonly NavPlace[];
  current: NavPlace | null;
  forward: readonly NavPlace[];
}

export const HISTORY_LIMIT = 40;

export const EMPTY_HISTORY: NavHistory = { back: [], current: null, forward: [] };

const kindOf = (ref: string): string => {
  const at = ref.indexOf('|');
  return at < 0 ? ref : ref.slice(0, at);
};

export function placeKey(place: NavPlace): string {
  const panels = [...new Set(place.panels.map(kindOf))].sort().join(',');
  return [place.view, place.roomId ?? '', place.all ? 'all' : 'one', place.sub ?? '', panels].join(
    '|',
  );
}

export const samePlace = (a: NavPlace, b: NavPlace): boolean => placeKey(a) === placeKey(b);

export function normalizePlace(place: NavPlace): NavPlace {
  return { ...place, panels: [...new Set(place.panels)].sort() };
}

export function visit(history: NavHistory, place: NavPlace): NavHistory {
  const next = normalizePlace(place);
  const here = history.current;
  if (here === null) return { back: [], current: next, forward: [] };
  if (samePlace(here, next)) {
    // the same place: take what is new about it (a different detail, a scroll), keep the scroll
    // when none came
    const scroll = next.scroll ?? here.scroll;
    return {
      ...history,
      current: scroll === undefined ? next : { ...next, scroll },
    };
  }
  // NO LOOPS: a place from earlier in the stack is where the user went back to, however they got
  // there
  const key = placeKey(next);
  let at = -1;
  for (let i = history.back.length - 1; i >= 0; i--) {
    if (placeKey(history.back[i]!) === key) {
      at = i;
      break;
    }
  }
  if (at >= 0) {
    return {
      back: history.back.slice(0, at),
      current: next,
      forward: [here].slice(0, HISTORY_LIMIT),
    };
  }
  const back = [...history.back, here];
  return {
    back: back.length > HISTORY_LIMIT ? back.slice(back.length - HISTORY_LIMIT) : back,
    current: next,
    forward: [],
  };
}

// Change the current place without making a new one (a scroll position, a detail).
export function updateCurrent(
  history: NavHistory,
  patch: Partial<Pick<NavPlace, 'scroll'>>,
): NavHistory {
  return history.current === null
    ? history
    : { ...history, current: { ...history.current, ...patch } };
}

export function backTarget(
  history: NavHistory,
  isValid: (place: NavPlace) => boolean = () => true,
): NavPlace | null {
  for (let i = history.back.length - 1; i >= 0; i--) {
    const place = history.back[i]!;
    if (isValid(place)) return place;
  }
  return null;
}

export function forwardTarget(
  history: NavHistory,
  isValid: (place: NavPlace) => boolean = () => true,
): NavPlace | null {
  for (const place of history.forward) if (isValid(place)) return place;
  return null;
}

export interface Moved {
  history: NavHistory;
  place: NavPlace;
}

// Go back one place (skipping the invalid ones, which are dropped). Null when there is nowhere to
// go.
export function goBack(
  history: NavHistory,
  isValid: (place: NavPlace) => boolean = () => true,
): Moved | null {
  const here = history.current;
  if (here === null) return null;
  for (let i = history.back.length - 1; i >= 0; i--) {
    const place = history.back[i]!;
    if (!isValid(place)) continue;
    return {
      place,
      history: {
        back: history.back.slice(0, i),
        current: place,
        forward: [here, ...history.forward].slice(0, HISTORY_LIMIT),
      },
    };
  }
  return null;
}

// Go forward again after a Back.
export function goForward(
  history: NavHistory,
  isValid: (place: NavPlace) => boolean = () => true,
): Moved | null {
  const here = history.current;
  if (here === null) return null;
  for (let i = 0; i < history.forward.length; i++) {
    const place = history.forward[i]!;
    if (!isValid(place)) continue;
    const back = [...history.back, here];
    return {
      place,
      history: {
        back: back.length > HISTORY_LIMIT ? back.slice(back.length - HISTORY_LIMIT) : back,
        current: place,
        forward: history.forward.slice(i + 1),
      },
    };
  }
  return null;
}

export const PANEL_LABEL: Readonly<Record<string, string>> = {
  'screen:reviews': 'Reviews',
  'screen:inbox': 'Inbox',
  'screen:testOutput': 'Test output',
  'screen:rooms': 'Projects',
  'screen:notes': 'Notes',
  'screen:wallet': 'Wallet',
  'screen:roomStyle': 'Customize room',
  runs: 'Run view',
  workflows: 'Workflows',
  wfboard: 'Workflow board',
  sessions: 'Sessions',
  settings: 'Settings',
  broadcast: 'Broadcast',
};

export function panelLabel(ref: string): string {
  return PANEL_LABEL[kindOf(ref)] ?? 'where you were';
}

export interface PlaceNames {
  // the project's name, or null when it is gone or there is none.
  room(roomId: string): string | null;
  // A view's label ("Dashboard").
  view(viewId: string): string;
}

export function placeLabel(place: NavPlace, names: PlaceNames): string {
  const panel = place.panels[0];
  if (panel !== undefined) return panelLabel(panel);
  const room = place.roomId !== null ? names.room(place.roomId) : null;
  const view = names.view(place.view);
  if (place.view === 'office') return room ? `${room} office` : view;
  if (place.view === 'dashboard')
    return place.sub === 'modules' ? 'Dashboard: Modules' : 'Dashboard';
  if (place.all) return `${view}: all projects`;
  return room ? `${room} ${view.toLowerCase()}` : view;
}

// "Back to Atlas site office".
export const backText = (label: string): string => `Back to ${label}`;
