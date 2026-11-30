import { formatSpan } from '../runGraph';
import {
  stepDuration,
  stepEnd,
  stepFailed,
  stepWait,
  type RunStep,
  type RunTurn,
} from '../runRecord';
import { redactSecrets } from '../runSafe';
import { fileName, relativePath, relativeText, shortNames } from './paths';
import { clip } from './text';
import { MAX_NAMES, MAX_PHASES, type Phase, type Tally } from './types';

interface Cx {
  root: string | null;
  finished: boolean;
  children: ReadonlyMap<string, RunStep[]>;
  depth: number;
}

const SEARCH_TOOLS = new Set(['Grep', 'Glob']);

const emptyTally = (): Tally => ({
  reads: [],
  searches: 0,
  lists: 0,
  edits: [],
  commands: 0,
  webs: 0,
  tools: 0,
});

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function safe(text: string | undefined, cx: Cx, max: number): string {
  if (!text) return '';
  return clip(redactSecrets(relativeText(text, cx.root)), max);
}

function pathOf(step: RunStep, cx: Cx): string {
  if (!step.input) return '';
  return clip(relativePath(redactSecrets(step.input), cx.root), 200);
}

/** What an approval or a denial was about: a command's first line, else the step's plain words */
function subjectOf(step: RunStep, cx: Cx): string {
  if (step.kind === 'command' && step.input) return safe(step.input, cx, 60);
  return safe(step.label || step.tool || 'a tool call', cx, 60);
}

const isTest = (step: RunStep): boolean =>
  step.kind === 'command' && step.facts?.tests !== undefined;

function span(steps: readonly RunStep[]): number | undefined {
  let first = Infinity;
  let last = -Infinity;
  for (const s of steps) {
    first = Math.min(first, s.began ?? s.at);
    const end = stepEnd(s);
    if (end !== undefined) last = Math.max(last, end);
  }
  return Number.isFinite(first) && Number.isFinite(last) && last >= first
    ? last - first
    : undefined;
}

function listNames(names: readonly string[], shown: number): string {
  const head = names.slice(0, shown);
  const more = names.length - head.length;
  return more > 0 ? `${head.join(', ')} (+${more} more)` : head.join(', ');
}

function groupKeyOf(step: RunStep): string {
  switch (step.kind) {
    case 'read':
      return 'explore';
    case 'edit':
      return 'edit';
    case 'command':
      return 'command';
    case 'web':
      return `web:${step.tool ?? ''}`;
    default:
      return `tool:${step.tool ?? ''}`;
  }
}

function groupPhase(steps: readonly RunStep[], cx: Cx): Phase {
  const first = steps[0] as RunStep;
  const tally = emptyTally();
  const ms = span(steps);
  const base = { tone: 'ok' as const, ...(ms !== undefined ? { ms } : {}), tally };
  if (first.kind === 'read') {
    const reads: string[] = [];
    const patterns: string[] = [];
    for (const s of steps) {
      if (s.tool && SEARCH_TOOLS.has(s.tool)) {
        tally.searches += 1;
        if (s.input) patterns.push(safe(s.input, cx, 40));
      } else if (s.tool === 'LS') tally.lists += 1;
      else {
        const p = pathOf(s, cx);
        const key = p === '' ? `#${s.id}` : p;
        if (!tally.reads.includes(key)) tally.reads.push(key);
        if (p !== '' && !reads.includes(p)) reads.push(p);
      }
    }
    const n = tally.reads.length;
    let title: string;
    if (tally.searches === 0 && tally.lists === 0) {
      title =
        n === 1 && reads[0] !== undefined
          ? `Read ${fileName(reads[0])}`
          : `Read ${plural(n, 'file', 'files')}`;
    } else if (n === 0 && tally.lists === 0) {
      title =
        tally.searches === 1 && patterns[0]
          ? `Searched for "${patterns[0]}"`
          : `Searched ${plural(tally.searches, 'time', 'times')}`;
    } else if (n === 0 && tally.searches === 0) {
      title = `Listed ${plural(tally.lists, 'folder', 'folders')}`;
    } else title = tallyTitle(tally);
    const names = shortNames(reads);
    const detail = [
      names.length > 1 ? listNames(names, 6) : '',
      tally.searches > 1 && patterns.length > 0
        ? `Searched: ${listNames([...new Set(patterns)], 4)}`
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return { kind: 'explore', title, ...(detail ? { detail } : {}), reads, writes: [], ...base };
  }
  if (first.kind === 'edit') {
    const writes: string[] = [];
    for (const s of steps) {
      const p = pathOf(s, cx);
      const key = p === '' ? `#${s.id}` : p;
      if (!tally.edits.includes(key)) tally.edits.push(key);
      if (p !== '' && !writes.includes(p)) writes.push(p);
    }
    const verb = steps.every((s) => s.tool === 'Write') ? 'Wrote' : 'Edited';
    const names = shortNames(writes);
    const title =
      names.length === 0
        ? `${verb} ${plural(tally.edits.length, 'file', 'files')}`
        : `${verb} ${listNames(names, MAX_NAMES)}`;
    const detail = writes.length > MAX_NAMES ? listNames(writes, 8) : '';
    return { kind: 'edit', title, ...(detail ? { detail } : {}), reads: [], writes, ...base };
  }
  if (first.kind === 'command') {
    tally.commands = steps.length;
    const commands = steps.map((s) => safe(s.input || s.label, cx, 60));
    const title =
      steps.length === 1 ? `Ran ${commands[0] ?? 'a command'}` : `Ran ${steps.length} commands`;
    const detail = steps.length > 1 ? listNames(commands, 4).replace(/, /g, ' · ') : '';
    return {
      kind: 'command',
      title,
      ...(detail ? { detail } : {}),
      reads: [],
      writes: [],
      ...base,
    };
  }
  if (first.kind === 'web') {
    tally.webs = steps.length;
    const inputs = steps.map((s) => safe(s.input, cx, 60)).filter(Boolean);
    const fetch = first.tool === 'WebFetch';
    let title: string;
    if (steps.length === 1) {
      title = inputs[0]
        ? fetch
          ? `Fetched ${inputs[0]}`
          : `Searched the web for "${inputs[0]}"`
        : fetch
          ? 'Fetched a page'
          : 'Searched the web';
    } else
      title = fetch ? `Fetched ${steps.length} pages` : `Searched the web ${steps.length} times`;
    const detail = steps.length > 1 ? listNames(inputs, 4).replace(/, /g, ' · ') : '';
    return { kind: 'web', title, ...(detail ? { detail } : {}), reads: [], writes: [], ...base };
  }
  tally.tools = steps.length;
  const tool = safe(first.tool ?? 'a tool', cx, 40);
  return {
    kind: 'tool',
    title: steps.length === 1 ? `Used ${tool}` : `Used ${tool} ${steps.length} times`,
    reads: [],
    writes: [],
    ...base,
  };
}

// "Read 6 files, 3 searches, edited 2 files, ran 4 commands": what a folded run held.
export function tallyTitle(t: Tally): string {
  const parts: string[] = [];
  if (t.reads.length > 0) parts.push(`read ${plural(t.reads.length, 'file', 'files')}`);
  if (t.searches > 0) parts.push(plural(t.searches, 'search', 'searches'));
  if (t.lists > 0) parts.push(plural(t.lists, 'folder listing', 'folder listings'));
  if (t.edits.length > 0) parts.push(`edited ${plural(t.edits.length, 'file', 'files')}`);
  if (t.commands > 0) parts.push(`ran ${plural(t.commands, 'command', 'commands')}`);
  if (t.webs > 0) parts.push(plural(t.webs, 'web lookup', 'web lookups'));
  if (t.tools > 0) parts.push(plural(t.tools, 'other tool call', 'other tool calls'));
  const text = parts.join(', ');
  return text === '' ? 'Some work' : `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

function failedPhase(step: RunStep, cx: Cx): Phase {
  const name = pathOf(step, cx);
  const exit = step.facts?.exit;
  let title: string;
  if (step.kind === 'command')
    title = `Ran ${safe(step.input || step.label, cx, 50)} ✗${exit !== undefined ? ` exit ${exit}` : ''}`;
  else if (step.kind === 'edit')
    title = `Edit failed: ${name ? fileName(name) : safe(step.label, cx, 50)}`;
  else if (step.tool === 'Read') title = `Could not read ${name ? fileName(name) : 'a file'}`;
  else title = `${safe(step.label || step.tool, cx, 60)} ✗`;
  const error = safe(step.error, cx, 140);
  const ms = stepDuration(step);
  return {
    kind: 'error',
    tone: 'failed',
    title,
    ...(error ? { detail: error } : {}),
    ...(ms !== undefined ? { ms } : {}),
    reads: [],
    writes: [],
  };
}

function testPhase(step: RunStep, cx: Cx): Phase {
  const failed = step.facts?.tests === 'failed' || stepFailed(step);
  const n = step.facts?.failed;
  const title = failed
    ? `Ran tests ✗ ${n !== undefined ? `${n} failed` : 'failed'}`
    : 'Ran tests ✓ passed';
  const command = safe(step.input || step.label, cx, 80);
  const error = failed ? safe(step.error, cx, 120) : '';
  const detail = [command, error].filter(Boolean).join(' — ');
  const ms = stepDuration(step);
  return {
    kind: 'test',
    tone: failed ? 'failed' : 'ok',
    title,
    ...(detail ? { detail } : {}),
    ...(ms !== undefined ? { ms } : {}),
    reads: [],
    writes: [],
  };
}

export function decisionText(step: RunStep, root: string | null): string | null {
  if (step.blocked === undefined && step.ask === undefined && !step.denied) return null;
  const cx: Cx = { root, finished: true, children: new Map(), depth: 0 };
  return (step.blocked !== undefined ? blockedPhase(step, cx) : askPhase(step, cx)).title;
}

export function checkText(
  step: RunStep,
  root: string | null,
): { ok: boolean; text: string } | null {
  if (!isTest(step)) return null;
  const cx: Cx = { root, finished: true, children: new Map(), depth: 0 };
  const failed = step.facts?.tests === 'failed' || stepFailed(step);
  const command = safe(step.input || step.label, cx, 50);
  const n = step.facts?.failed;
  return failed
    ? { ok: false, text: `✗ ${command}: ${n !== undefined ? `${n} failed` : 'failed'}` }
    : { ok: true, text: `✓ ${command}: passed` };
}

function askPhase(step: RunStep, cx: Cx): Phase {
  const subject = subjectOf(step, cx);
  const decision = step.ask?.decision ?? (step.denied ? 'deny' : undefined);
  const title =
    decision === 'always_allow'
      ? `Always allowed: ${subject} (you)`
      : decision === 'deny'
        ? `Denied: ${subject} (you)`
        : decision === 'allow_once'
          ? `Approved: ${subject} (you)`
          : `Asked about: ${subject} (no answer recorded)`;
  const wait = stepWait(step);
  const detail = [
    step.ask?.danger ? `Flagged as risky: ${safe(step.ask.danger, cx, 100)}` : '',
    wait !== undefined && wait >= 2000 ? `Answered after ${formatSpan(wait)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    kind: 'approval',
    tone: 'approval',
    title,
    ...(detail ? { detail } : {}),
    reads: [],
    writes: [],
  };
}

function blockedPhase(step: RunStep, cx: Cx): Phase {
  return {
    kind: 'approval',
    tone: 'approval',
    title: `Blocked by a rule: ${subjectOf(step, cx)}`,
    ...(step.blocked ? { detail: safe(step.blocked, cx, 120) } : {}),
    reads: [],
    writes: [],
  };
}

function helperPhase(step: RunStep, cx: Cx): Phase {
  const kids = cx.depth < 3 ? (cx.children.get(step.id) ?? []) : [];
  const children = condense(kids, { ...cx, depth: cx.depth + 1 });
  const capped = capChildren(children);
  const failed = step.helper?.ok === false || step.ok === false;
  const ms = stepDuration(step);
  const input = safe(step.input, cx, 70);
  return {
    kind: 'helper',
    tone: failed ? 'failed' : 'helper',
    title: `Helper agent: ${input || 'working'}`,
    detail: failed
      ? 'The helper reported a problem'
      : step.helper?.end !== undefined
        ? 'Reported back'
        : 'Did not report back',
    ...(ms !== undefined ? { ms } : {}),
    reads: children.flatMap((c) => c.reads),
    writes: children.flatMap((c) => c.writes),
    children: capped,
  };
}

const HELPER_CHILD_CAP = 8;

function capChildren(children: Phase[]): Phase[] {
  if (children.length <= HELPER_CHILD_CAP) return children;
  const kept = children.slice(0, HELPER_CHILD_CAP - 1);
  const rest = children.length - kept.length;
  return [...kept, morePhase(rest)];
}

function morePhase(rest: number): Phase {
  return { kind: 'more', tone: 'neutral', title: `+${rest} more steps`, reads: [], writes: [] };
}

function condense(list: readonly RunStep[], cx: Cx): Phase[] {
  const out: Phase[] = [];
  let group: RunStep[] = [];
  let groupKey = '';
  const flush = (): void => {
    if (group.length > 0) out.push(groupPhase(group, cx));
    group = [];
    groupKey = '';
  };
  for (const step of list) {
    if (step.type === 'message') continue;
    if (step.type === 'mark') {
      flush();
      if (step.mark === 'error' && out.at(-1)?.tone === 'failed') continue;
      if (step.mark === 'error')
        out.push({
          kind: 'error',
          tone: 'failed',
          title: `Error: ${safe(step.label, cx, 90) || 'something went wrong'}`,
          reads: [],
          writes: [],
        });
      else if (step.mark === 'limit')
        out.push({
          kind: 'error',
          tone: 'failed',
          title: 'Usage limit reached',
          reads: [],
          writes: [],
        });
      else if (step.mark === 'compaction')
        out.push({
          kind: 'note',
          tone: 'neutral',
          title: 'Context compacted',
          reads: [],
          writes: [],
        });
      continue;
    }
    if (step.blocked !== undefined) {
      flush();
      out.push(blockedPhase(step, cx));
      continue;
    }
    if (step.denied) {
      flush();
      out.push(askPhase(step, cx));
      continue;
    }
    if (step.kind === 'subagent') {
      flush();
      out.push(helperPhase(step, cx));
      continue;
    }
    if (step.ask) {
      flush();
      out.push(askPhase(step, cx));
      if (stepFailed(step)) out.push(failedPhase(step, cx));
      else if (isTest(step)) out.push(testPhase(step, cx));
      continue;
    }
    if (isTest(step)) {
      flush();
      out.push(testPhase(step, cx));
      continue;
    }
    if (stepFailed(step)) {
      flush();
      out.push(failedPhase(step, cx));
      continue;
    }
    if (cx.finished && stepEnd(step) === undefined) {
      flush();
      out.push({
        kind: 'note',
        tone: 'neutral',
        title: `${safe(step.label || step.tool, cx, 60)} (never finished)`,
        reads: [],
        writes: [],
      });
      continue;
    }
    if (step.tool === 'TodoWrite') continue;
    const key = groupKeyOf(step);
    if (key !== groupKey) flush();
    groupKey = key;
    group.push(step);
  }
  flush();
  return out;
}

function repeated(phases: Phase[]): Phase[] {
  const out: Phase[] = [];
  const counts: number[] = [];
  for (const p of phases) {
    const last = out.at(-1);
    if (
      last &&
      (p.kind === 'test' || p.kind === 'approval') &&
      last.kind === p.kind &&
      last.title === p.title &&
      last.tone === p.tone
    ) {
      counts[out.length - 1] = (counts[out.length - 1] ?? 1) + 1;
      continue;
    }
    out.push(p);
    counts[out.length - 1] = 1;
  }
  return out.map((p, i) =>
    (counts[i] ?? 1) > 1 ? { ...p, title: `${p.title} ×${counts[i]}` } : p,
  );
}

const foldable = (p: Phase): boolean =>
  p.tone === 'ok' && p.tally !== undefined && p.kind !== 'test';

function mergeTallies(phases: readonly Phase[]): Tally {
  const t = emptyTally();
  for (const p of phases) {
    const x = p.tally;
    if (!x) continue;
    for (const k of x.reads) if (!t.reads.includes(k)) t.reads.push(k);
    for (const k of x.edits) if (!t.edits.includes(k)) t.edits.push(k);
    t.searches += x.searches;
    t.lists += x.lists;
    t.commands += x.commands;
    t.webs += x.webs;
    t.tools += x.tools;
  }
  return t;
}

function foldLong(phases: Phase[], max: number): Phase[] {
  if (phases.length <= max) return phases;
  const folded: Phase[] = [];
  let run: Phase[] = [];
  const flush = (): void => {
    if (run.length === 1) folded.push(run[0] as Phase);
    else if (run.length > 1) {
      const tally = mergeTallies(run);
      const ms = run.reduce((sum, p) => sum + (p.ms ?? 0), 0);
      folded.push({
        kind: 'mixed',
        tone: 'ok',
        title: tallyTitle(tally),
        ...(ms > 0 ? { ms } : {}),
        reads: [...new Set(run.flatMap((p) => p.reads))],
        writes: [...new Set(run.flatMap((p) => p.writes))],
        tally,
      });
    }
    run = [];
  };
  for (const p of phases) {
    if (foldable(p)) run.push(p);
    else {
      flush();
      folded.push(p);
    }
  }
  flush();
  if (folded.length <= max) return folded;
  const kept = folded.slice(0, max - 1);
  const dropped = folded.slice(max - 1);
  return [
    ...kept,
    {
      ...morePhase(dropped.length),
      title: `+${dropped.length} more phases`,
      reads: [...new Set(dropped.flatMap((p) => p.reads))],
      writes: [...new Set(dropped.flatMap((p) => p.writes))],
    },
  ];
}

export function condenseTurn(turn: RunTurn, root: string | null, max = MAX_PHASES): Phase[] {
  const ordered = turn.steps
    .map((step, index) => ({ step, index }))
    .sort((a, b) => a.step.at - b.step.at || a.index - b.index)
    .map((x) => x.step);
  const ids = new Set(ordered.map((s) => s.id));
  const children = new Map<string, RunStep[]>();
  const top: RunStep[] = [];
  for (const s of ordered) {
    if (s.parent !== undefined && ids.has(s.parent)) {
      const list = children.get(s.parent) ?? [];
      list.push(s);
      children.set(s.parent, list);
    } else top.push(s);
  }
  const cx: Cx = { root, finished: turn.outcome !== 'running', children, depth: 0 };
  return foldLong(repeated(condense(top, cx)), max);
}

// Every step of a turn, helpers' included, in order.
export function allSteps(turn: RunTurn): RunStep[] {
  return [...turn.steps].sort((a, b) => a.at - b.at);
}
