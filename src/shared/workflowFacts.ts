export const GATE_DECISIONS = [
  'approved',
  'rejected',
  'accepted',
  'sent_back',
  'picked',
  'continued',
  'stopped',
] as const;
export type GateDecision = (typeof GATE_DECISIONS)[number];

export const isGateDecision = (value: unknown): value is GateDecision =>
  typeof value === 'string' && (GATE_DECISIONS as readonly string[]).includes(value);

export type FactSource = 'check' | 'agent' | 'gate' | 'loop' | 'any' | 'run';

export type FactValueKind = 'bool' | 'number' | 'glob' | 'decision';

export interface FactSpec {
  kind: FactValueKind;
  source: FactSource;
  label: string;
}

export const CONDITION_FACTS = {
  'check.passed': { kind: 'bool', source: 'check', label: 'the check passed' },
  'check.exitCode': { kind: 'number', source: 'check', label: 'the check exit code' },
  'files.match': { kind: 'glob', source: 'agent', label: 'a changed file matches' },
  'diff.size': { kind: 'number', source: 'agent', label: 'lines changed (added + removed)' },
  'gate.decision': { kind: 'decision', source: 'gate', label: 'the owner decided' },
  'guard.blocked': { kind: 'bool', source: 'any', label: 'a guard rule blocked something' },
  'usage.limit': { kind: 'bool', source: 'run', label: 'the usage limit was reached' },
  'step.failed': { kind: 'bool', source: 'any', label: 'a step failed' },
  'loop.count': { kind: 'number', source: 'loop', label: 'laps done' },
} as const satisfies Record<string, FactSpec>;

export type ConditionFact = keyof typeof CONDITION_FACTS;
export const CONDITION_FACT_NAMES = Object.keys(CONDITION_FACTS) as ConditionFact[];

export type ConditionOp =
  'is' | 'is_not' | 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'matches' | 'not_matches';

export const OPS_BY_KIND: Record<FactValueKind, readonly ConditionOp[]> = {
  bool: ['is', 'is_not'],
  number: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte'],
  glob: ['matches', 'not_matches'],
  decision: ['is', 'is_not'],
};

export interface Condition {
  fact: ConditionFact;
  op: ConditionOp;
  value: string | number | boolean;
  of?: string;
}

export interface StepFacts {
  checkPassed?: boolean;
  checkExitCode?: number;
  filesChanged?: string[];
  diffSize?: number;
  gateDecision?: GateDecision;
  guardBlocked?: boolean;
  failed?: boolean;
  loopCount?: number;
}

export interface RunFacts {
  byStep: Record<string, StepFacts>;
  latest: { check?: string; agent?: string; gate?: string; loop?: string };
  guardBlockedAny: boolean;
  usageLimit: boolean;
  triggerFiles: string[];
}

export function emptyFacts(): RunFacts {
  return { byStep: {}, latest: {}, guardBlockedAny: false, usageLimit: false, triggerFiles: [] };
}

export function recordTriggerFiles(facts: RunFacts, files: readonly string[]): void {
  facts.triggerFiles = files.filter((f): f is string => typeof f === 'string');
}

const own = (facts: RunFacts, name: string): StepFacts => (facts.byStep[name] ??= {});

function assertBool(value: unknown, what: string): asserts value is boolean {
  if (typeof value !== 'boolean') throw new TypeError(`fact ${what} must be a boolean`);
}
function assertNumber(value: unknown, what: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`fact ${what} must be a finite number`);
  }
}

export function recordCheck(
  facts: RunFacts,
  name: string,
  exitCode: number,
  passed: boolean,
): void {
  assertNumber(exitCode, 'check.exitCode');
  assertBool(passed, 'check.passed');
  const step = own(facts, name);
  step.checkExitCode = exitCode;
  step.checkPassed = passed;
  facts.latest.check = name;
}

export function recordAgentStep(
  facts: RunFacts,
  name: string,
  filesChanged: readonly string[],
  diffSize: number | undefined,
): void {
  if (diffSize !== undefined) assertNumber(diffSize, 'diff.size');
  const step = own(facts, name);
  step.filesChanged = filesChanged.filter((f): f is string => typeof f === 'string');
  if (diffSize !== undefined) step.diffSize = diffSize;
  facts.latest.agent = name;
}

export function recordGate(facts: RunFacts, name: string, decision: GateDecision): void {
  if (!isGateDecision(decision)) throw new TypeError('fact gate.decision must be a known decision');
  own(facts, name).gateDecision = decision;
  facts.latest.gate = name;
}

export function recordGuardBlocked(facts: RunFacts, name: string, blocked: boolean): void {
  assertBool(blocked, 'guard.blocked');
  own(facts, name).guardBlocked = blocked;
  if (blocked) facts.guardBlockedAny = true;
}

export function recordFailed(facts: RunFacts, name: string, failed: boolean): void {
  assertBool(failed, 'step.failed');
  own(facts, name).failed = failed;
}

export function recordLoopCount(facts: RunFacts, name: string, count: number): void {
  assertNumber(count, 'loop.count');
  own(facts, name).loopCount = count;
  facts.latest.loop = name;
}

export function recordUsageLimit(facts: RunFacts, limited: boolean): void {
  assertBool(limited, 'usage.limit');
  facts.usageLimit = limited;
}

export function assertFactsOnly(facts: RunFacts): void {
  for (const [name, step] of Object.entries(facts.byStep)) {
    for (const [key, value] of Object.entries(step)) {
      const where = `${name}.${key}`;
      switch (key) {
        case 'checkPassed':
        case 'guardBlocked':
        case 'failed':
          assertBool(value, where);
          break;
        case 'checkExitCode':
        case 'diffSize':
        case 'loopCount':
          assertNumber(value, where);
          break;
        case 'filesChanged':
          if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
            throw new TypeError(`fact ${where} must be a list of paths`);
          }
          break;
        case 'gateDecision':
          if (!isGateDecision(value)) throw new TypeError(`fact ${where} must be a known decision`);
          break;
        default:
          throw new TypeError(`unknown fact ${where}`);
      }
    }
  }
  if (!Array.isArray(facts.triggerFiles) || facts.triggerFiles.some((v) => typeof v !== 'string')) {
    throw new TypeError('fact triggerFiles must be a list of paths');
  }
  assertBool(facts.guardBlockedAny, 'guardBlockedAny');
  assertBool(facts.usageLimit, 'usageLimit');
}

export function globToRegExp(glob: string): RegExp {
  let out = '';
  let braces = 0;
  const g = glob.replace(/\\/g, '/');
  for (let i = 0; i < g.length; i++) {
    const c = g[i] ?? '';
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') {
          i++;
          out += '(?:.*/)?';
        } else out += '.*';
      } else out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '{') {
      braces++;
      out += '(?:';
    } else if (c === '}' && braces > 0) {
      braces--;
      out += ')';
    } else if (c === ',' && braces > 0) out += '|';
    else out += c.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/[{}]/g, '\\$&');
  }
  while (braces-- > 0) out += ')';
  return new RegExp(`^${out}$`, 'i');
}

export const matchesGlob = (path: string, glob: string): boolean =>
  globToRegExp(glob).test(path.replace(/\\/g, '/').replace(/^\.\//, ''));

function stepFor(
  facts: RunFacts,
  fact: ConditionFact,
  of: string | undefined,
): StepFacts | undefined {
  if (of !== undefined) return facts.byStep[of];
  const spec = CONDITION_FACTS[fact];
  const name =
    spec.source === 'check'
      ? facts.latest.check
      : spec.source === 'agent'
        ? facts.latest.agent
        : spec.source === 'gate'
          ? facts.latest.gate
          : spec.source === 'loop'
            ? facts.latest.loop
            : undefined;
  return name === undefined ? undefined : facts.byStep[name];
}

function compareNumber(op: ConditionOp, a: number, b: number): boolean {
  switch (op) {
    case 'eq':
      return a === b;
    case 'ne':
      return a !== b;
    case 'gt':
      return a > b;
    case 'gte':
      return a >= b;
    case 'lt':
      return a < b;
    case 'lte':
      return a <= b;
    default:
      return false;
  }
}

export function evaluateCondition(condition: Condition, facts: RunFacts): boolean {
  assertFactsOnly(facts);
  const spec = CONDITION_FACTS[condition.fact];
  const step = stepFor(facts, condition.fact, condition.of);
  switch (condition.fact) {
    case 'check.passed':
    case 'guard.blocked':
    case 'usage.limit':
    case 'step.failed': {
      const actual =
        condition.fact === 'check.passed'
          ? step?.checkPassed
          : condition.fact === 'usage.limit'
            ? facts.usageLimit
            : condition.fact === 'step.failed'
              ? (step?.failed ?? false)
              : condition.of !== undefined
                ? (step?.guardBlocked ?? false)
                : facts.guardBlockedAny;
      if (actual === undefined) return false;
      const wanted = condition.value === true || condition.value === 'true';
      return condition.op === 'is_not' ? actual !== wanted : actual === wanted;
    }
    case 'check.exitCode':
    case 'diff.size':
    case 'loop.count': {
      const actual =
        condition.fact === 'check.exitCode'
          ? step?.checkExitCode
          : condition.fact === 'diff.size'
            ? step?.diffSize
            : step?.loopCount;
      const wanted = Number(condition.value);
      if (actual === undefined || !Number.isFinite(wanted)) return false;
      return compareNumber(condition.op, actual, wanted);
    }
    case 'files.match': {
      const files =
        step?.filesChanged ??
        (condition.of === undefined &&
        facts.latest.agent === undefined &&
        facts.triggerFiles.length > 0
          ? facts.triggerFiles
          : undefined);
      if (files === undefined) return false;
      const hit = files.some((f) => matchesGlob(f, String(condition.value)));
      return condition.op === 'not_matches' ? !hit : hit;
    }
    case 'gate.decision': {
      const actual = step?.gateDecision;
      if (actual === undefined) return false;
      return condition.op === 'is_not' ? actual !== condition.value : actual === condition.value;
    }
    default:
      // Exhaustive: a new fact must be handled above.
      void spec;
      return false;
  }
}

export type ConditionProblem =
  | { kind: 'fact'; message: string }
  | { kind: 'op'; message: string }
  | { kind: 'value'; message: string };

export function conditionProblem(raw: unknown): ConditionProblem | null {
  if (typeof raw !== 'object' || raw === null) return { kind: 'fact', message: 'Pick a fact.' };
  const c = raw as Partial<Condition>;
  if (typeof c.fact !== 'string' || !(c.fact in CONDITION_FACTS)) {
    return { kind: 'fact', message: 'Pick one of the facts a condition can read.' };
  }
  const spec = CONDITION_FACTS[c.fact as ConditionFact];
  if (typeof c.op !== 'string' || !(OPS_BY_KIND[spec.kind] as readonly string[]).includes(c.op)) {
    return { kind: 'op', message: `That comparison does not fit "${spec.label}".` };
  }
  if (spec.kind === 'bool' && typeof c.value !== 'boolean') {
    return { kind: 'value', message: 'Use yes or no.' };
  }
  if (spec.kind === 'number' && (typeof c.value !== 'number' || !Number.isFinite(c.value))) {
    return { kind: 'value', message: 'Use a number.' };
  }
  if (
    spec.kind === 'glob' &&
    (typeof c.value !== 'string' || c.value.trim() === '' || c.value.length > 200)
  ) {
    return { kind: 'value', message: 'Type a file pattern such as src/**.' };
  }
  if (spec.kind === 'decision' && !isGateDecision(c.value)) {
    return { kind: 'value', message: 'Pick one of the owner decisions.' };
  }
  if (c.of !== undefined && typeof c.of !== 'string') {
    return { kind: 'fact', message: 'The step name is not valid.' };
  }
  return null;
}

const OP_TEXT: Record<ConditionOp, string> = {
  is: 'is',
  is_not: 'is not',
  eq: '=',
  ne: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
  matches: 'matches',
  not_matches: 'matches none of',
};

export function describeCondition(condition: Condition): string {
  const spec = CONDITION_FACTS[condition.fact];
  const of = condition.of ? ` (${condition.of})` : '';
  const value =
    typeof condition.value === 'boolean'
      ? condition.value
        ? 'yes'
        : 'no'
      : String(condition.value);
  return `${spec.label}${of} ${OP_TEXT[condition.op]} ${value}`;
}
