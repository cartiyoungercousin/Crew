import type { AgentEvent } from '@shared/events';
import { HOUSE_ENABLED } from '@shared/features';
import type { Handoff } from '@shared/handoff';
import type { ReviewItem } from '@shared/review';
import type { WorkflowRunView } from '@shared/workflow';
import {
  ACHIEVEMENTS,
  DAILY_GOAL,
  offeredAchievements,
  EMPTY_COUNTERS,
  approvalReward,
  dailyFirst,
  dailyGoalReward,
  handoffReward,
  newAchievements,
  reviewAcceptedReward,
  sourceKey,
  testsGreenReward,
  turnReward,
  withComfort,
  workflowReward,
  type BreakdownLine,
  type Counters,
  type LedgerEntry,
  type LedgerReason,
  type StreakState,
} from '@shared/home/economy';
import type { AchievementView, UpkeepView } from '@shared/home/ipc';
import type { Db } from '../storage';
import {
  bumpDaily,
  getDaily,
  getKv,
  getKvJson,
  insertAchievementRow,
  ledgerHasKey,
  listAchievementRows,
  listKvByPrefix,
  setKv,
  setKvJson,
} from '../storage/home';
import {
  handoffWatcher,
  reviewWatcher,
  workflowWatcher,
  type EconomyEvents,
  type StatusWatcher,
} from './economyEvents';
import type { Ledger } from './ledger';

const KV_COUNTERS = 'counters';
const KV_STREAK = 'streak';
const KV_AGENTS = 'agents';
const KV_TOKENS_SEEDED = 'tokens_seeded';
const testKey = (agentId: string): string => `test:${agentId}`;
const tokensKey = (day: string): string => `tokens:${day}`;

// A card waiting for the user; remembered so the answer can be timed.
interface OpenRequest {
  agentId: string;
  ts: number;
}
const REQUEST_TTL_MS = 60 * 60 * 1000;
const MAX_OPEN_REQUESTS = 500;

interface OpenTurn {
  turnId: string;
  files: Set<string>;
  commandIds: Set<string>;
  commandsOk: number;
}

export interface EconomyOptions {
  db: Db;
  ledger: Ledger;
  // Home Comfort (0 when there is no home yet).
  getComfort: () => number;
  now?: () => number;
  /** Called after an achievement was paid (the toast and the badge) */
  onAchievement?: (achievement: AchievementView, entry: LedgerEntry) => void;
}

export class EconomyService implements EconomyEvents {
  private readonly db: Db;
  private readonly ledger: Ledger;
  private readonly getComfort: () => number;
  private readonly now: () => number;
  private readonly onAchievement: EconomyOptions['onAchievement'];
  private readonly open = new Map<string, OpenTurn>();
  private readonly requests = new Map<string, OpenRequest>();
  private readonly reviews: StatusWatcher<ReviewItem>;
  private readonly handoffs: StatusWatcher<Handoff>;
  private readonly runs: StatusWatcher<WorkflowRunView>;

  constructor(options: EconomyOptions) {
    this.db = options.db;
    this.ledger = options.ledger;
    this.getComfort = options.getComfort;
    this.now = options.now ?? Date.now;
    this.onAchievement = options.onAchievement;
    this.reviews = reviewWatcher((r) => this.reviewAccepted(r));
    this.handoffs = handoffWatcher((h) => this.handoffStarted(h));
    this.runs = workflowWatcher((r) => this.workflowDone(r));
    this.seedTokens();
  }

  private seedTokens(): void {
    try {
      if (getKv(this.db, KV_TOKENS_SEEDED) !== null) return;
      this.ledger.transaction(() => {
        const past = listKvByPrefix(this.db, 'tokens:').reduce((sum, row) => {
          const n = Number(JSON.parse(row.value));
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
        const counters = this.counters();
        counters.tokens = Math.max(counters.tokens, Math.floor(past));
        this.saveCounters(counters);
        setKv(this.db, KV_TOKENS_SEEDED, '1');
      });
    } catch {
      // unreadable history: the count simply starts from now
    }
  }

  prime(lists: {
    reviews?: readonly ReviewItem[];
    handoffs?: readonly Handoff[];
    runs?: readonly WorkflowRunView[];
  }): void {
    this.reviews.prime(lists.reviews ?? []);
    this.handoffs.prime(lists.handoffs ?? []);
    this.runs.prime(lists.runs ?? []);
  }

  reviewsChanged(list: readonly ReviewItem[]): void {
    this.reviews.update(list);
  }
  handoffsChanged(list: readonly Handoff[]): void {
    this.handoffs.update(list);
  }
  workflowRunsChanged(list: readonly WorkflowRunView[]): void {
    this.runs.update(list);
  }

  handleEvent(event: AgentEvent): void {
    if (event.replay) return;
    switch (event.type) {
      case 'turn_start':
        if (event.parentId === undefined) {
          this.open.set(event.agentId, {
            turnId: event.turnId,
            files: new Set(),
            commandIds: new Set(),
            commandsOk: 0,
          });
          this.workingNow(this.open.size, event.ts);
        }
        return;
      case 'file_write': {
        // Subagents' writes count too: they are the agent's work in this turn.
        const turn = this.turnOf(event);
        if (turn && event.payload.path !== '') turn.files.add(event.payload.path);
        return;
      }
      case 'tool_start': {
        const turn = this.turnOf(event);
        if (turn && event.payload.kind === 'command') turn.commandIds.add(event.payload.toolUseId);
        return;
      }
      case 'tool_result': {
        const turn = this.turnOf(event);
        if (turn?.commandIds.delete(event.payload.toolUseId) && event.payload.ok) {
          turn.commandsOk += 1;
        }
        return;
      }
      case 'tool_request':
        this.rememberRequest(event.payload.requestId, event.agentId, event.ts);
        return;
      case 'test_result':
        this.testResult(event.agentId, event.payload.toolUseId, event.payload.passed, event.ts);
        return;
      case 'turn_end':
        if (event.parentId === undefined) this.turnEnded(event);
        return;
      default:
        return;
    }
  }

  private turnOf(event: AgentEvent): OpenTurn | undefined {
    const turn = this.open.get(event.agentId);
    return turn && turn.turnId === event.turnId ? turn : undefined;
  }

  private turnEnded(event: Extract<AgentEvent, { type: 'turn_end' }>): void {
    const turn = this.turnOf(event);
    this.open.delete(event.agentId);
    const usage = event.payload.usage;
    this.ledger.transaction(() => {
      if (usage) {
        // Upkeep line (display only): new tokens of the day. Never a ledger row, never Beans.
        const day = this.ledger.dayOf(event.ts);
        const used = usage.input + usage.output + usage.cacheWrite;
        setKvJson(this.db, tokensKey(day), getKvJson<number>(this.db, tokensKey(day), 0) + used);
        const counters = this.counters();
        counters.tokens += used; // feeds the lifetime milestones; tokens themselves never pay
        this.saveCounters(counters);
      }
      // errors, denials and stops never pay for the turn
      if (event.payload.reason === 'done') {
        this.payDoneTurn(event.agentId, event.turnId, event.ts, {
          files: turn?.files.size ?? 0,
          commands: turn?.commandsOk ?? 0,
        });
      }
      this.checkAchievements(event.ts); // any finished turn can cross a token milestone
    });
  }

  private payDoneTurn(
    agentId: string,
    turnId: string,
    ts: number,
    facts: { files: number; commands: number },
  ): void {
    const day = this.ledger.dayOf(ts);
    const daily = getDaily(this.db, day);
    const lines = withComfort(
      turnReward({
        reason: 'done',
        topLevel: true,
        distinctFilesWritten: facts.files,
        commandsOk: facts.commands,
        doneTurnsToday: daily.doneTurns,
      }),
      this.getComfort(),
    );
    const entry = this.ledger.append({
      agentId,
      reason: 'turn_done',
      sourceKey: sourceKey('turn_done', { agentId, id: turnId }),
      sourceIds: [turnId],
      breakdown: lines,
      ts,
    });
    if (!entry) return; // already paid (replay, restart)
    bumpDaily(this.db, day, { doneTurns: 1 });
    const counters = this.counters();
    counters.doneTurns += 1;
    const hour = new Date(ts + this.ledger.offsetAt(ts) * 60_000).getUTCHours();
    if (hour < 4) counters.nightOwl = true;
    this.saveCounters(counters);

    const streak = getKvJson<StreakState>(this.db, KV_STREAK, { lastDay: null, days: 0 });
    const first = dailyFirst(streak, day);
    if (first) {
      const bonus = this.ledger.append({
        agentId,
        reason: 'daily_first',
        sourceKey: sourceKey('daily_first', { id: day }),
        sourceIds: [day],
        breakdown: first.lines,
        ts,
      });
      if (bonus) {
        setKvJson(this.db, KV_STREAK, first.next);
        const best = this.counters();
        best.bestStreak = Math.max(best.bestStreak, first.next.days);
        this.saveCounters(best);
      }
    }
    // The daily goal: once a day (the key carries the day), so it can never be farmed
    const goal = dailyGoalReward(daily.doneTurns + 1);
    if (goal.length > 0) {
      this.ledger.append({
        agentId: null,
        reason: 'achievement',
        sourceKey: sourceKey('achievement', { id: `${DAILY_GOAL.id}:${day}` }),
        sourceIds: [DAILY_GOAL.id, day],
        breakdown: goal,
        ts,
      });
    }
    this.checkAchievements(ts);
  }

  private testResult(agentId: string, toolUseId: string, passed: boolean, ts: number): void {
    this.ledger.transaction(() => {
      const stored = getKv(this.db, testKey(agentId));
      const previous = stored === null ? null : stored === '1';
      setKv(this.db, testKey(agentId), passed ? '1' : '0');
      const reward = testsGreenReward(previous, passed);
      if (reward.length === 0) return;
      const entry = this.pay('tests_green', agentId, toolUseId, reward, ts, true);
      if (!entry) return;
      const counters = this.counters();
      counters.greenFixes += 1;
      this.saveCounters(counters);
      this.checkAchievements(ts);
    });
  }

  private reviewAccepted(review: ReviewItem): void {
    this.ledger.transaction(() => {
      const ts = this.now();
      const entry = this.pay(
        'review_accepted',
        review.agentId,
        review.id,
        reviewAcceptedReward(),
        ts,
        true,
        false,
      );
      if (!entry) return;
      const counters = this.counters();
      counters.reviewsAccepted += 1;
      this.saveCounters(counters);
      this.checkAchievements(ts);
    });
  }

  private handoffStarted(handoff: Handoff): void {
    const reward = handoffReward(handoff.kind, 'started'); // file handoffs: []
    if (reward.length === 0) return;
    this.ledger.transaction(() => {
      const ts = this.now();
      const entry = this.pay('handoff_delivered', handoff.to, handoff.id, reward, ts, true, false);
      if (!entry) return;
      const counters = this.counters();
      counters.handoffs += 1;
      this.saveCounters(counters);
      this.checkAchievements(ts);
    });
  }

  private workflowDone(run: WorkflowRunView): void {
    this.ledger.transaction(() => {
      const ts = this.now();
      const entry = this.pay(
        'workflow_done',
        null,
        run.id,
        workflowReward('done'),
        ts,
        true,
        false,
      );
      if (!entry) return;
      const counters = this.counters();
      counters.workflowsDone += 1;
      this.saveCounters(counters);
      this.checkAchievements(ts);
    });
  }

  private rememberRequest(requestId: string, agentId: string, ts: number): void {
    if (this.requests.size >= MAX_OPEN_REQUESTS) {
      for (const [id, r] of this.requests) {
        if (ts - r.ts > REQUEST_TTL_MS || this.requests.size >= MAX_OPEN_REQUESTS)
          this.requests.delete(id);
        if (this.requests.size < MAX_OPEN_REQUESTS - 50) break;
      }
    }
    this.requests.set(requestId, { agentId, ts });
  }

  ownerAnsweredApproval(agentId: string, requestId: string): void {
    const open = this.requests.get(requestId);
    if (!open || open.agentId !== agentId) return;
    this.requests.delete(requestId);
    const ts = this.now();
    this.ledger.transaction(() => {
      const answered = this.counters();
      answered.approvalsAnswered += 1; // allow and deny count the same
      this.saveCounters(answered);
      this.checkAchievements(ts);
      const day = this.ledger.dayOf(ts);
      const daily = getDaily(this.db, day);
      const reward = approvalReward(ts - open.ts, daily.approvalBeans);
      if (reward.length === 0) return;
      const entry = this.pay('approval_quick', agentId, requestId, reward, ts, true, false);
      if (entry) bumpDaily(this.db, day, { approvalBeans: entry.amount });
    });
  }

  agentsChanged(ownAgentIds: readonly string[]): void {
    this.ledger.transaction(() => {
      const ts = this.now();
      const known = getKvJson<string[] | null>(this.db, KV_AGENTS, null);
      const counters = this.counters();
      if (known === null) {
        // first run: the agents that already exist are the baseline, not "hires"
        setKvJson(this.db, KV_AGENTS, [...ownAgentIds]);
      } else {
        const fresh = ownAgentIds.filter((id) => !known.includes(id));
        if (fresh.length > 0) {
          counters.agentsHired += fresh.length;
          setKvJson(this.db, KV_AGENTS, [...known, ...fresh]);
        }
      }
      counters.maxAgentsAtOnce = Math.max(counters.maxAgentsAtOnce, ownAgentIds.length);
      this.saveCounters(counters);
      this.checkAchievements(ts);
    });
  }

  // agents produced deliverables (DeliverableService.onNew: only new ones, never the first scan of
  // old work)
  deliverablesProduced(count: number): void {
    if (!(count > 0)) return;
    this.ledger.transaction(() => {
      const counters = this.counters();
      counters.deliverables += Math.floor(count);
      this.saveCounters(counters);
      this.checkAchievements(this.now());
    });
  }

  private workingNow(count: number, ts: number): void {
    const counters = this.counters();
    if (count <= counters.maxWorkingAtOnce) return;
    counters.maxWorkingAtOnce = count;
    this.ledger.transaction(() => {
      this.saveCounters(counters);
      this.checkAchievements(ts);
    });
  }

  comfortChanged(comfort: number): void {
    const counters = this.counters();
    if (comfort <= counters.maxComfort) return;
    counters.maxComfort = comfort;
    this.ledger.transaction(() => {
      this.saveCounters(counters);
      this.checkAchievements(this.now());
    });
  }

  /** One earn row; work rewards get the Comfort bonus line */
  private pay(
    reason: LedgerReason,
    agentId: string | null,
    id: string,
    lines: BreakdownLine[],
    ts: number,
    work: boolean,
    keyedByAgent = true,
  ): LedgerEntry | null {
    return this.ledger.append({
      agentId,
      reason,
      sourceKey: sourceKey(reason, keyedByAgent && agentId ? { agentId, id } : { id }),
      sourceIds: [id],
      breakdown: work ? withComfort(lines, this.getComfort()) : lines,
      ts,
    });
  }

  private counters(): Counters {
    const c = { ...EMPTY_COUNTERS, ...getKvJson<Partial<Counters>>(this.db, KV_COUNTERS, {}) };
    // A streak that was already running before the counter existed still counts
    const running = getKvJson<StreakState>(this.db, KV_STREAK, { lastDay: null, days: 0 });
    c.bestStreak = Math.max(c.bestStreak, running.days);
    return c;
  }

  private saveCounters(c: Counters): void {
    setKvJson(this.db, KV_COUNTERS, c);
  }

  private checkAchievements(ts: number): void {
    const have = new Set(listAchievementRows(this.db).map((a) => a.id));
    for (const a of newAchievements(this.counters(), have)) {
      const entry = this.ledger.append({
        agentId: null,
        reason: 'achievement',
        sourceKey: sourceKey('achievement', { id: a.id }),
        sourceIds: [a.id],
        breakdown: [{ label: a.title, amount: a.reward }],
        ts,
      });
      insertAchievementRow(this.db, a.id, ts, entry?.id ?? null);
      if (entry) this.onAchievement?.(toView(a, ts), entry);
    }
  }

  listAchievements(): AchievementView[] {
    const earned = new Map(listAchievementRows(this.db).map((a) => [a.id, a.earnedAt]));
    const counters = this.counters();
    const today = this.ledger.today();
    const goalPaid = ledgerHasKey(
      this.db,
      sourceKey('achievement', { id: `${DAILY_GOAL.id}:${today}` }),
    );
    return [
      ...offeredAchievements(HOUSE_ENABLED).map((a) =>
        toView(a, earned.get(a.id) ?? null, counters),
      ),
      {
        id: DAILY_GOAL.id,
        title: DAILY_GOAL.title,
        description: DAILY_GOAL.description,
        reward: DAILY_GOAL.reward,
        icon: DAILY_GOAL.icon,
        earnedAt: goalPaid ? this.now() : null,
        progress: {
          value: Math.min(DAILY_GOAL.goal, this.doneTurnsToday()),
          goal: DAILY_GOAL.goal,
          unit: 'tasks',
        },
        daily: true,
      },
    ];
  }

  upkeep(day = this.ledger.today()): UpkeepView {
    const tokens = getKvJson<number>(this.db, tokensKey(day), 0);
    return { day, tokens, line: `the office drank ${formatTokens(tokens)} tokens of coffee` };
  }

  /** Done turns paid today (the snapshot's "3 tasks finished today") */
  doneTurnsToday(): number {
    return getDaily(this.db, this.ledger.today()).doneTurns;
  }
}

function toView(
  a: (typeof ACHIEVEMENTS)[number],
  earnedAt: number | null,
  counters?: Counters,
): AchievementView {
  return {
    id: a.id,
    title: a.title,
    description: a.description,
    reward: a.reward,
    icon: a.icon,
    earnedAt,
    ...(counters && a.progress ? { progress: a.progress(counters) } : {}),
  };
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(Math.max(0, Math.floor(n)));
}
