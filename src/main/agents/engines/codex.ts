import type { AgentConfig, PermissionProfile } from '@shared/agent';
import { codexImageArgs } from '@shared/attachments';
import { ENGINE_INFO } from '@shared/engines';
import { MODEL_PATTERN, SESSION_ID_PATTERN } from '../cli/buildArgs';
import {
  asNumber,
  asRecord,
  asString,
  codexCommand,
  codexFileChange,
  codexUsage,
  todosFrom,
} from './normalize';
import { usageLimitNote } from '@shared/usageLimit';
import { codexResetTime, looksLikeCodexLimit } from './codexLimits';
import { StreamBase, type EngineStreamOptions } from './streamBase';

// Codex has two of Crew's profiles.
export const CODEX_SANDBOX: Readonly<Record<PermissionProfile, 'read-only' | 'workspace-write'>> = {
  read_only: 'read-only',
  plan: 'read-only',
  ask: 'workspace-write',
  accept_edits: 'read-only',
  auto: 'read-only',
};

// Flags Crew must never pass to Codex (tests check every combination).
export const CODEX_FORBIDDEN_ARGS = [
  'danger-full-access',
  '--dangerously-bypass-approvals-and-sandbox',
  '--yolo',
  '--full-auto',
  '--approve-for-me',
  '--not-so-yolo',
];

export function buildCodexArgs(
  config: Pick<AgentConfig, 'model' | 'permissionProfile' | 'effort'>,
  sessionId: string | null,
  imagePaths: readonly string[] = [],
): string[] {
  const sandbox = CODEX_SANDBOX[config.permissionProfile] ?? 'read-only';
  const effort = config.effort ?? null;
  const effortArgs =
    effort !== null && ENGINE_INFO['codex-cli'].efforts.includes(effort)
      ? ['-c', `model_reasoning_effort=${effort}`]
      : [];
  const args = [
    'exec',
    '--json',
    '--skip-git-repo-check',
    ...effortArgs,
    ...codexImageArgs(imagePaths),
    '--sandbox',
    sandbox,
  ];
  if (config.model !== null) {
    if (!MODEL_PATTERN.test(config.model)) throw new Error(`Invalid model name: ${config.model}`);
    args.push('-m', config.model);
  }
  if (sessionId !== null) {
    if (!SESSION_ID_PATTERN.test(sessionId)) throw new Error('Invalid session id.');
    args.push('resume', sessionId);
  }
  args.push('-'); // the prompt comes on stdin
  return args;
}

const AUTH =
  /not logged in|please (?:run )?`?codex login|unauthori[sz]ed|\b401\b|invalid api key|authentication/i;
const SESSION_LOST =
  /no rollout found for thread|no (?:saved )?session|session .* not found|thread .* not found|could not find (?:session|thread)/i;

// Codex no longer has the session it was asked to go on with (its file was deleted or archived).
export function looksLikeCodexSessionLost(text: string): boolean {
  return SESSION_LOST.test(text);
}

export const CODEX_SESSION_LOST_MESSAGE =
  'Codex no longer has the session behind this chat. Send your message again: it starts a new session, which does not remember the earlier messages.';

export const CODEX_AUTH_MESSAGE =
  'Codex isn\'t signed in. Run "codex login" in a terminal and sign in there, then press Re-check.';

export function looksLikeCodexAuthFailure(text: string): boolean {
  return AUTH.test(text);
}

export class CodexStreamParser extends StreamBase {
  private lastError: string | undefined;

  constructor(options: EngineStreamOptions) {
    super(options);
  }

  protected handle(record: Record<string, unknown>): void {
    switch (record.type) {
      case 'thread.started': {
        const id = asString(record.thread_id);
        if (id) this.options.onSessionId(id);
        return;
      }
      case 'turn.started':
        this.emit('thinking', {});
        return;
      case 'item.started':
      case 'item.updated':
      case 'item.completed':
        this.item(String(record.type), asRecord(record.item) ?? {});
        return;
      case 'turn.completed':
        this.finishTurn('done', { usage: codexUsage(record.usage) });
        return;
      case 'turn.failed': {
        const message =
          asString(asRecord(record.error)?.message) ??
          this.lastError ??
          'Codex stopped with an error.';
        this.failWith(message);
        return;
      }
      case 'error': {
        // A stream-level error (a retry notice, a lost connection)
        const message = asString(record.message);
        if (message) {
          this.lastError = message;
          if (looksLikeCodexAuthFailure(message)) this.authFailed = true;
          if (looksLikeCodexLimit(message)) return; // said once, as a limit, when the turn ends
          this.emit('note', { text: `Codex: ${message.slice(0, 300)}` });
        }
        return;
      }
      default:
        return;
    }
  }

  override end(): void {
    super.end();
    if (!this.ended && this.lastError !== undefined && looksLikeCodexLimit(this.lastError))
      this.failWith(this.lastError);
  }

  /** A plan limit ended the turn: a clear state with the reset time Codex gave, never a raw error */
  private reportLimit(message: string): void {
    const now = (this.options.now ?? Date.now)();
    const resetsAt = codexResetTime(message, now);
    this.emit('usage_limit', {
      status: 'rejected',
      ...(resetsAt !== undefined ? { resetsAt } : {}),
    });
    this.fullMessage(usageLimitNote(resetsAt, now));
    this.finishTurn('error');
  }

  private failWith(message: string): void {
    if (looksLikeCodexLimit(message)) {
      this.reportLimit(message);
      return;
    }
    if (looksLikeCodexAuthFailure(message)) {
      this.authFailed = true;
      this.options.onAuthFailure?.();
      this.finishTurn('error', { error: CODEX_AUTH_MESSAGE });
      return;
    }
    if (looksLikeCodexSessionLost(message)) this.options.onSessionLost?.();
    this.finishTurn('error', { error: message });
  }

  private item(phase: string, item: Record<string, unknown>): void {
    const id = asString(item.id);
    if (!id) return;
    const done = phase === 'item.completed';
    const status = asString(item.status);
    switch (item.type) {
      case 'reasoning':
        if (phase === 'item.started') this.emit('thinking', {});
        return;
      case 'agent_message': {
        if (done) this.fullMessage(asString(item.text) ?? '');
        return;
      }
      case 'command_execution': {
        const command = item.command;
        if (typeof command !== 'string' && !Array.isArray(command)) return;
        this.startTool(id, codexCommand(command as string | string[]));
        if (!done && status !== 'failed' && status !== 'declined') return;
        const exit = asNumber(item.exit_code);
        const output = asString(item.aggregated_output);
        const ok = status === 'completed' && (exit === undefined || exit === 0);
        this.endTool(id, {
          ok,
          output,
          denied: status === 'declined',
          error:
            status === 'declined'
              ? "Codex's sandbox refused this command."
              : exit !== undefined && exit !== 0
                ? `Exit code ${exit}`
                : undefined,
        });
        return;
      }
      case 'file_change': {
        const changes = (Array.isArray(item.changes) ? item.changes : [])
          .map((c) => asRecord(c))
          .filter((c): c is Record<string, unknown> => c !== null && asString(c.path) !== undefined)
          .map((c) => ({ path: asString(c.path) as string, kind: asString(c.kind) ?? 'update' }));
        this.startTool(id, codexFileChange(changes, this.options.workspace));
        if (!done && status !== 'failed') return;
        this.endTool(id, {
          ok: status !== 'failed',
          writes: changes
            .filter((c) => c.kind !== 'delete')
            .map((c) => codexFileChange([c], this.options.workspace).writes[0] ?? c.path),
          ...(status === 'failed' ? { error: 'Codex could not apply this change.' } : {}),
        });
        return;
      }
      case 'mcp_tool_call': {
        const server = asString(item.server) ?? 'mcp';
        const tool = asString(item.tool) ?? 'tool';
        this.startTool(id, {
          tool: `mcp__${server}__${tool}`,
          kind: 'other',
          reads: [],
          writes: [],
        });
        if (!done && status !== 'failed') return;
        const error = asString(asRecord(item.error)?.message);
        this.endTool(id, { ok: status !== 'failed' && error === undefined, error });
        return;
      }
      case 'web_search': {
        const query = asString(item.query);
        this.startTool(id, {
          tool: 'WebSearch',
          kind: 'web',
          ...(query !== undefined ? { target: query.slice(0, 500) } : {}),
          reads: [],
          writes: [],
        });
        if (done) this.endTool(id, { ok: true });
        return;
      }
      case 'todo_list':
        this.setTodos(todosFrom(item.items));
        return;
      case 'error': {
        const message = asString(item.message);
        if (message) {
          this.lastError = message;
          if (!looksLikeCodexLimit(message))
            this.emit('note', { text: `Codex: ${message.slice(0, 300)}` });
        }
        return;
      }
      default:
        return;
    }
  }
}
