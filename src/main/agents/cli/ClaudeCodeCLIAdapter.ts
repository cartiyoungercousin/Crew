// Runs one Claude Code CLI process per turn and translates its stream into normalized events.

import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { spawn as nodeSpawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { AgentConfig } from '@shared/agent';
import type { AgentEventPayloads, ApprovalDecision, RawAgentEvent, TodoItem } from '@shared/events';
import { HOOK_ENV, INSTRUCTIONS_ENV_URL, type HookDecision } from '@shared/hook';
import type { AgentAdapter, EmitEvent } from '../AgentAdapter';
import { prepareTurnInput } from '../../attachments/turnAttachments';
import type { HookCall, HookHandler, TurnObservers } from '../../approvals/ApprovalServer';
import { parseInstructionsLoaded } from '@shared/instructions';
import { hookSettings, hookSettingsFile, type HookCommandSpec } from '../../approvals/hookSettings';
import { guardCheck } from '../../approvals/guard';
import { approvalDetail } from '../../approvals/detail';
import { classify, modeAllows } from '../../approvals/policy';
import { localBinLookup } from '../../approvals/localBins';
import { buildArgs, profileUsesHook } from './buildArgs';
import { killProcessTree, markProcessGroup } from './processTree';
import { forAgentEnv } from '../../exeSearch';
export { killProcessTree } from './processTree';
import { AUTH_FAILURE_MESSAGE, StreamParser, looksLikeAuthFailure } from './streamParser';

export type KillTreeFn = (child: ChildProcess) => void;
export type SpawnFn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

/** what the adapter needs from the approval machinery (the server, the hook command, the rules) */
export interface ApprovalSupport {
  registerTurn: (
    agentId: string,
    turnId: string,
    handler: HookHandler,
    observers?: TurnObservers,
  ) => () => void;
  /** Where the hook script posts, and the bearer token that goes with it */
  url: string;
  token: string;
  // what the CLI runs before every tool call: program + args (exec form), see hookSettings.ts.
  hookCommand: HookCommandSpec;
  hookSetsRunAsNode?: boolean;
  instructions?: { command: HookCommandSpec; url: string };
  isAlwaysAllowed: (workspace: string, key: string) => boolean;
  // Store a rule (the user pressed "Always allow").
  addAlwaysAllow: (workspace: string, key: string) => void;
  settingsDir?: string;
  /** Injectable for tests */
  writeFile?: (path: string, text: string) => void;
  removeFile?: (path: string) => void;
}

export interface ClaudeCliAdapterOptions {
  /** Absolute path of claude(.exe), or null if it is not installed */
  getCliPath: () => string | null;
  // The session to resume (null = start a new one).
  getSessionId: () => string | null;
  getAgentName?: () => string;
  onSessionId: (sessionId: string) => void;
  clearSessionId: () => void;
  isLinkedSession?: (sessionId: string) => boolean;
  shouldFork?: () => boolean;
  onAuthProblem?: () => void;
  /** Injectable for tests */
  spawn?: SpawnFn;
  /** Kill a process and all its children. Injectable for tests. */
  killTree?: KillTreeFn;
  ensureDir?: (path: string) => void;
  getTestCommand?: () => string;
  // the user's "Let agents use my API key" setting, read each turn.
  getAllowApiKey?: () => boolean;
  approvals?: ApprovalSupport;
}

const STDERR_KEEP = 4096;

interface ActiveTurn {
  turnId: string;
  child: ChildProcess;
  parser: StreamParser;
  stderr: string;
  finished: boolean;
  /** Approval cards waiting for the user, by request id (hook-driven turns only) */
  pending: Map<string, PendingRequest>;
  unregister: (() => void) | null;
  settingsFile: string | null;
  requestCounter: number;
}

interface PendingRequest {
  toolUseId: string;
  tool: string;
  input: Record<string, unknown>;
  key: string | null;
  parentId: string | undefined;
  resolve: (decision: HookDecision) => void;
}

const DENY_REASON = 'The owner denied this in Crew. Stop and wait for further instructions.';
const STOPPED_REASON = 'The owner stopped this turn in Crew.';

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const asString = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;

export class ClaudeCodeCLIAdapter implements AgentAdapter {
  private active: ActiveTurn | null = null;
  private readonly children = new Set<ChildProcess>();
  private todos: TodoItem[] = [];
  private contextWindow: number | undefined;

  constructor(
    private readonly config: AgentConfig,
    private readonly output: EmitEvent,
    private readonly options: ClaudeCliAdapterOptions,
  ) {}

  /** True while a CLI process is running for a turn */
  get running(): boolean {
    return this.active !== null;
  }

  // The ONLY place a CLI turn starts. Called by AgentManager.startTurn and nothing else.
  send(input: { turnId: string; text: string }): void {
    if (this.active) throw new Error('Claude Code is already running a turn for this agent.');
    this.spawnTurn(input.turnId, input.text);
  }

  approve(requestId: string, decision: ApprovalDecision): void {
    const turn = this.active;
    const request = turn?.pending.get(requestId);
    if (!turn || !request || turn.finished) return;
    turn.pending.delete(requestId);

    if (decision === 'deny') {
      this.emitFor(turn.turnId, 'approval_resolved', { requestId, decision }, request.parentId);
      turn.parser.toolDeniedByOwner(request.toolUseId);
      request.resolve({ decision: 'deny', reason: DENY_REASON });
      return;
    }

    // "Always allow" is only possible for a key the policy offered; otherwise it is a one-off
    let resolved: ApprovalDecision = 'allow_once';
    if (decision === 'always_allow' && request.key !== null && this.options.approvals) {
      try {
        this.options.approvals.addAlwaysAllow(this.config.workspacePath, request.key);
        resolved = 'always_allow';
      } catch {
        // could not store the rule: still allow this one call
      }
    }
    this.emitFor(
      turn.turnId,
      'approval_resolved',
      { requestId, decision: resolved },
      request.parentId,
    );
    turn.parser.toolAllowed(request.toolUseId, request.tool, request.input);
    request.resolve({ decision: 'allow', reason: 'Approved by the owner in Crew.' });
  }

  stop(): void {
    const turn = this.active;
    if (!turn) return;
    turn.parser.abort(); // finishes a half-streamed reply, ends open subagents
    this.finish(turn, { reason: 'stopped' }); // also answers waiting approvals with "deny"
    this.kill(turn.child);
  }

  dispose(): void {
    const turn = this.active;
    if (turn) {
      turn.finished = true;
      this.releaseApprovals(turn);
      this.active = null;
      this.kill(turn.child);
      this.children.delete(turn.child);
    }
    // a finished turn whose process has not exited yet
    for (const child of [...this.children]) {
      this.children.delete(child);
      if (child.exitCode === null && child.signalCode === null) this.kill(child);
    }
  }

  private spawnTurn(turnId: string, text: string): void {
    const cliPath = this.options.getCliPath();
    if (!cliPath) {
      this.failBeforeStart(
        turnId,
        "Claude Code isn't installed. Open Agent settings for setup help.",
      );
      return;
    }

    const hooks = profileUsesHook(this.config.permissionProfile);
    const approvals = this.options.approvals;
    // A new session (no session id) starts with an empty task list.
    const resumed = this.options.getSessionId() !== null;
    if (!resumed) this.todos = [];
    if (hooks && !approvals) {
      this.failBeforeStart(
        turnId,
        "Crew's approval service is not running, so this agent cannot work in ask mode right now. " +
          'Restart Crew, or switch the agent to Read-only in Agent settings.',
      );
      return;
    }

    let args: string[];
    let settingsFile: string | null = null;
    try {
      if (hooks && approvals) {
        settingsFile = hookSettingsFile(approvals.settingsDir ?? tmpdir(), this.config.id, turnId);
        (approvals.writeFile ?? ((p, text) => void writeFileSync(p, text, 'utf8')))(
          settingsFile,
          JSON.stringify(
            hookSettings(
              approvals.hookCommand,
              approvals.instructions ? { instructions: approvals.instructions.command } : {},
            ),
          ),
        );
      }
      args = buildArgs(this.config, this.options.getSessionId(), {
        ...(settingsFile ? { hookSettingsPath: settingsFile } : {}),
        ...(this.options.shouldFork?.() ? { forkSession: true } : {}),
        name: this.options.getAgentName?.() ?? this.config.name,
      });
      (this.options.ensureDir ?? ((p) => void mkdirSync(p, { recursive: true })))(
        this.config.workspacePath,
      );
    } catch (error) {
      this.removeSettings(settingsFile);
      this.failBeforeStart(turnId, error instanceof Error ? error.message : String(error));
      return;
    }

    const env: NodeJS.ProcessEnv = { ...process.env };
    if (!this.options.getAllowApiKey?.()) {
      delete env.ANTHROPIC_API_KEY;
      delete env.ANTHROPIC_AUTH_TOKEN;
      delete env.CLAUDE_CODE_USE_BEDROCK;
      delete env.CLAUDE_CODE_USE_VERTEX;
      delete env.CLAUDE_CODE_USE_FOUNDRY;
    }
    // Never inherited from Crew's own environment: the agent's commands must run as themselves.
    delete env.ELECTRON_RUN_AS_NODE;
    forAgentEnv(env);
    if (hooks && approvals) {
      // The CLI passes its environment on to the hook process: connection details travel this way
      if (!approvals.hookSetsRunAsNode) env.ELECTRON_RUN_AS_NODE = '1';
      env[HOOK_ENV.url] = approvals.url;
      env[HOOK_ENV.token] = approvals.token;
      env[HOOK_ENV.agentId] = this.config.id;
      env[HOOK_ENV.turnId] = turnId;
      if (approvals.instructions) env[INSTRUCTIONS_ENV_URL] = approvals.instructions.url;
    }

    let child: ChildProcess;
    try {
      child = (this.options.spawn ?? nodeSpawn)(cliPath, args, {
        cwd: this.config.workspacePath,
        env,
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
      if (!this.options.spawn) markProcessGroup(child);
      this.children.add(child);
      const forget = (): void => void this.children.delete(child);
      child.once('close', forget);
      child.once('error', forget);
    } catch (error) {
      this.removeSettings(settingsFile);
      this.failBeforeStart(
        turnId,
        `Could not start Claude Code: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }

    const sessionIds = new Set<string>();
    const resumeId = this.options.getSessionId();
    if (resumeId !== null) sessionIds.add(resumeId);
    const ownsSession = (id: string): boolean =>
      sessionIds.has(id) ||
      this.options.getSessionId() === id ||
      (this.options.isLinkedSession?.(id) ?? false);

    const turn: ActiveTurn = {
      turnId,
      child,
      stderr: '',
      finished: false,
      pending: new Map(),
      unregister: null,
      settingsFile,
      requestCounter: 0,
      parser: new StreamParser({
        agentId: this.config.id,
        turnId,
        workspace: this.config.workspacePath,
        profile: this.config.permissionProfile,
        hooks,
        testCommand: this.options.getTestCommand?.() ?? '',
        initialTodos: resumed ? this.todos : [],
        ...(this.contextWindow !== undefined ? { contextWindow: this.contextWindow } : {}),
        emit: (event) => {
          if (event.type === 'todos_update' && event.parentId === undefined) {
            this.todos = event.payload.todos;
          }
          if (event.type === 'turn_end' && event.payload.contextWindow !== undefined) {
            this.contextWindow = event.payload.contextWindow;
          }
          if (!turn.finished) this.output(event);
          // The parser's own turn_end ends the turn.
          if (event.type === 'turn_end') this.finish(turn, null);
        },
        onSessionId: (id) => {
          sessionIds.add(id);
          this.options.onSessionId(id);
        },
        onAuthFailure: () => this.options.onAuthProblem?.(),
        onSessionLost: () => this.options.clearSessionId(),
      }),
    };
    this.active = turn;
    if (hooks && approvals) {
      turn.unregister = approvals.registerTurn(
        this.config.id,
        turnId,
        (call) => this.handleHook(turn, call),
        {
          ownsSession,
          ...(approvals.instructions
            ? {
                instructionsLoaded: (hookInput: Record<string, unknown>) => {
                  const read = parseInstructionsLoaded(hookInput);
                  if (read && !turn.finished) this.emitFor(turnId, 'instructions_loaded', read);
                },
              }
            : {}),
        },
      );
    }

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      if (!turn.finished) turn.parser.push(chunk);
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      turn.stderr = (turn.stderr + chunk).slice(-STDERR_KEEP);
    });
    child.stdin?.on('error', () => {
      // the process may exit before reading stdin (EPIPE); the exit handler reports what matters
    });
    child.on('error', (error) => {
      if (turn.finished) return;
      turn.parser.abort();
      // The program is gone (the Claude desktop app replaced its copy, or Claude Code was
      // uninstalled)
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') this.options.onAuthProblem?.();
      this.finish(turn, {
        reason: 'error',
        message: `Could not start Claude Code: ${error.message}`,
      });
    });
    child.on('close', (code) => {
      if (turn.finished) return;
      turn.parser.end();
      if (turn.finished) return;
      turn.parser.abort();
      const tail = turn.stderr.trim();
      if (looksLikeAuthFailure(tail) || turn.parser.authFailed) {
        if (!turn.parser.authFailed) this.options.onAuthProblem?.();
        this.finish(turn, {
          reason: 'error',
          message: turn.parser.authFailed ? undefined : AUTH_FAILURE_MESSAGE,
        });
        return;
      }
      this.finish(turn, {
        reason: 'error',
        message:
          `Claude Code stopped unexpectedly (exit code ${code ?? 'unknown'}) without finishing.` +
          (tail ? ` Details: ${tail.slice(-500)}` : ''),
      });
    });

    // The prompt: written to stdin, then closed so the CLI knows the message is complete
    child.stdin?.write(
      prepareTurnInput('claude-cli', this.config.workspacePath, text).text,
      'utf8',
    );
    child.stdin?.end();
  }

  private finish(
    turn: ActiveTurn,
    end: { reason: 'error' | 'stopped'; message?: string | undefined } | null,
  ): void {
    if (turn.finished && end !== null) return;
    if (end !== null) {
      turn.finished = true;
      if (end.message) this.emitFor(turn.turnId, 'error', { message: end.message });
      this.emitFor(turn.turnId, 'turn_end', { reason: end.reason });
    }
    turn.finished = true;
    this.releaseApprovals(turn);
    if (this.active === turn) this.active = null;
  }

  private handleHook(turn: ActiveTurn, call: HookCall): Promise<HookDecision> {
    const deny = (reason: string): Promise<HookDecision> =>
      Promise.resolve({ decision: 'deny', reason });
    const approvals = this.options.approvals;
    if (turn.finished || this.active !== turn || !approvals) return deny(STOPPED_REASON);

    const tool = asString(call.hookInput.tool_name);
    const toolUseId = asString(call.hookInput.tool_use_id);
    if (!tool || !toolUseId) return deny('Crew could not read this tool request.');
    const input = asRecord(call.hookInput.tool_input);
    const workspace = this.config.workspacePath;

    // (a project's own tools, `npx eslint`, are everyday commands: localBins.ts)
    const verdict = classify(tool, input, workspace, { hasLocalBin: localBinLookup(workspace) });
    if (verdict.decision === 'auto_deny') {
      return deny(`Crew blocked this request: ${verdict.reason ?? 'it is not valid'}.`);
    }

    // The guard (UTILITY_PASS C2) can only block or force a card; it can never allow.
    const guard = guardCheck({
      source: 'internal',
      event: 'PreToolUse',
      agentId: this.config.id,
      tool,
      toolInput: input,
      kind: verdict.kind,
      target: verdict.target,
      workspace,
    });
    if (guard.action === 'block') {
      // The agent sees the reason ("PreToolUse:<tool> hook error: <reason>"); the office sees
      // guard_block
      this.emitFor(turn.turnId, 'guard_block', {
        ruleId: guard.ruleId ?? 'guard',
        reason: guard.reason,
        tool,
        target: verdict.target,
      });
      return deny(guard.reason);
    }

    const stored =
      guard.action === 'none' &&
      verdict.alwaysAllowKey !== null &&
      approvals.isAlwaysAllowed(workspace, verdict.alwaysAllowKey);
    // The agent's permission mode (Accept edits, Auto) can allow what an "always allow" rule could
    const byMode =
      !stored &&
      guard.action === 'none' &&
      modeAllows(this.config.permissionProfile, tool, verdict);
    if ((verdict.decision === 'auto_allow' && guard.action === 'none') || stored || byMode) {
      turn.parser.toolAllowed(toolUseId, tool, input);
      return Promise.resolve({
        decision: 'allow',
        reason: stored
          ? 'Allowed by an "always allow" rule in Crew.'
          : byMode
            ? `Allowed by the agent's ${this.config.permissionProfile === 'auto' ? 'Auto' : 'Accept edits'} mode in Crew.`
            : 'Allowed by Crew.',
      });
    }

    // Ask the user. The turn stays paused (the hook is waiting) until answerApproval arrives.
    const requestId = `${this.config.id}:${turn.turnId}:req-${++turn.requestCounter}`;
    const parentId = turn.parser.parentOfTool(toolUseId);
    const detail = approvalDetail(tool, input);
    return new Promise<HookDecision>((resolve) => {
      turn.pending.set(requestId, {
        toolUseId,
        tool,
        input,
        key: verdict.alwaysAllowKey,
        parentId,
        resolve,
      });
      call.signal.addEventListener('abort', () => {
        // The hook process went away (the CLI was killed): the card is moot.
        if (!turn.pending.delete(requestId)) return;
        if (!turn.finished) {
          this.emitFor(turn.turnId, 'approval_resolved', { requestId, decision: 'deny' }, parentId);
        }
        resolve({ decision: 'deny', reason: STOPPED_REASON });
      });
      this.emitFor(
        turn.turnId,
        'tool_request',
        {
          requestId,
          toolUseId,
          tool,
          kind: verdict.kind,
          target: verdict.target,
          workspace,
          alwaysAllowKey: verdict.alwaysAllowKey,
          // a guard rule that forced this card says why (it wins over the policy's own note)
          ...(guard.action === 'ask'
            ? { dangerReason: guard.reason }
            : verdict.reason !== undefined
              ? { dangerReason: verdict.reason }
              : {}),
          ...(detail !== undefined ? { detail } : {}),
        },
        parentId,
      );
    });
  }

  private releaseApprovals(turn: ActiveTurn): void {
    for (const request of turn.pending.values()) {
      request.resolve({ decision: 'deny', reason: STOPPED_REASON });
    }
    turn.pending.clear();
    turn.unregister?.();
    turn.unregister = null;
    this.removeSettings(turn.settingsFile);
    turn.settingsFile = null;
  }

  private removeSettings(file: string | null): void {
    if (!file) return;
    try {
      (this.options.approvals?.removeFile ?? ((p) => void rmSync(p, { force: true })))(file);
    } catch {
      // a leftover temp file is cleaned up at the next start
    }
  }

  private failBeforeStart(turnId: string, message: string): void {
    this.emitFor(turnId, 'error', { message });
    this.emitFor(turnId, 'turn_end', { reason: 'error' });
  }

  private emitFor<K extends keyof AgentEventPayloads>(
    turnId: string,
    type: K,
    payload: AgentEventPayloads[K],
    parentId?: string,
  ): void {
    const event = { agentId: this.config.id, turnId, type, payload } as RawAgentEvent;
    if (parentId !== undefined) event.parentId = parentId;
    this.output(event);
  }

  private kill(child: ChildProcess): void {
    if (this.options.killTree) {
      this.options.killTree(child);
      return;
    }
    killProcessTree(child);
  }
}
