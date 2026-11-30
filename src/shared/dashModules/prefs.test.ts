import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MODULES_PREFS,
  MODULE_PANELS,
  NEED_HINT,
  PANEL_NEEDS,
  PANEL_TITLE,
  completeOrder,
  isAvailable,
  isCustomLayout,
  isModulesPrefs,
  movePanel,
  parseModulesPrefs,
  resetLayout,
  setCost,
  shownPanels,
  togglePanel,
  toggleWide,
  visiblePanels,
  type ModulesPrefs,
} from './prefs';

const base = (): ModulesPrefs => parseModulesPrefs(null);

describe('parseModulesPrefs', () => {
  it('gives the default for nothing, and a default that passes its own validator', () => {
    expect(base()).toEqual(DEFAULT_MODULES_PREFS);
    expect(isModulesPrefs(base())).toBe(true);
    expect(isModulesPrefs(DEFAULT_MODULES_PREFS)).toBe(true);
  });

  it('keeps what is valid, fixes what is not, and never throws', () => {
    const p = parseModulesPrefs({
      view: 'modules',
      period: 'forever',
      scheme: 'dark',
      hidden: ['queue', 'queue', 'nope', 7],
      wide: 'fleet',
      order: ['tokens', 'fleet'],
    });
    expect(p.view).toBe('modules');
    expect(p.period).toBe('week');
    expect(p.scheme).toBe('dark');
    expect(p.hidden).toEqual(['queue']);
    expect(p.wide).toEqual([]);
    expect(p.order.slice(0, 2)).toEqual(['tokens', 'fleet']);
    expect(p.order).toHaveLength(MODULE_PANELS.length);
    expect(parseModulesPrefs('garbage')).toEqual(DEFAULT_MODULES_PREFS);
    expect(parseModulesPrefs([1, 2])).toEqual(DEFAULT_MODULES_PREFS);
  });
});

describe('isModulesPrefs (the settings validator)', () => {
  it('refuses shapes the page never writes', () => {
    expect(isModulesPrefs(null)).toBe(false);
    expect(isModulesPrefs([])).toBe(false);
    expect(isModulesPrefs({ ...base(), view: 'office' })).toBe(false);
    expect(isModulesPrefs({ ...base(), period: 'year' })).toBe(false);
    expect(isModulesPrefs({ ...base(), scheme: 'sepia' })).toBe(false);
    expect(isModulesPrefs({ ...base(), hidden: ['bogus'] })).toBe(false);
    expect(isModulesPrefs({ ...base(), hidden: ['queue', 'queue'] })).toBe(false);
    expect(isModulesPrefs({ ...base(), order: 'fleet' })).toBe(false);
    expect(isModulesPrefs({ ...base(), hidden: new Array(40).fill('queue') })).toBe(false);
  });
});

describe('panels with no data', () => {
  const none = { history: false, tokens: false, queue: false, facts: false, cost: false } as const;

  it('leaves out the panels that have nothing to say, and keeps the ones that always do', () => {
    const shown = shownPanels(base(), none);
    expect(shown).toEqual(['overview', 'fleet', 'needs', 'projects', 'deliverables', 'recent']);
    expect(
      shownPanels(base(), {
        history: true,
        tokens: false,
        queue: false,
        facts: false,
        cost: false,
      }),
    ).toEqual([
      'overview',
      'fleet',
      'needs',
      'throughput',
      'duration',
      'quality',
      'parallel',
      'engines',
      'heatmap',
      'projects',
      'deliverables',
      'recent',
    ]);
    expect(
      shownPanels(base(), { history: true, tokens: true, queue: true, facts: true, cost: true }),
    ).toEqual([...MODULE_PANELS]);
    // the cost estimate needs the user's yes as well as tokens: without it every other panel still
    // shows
    expect(
      shownPanels(base(), { history: true, tokens: true, queue: true, facts: true, cost: false }),
    ).toEqual(MODULE_PANELS.filter((id) => id !== 'cost'));
  });

  it('gives every panel a title, a need (or none) and every need a hint', () => {
    for (const id of MODULE_PANELS) {
      expect(PANEL_TITLE[id].length).toBeGreaterThan(2);
      const need = PANEL_NEEDS[id];
      if (need !== null) expect(NEED_HINT[need].length).toBeGreaterThan(5);
      expect(isAvailable(id, none)).toBe(need === null);
    }
  });

  it('steps over a panel that is left out when moving one', () => {
    // queue (no data) and deliverables sit between projects and recent
    const moved = movePanel(base(), 'recent', -1, ['queue', 'deliverables']);
    expect(moved.order.indexOf('recent')).toBe(moved.order.indexOf('projects') - 1);
    expect(moved.order.indexOf('projects')).toBeLessThan(moved.order.indexOf('queue'));
  });
});

describe('layout edits', () => {
  it('completes an order with the panels it lacks, in the default order', () => {
    expect(completeOrder(['recent'])).toEqual([
      'recent',
      ...MODULE_PANELS.filter((p) => p !== 'recent'),
    ]);
    expect(completeOrder([])).toEqual([...MODULE_PANELS]);
  });

  it('turns a panel off and on, and a hidden panel is not drawn', () => {
    const off = togglePanel(base(), 'queue');
    expect(off.hidden).toEqual(['queue']);
    expect(visiblePanels(off)).not.toContain('queue');
    expect(togglePanel(off, 'queue').hidden).toEqual([]);
  });

  it('makes a panel wide and back', () => {
    const w = toggleWide(base(), 'fleet');
    expect(w.wide).toEqual(['fleet']);
    expect(toggleWide(w, 'fleet').wide).toEqual([]);
  });

  it('moves a panel one place among the panels that show, stepping over hidden ones', () => {
    const p = togglePanel(base(), 'needs');
    const moved = movePanel(p, 'throughput', -1);
    // 'needs' is hidden, so one step up passes it and lands before 'fleet'
    expect(visiblePanels(moved).indexOf('throughput')).toBe(
      visiblePanels(moved).indexOf('fleet') - 1,
    );
    const later = movePanel(base(), 'overview', 1);
    expect(later.order[0]).toBe('fleet');
    expect(later.order[1]).toBe('overview');
  });

  it('does nothing at either end', () => {
    expect(movePanel(base(), 'overview', -1)).toEqual(base());
    const last = MODULE_PANELS[MODULE_PANELS.length - 1]!;
    expect(movePanel(base(), last, 1)).toEqual(base());
  });

  it('resets the layout but keeps the view, the period and the appearance', () => {
    const custom = {
      ...togglePanel(toggleWide(base(), 'fleet'), 'queue'),
      view: 'modules' as const,
      period: 'month' as const,
      scheme: 'dark' as const,
    };
    expect(isCustomLayout(custom)).toBe(true);
    const reset = resetLayout(custom);
    expect(isCustomLayout(reset)).toBe(false);
    expect(reset).toMatchObject({
      view: 'modules',
      period: 'month',
      scheme: 'dark',
      hidden: [],
      wide: [],
    });
    expect(isCustomLayout(movePanel(base(), 'fleet', 1))).toBe(true);
  });
});

describe('the opt-in cost estimate', () => {
  it('is off by default, on only for a real true, and validated as a boolean', () => {
    expect(base().cost).toBe(false);
    expect(parseModulesPrefs({ cost: true }).cost).toBe(true);
    expect(parseModulesPrefs({ cost: 'yes' }).cost).toBe(false);
    expect(parseModulesPrefs({ cost: 1 }).cost).toBe(false);
    expect(isModulesPrefs({ ...base(), cost: true })).toBe(true);
    expect(isModulesPrefs({ ...base(), cost: 'yes' })).toBe(false);
    // a value stored before the key existed is still valid
    const old: Record<string, unknown> = { ...base() };
    delete old['cost'];
    expect(isModulesPrefs(old)).toBe(true);
  });

  it('turning it on un-hides the panel; turning it off leaves the layout alone', () => {
    const hidden = { ...base(), hidden: ['cost' as const, 'queue' as const] };
    const on = setCost(hidden, true);
    expect(on.cost).toBe(true);
    expect(on.hidden).toEqual(['queue']);
    const off = setCost(on, false);
    expect(off.cost).toBe(false);
    expect(off.hidden).toEqual(['queue']);
  });

  it('names the panel and says what it needs', () => {
    expect(PANEL_TITLE.cost).toBe('Estimated cost');
    expect(PANEL_NEEDS.cost).toBe('cost');
    expect(NEED_HINT.cost).toMatch(/not a bill/);
  });
});
