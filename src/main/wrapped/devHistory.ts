import type { RunStep, RunTurn } from '@shared/runRecord';

export type DevHistoryKind = 'rich' | 'sparse' | 'terminal' | 'huge' | 'large';
export const DEV_HISTORY_KINDS: readonly DevHistoryKind[] = [
  'rich',
  'sparse',
  'terminal',
  'huge',
  'large',
];

export interface DevAgent {
  id: string;
  name: string;
  roomId: string | null;
  terminal: boolean;
}

export const DEV_TURN_PREFIX = 'dev-';

const TITLES = [
  'Fix the login redirect on Safari',
  'Add dark mode to the settings page',
  'Refactor the billing module',
  'Write tests for the session store',
  'Investigate the flaky upload test',
  'Rename the user table columns',
  'Speed up the dashboard query',
  'Draft the release notes',
  'Remove the old feature flag',
  'Update dependencies and fix the build',
  'Add pagination to the audit log',
  'Handle an expired token in the API client',
];
const FILES = [
  'src/auth/session.ts',
  'src/auth/login.tsx',
  'src/billing/invoice.ts',
  'src/billing/plans.ts',
  'src/api/client.ts',
  'src/db/migrations/042_users.sql',
  'src/ui/Settings.tsx',
  'src/ui/theme.css',
  'src/ui/Dashboard.tsx',
  'src/lib/format.ts',
  'tests/session.test.ts',
  'tests/billing.test.ts',
  'README.md',
  'package.json',
];

const ENGINE_CYCLE = ['claude-cli', 'codex-cli', 'claude-cli', 'gemini-cli'] as const;
const MODEL_OF: Readonly<Record<string, string>> = {
  'claude-cli': 'claude-sonnet-5-5',
  'codex-cli': 'gpt-5.4',
  'gemini-cli': 'gemini-2.5-pro',
};
const COMMANDS = [
  'git status',
  'git diff',
  'npm test',
  'npm run lint',
  'ls src',
  'npm install',
  'git push origin main',
];

/** A small deterministic generator (mulberry32) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Plan {
  // Turns for each of the last days: index 0 = today.
  perDay: number[];
  scale: number;
  usage: boolean;
}

function planOf(kind: DevHistoryKind, random: () => number, now: number): Plan {
  const today = new Date(now);
  if (kind === 'sparse') return { perDay: [3, 2], scale: 1, usage: true };
  const perDay: number[] = [];
  const days = 27;
  for (let back = 0; back < days; back++) {
    const dow = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back).getDay();
    const weekend = dow === 0 || dow === 6;
    const base = weekend ? Math.floor(random() * 4) : 6 + Math.floor(random() * 11);
    // a quiet day now and then, and a few busy ones
    const roll = random();
    perDay.push(roll < 0.08 ? 0 : roll > 0.9 ? Math.round(base * 1.6) : base);
  }
  perDay[0] = Math.max(perDay[0]!, 4);
  if (kind === 'large') for (let i = 0; i < perDay.length; i++) perDay[i] = perDay[i]! * 20;
  return { perDay, scale: kind === 'huge' ? 60 : 1, usage: kind !== 'terminal' };
}

const WORK_HOURS = [9, 9, 10, 10, 10, 11, 11, 13, 14, 14, 15, 15, 15, 16, 16, 17, 20, 21];

export function devHistory(
  kind: DevHistoryKind,
  agents: readonly DevAgent[],
  now: number,
  seed = 7,
): RunTurn[] {
  const pool = kind === 'terminal' ? agents.filter((a) => a.terminal) : agents;
  if (pool.length === 0) return [];
  const random = rng(seed);
  const plan = planOf(kind, random, now);
  const turns: RunTurn[] = [];
  // a few agents do most of the work
  const weights = pool.map((_, i) => 1 / (i + 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const pickAgent = (): DevAgent => {
    let r = random() * totalWeight;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i]!;
      if (r <= 0) return pool[i]!;
    }
    return pool[pool.length - 1]!;
  };

  plan.perDay.forEach((count, back) => {
    const day = new Date(
      new Date(now).getFullYear(),
      new Date(now).getMonth(),
      new Date(now).getDate() - back,
    );
    // hours are drawn first and sorted so a day's turns go in order
    const hours = Array.from(
      { length: count },
      () => WORK_HOURS[Math.floor(random() * WORK_HOURS.length)]!,
    ).sort((a, b) => a - b);
    hours.forEach((hour, k) => {
      const agent = pickAgent();
      const durationMs = Math.round((90 + random() ** 2 * 1500) * 1000); // 1.5 to 26 minutes, mostly short
      const minute = Math.floor(random() * 50);
      const start = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        hour,
        minute,
        0,
      ).getTime();
      const end = start + durationMs;
      if (end > now - 60_000) return; // nothing finishes in the future
      const roll = random();
      const outcome: RunTurn['outcome'] = roll < 0.04 ? 'error' : roll < 0.09 ? 'stopped' : 'done';
      const id = `${DEV_TURN_PREFIX}${seed}-${kind}-${back}-${k}`;
      const steps: RunStep[] = [];
      let t = start + 800;
      const files = new Set<string>();
      const fileCount = Math.floor(random() * 5.5);
      for (let f = 0; f < fileCount; f++) files.add(FILES[Math.floor(random() * FILES.length)]!);
      const x = rng(seed * 7919 + back * 131 + k * 17 + 3);
      const engine = agent.terminal
        ? 'claude-cli'
        : ENGINE_CYCLE[pool.indexOf(agent) % ENGINE_CYCLE.length]!;
      const holdsCards = engine === 'claude-cli' && !agent.terminal;
      const asks = agent.terminal ? 0 : Math.floor(random() * 3.4);
      for (let a = 0; a < asks && holdsCards; a++) {
        // most answers come in seconds, a few after a coffee
        const wait = Math.round(1200 + x() ** 3 * (x() < 0.07 ? 240_000 : 40_000));
        const roll = x();
        const command = x() < 0.45;
        const cmd = COMMANDS[Math.floor(x() * COMMANDS.length)]!;
        steps.push({
          id: `${id}-ask${a}`,
          type: 'tool',
          at: t,
          end: t + wait + 2000,
          tool: command ? 'Bash' : 'Edit',
          kind: command ? 'command' : 'edit',
          input: command ? cmd : ([...files][a % Math.max(1, files.size)] ?? 'src/app.ts'),
          label: command ? `Run ${cmd}` : 'Edit file',
          ok: roll >= 0.05,
          ...(roll < 0.05 ? { denied: true } : {}),
          ask: {
            at: t,
            answered: t + wait,
            decision: roll < 0.05 ? 'deny' : roll < 0.12 ? 'always_allow' : 'allow_once',
          },
        });
        t += wait + 2500;
      }
      for (let r = 0, reads = Math.floor(x() * 9); r < reads; r++) {
        steps.push({
          id: `${id}-read${r}`,
          type: 'tool',
          at: t,
          end: t + 300,
          tool: r % 3 === 0 ? 'Grep' : 'Read',
          kind: 'read',
          input: FILES[Math.floor(x() * FILES.length)]!,
          label: 'Read file',
          ok: true,
        });
        t += 400;
      }
      if (x() < 0.35) {
        // a command that failed once, now and then three times with the same input (a loop)
        const loop = x() < 0.12 ? 3 : 1;
        for (let r = 0; r < loop; r++) {
          steps.push({
            id: `${id}-bash${r}`,
            type: 'tool',
            at: t,
            end: t + 1500,
            tool: 'Bash',
            kind: 'command',
            input: 'npm run build',
            label: 'Run npm run build',
            ok: false,
            error: 'Exit code 1',
          });
          t += 1800;
        }
      }
      const fresh = x();
      const window = 200_000;
      const marks: RunStep[] = [];
      if (fresh < 0.1)
        marks.push({
          id: `${id}-compact`,
          type: 'mark',
          mark: 'compaction',
          at: t,
          end: t,
          label: 'Context compacted',
        });
      const testRuns = random() < 0.55 ? 1 + Math.floor(random() * 2.5) : 0;
      for (let r = 0; r < testRuns; r++) {
        const failed = random() < 0.15;
        steps.push({
          id: `${id}-test${r}`,
          type: 'tool',
          at: t,
          end: t + 4000,
          tool: 'Bash',
          kind: 'command',
          input: 'npm test',
          label: 'Run npm test',
          ok: !failed,
          facts: { tests: failed ? 'failed' : 'passed' },
        });
        t += 4500;
      }
      const limited = x() < 0.015;
      if (limited)
        marks.push({
          id: `${id}-limit`,
          type: 'mark',
          mark: 'limit',
          at: t,
          end: t,
          ok: false,
          label: 'Usage limit reached',
        });
      steps.push(...marks);
      const reported = plan.usage && !agent.terminal && outcome !== 'stopped';
      const s = plan.scale;
      turns.push({
        v: 1,
        agentId: agent.id,
        turnId: id,
        agentName: agent.name,
        roomId: agent.roomId,
        terminal: agent.terminal,
        startedAt: start,
        endedAt: end,
        outcome,
        title: TITLES[Math.floor(random() * TITLES.length)]!,
        prompt: '',
        steps,
        dropped: 0,
        files: [...files],
        model: MODEL_OF[engine] ?? 'claude-sonnet-5-5',
        engine,
        context: { used: Math.round(window * (0.15 + x() ** 1.5 * 0.82)), window },
        ...(limited ? { limit: 'rejected' as const } : {}),
        ...(reported
          ? {
              usage: {
                input: Math.round((8 + random() * 60) * s),
                output: Math.round((600 + random() ** 2 * 7000) * s),
                cacheRead: Math.round((60_000 + random() ** 2 * 900_000) * s),
                cacheWrite: Math.round((3000 + random() * 40_000) * s),
              },
            }
          : {}),
      });
    });
  });
  return turns;
}

export function devBeans(turns: readonly RunTurn[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of turns) {
    if (t.outcome !== 'done') continue;
    const d = new Date(t.endedAt ?? t.startedAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out[key] = (out[key] ?? 0) + 4;
  }
  return out;
}
