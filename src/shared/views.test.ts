import { describe, expect, it } from 'vitest';
import {
  VIEW_DEFS,
  VIEW_IDS,
  flipTarget,
  isCoverView,
  isViewId,
  viewOrDefault,
  viewsFor,
} from './views';

describe('the view registry', () => {
  it('has one definition for every id, in the order the switcher draws them', () => {
    expect(VIEW_IDS).toEqual(['office', 'board', 'chats', 'deliverables', 'dashboard']);
    for (const id of VIEW_IDS) {
      expect(VIEW_DEFS[id].id).toBe(id);
      expect(VIEW_DEFS[id].label).not.toBe('');
      expect(VIEW_DEFS[id].hint.length).toBeGreaterThan(10);
    }
  });

  it('keeps the office first (it is the room under every other view) and the Dashboard last', () => {
    expect(VIEW_IDS[0]).toBe('office');
    expect(VIEW_IDS.at(-1)).toBe('dashboard');
  });

  it('the console has no office', () => {
    expect(viewsFor('pro').map((v) => v.id)).toEqual([
      'board',
      'chats',
      'deliverables',
      'dashboard',
    ]);
    expect(viewsFor('crew').map((v) => v.id)).toEqual([
      'office',
      'board',
      'chats',
      'deliverables',
      'dashboard',
    ]);
  });

  it('only the views that can show every project offer "All projects"', () => {
    expect(VIEW_IDS.filter((id) => VIEW_DEFS[id].scope)).toEqual([
      'board',
      'chats',
      'deliverables',
      'dashboard',
    ]);
  });

  it('knows an id from a stray string', () => {
    expect(isViewId('board')).toBe(true);
    expect(isViewId('chats')).toBe(true);
    expect(isViewId('deliverables')).toBe(true);
    expect(isViewId('gallery')).toBe(false);
    expect(isViewId(undefined)).toBe(false);
  });

  it('opens each interface on its home view when the remembered one is not its own', () => {
    expect(viewOrDefault('crew', 'board')).toBe('board');
    expect(viewOrDefault('crew', 'nonsense')).toBe('office');
    // Crew's remembered "office" means nothing to the console: it starts on the Dashboard
    expect(viewOrDefault('pro', 'office')).toBe('dashboard');
    expect(viewOrDefault('pro', 'board')).toBe('board');
    expect(viewOrDefault('pro', null)).toBe('dashboard');
  });

  it('every view but the office is a page of its own that covers it', () => {
    expect(VIEW_IDS.filter(isCoverView)).toEqual(['board', 'chats', 'deliverables', 'dashboard']);
  });

  it('Ctrl+Shift+D flips between the office and the Dashboard (the console: the Board and the Dashboard)', () => {
    expect(flipTarget('crew', 'office')).toBe('dashboard');
    expect(flipTarget('crew', 'dashboard')).toBe('office');
    expect(flipTarget('crew', 'board')).toBe('dashboard');
    expect(flipTarget('pro', 'dashboard')).toBe('board');
    expect(flipTarget('pro', 'board')).toBe('dashboard');
  });
});
