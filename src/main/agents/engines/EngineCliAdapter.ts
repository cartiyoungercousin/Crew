// Runs one Codex or Gemini CLI process per turn and translates its stream into Crew's normalized
// events.

import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { spawn as nodeSpawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import type { AgentConfig } from '@shared/agent';
import { ENGINE_INFO, type OtherEngineKind } from '@shared/engines';
import type { AgentEventPayloads, ApprovalDecision, RawAgentEvent } from '@shared/events';
import type { AgentAdapter, EmitEvent } from '../AgentAdapter';
import { markProcessGroup } from '../cli/processTree';
import { prepareTurnInput } from '../../attachments/turnAttachments';
export type KillTreeFn = (child: ChildProcess) => void;
export type SpawnFn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;
import {
  CODEX_AUTH_MESSAGE,
  CodexStreamParser,
  buildCodexArgs,
  looksLikeCodexAuthFailure,
} from './codex';
import {
  GEMINI_AUTH_MESSAGE,
  GeminiStreamParser,
  buildGeminiArgs,
  looksLikeGeminiAuthFailure,
} from './gemini';
import type { EngineLaunch } from './launch';
import type { EngineStreamOptions, EngineStreamParser } from './streamBase';

export interface EngineSpec {
  engine: OtherEngineKind;
  buildArgs: (
    config: AgentConfig,
    sessionId: string | null,
    imagePaths: readonly string[],
  ) => string[];
  createParser: (options: EngineStreamOptions) => EngineStreamParser;
  looksLikeAuthFailure: (text: string) => boolean;
  authMessage: string;
}

export const ENGINE_SPECS: Record<OtherEngineKind, EngineSpec> = {
  'codex-cli': {
    engine: 'codex-cli',
    buildArgs: buildCodexArgs,
    createParser: (o) => new CodexStreamParser(o),
    looksLikeAuthFailure: looksLikeCodexAuthFailure,
    authMessage: CODEX_AUTH_MESSAGE,
  },
  'gemini-cli': {
    engine: 'gemini-cli',
    buildArgs: (config, sessionId) => buildGeminiArgs(config, sessionId),
    createParser: (o) => new GeminiStreamParser(o),
    looksLikeAuthFailure: looksLikeGeminiAuthFailure,
    authMessage: GEMINI_AUTH_MESSAGE,
  },
};

export interface EngineCliAdapterOptions {
  // how to start the engine (null = not installed / cannot be started). Read at the start of every
  // turn.
  getLaunch: () => EngineLaunch | null;
  getSessionId: () => string | null;
  onSessionId: (sessionId: string) => void;
  clearSessionId: () => void;
  onAuthProblem?: () => void;
  getTestCommand?: () => string;
  spawn?: SpawnFn;
  killTree: KillTreeFn;
  ensureDir?: (path: string) => void;
}

const STDERR_KEEP = 4096;

interface ActiveTurn {
  turnId: string;
  child: ChildProcess;
  parser: EngineStreamParser;
  stderr: string;
  finished: boolean;
}

export class EngineCliAdapter implements AgentAdapter {
  private active: ActiveTurn | null = null;
  private readonly children = new Set<ChildProcess>();
  private readonly spec: EngineSpec;

  constructor(
    private readonly config: AgentConfig,
    private readonly output: EmitEvent,
    engine: OtherEngineKind,
    private readonly options: EngineCliAdapterOptions,
  ) {
    this.spec = ENGINE_SPECS[engine];
  }

  get running(): boolean {
    return this.active !== null;
  }

  private get label(): string {
    return ENGINE_INFO[this.spec.engine].label;
  }

  /** The ONLY place a turn starts. Called by AgentManager.startTurn and nothing else. */
  send(input: { turnId: string; text: string }): void {
    if (this.active) throw new Error(`${this.label} is already running a turn for this agent.`);
    this.spawnTurn(input.turnId, input.text);
  }

  // No engine here can hold a tool call for Crew, so there is never a card to answer.
  approve(...answer: [requestId: string, decision: ApprovalDecision]): void {
    void answer;
    // nothing to answer: this adapter never emits tool_request
  }

  stop(): void {
    const turn = this.active;
    if (!turn) return;
    turn.parser.abort();
    this.finish(turn, { reason: 'stopped' });
    this.kill(turn.child);
  }

  dispose(): void {
    const turn = this.active;
    if (turn) {
      turn.finished = true;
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
    const launch = this.options.getLaunch();
    if (!launch) {
      this.failBeforeStart(
        turnId,
        `${this.label} isn't installed (or Crew can't start it). ${ENGINE_INFO[this.spec.engine].installHint}`,
      );
      return;
    }
    // Attached files travel as a trailer in the message text
    const prepared = prepareTurnInput(this.spec.engine, this.config.workspacePath, text);
    let args: string[];
    try {
      args = [
        ...launch.prefixArgs,
        ...this.spec.buildArgs(this.config, this.options.getSessionId(), prepared.imagePaths),
      ];
      (this.options.ensureDir ?? ((p) => void mkdirSync(p, { recursive: true })))(
        this.config.workspacePath,
      );
    } catch (error) {
      this.failBeforeStart(turnId, error instanceof Error ? error.message : String(error));
      return;
    }

    let child: ChildProcess;
    try {
      child = (this.options.spawn ?? nodeSpawn)(launch.command, args, {
        cwd: this.config.workspacePath,
        env: { ...process.env },
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      } satisfies SpawnOptions);
      if (!this.options.spawn) markProcessGroup(child);
      this.children.add(child);
      const forget = (): void => void this.children.delete(child);
      child.once('close', forget);
      child.once('error', forget);
    } catch (error) {
      this.failBeforeStart(
        turnId,
        `Could not start ${this.label}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }

    const turn: ActiveTurn = {
      turnId,
      child,
      stderr: '',
      finished: false,
      parser: this.spec.createParser({
        workspace: this.config.workspacePath,
        testCommand: this.options.getTestCommand?.() ?? '',
        emit: (event) => {
          if (turn.finished) return;
          this.output({ agentId: this.config.id, turnId, ...event } as RawAgentEvent);
          if (event.type === 'turn_end') this.finish(turn, null);
        },
        onSessionId: (id) => this.options.onSessionId(id),
        onAuthFailure: () => this.options.onAuthProblem?.(),
        onSessionLost: () => this.options.clearSessionId(),
      }),
    };
    this.active = turn;

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      if (!turn.finished) turn.parser.push(chunk);
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      turn.stderr = (turn.stderr + chunk).slice(-STDERR_KEEP);
    });
    child.stdin?.on('error', () => {
      // The process may exit before reading stdin (EPIPE); the close handler reports what matters
    });
    child.on('error', (error) => {
      if (turn.finished) return;
      turn.parser.abort();
      this.finish(turn, {
        reason: 'error',
        message: `Could not start ${this.label}: ${error.message}`,
      });
    });
    child.on('close', (code) => {
      if (turn.finished) return;
      turn.parser.end();
      if (turn.finished) return; // the stream's own result ended the turn
      turn.parser.abort();
      const tail = turn.stderr.trim();
      if (turn.parser.authFailed || this.spec.looksLikeAuthFailure(tail)) {
        this.options.onAuthProblem?.();
        this.finish(turn, { reason: 'error', message: this.spec.authMessage });
        return;
      }
      this.finish(turn, {
        reason: 'error',
        message:
          `${this.label} stopped (exit code ${code ?? 'unknown'}) without finishing the turn.` +
          (tail ? ` Details: ${tail.slice(-500)}` : ''),
      });
    });

    child.stdin?.write(prepared.text, 'utf8');
    child.stdin?.end();
  }

  private finish(
    turn: ActiveTurn,
    end: { reason: 'error' | 'stopped'; message?: string } | null,
  ): void {
    if (turn.finished && end !== null) return;
    if (end !== null) {
      turn.finished = true;
      if (end.message) this.emitFor(turn.turnId, 'error', { message: end.message });
      this.emitFor(turn.turnId, 'turn_end', { reason: end.reason });
    }
    turn.finished = true;
    if (this.active === turn) this.active = null;
  }

  private failBeforeStart(turnId: string, message: string): void {
    this.emitFor(turnId, 'error', { message });
    this.emitFor(turnId, 'turn_end', { reason: 'error' });
  }

  private emitFor<K extends keyof AgentEventPayloads>(
    turnId: string,
    type: K,
    payload: AgentEventPayloads[K],
  ): void {
    this.output({ agentId: this.config.id, turnId, type, payload } as RawAgentEvent);
  }

  private kill(child: ChildProcess): void {
    this.options.killTree(child);
  }
}
