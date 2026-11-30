import { randomUUID } from 'node:crypto';
import type { QuietHours, Workflow } from '@shared/workflow';
import { worstCaseTurns } from '@shared/workflow';
import {
  DEFAULT_GLOBAL_DAILY_CAP,
  MAX_ARMED_RUNS_PER_DAY,
  MIN_ARMED_RUN_GAP_MS,
  PER_DAY_BUDGET_CAP,
  PER_RUN_BUDGET_CAP,
  budgetProblem,
  defaultPerDayBudget,
  defaultPerRunBudget,
  inQuietHours,
  maxPerDayText,
  quietHoursProblem,
  startOfDay,
  triggerInputText,
  triggerMatches,
  type ArmGrant,
  type ArmRequest,
  type ArmResult,
  type ArmSheet,
  type AutomationStatus,
  type GlobalQuietHours,
  type GrantView,
  type TriggerEventRecord,
  type TriggerOutcome,
  type TriggerSignal,
} from '@shared/workflowArming';
import {
  describeTrigger,
  triggerNeedsIntegration,
  type TriggerFacts,
} from '@shared/workflowTriggers';
import type { StartWorkflowResult, WorkflowRunView } from '@shared/workflow';
import { logError } from '../log';
import { mintArmedTicket } from '../agents/tickets';
import type { Db } from '../storage';
import {
  countAutomatedTurns,
  countRunTurns,
  countStartedTriggers,
  getGrant,
  lastStartedTrigger,
  listGrants,
  listTriggerEvents,
  recordAutomatedTurn,
  recordTriggerEvent,
  setGrantStatus,
  snoozeAllOnRestart,
  upsertGrant,
} from '../storage/arming';
import { getWorkflow, listWorkflows } from '../storage/workflows';
import type { ArmedMeta, CanStartResult } from './WorkflowRunner';
import type { NoTicketReason, TicketDraw, TicketSource } from './ticketSource';

export interface DispatcherRunner {
  preflight(workflowId: string): CanStartResult;
  startArmed(workflowId: string, source: TicketSource, meta: ArmedMeta): StartWorkflowResult;
  hasActiveRun(workflowId: string): boolean;
  pauseAll(): number;
  resumeAll(): number;
  stopAll(reason?: string): number;
  list(): WorkflowRunView[];
}

export interface TriggerDispatcherOptions {
  db: Db;
  runner: DispatcherRunner;
  now?: () => number;
  newId?: () => string;
  globalDailyCap?: () => number;
  /** Global quiet hours (settings) */
  globalQuiet?: () => GlobalQuietHours;
  usageLimited?: (workspace: string) => boolean;
  templateBudget?: (templateId: string) => { perRun: number; perDay: number | null } | undefined;
  onChanged?: (status: AutomationStatus) => void;
}

const MAX_RECENT_DROPS = 20;

export class TriggerDispatcher {
  private readonly now: () => number;
  private readonly newId: () => string;
  private pausedAll = false;
  private disposed = false;

  constructor(private readonly options: TriggerDispatcherOptions) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => randomUUID());
    // A restart mints nothing: grants come back snoozed, behind one "Re-arm N workflows?" card.
    try {
      const n = snoozeAllOnRestart(options.db);
      if (n > 0) this.log(`${n} armed workflow(s) came back snoozed`);
    } catch (error) {
      logError('arming: could not snooze the grants at start:', error);
    }
  }

  dispose(): void {
    this.disposed = true;
  }

  private log(message: string): void {
    // Kept tiny on purpose: the trigger log in the database is the record
    void message;
  }

  // what the arming sheet shows for a workflow: defaults, caps and what it can cost a day.
  armingSheet(workflowId: string): ArmSheet | null {
    const workflow = getWorkflow(this.options.db, workflowId);
    if (!workflow) return null;
    const worst = worstCaseTurns(workflow.steps);
    const fromTemplate = workflow.templateId
      ? this.options.templateBudget?.(workflow.templateId)
      : undefined;
    const perRunDefault = fromTemplate
      ? Math.min(fromTemplate.perRun, PER_RUN_BUDGET_CAP)
      : defaultPerRunBudget(worst);
    const perDayDefault =
      fromTemplate && fromTemplate.perDay !== null
        ? Math.min(Math.max(fromTemplate.perDay, perRunDefault), PER_DAY_BUDGET_CAP)
        : defaultPerDayBudget(perRunDefault);
    const grant = getGrant(this.options.db, workflowId);
    return {
      workflowId,
      workflowName: workflow.name,
      triggerText: describeTrigger(workflow.trigger),
      worstCaseTurns: worst,
      perRunDefault,
      perDayDefault,
      perRunCap: PER_RUN_BUDGET_CAP,
      perDayCap: PER_DAY_BUDGET_CAP,
      globalDailyCap: this.globalCap(),
      globalUsedToday: countAutomatedTurns(this.options.db, startOfDay(this.now())),
      grant,
      quietDefault: grant?.quiet ?? null,
      maxPerDayText: maxPerDayText(perDayDefault),
      blocker: this.armBlocker(workflow),
    };
  }

  private armBlocker(workflow: Workflow): string | null {
    if (workflow.trigger.kind === 'manual')
      return 'This workflow starts only when you press Start. Pick a trigger to arm it.';
    if (triggerNeedsIntegration(workflow.trigger))
      return 'This trigger needs an integration that is not available yet.';
    const check = this.options.runner.preflight(workflow.id);
    return check.ok ? null : check.error;
  }

  arm(request: ArmRequest): ArmResult {
    const workflow = getWorkflow(this.options.db, request.workflowId);
    if (!workflow) return { ok: false, error: 'That workflow is gone.' };
    const blocker = this.armBlocker(workflow);
    if (blocker) return { ok: false, error: blocker };
    const worst = worstCaseTurns(workflow.steps);
    const problem =
      budgetProblem(request.perRunBudget, request.perDayBudget, worst) ??
      quietHoursProblem(request.quiet);
    if (problem) return { ok: false, error: problem };
    const grant: ArmGrant = {
      id: this.newId(),
      workflowId: workflow.id,
      perRunBudget: request.perRunBudget,
      perDayBudget: request.perDayBudget,
      armedAt: this.now(),
      // While Pause all is on, arming does not sneak past it
      status: this.pausedAll ? 'snoozed' : 'armed',
      snoozeReason: this.pausedAll ? 'paused' : null,
      quiet: request.quiet,
      disarmedAt: null,
      disarmReason: null,
    };
    try {
      upsertGrant(this.options.db, grant);
    } catch (error) {
      logError('arming: could not save the grant:', error);
      return { ok: false, error: 'Could not save the arming.' };
    }
    this.changed();
    return { ok: true, grant };
  }

  // DISARM: the user switched it off (or an edit, a budget or Stop all did).
  disarm(workflowId: string, reason = 'You switched it off.'): boolean {
    const grant = getGrant(this.options.db, workflowId);
    if (!grant || grant.status === 'disarmed') return false;
    setGrantStatus(this.options.db, workflowId, 'disarmed', null, this.now(), reason);
    this.changed();
    return true;
  }

  budgetReached(workflowId: string, reason: NoTicketReason): void {
    if (reason === 'revoked' || reason === 'usage_limit') return;
    this.disarm(
      workflowId,
      reason === 'global_cap'
        ? 'The daily cap for all armed workflows was reached, so it was disarmed.'
        : 'It used its turn budget, so it was disarmed. Arm it again to confirm.',
    );
  }

  pauseAll(): { grants: number; runs: number } {
    this.pausedAll = true;
    let grants = 0;
    for (const g of listGrants(this.options.db)) {
      if (g.status === 'armed') {
        setGrantStatus(this.options.db, g.workflowId, 'snoozed', 'paused', this.now());
        grants++;
      }
    }
    const runs = this.options.runner.pauseAll();
    this.changed();
    return { grants, runs };
  }

  rearmAll(): { grants: number; runs: number } {
    this.pausedAll = false;
    let grants = 0;
    for (const g of listGrants(this.options.db)) {
      if (g.status === 'snoozed') {
        setGrantStatus(this.options.db, g.workflowId, 'armed', null, this.now());
        grants++;
      }
    }
    const runs = this.options.runner.resumeAll();
    this.changed();
    return { grants, runs };
  }

  stopAll(): { grants: number; runs: number } {
    this.pausedAll = false;
    let grants = 0;
    for (const g of listGrants(this.options.db)) {
      if (g.status !== 'disarmed') {
        setGrantStatus(
          this.options.db,
          g.workflowId,
          'disarmed',
          null,
          this.now(),
          'Stop all disarmed everything.',
        );
        grants++;
      }
    }
    const runs = this.options.runner.stopAll('Stopped with Stop all.');
    this.changed();
    return { grants, runs };
  }

  fire(signal: TriggerSignal): TriggerEventRecord[] {
    if (this.disposed) return [];
    const out: TriggerEventRecord[] = [];
    for (const grant of listGrants(this.options.db)) {
      if (grant.status === 'disarmed') continue;
      const workflow = getWorkflow(this.options.db, grant.workflowId);
      if (!workflow || !triggerMatches(workflow.trigger, signal, workflow.id)) continue;
      if (!this.sameRoom(workflow, signal)) continue;
      out.push(this.handle(grant, workflow, signal));
    }
    if (out.length > 0) this.changed();
    return out;
  }

  private sameRoom(workflow: Workflow, signal: TriggerSignal): boolean {
    if (signal.kind !== 'tests' && signal.kind !== 'review' && signal.kind !== 'task') return true;
    const where = signal.facts.workspace ?? '';
    const room = this.roomOf(workflow);
    if (where === '' || room === '') return true;
    const strip = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    return strip(where) === strip(room);
  }

  /** A schedule slot that the app only noticed too late (asleep, closed): logged, never run */
  logMissed(workflowId: string, summary: string): void {
    const workflow = getWorkflow(this.options.db, workflowId);
    if (!workflow) return;
    this.recordEvent(workflowId, 'schedule', summary, 'missed', null);
    this.changed();
  }

  private handle(grant: ArmGrant, workflow: Workflow, signal: TriggerSignal): TriggerEventRecord {
    const db = this.options.db;
    const eventId = this.newId();
    const summary = triggerInputText(signal);
    const record = (outcome: TriggerOutcome, runId: string | null = null): TriggerEventRecord =>
      this.recordEvent(workflow.id, signal.kind, summary, outcome, runId, eventId);

    if (grant.status === 'snoozed' || this.pausedAll) return record('dropped_snoozed');
    const now = this.now();
    const global = this.options.globalQuiet?.();
    if (inQuietHours(grant.quiet, now) || (global?.enabled && inQuietHours(global, now))) {
      return record('dropped_quiet');
    }
    if (this.options.runner.hasActiveRun(workflow.id)) return record('dropped_busy');
    const room = this.roomOf(workflow);
    if (room !== '' && this.options.usageLimited?.(room)) return record('dropped_usage_limit');
    const last = lastStartedTrigger(db, workflow.id);
    if (
      (last !== null && now - last < MIN_ARMED_RUN_GAP_MS) ||
      countStartedTriggers(db, workflow.id, startOfDay(now)) >= MAX_ARMED_RUNS_PER_DAY
    ) {
      return record('dropped_cooldown');
    }
    const worst = worstCaseTurns(workflow.steps);
    if (worst > 0) {
      const room1 = this.drawable(grant, null);
      if (room1.left <= 0)
        return record(room1.reason === 'global_cap' ? 'dropped_global_cap' : 'dropped_budget');
    }

    const meta: ArmedMeta = {
      grantId: grant.id,
      triggerEventId: eventId,
      trigger: { ...signal.facts, kind: signal.kind },
      input: summary,
    };
    const started = this.options.runner.startArmed(
      workflow.id,
      this.sourceFor(grant.id, workflow.id, eventId, room),
      meta,
    );
    if (!started.ok) {
      const invalid = record('dropped_invalid');
      return { ...invalid, summary: `${invalid.summary} (${started.error})`.slice(0, 300) };
    }
    const event = record('started', started.run.id);
    return event;
  }

  private recordEvent(
    workflowId: string,
    kind: TriggerEventRecord['kind'],
    summary: string,
    outcome: TriggerOutcome,
    runId: string | null,
    id = this.newId(),
  ): TriggerEventRecord {
    const row = { id, ts: this.now(), workflowId, kind, summary, outcome, runId };
    try {
      recordTriggerEvent(this.options.db, row);
    } catch (error) {
      logError('arming: could not log a trigger:', error);
    }
    return row;
  }

  private drawable(
    grant: ArmGrant,
    runId: string | null,
  ): { left: number; reason: NoTicketReason } {
    const db = this.options.db;
    const day = startOfDay(this.now());
    const perRun = grant.perRunBudget - (runId === null ? 0 : countRunTurns(db, runId));
    const perDay = grant.perDayBudget - countAutomatedTurns(db, day, grant.workflowId);
    const global = this.globalCap() - countAutomatedTurns(db, day);
    const left = Math.min(perRun, perDay, global);
    const reason: NoTicketReason = global <= Math.min(perRun, perDay) ? 'global_cap' : 'budget';
    return { left, reason };
  }

  private globalCap(): number {
    return Math.max(0, Math.min(this.options.globalDailyCap?.() ?? DEFAULT_GLOBAL_DAILY_CAP, 1000));
  }

  // The TicketSource of one armed run: every ticket comes from `draw`, with a fresh look at the
  // grant.
  private sourceFor(
    grantId: string,
    workflowId: string,
    triggerEventId: string,
    room: string,
  ): TicketSource {
    let discarded = false;
    return {
      take: (runId) =>
        discarded ? revoked() : this.draw(grantId, workflowId, triggerEventId, runId, room),
      remaining: (runId) => {
        if (discarded) return 0;
        const grant = getGrant(this.options.db, workflowId);
        if (!grant || grant.id !== grantId || grant.status !== 'armed') return 0;
        return Math.max(0, this.drawable(grant, runId).left);
      },
      discard: () => {
        discarded = true;
      },
    };
  }

  private draw(
    grantId: string,
    workflowId: string,
    triggerEventId: string,
    runId: string,
    room: string,
  ): TicketDraw {
    const db = this.options.db;
    const grant = getGrant(db, workflowId);
    if (
      !grant ||
      grant.id !== grantId ||
      grant.status !== 'armed' ||
      this.pausedAll ||
      this.disposed
    ) {
      return revoked();
    }
    if (room !== '' && this.options.usageLimited?.(room)) {
      return { ok: false, reason: 'usage_limit', message: 'The room shows "usage limit reached".' };
    }
    const run = countRunTurns(db, runId);
    if (run >= grant.perRunBudget) {
      return {
        ok: false,
        reason: 'budget',
        message: `This run used its budget of ${grant.perRunBudget} ${grant.perRunBudget === 1 ? 'turn' : 'turns'}. The workflow was disarmed.`,
      };
    }
    const day = startOfDay(this.now());
    if (countAutomatedTurns(db, day, workflowId) >= grant.perDayBudget) {
      return {
        ok: false,
        reason: 'budget',
        message: `This workflow used its budget of ${grant.perDayBudget} turns for today. It was disarmed.`,
      };
    }
    if (countAutomatedTurns(db, day) >= this.globalCap()) {
      return {
        ok: false,
        reason: 'global_cap',
        message: `All armed workflows together used the daily cap of ${this.globalCap()} turns. This one was disarmed.`,
      };
    }
    const ticket = mintArmedTicket({ grantId, triggerEventId, workflowId });
    recordAutomatedTurn(db, { ts: this.now(), grantId, workflowId, runId, triggerEventId });
    this.changed();
    return { ok: true, ticket };
  }

  private roomOf(workflow: Workflow): string {
    const check = this.options.runner.preflight(workflow.id);
    return check.ok ? check.room : workflow.workspacePath;
  }

  status(): AutomationStatus {
    const db = this.options.db;
    const now = this.now();
    const day = startOfDay(now);
    const workflows = new Map(listWorkflows(db).map((w) => [w.id, w]));
    const grants = listGrants(db).filter((g) => workflows.has(g.workflowId));
    const global = this.options.globalQuiet?.();
    const running = new Set(
      this.options.runner
        .list()
        .filter((r) => r.status === 'running' || r.status === 'paused')
        .map((r) => r.workflowId),
    );
    const views: GrantView[] = grants.map((grant) => ({
      grant,
      workflowName: workflows.get(grant.workflowId)?.name ?? '',
      turnsToday: countAutomatedTurns(db, day, grant.workflowId),
      quietNow: inQuietHours(grant.quiet, now) || !!(global?.enabled && inQuietHours(global, now)),
      running: running.has(grant.workflowId),
    }));
    const snoozed = grants.filter((g) => g.status === 'snoozed');
    const restart = snoozed.filter((g) => g.snoozeReason === 'restart').length;
    const paused = snoozed.filter((g) => g.snoozeReason === 'paused').length;
    const limited = grants.some((g) => {
      const wf = workflows.get(g.workflowId);
      return wf ? this.usageLimitedFor(wf) : false;
    });
    return {
      turnsToday: countAutomatedTurns(db, day),
      dailyCap: this.globalCap(),
      rearmPending: snoozed.length,
      rearmReason: restart > 0 ? 'restart' : paused > 0 ? 'paused' : null,
      armedCount: grants.filter((g) => g.status === 'armed').length,
      snoozedCount: snoozed.length,
      paused: this.pausedAll,
      quietNow: !!(global?.enabled && inQuietHours(global, now)),
      usageLimited: limited,
      grants: views,
      recentDrops: listTriggerEvents(db, MAX_RECENT_DROPS, true, startOfDay(now) - 86_400_000),
    };
  }

  private usageLimitedFor(workflow: Workflow): boolean {
    const room = this.roomOf(workflow);
    return room !== '' && (this.options.usageLimited?.(room) ?? false);
  }

  grantOf(workflowId: string): ArmGrant | null {
    return getGrant(this.options.db, workflowId);
  }

  private changed(): void {
    if (this.disposed) return;
    try {
      this.options.onChanged?.(this.status());
    } catch (error) {
      logError('arming: broadcast failed:', error);
    }
  }

  refresh(): void {
    this.changed();
  }
}

const revoked = (): TicketDraw => ({
  ok: false,
  reason: 'revoked',
  message: 'This workflow is no longer armed (it was edited, paused, snoozed or disarmed).',
});

export type { QuietHours, TriggerFacts };
