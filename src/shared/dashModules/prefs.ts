// The Dashboard's "Modules" view

// The Dashboard's two views of the same agents: the plain list (the original page) and the
// panelized Modules.
export const DASH_VIEWS = ['list', 'modules'] as const;
export type DashView = (typeof DASH_VIEWS)[number];

// What the charts cover: today (by the hour), the last 7 days or the last 30 days (by the day).
export const MODULE_PERIODS = ['day', 'week', 'month'] as const;
export type ModulePeriod = (typeof MODULE_PERIODS)[number];

export const PERIOD_TEXT: Readonly<Record<ModulePeriod, { short: string; long: string }>> = {
  day: { short: 'Today', long: 'Today' },
  week: { short: '7 days', long: 'Last 7 days' },
  month: { short: '30 days', long: 'Last 30 days' },
};

/** The Modules view's appearance */
export const MODULE_SCHEMES = ['light', 'dark', 'system'] as const;
export type ModuleScheme = (typeof MODULE_SCHEMES)[number];

export const MODULE_PANELS = [
  'overview',
  'fleet',
  'needs',
  'throughput',
  'tokens',
  'window',
  'waiting',
  'approvals',
  'duration',
  'quality',
  'cache',
  'tools',
  'parallel',
  'engines',
  'cost',
  'heatmap',
  'projects',
  'queue',
  'deliverables',
  'recent',
] as const;
export type ModulePanelId = (typeof MODULE_PANELS)[number];

export const isPanelId = (value: unknown): value is ModulePanelId =>
  typeof value === 'string' && (MODULE_PANELS as readonly string[]).includes(value);

export const PANEL_TITLE: Readonly<Record<ModulePanelId, string>> = {
  overview: 'Overview',
  fleet: 'Fleet',
  needs: 'Needs you',
  throughput: 'Throughput',
  tokens: 'Tokens',
  window: 'Usage window',
  waiting: 'Waiting on you',
  approvals: 'Approvals',
  duration: 'Turn duration',
  quality: 'Quality',
  cache: 'Cache and context',
  tools: 'Tools',
  parallel: 'Parallel work',
  engines: 'Engines',
  cost: 'Estimated cost',
  heatmap: 'Activity',
  projects: 'Projects',
  queue: 'Queue',
  deliverables: 'Deliverables',
  recent: 'Recent activity',
};

export type Need = 'history' | 'tokens' | 'queue' | 'facts' | 'cost';

export const PANEL_NEEDS: Readonly<Record<ModulePanelId, Need | null>> = {
  overview: null,
  fleet: null,
  needs: null,
  throughput: 'history',
  tokens: 'tokens',
  window: 'tokens',
  waiting: 'facts',
  approvals: 'facts',
  duration: 'history',
  quality: 'history',
  cache: 'tokens',
  tools: 'facts',
  parallel: 'history',
  engines: 'history',
  cost: 'cost',
  heatmap: 'history',
  projects: null,
  queue: 'queue',
  deliverables: null,
  recent: null,
};

// The line the Panels menu shows beside a panel that is left out for now.
export const NEED_HINT: Readonly<Record<Need, string>> = {
  history: 'Appears after the first finished turn',
  tokens: 'Appears when a turn reports its tokens',
  queue: 'Appears when a message is queued',
  facts: 'Appears once a turn is recorded with its details',
  cost: 'Off: turn it on below (an estimate, not a bill)',
};

export type Availability = Readonly<Record<Need, boolean>>;

export const isAvailable = (id: ModulePanelId, a: Availability): boolean => {
  const need = PANEL_NEEDS[id];
  return need === null || a[need];
};

// The panels to draw: in the user's order, not turned off, and with something to say.
export function shownPanels(prefs: ModulesPrefs, a: Availability): ModulePanelId[] {
  return visiblePanels(prefs).filter((id) => isAvailable(id, a));
}

export interface ModulesPrefs {
  view: DashView;
  period: ModulePeriod;
  scheme: ModuleScheme;
  hidden: ModulePanelId[];
  wide: ModulePanelId[];
  order: ModulePanelId[];
  cost: boolean;
}

export const DEFAULT_MODULES_PREFS: Readonly<ModulesPrefs> = {
  view: 'list',
  period: 'week',
  scheme: 'light',
  hidden: [],
  wide: [],
  order: [...MODULE_PANELS],
  cost: false,
};

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  typeof value === 'string' && (list as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

function panelList(value: unknown): ModulePanelId[] {
  if (!Array.isArray(value)) return [];
  const out: ModulePanelId[] = [];
  for (const id of value) if (isPanelId(id) && !out.includes(id)) out.push(id);
  return out;
}

export function completeOrder(order: readonly ModulePanelId[]): ModulePanelId[] {
  const seen = new Set<ModulePanelId>();
  const out: ModulePanelId[] = [];
  for (const id of [...order, ...MODULE_PANELS]) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function parseModulesPrefs(raw: unknown): ModulesPrefs {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    view: oneOf(DASH_VIEWS, r['view'], DEFAULT_MODULES_PREFS.view),
    period: oneOf(MODULE_PERIODS, r['period'], DEFAULT_MODULES_PREFS.period),
    scheme: oneOf(MODULE_SCHEMES, r['scheme'], DEFAULT_MODULES_PREFS.scheme),
    hidden: panelList(r['hidden']),
    wide: panelList(r['wide']),
    order: completeOrder(panelList(r['order'])),
    cost: r['cost'] === true,
  };
}

export function isModulesPrefs(value: unknown): value is ModulesPrefs {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const list = (x: unknown): boolean =>
    Array.isArray(x) &&
    x.length <= MODULE_PANELS.length &&
    x.every(isPanelId) &&
    new Set(x).size === x.length;
  return (
    (DASH_VIEWS as readonly unknown[]).includes(v['view']) &&
    (MODULE_PERIODS as readonly unknown[]).includes(v['period']) &&
    (MODULE_SCHEMES as readonly unknown[]).includes(v['scheme']) &&
    list(v['hidden']) &&
    list(v['wide']) &&
    list(v['order']) &&
    (v['cost'] === undefined || typeof v['cost'] === 'boolean')
  );
}

export function visiblePanels(prefs: ModulesPrefs): ModulePanelId[] {
  const hidden = new Set(prefs.hidden);
  return completeOrder(prefs.order).filter((id) => !hidden.has(id));
}

// Turn a panel on or off.
export function togglePanel(prefs: ModulesPrefs, id: ModulePanelId): ModulesPrefs {
  const hidden = prefs.hidden.includes(id)
    ? prefs.hidden.filter((h) => h !== id)
    : [...prefs.hidden, id];
  return { ...prefs, hidden };
}

export function toggleWide(prefs: ModulesPrefs, id: ModulePanelId): ModulesPrefs {
  const wide = prefs.wide.includes(id) ? prefs.wide.filter((w) => w !== id) : [...prefs.wide, id];
  return { ...prefs, wide };
}

export function movePanel(
  prefs: ModulesPrefs,
  id: ModulePanelId,
  step: -1 | 1,
  skip: readonly ModulePanelId[] = [],
): ModulesPrefs {
  const order = completeOrder(prefs.order);
  const hidden = new Set([...prefs.hidden, ...skip]);
  const at = order.indexOf(id);
  if (at < 0) return prefs;
  let to = at + step;
  while (to >= 0 && to < order.length && hidden.has(order[to]!)) to += step;
  if (to < 0 || to >= order.length) return prefs;
  const next = [...order];
  next.splice(at, 1);
  next.splice(to, 0, id);
  return { ...prefs, order: next };
}

// turn the opt-in cost estimate on or off (turning it on also un-hides its panel).
export function setCost(prefs: ModulesPrefs, on: boolean): ModulesPrefs {
  return {
    ...prefs,
    cost: on,
    hidden: on ? prefs.hidden.filter((h) => h !== 'cost') : prefs.hidden,
  };
}

export function resetLayout(prefs: ModulesPrefs): ModulesPrefs {
  return { ...prefs, hidden: [], wide: [], order: [...MODULE_PANELS] };
}

export function isCustomLayout(prefs: ModulesPrefs): boolean {
  return (
    prefs.hidden.length > 0 ||
    prefs.wide.length > 0 ||
    completeOrder(prefs.order).some((id, i) => id !== MODULE_PANELS[i])
  );
}
