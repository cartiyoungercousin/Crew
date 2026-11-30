import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const rendererRoot = join(here, '..', '..', '..');
const srcRoot = join(rendererRoot, '..');

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

// Every non-test source file of the Dashboard.
const FILES = readdirSync(here).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f));
const sources = new Map(FILES.map((f) => [f, strip(readFileSync(join(here, f), 'utf8'))]));
const all = [...sources.values()].join('\n');
const read = (path: string): string => strip(readFileSync(path, 'utf8'));

const callsOf = (text: string, name: string): number =>
  (text.match(new RegExp(`window\\.crew\\s*\\.\\s*${name}\\b`, 'g')) ?? []).length;

function functionBody(text: string, name: string): string {
  const start = text.search(new RegExp(`const ${name} = async`));
  expect(start, `${name} is declared`).toBeGreaterThanOrEqual(0);
  const open = text.indexOf('{', text.indexOf('=>', start));
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error(`${name} is not closed`);
}

describe('the Dashboard: what it may ask main', () => {
  it('guards the files it means to (so an empty list is not a vacuous pass)', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(15);
    for (const [file, text] of sources) expect(text.length, file).toBeGreaterThan(20);
    for (const name of [
      'Dashboard.tsx',
      'AgentRow.tsx',
      'NeedsYou.tsx',
      'dashboardActions.ts',
      'StopControl.tsx',
    ]) {
      expect(sources.has(name), name).toBe(true);
    }
  });

  it('calls only answerApproval and stopAgent on window.crew, and only dashboardActions.ts touches it', () => {
    const used = new Set([...all.matchAll(/\bwindow\.crew\s*\??\.\s*(\w+)/g)].map((m) => m[1]!));
    expect([...used].sort()).toEqual(['answerApproval', 'stopAgent']);
    for (const [file, text] of sources) {
      if (file === 'dashboardActions.ts') continue;
      expect(text, `${file} must not touch window.crew`).not.toMatch(/\bwindow\.crew\b/);
    }
    const actions = sources.get('dashboardActions.ts')!;
    expect(callsOf(actions, 'answerApproval')).toBe(1);
    expect(callsOf(actions, 'stopAgent')).toBe(1);
    // and it does not reach the API some other way (an alias, a destructure, a bracket)
    expect(all).not.toMatch(
      /window\s*\[|\bcrew\s*\[|=\s*window\.crew\s*[;,)]|\{[^}]*\}\s*=\s*window\.crew|ipcRenderer/,
    );
  });

  it('never starts a turn, sends, hands off, mints a ticket, or changes a review, task, rule or worktree', () => {
    for (const [file, text] of sources) {
      expect(text, file).not.toMatch(
        /sendMessage|broadcastMessage|startHandoff|startWorkflow|retryWorkflowStep|mintTicket|mintArmedTicket|startTurn|assignTask|createTask|updateTask|deleteTask|acceptReview|discardReview|sendBackReview|mergeWorktree|removeWorktree|saveGuardRule|rewind\(|createAgent|removeAgent|updateAgent|createProject/,
      );
    }
  });

  it('has no network, no process, no model SDK', () => {
    expect(all).not.toMatch(
      /\bfetch\s*\(|XMLHttpRequest|WebSocket|child_process|\bspawn\b|@anthropic-ai|anthropic\.com/,
    );
  });

  it('sends only Allow once and Deny: "Always allow" stays in the chat, where its rule is explained', () => {
    expect(all).not.toMatch(/always_allow|alwaysAllow/);
    const needs = sources.get('NeedsYou.tsx')!;
    const decisions = [...needs.matchAll(/answer\(item, '(\w+)'\)/g)].map((m) => m[1]);
    expect(decisions).toEqual(['allow_once', 'deny']);
  });
});

describe('off track: Dismiss is the owner\'s own click and only remembers "I know"', () => {
  it('dismissOffTrack is imported from the store, called once, from the Dismiss button only', () => {
    const needs = sources.get('NeedsYou.tsx')!;
    expect(needs.match(/\bdismissOffTrack\(/g)).toHaveLength(1);
    expect(needs).toMatch(/onClick=\{\(\) => void dismissOffTrack\(item\.offTrack!\.id\)\}/);
    for (const [file, text] of sources) {
      if (file === 'NeedsYou.tsx') continue;
      expect(text, file).not.toMatch(/\bdismissOffTrack\b/);
    }
  });
});

describe("the answers are the owner's own click", () => {
  it('answerApproval is called once, inside `answer`, which only the Allow and Deny buttons reach', () => {
    const needs = sources.get('NeedsYou.tsx')!;
    expect(needs.match(/\banswerApproval\(/g)).toHaveLength(1);
    expect(functionBody(needs, 'answer')).toMatch(/await answerApproval\(/);
    // declaration + two uses, both click handlers of the two buttons
    const uses = [...needs.matchAll(/void answer\(/g)];
    expect(uses).toHaveLength(2);
    expect(needs).toMatch(
      /className="allow compact"[\s\S]{0,200}onClick=\{\(\) => void answer\(item, 'allow_once'\)\}/,
    );
    expect(needs).toMatch(
      /className="danger compact"[\s\S]{0,200}onClick=\{\(\) => void answer\(item, 'deny'\)\}/,
    );
    // no other file imports it
    for (const [file, text] of sources) {
      if (file === 'NeedsYou.tsx' || file === 'dashboardActions.ts') continue;
      expect(text, file).not.toMatch(/\banswerApproval\b/);
    }
  });

  it('stopAgent is called once, inside confirmStop, which only the confirm button reaches', () => {
    const stop = sources.get('StopControl.tsx')!;
    expect(stop.match(/\bstopAgent\(/g)).toHaveLength(1);
    expect(functionBody(stop, 'confirmStop')).toMatch(/await stopAgent\(/);
    const uses = [...stop.matchAll(/confirmStop\(/g)];
    expect(uses).toHaveLength(1); // the click handler (the declaration is `confirmStop = async`)
    expect(stop).toMatch(
      /className="danger compact"[\s\S]{0,160}onClick=\{\(\) => void confirmStop\(\)\}/,
    );
    // the first button only asks
    expect(stop).toMatch(
      /className="danger compact dash-stop"[\s\S]{0,120}onClick=\{\(\) => setAsking\(true\)\}/,
    );
    for (const [file, text] of sources) {
      if (file === 'StopControl.tsx' || file === 'dashboardActions.ts') continue;
      expect(text, file).not.toMatch(/\bstopAgent\b/);
    }
  });

  it('answerApproval and stopAgent are not part of what a keyboard shortcut or an effect can reach', () => {
    for (const name of [
      'monitorView.ts',
      'DashboardHost.tsx',
      'useDashboard.ts',
      'agentClocks.ts',
    ]) {
      expect(sources.get(name)!, name).not.toMatch(/answerApproval|stopAgent/);
    }
  });
});

describe('the Dashboard only draws state the app already has', () => {
  it("reads stores and the pure model", () => {
    const model = read(join(srcRoot, 'shared', 'dashboard.ts'));
    expect(model).not.toMatch(/window\.|document\.|import .* from '\.\.\/renderer/);
  });

  it('the only setting the page writes is the remembered view (one setting per interface)', () => {
    // KEY: the view is remembered in `ui.monitorView` (Crew) or `ui.proView` (Professional);
    // nothing else is written
    const sets = [...all.matchAll(/settingsStore\.set\(\s*([^,]+),/g)].map((m) => m[1]!.trim());
    expect(sets).toEqual(['keyOf()']);
    const keys = [...all.matchAll(/'(ui\.(?:monitorView|proView))'/g)].map((m) => m[1]);
    expect(new Set(keys)).toEqual(new Set(['ui.monitorView', 'ui.proView']));
  });

  it('the office controller hooks only pause and resume drawing: no calls out of the window', () => {
    const controller = read(join(rendererRoot, 'office', 'OfficeController.ts'));
    const body = functionBodyOfMethod(controller, 'setDashboardShown');
    expect(body).toMatch(/this\.dashboardShown = shown;\s*this\.syncPaused\(\);/);
    expect(body).not.toMatch(/window\.crew/);
    expect(functionBodyOfMethod(controller, 'syncPaused')).toMatch(
      /this\.scene\.setPaused\(this\.houseShown \|\| this\.dashboardShown\)/,
    );
  });

  it('the toolbar switch and the host only change the view', () => {
    expect(sources.get('DashboardHost.tsx')!).not.toMatch(/window\.crew/);
    const switcher = read(join(rendererRoot, 'office', 'ui', 'nav', 'ViewSwitch.tsx'));
    expect(switcher).not.toMatch(/window\.crew/);
    expect(switcher).toMatch(/setView\(def\.id\)/);
  });
});

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) out.push(path);
  }
  return out;
}

const MODULES_DIR = join(here, 'modules');
const MODULE_FILES = walk(MODULES_DIR);
const moduleSources = new Map(
  MODULE_FILES.map((f) => [f.slice(MODULES_DIR.length + 1).replace(/\\/g, '/'), read(f)]),
);
const moduleAll = [...moduleSources.values()].join('\n');

describe('the Modules view: what it may ask main', () => {
  it('guards the files it means to (so an empty list is not a vacuous pass)', () => {
    expect(MODULE_FILES.length).toBeGreaterThanOrEqual(30);
    for (const [file, text] of moduleSources) expect(text.length, file).toBeGreaterThan(20);
    for (const name of [
      'ModulesView.tsx',
      'ModulesBar.tsx',
      'Panel.tsx',
      'data/modulesActions.ts',
      'data/live.ts',
      'data/turns.ts',
      'panels/NeedsPanel.tsx',
      'panels/FleetPanel.tsx',
      'charts/BarChart.tsx',
      'charts/chartMath.ts',
    ])
      expect(moduleSources.has(name), name).toBe(true);
  });

  it('calls only listRuns and modules.turns on window.crew, and only modulesActions.ts touches it', () => {
    const used = new Set(
      [...moduleAll.matchAll(/\bwindow\.crew\s*\??\.\s*(\w+)/g)].map((m) => m[1]!),
    );
    expect([...used].sort()).toEqual(['listRuns', 'modules']);
    for (const [file, text] of moduleSources) {
      if (file === 'data/modulesActions.ts') continue;
      expect(text, `${file} must not touch window.crew`).not.toMatch(/\bwindow\.crew\b/);
    }
    const actions = moduleSources.get('data/modulesActions.ts')!;
    expect(actions.match(/window\.crew\.listRuns\(/g)).toHaveLength(1);
    expect(actions.match(/window\.crew\.modules\.turns\(/g)).toHaveLength(1);
    expect(moduleAll).not.toMatch(
      /window\s*\[|\bcrew\s*\[|=\s*window\.crew\s*[;,)]|\{[^}]*\}\s*=\s*window\.crew|ipcRenderer/,
    );
  });

  it('never answers, stops, starts a turn, sends, hands off, mints a ticket or changes a review, task, rule or worktree', () => {
    for (const [file, text] of moduleSources) {
      expect(text, file).not.toMatch(
        /answerApproval|stopAgent|sendMessage|broadcastMessage|startHandoff|startWorkflow|retryWorkflowStep|mintTicket|mintArmedTicket|startTurn|assignTask|createTask|updateTask|deleteTask|acceptReview|discardReview|sendBackReview|mergeWorktree|removeWorktree|saveGuardRule|rewind\(|createAgent|removeAgent|updateAgent|createProject|clearRunHistory|always_allow|allow_once|\bdeny\b/,
      );
    }
  });

  it('has no network, no process, no model SDK', () => {
    expect(moduleAll).not.toMatch(
      /\bfetch\s*\(|XMLHttpRequest|WebSocket|child_process|\bspawn\b|@anthropic-ai|anthropic\.com/,
    );
  });

  it("names no AI product in its own code", () => {
    // an engine is whatever the agent's adapter says: no product is hard-coded in the view
    expect(moduleAll).not.toMatch(/\b(claude|anthropic|openai|codex|chatgpt|copilot|gemini)\b/i);
  });
});

describe("the Modules view: Allow and Deny are the List view's own", () => {
  it("shows the requests through the List view's NeedsYou, and imports no answer of its own", () => {
    const needs = moduleSources.get('panels/NeedsPanel.tsx')!;
    expect(needs).toMatch(/from '\.\.\/\.\.\/NeedsYou'/);
    expect(needs).toMatch(
      /<NeedsYou items=\{items\} allQuiet=\{allQuiet\} onOpenChat=\{nav\.openChat\} \/>/,
    );
    for (const [file, text] of moduleSources)
      expect(text, file).not.toMatch(/dashboardActions|StopControl/);
    // the one component that answers is still the one the List view has, with its one call
    expect(sources.get('NeedsYou.tsx')!.match(/\banswerApproval\(/g)).toHaveLength(1);
  });

  it('a click in a panel opens something to look at: a chat, the Run view or the Review desk', () => {
    const opens = new Set(
      [...moduleAll.matchAll(/\b(open[A-Z]\w+)\(/g)]
        .map((m) => m[1]!)
        .filter((n) => /^open(RunView|RunHistory|Screen|Chat|Wrapped|HistoryExport)$/.test(n)),
    );
    expect([...opens].sort()).toEqual(['openChat', 'openRunView', 'openScreen']);
  });
});

describe('the Modules view: what it writes and what it keeps running', () => {
  it('writes one setting, its layout, from one file', () => {
    const sets = [...moduleAll.matchAll(/settingsStore\.set\(\s*([^,]+),/g)].map((m) =>
      m[1]!.trim(),
    );
    expect(sets).toEqual(['KEY()']);
    const keys = [...moduleAll.matchAll(/'(ui\.(?:dashboardModules|proDashboard))'/g)].map(
      (m) => m[1],
    );
    expect(new Set(keys)).toEqual(new Set(['ui.dashboardModules', 'ui.proDashboard']));
    for (const [file, text] of moduleSources) {
      if (file === 'modulesPrefs.ts') continue;
      expect(text, file).not.toMatch(/settingsStore\.set|setSetting/);
    }
  });

  it('the live data and the turns are kept only while the view is mounted (retain, release)', () => {
    const view = moduleSources.get('ModulesView.tsx')!;
    expect(view).toMatch(/useEffect\(\(\) => retainLive\(\), \[\]\)/);
    expect(view).toMatch(/useEffect\(\(\) => retainModuleTurns\(\), \[\]\)/);
    for (const name of ['data/live.ts', 'data/turns.ts']) {
      const text = moduleSources.get(name)!;
      expect(text, name).toMatch(/export function retain\w+\(\): \(\) => void/);
      expect(text, name).toMatch(/clearTimeout|clearInterval/);
    }
  });

  it('the List | Modules switch and the menus only change what is drawn', () => {
    for (const name of ['ViewToggle.tsx', 'ModulesBar.tsx', 'MenuButton.tsx', 'Panel.tsx']) {
      expect(moduleSources.get(name)!, name).not.toMatch(/window\.crew/);
    }
    const dash = sources.get('Dashboard.tsx')!;
    expect(dash).toMatch(/<ModulesView onOpenChat=\{onOpenChat\} exportRoomId=\{null\} \/>/);
    // the switch is the shared header's (next to the title), in both layouts
    expect(sources.get('DashHeader.tsx')!).toMatch(/<ViewToggle \/>/);
    expect(dash).toMatch(/<DashHeader/);
  });
});

describe('the Modules view: the models and the read are pure and read only', () => {
  it('the aggregates, layout, prefs, words and chart geometry have no clock, DOM, timer or network', () => {
    const files = [
      join(srcRoot, 'shared', 'dashModules', 'aggregates.ts'),
      join(srcRoot, 'shared', 'dashModules', 'turns.ts'),
      join(srcRoot, 'shared', 'dashModules', 'prefs.ts'),
      join(srcRoot, 'shared', 'dashModules', 'format.ts'),
      join(srcRoot, 'shared', 'dashModules', 'layout.ts'),
      join(MODULES_DIR, 'charts', 'chartMath.ts'),
      join(MODULES_DIR, 'modulesText.ts'),
    ];
    for (const file of files) {
      expect(read(file), file).not.toMatch(
        /Date\.now|new Date\(\)|window\.|document\.|setTimeout|setInterval|requestAnimationFrame|fetch\(|process\.|require\(|from '\.\.\/renderer|from '\.\.\/main/,
      );
    }
  });

  it('the archive read in main only SELECTs: no write, no ticket, no turn, no network', () => {
    const reader = read(join(srcRoot, 'main', 'modules', 'ArchiveReader.ts'));
    const ipc = read(join(srcRoot, 'main', 'modules', 'modulesIpc.ts'));
    expect(reader.match(/this\.db\.(all|run|exec)\b/g)).toEqual(['this.db.all']);
    expect(reader).not.toMatch(/INSERT|UPDATE|DELETE|DROP|CREATE|ALTER/);
    for (const text of [reader, ipc]) {
      expect(text).not.toMatch(
        /mintTicket|mintArmedTicket|startTurn|sendMessage|\.send\(|AgentManager|spawn|child_process|fetch\(|net\.request|answerApproval|stopAgent/,
      );
    }
    expect(ipc.match(/ipcMain\.handle\(/g)).toHaveLength(1);
  });

  it('the preload exposes one member for it (modules.turns), a plain invoke', () => {
    const preload = read(join(srcRoot, 'preload', 'index.ts'));
    expect(preload).toMatch(
      /modules: \{\s*turns: \(request\) => ipcRenderer\.invoke\(MODULES_IPC\.turns, request\),\s*\},/,
    );
  });

  it('mintTicket( is still at exactly 9 sites in ipc.ts, and the Modules read adds none', () => {
    const ipc = read(join(srcRoot, 'main', 'ipc.ts'));
    expect(ipc.match(/\bmintTicket\s*\(/g)).toHaveLength(9);
    expect(read(join(srcRoot, 'main', 'index.ts'))).not.toMatch(/modules[\s\S]{0,80}mintTicket/);
  });
});

function functionBodyOfMethod(text: string, name: string): string {
  const start = text.search(new RegExp(`\\b${name}\\([^)]*\\)(: \\w+)? \\{`));
  expect(start, `${name} is declared`).toBeGreaterThanOrEqual(0);
  const open = text.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error(`${name} is not closed`);
}

const METRIC_PANELS = [
  'WindowPanel',
  'WaitingPanel',
  'ApprovalsPanel',
  'CachePanel',
  'ToolsPanel',
  'ParallelPanel',
  'EnginesPanel',
  'CostPanel',
];

describe('the metric panels: pure numbers from what Crew already recorded', () => {
  it('every metric panel exists, explains how it is computed, and reads no window.crew', () => {
    for (const name of METRIC_PANELS) {
      const text = moduleSources.get(`panels/${name}.tsx`);
      expect(text, name).toBeDefined();
      expect(text!, `${name} has an (i) saying how it is computed`).toMatch(/\binfo=\{INFO\}/);
      expect(text!, name).not.toMatch(/window\.crew|settingsStore|localStorage/);
    }
  });

  it('the aggregates, the facts, the words and the price table are pure: no clock, DOM, timer, network or Node', () => {
    const files = [
      join(srcRoot, 'shared', 'dashModules', 'metrics.ts'),
      join(srcRoot, 'shared', 'dashModules', 'metricText.ts'),
      join(srcRoot, 'shared', 'turnFacts.ts'),
      join(srcRoot, 'shared', 'pricing.ts'),
    ];
    for (const file of files) {
      expect(read(file), file).not.toMatch(
        /Date\.now|new Date\(\)|window\.|document\.|setTimeout|setInterval|requestAnimationFrame|fetch\(|XMLHttpRequest|process\.|require\(|from 'node:|from '\.\.\/renderer|from '\.\.\/main/,
      );
    }
  });

  it('prices live in one file: the view code holds no price, no model id and no dollar rate', () => {
    expect(moduleAll).not.toMatch(/PRICE_TABLE|\binput: \d+(\.\d+)?, output:/);
    // the one importer of the table is the aggregate file; the panel only formats what it is given
    for (const [file, text] of moduleSources) {
      if (!/pricing/.test(text)) continue;
      expect(['panels/CostPanel.tsx'], file).toContain(file);
      expect(text).not.toMatch(/PRICE_TABLE|priceOf|estimateCost/);
    }
    const metrics = read(join(srcRoot, 'shared', 'dashModules', 'metrics.ts'));
    expect(metrics).toMatch(/from '\.\.\/pricing'/);
  });

  it('the cost estimate is opt-in and never called a bill', () => {
    const prefs = read(join(srcRoot, 'shared', 'dashModules', 'prefs.ts'));
    expect(prefs).toMatch(/cost: false,/);
    const view = moduleSources.get('ModulesView.tsx')!;
    expect(view).toMatch(/cost: prefs\.cost && tokens/);
    const panel = moduleSources.get('panels/CostPanel.tsx')!;
    expect(panel).toMatch(/API-equivalent estimate, not a bill/);
    expect(panel).toMatch(/not a bill/i);
    expect(panel).not.toMatch(/\bbilled you\b|\byour bill\b|\byou owe\b/i);
    const bar = moduleSources.get('ModulesBar.tsx')!;
    expect(bar).toMatch(/API-equivalent estimate, not a bill/);
  });

  it('a figure that no turn could give is a dash: the panels say so rather than draw a zero', () => {
    for (const name of METRIC_PANELS) {
      const text = moduleSources.get(`panels/${name}.tsx`)!;
      expect(text, name).toMatch(/Reading the history/);
    }
  });

  it('the metric panels start nothing and answer nothing: the live slice only reads the stores', () => {
    const live = moduleSources.get('data/live.ts')!;
    expect(live).toMatch(/useUsageLive/);
    for (const name of METRIC_PANELS)
      expect(moduleSources.get(`panels/${name}.tsx`)!, name).not.toMatch(
        /\bsend\w*\(|\bstart\w*\(|\bstop\w*\(|\bapprove\w*\(|mintTicket/,
      );
  });
});

const BOARD_DIR = join(rendererRoot, 'office', 'ui', 'workboard');
const BOARD_FILES = walk(BOARD_DIR);
const boardSources = new Map(
  BOARD_FILES.map((f) => [f.slice(BOARD_DIR.length + 1).replace(/\\/g, '/'), read(f)]),
);
const boardAll = [...boardSources.values()].join('\n');

describe('the Board: what it may ask main', () => {
  it('guards the files it means to (so an empty list is not a vacuous pass)', () => {
    expect([...boardSources.keys()].sort()).toEqual([
      'BoardCard.tsx',
      'BoardColumn.tsx',
      'RoomBoardPage.tsx',
      'boardState.ts',
      'useRoomBoard.ts',
      'useThrottled.ts',
    ]);
    for (const [file, text] of boardSources) expect(text.length, file).toBeGreaterThan(20);
  });

  it('touches nothing on window.crew: no read, no write, no event', () => {
    expect(boardAll).not.toMatch(/\bwindow\.crew\b/);
    expect(boardAll).not.toMatch(
      /window\s*\[|\bcrew\s*\[|=\s*window\.crew\s*[;,)]|\{[^}]*\}\s*=\s*window\.crew|ipcRenderer/,
    );
  });

  it('never starts a turn, sends, hands off, mints a ticket, runs a queued message now or changes a review, task, rule or worktree', () => {
    for (const [file, text] of boardSources) {
      expect(text, file).not.toMatch(
        /sendMessage|broadcastMessage|startHandoff|startWorkflow|retryWorkflowStep|mintTicket|mintArmedTicket|startTurn|assignTask|createTask|updateTask|deleteTask|acceptReview|discardReview|sendBackReview|mergeWorktree|removeWorktree|saveGuardRule|rewind\(|createAgent|removeAgent|updateAgent|createProject|enqueueMessage|stopAndSend|runQueuedNow|duplicateQueued|resumeQueue|pauseQueue|removeQueued|pinQueued|updateQueued|clearFinished|always_allow|alwaysAllow/,
      );
    }
  });

  it('has no network, no process, no model SDK', () => {
    expect(boardAll).not.toMatch(
      /\bfetch\s*\(|XMLHttpRequest|WebSocket|child_process|\bspawn\b|@anthropic-ai|anthropic\.com/,
    );
  });

  it("takes exactly two things from the queue: reorder and move, through the queue UI's own actions", () => {
    const used = new Set<string>();
    for (const text of boardSources.values()) {
      for (const m of text.matchAll(/import \{([^}]*)\} from '[^']*queue\/queueActions'/g))
        for (const name of m[1]!
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean))
          used.add(name);
    }
    expect([...used].sort()).toEqual(['moveQueued', 'reorderQueued']);
    expect(boardAll).not.toMatch(/queueStore'[\s\S]{0,40}optimistic/);
  });

  it("answers a request only through the Dashboard's approval rows, and stops only through its confirm", () => {
    expect(boardAll).not.toMatch(/\banswerApproval\b|\bstopAgent\b|dashboardActions/);
    const column = boardSources.get('BoardColumn.tsx')!;
    expect(column).toMatch(/from '\.\.\/dashboard\/NeedsYou'/);
    expect(column).toMatch(
      /<NeedsYou items=\{approvals\} allQuiet=\{false\} onOpenChat=\{onOpenChat\} variant="column" \/>/,
    );
    const card = boardSources.get('BoardCard.tsx')!;
    expect(card).toMatch(/from '\.\.\/dashboard\/StopControl'/);
    expect(card).toMatch(/<StopControl agentId=\{who\.agentId\} name=\{who\.name\} \/>/);
    // and the approval rows still answer from one place, with the two decisions they always had
    const needs = sources.get('NeedsYou.tsx')!;
    expect(needs.match(/\banswerApproval\(/g)).toHaveLength(1);
  });

  it('a click on a card opens something to look at: a chat, the Run view, the review desk or the workflow', () => {
    const opens = new Set(
      [...boardAll.matchAll(/\b(open[A-Z]\w+)\(/g)]
        .map((m) => m[1]!)
        .filter((n) => !/^open(Chat)$/.test(n)),
    );
    expect([...opens].sort()).toEqual([
      'openRunHistory',
      'openRunView',
      'openScreen',
      'openWorkflowPanel',
    ]);
  });

  it('writes no setting and keeps no timer or listener beyond its own window', () => {
    expect(boardAll).not.toMatch(/settingsStore|setSetting|localStorage/);
    for (const name of ['useThrottled.ts']) {
      expect(boardSources.get(name)!, name).toMatch(/clearTimeout/);
    }
    expect(boardSources.get('useRoomBoard.ts')!).toMatch(
      /useEffect\(\(\) => retainUpdateTurns\(\), \[\]\)/,
    );
  });
});

describe('the Board: the model and the navigation history are pure', () => {
  it('the board model, the history, the view list and the palette ranking have no clock, DOM, timer or network', () => {
    const files = ['roomBoard.ts', 'navHistory.ts', 'views.ts', 'palette.ts'].map((f) =>
      join(srcRoot, 'shared', f),
    );
    for (const file of files) {
      expect(read(file), file).not.toMatch(
        /Date\.now|new Date\(\)|window\.|document\.|setTimeout|setInterval|requestAnimationFrame|fetch\(|process\.|require\(|from 'node:|from '\.\.\/renderer|from '\.\.\/main/,
      );
    }
  });

  it('mintTicket( is still at exactly 9 sites in ipc.ts, and the Board adds none', () => {
    const ipc = read(join(srcRoot, 'main', 'ipc.ts'));
    expect(ipc.match(/\bmintTicket\s*\(/g)).toHaveLength(9);
  });
});

const NAV_DIR = join(rendererRoot, 'office', 'ui', 'nav');
const NAV_FILES = walk(NAV_DIR);
const navSources = new Map(
  NAV_FILES.map((f) => [f.slice(NAV_DIR.length + 1).replace(/\\/g, '/'), read(f)]),
);
const navAll = [...navSources.values()].join('\n');

describe('navigation: what it may ask main', () => {
  it('guards the files it means to', () => {
    for (const name of [
      'navStore.ts',
      'BackLink.tsx',
      'ViewHeader.tsx',
      'ViewSwitch.tsx',
      'ProjectBar.tsx',
      'CommandPalette.tsx',
      'commands.ts',
      'crewCommands.ts',
      'views.tsx',
    ])
      expect(navSources.has(name), name).toBe(true);
  });

  it('calls only toggleDeskMode and toggleViewMode on window.crew, and only from crewCommands.ts', () => {
    const used = new Set([...navAll.matchAll(/\bwindow\.crew\s*\??\.\s*(\w+)/g)].map((m) => m[1]!));
    expect([...used].sort()).toEqual(['toggleDeskMode', 'toggleViewMode']);
    for (const [file, text] of navSources) {
      if (file === 'crewCommands.ts') continue;
      expect(text, file).not.toMatch(/\bwindow\.crew\b/);
    }
  });

  it('never starts a turn, answers, stops, sends, hands off, mints a ticket or changes anything the owner made', () => {
    for (const [file, text] of navSources) {
      expect(text, file).not.toMatch(
        /answerApproval|stopAgent|sendMessage|broadcastMessage|startHandoff|startWorkflow|retryWorkflowStep|mintTicket|mintArmedTicket|startTurn|assignTask|createTask|updateTask|deleteTask|acceptReview|discardReview|sendBackReview|mergeWorktree|removeWorktree|saveGuardRule|rewind\(|createAgent|removeAgent|updateAgent|createProject|runQueuedNow|enqueueMessage|always_allow|allow_once/,
      );
    }
    expect(navAll).not.toMatch(
      /\bfetch\s*\(|XMLHttpRequest|WebSocket|child_process|\bspawn\b|@anthropic-ai|anthropic\.com/,
    );
  });

  it('the history only follows the stores and applies a place when the owner asks for Back', () => {
    const store = navSources.get('navStore.ts')!;
    // it applies a place in exactly two functions, both Back and Forward
    expect(store.match(/void applyPlace\(/g)).toHaveLength(2);
    expect(store).toMatch(/export function navBack\(\)/);
    expect(store).toMatch(/export function navForward\(\)/);
  });

  it('writes only the project scope (localStorage) and the view; no other setting', () => {
    const sets = [...navAll.matchAll(/settingsStore\.set\(\s*([^,]+),/g)].map((m) => m[1]!.trim());
    expect(sets).toEqual([]);
  });
});
