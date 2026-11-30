import type { AgentConfig, PermissionProfile } from '@shared/agent';
import { MODEL_PATTERN, SESSION_ID_PATTERN } from '../cli/buildArgs';
import {
  asRecord,
  asString,
  contentText,
  geminiStatsUsage,
  geminiTool,
  todosFrom,
} from './normalize';
import { StreamBase, type EngineStreamOptions } from './streamBase';

// Gemini has two of Crew's profiles
export const GEMINI_APPROVAL_MODE: Readonly<Record<PermissionProfile, 'default' | 'auto_edit'>> = {
  read_only: 'default',
  plan: 'default',
  ask: 'auto_edit',
  accept_edits: 'default',
  auto: 'default',
};

export const GEMINI_FORBIDDEN_ARGS = ['yolo', '--yolo', '-y', '--allowed-tools'];

export function buildGeminiArgs(
  config: Pick<AgentConfig, 'model' | 'permissionProfile'>,
  sessionId: string | null,
): string[] {
  const mode = GEMINI_APPROVAL_MODE[config.permissionProfile] ?? 'default';
  const args = ['--output-format', 'stream-json', '--approval-mode', mode];
  if (config.model !== null) {
    if (!MODEL_PATTERN.test(config.model)) throw new Error(`Invalid model name: ${config.model}`);
    args.push('-m', config.model);
  }
  if (sessionId !== null) {
    if (!SESSION_ID_PATTERN.test(sessionId)) throw new Error('Invalid session id.');
    args.push('--resume', sessionId);
  }
  return args;
}

const AUTH =
  /not (?:signed|logged) in|please (?:set|sign|log)|auth(?:entication)? (?:required|failed|method)|GEMINI_API_KEY|unauthenticated|\b401\b|invalid api key|login required/i;
const SESSION_LOST = /session .*not found|no session|invalid session|could not (?:find|resume)/i;

export const GEMINI_AUTH_MESSAGE =
  'Gemini CLI isn\'t signed in. Run "gemini" in a terminal and sign in with a Code Assist license or an API key, then press Re-check. Personal Google sign-in for Gemini CLI ended on June 18, 2026.';

export function looksLikeGeminiAuthFailure(text: string): boolean {
  return AUTH.test(text);
}

export class GeminiStreamParser extends StreamBase {
  private lastError: string | undefined;

  constructor(options: EngineStreamOptions) {
    super(options);
  }

  protected handle(record: Record<string, unknown>): void {
    switch (record.type) {
      case 'init': {
        const id = asString(record.session_id);
        if (id) this.options.onSessionId(id);
        const model = asString(record.model);
        if (model) this.emit('model_info', { model });
        this.emit('thinking', {});
        return;
      }
      case 'message': {
        if (record.role !== 'assistant') return;
        const text = contentText(record.content);
        if (record.delta === true) this.delta(text);
        else this.fullMessage(text);
        return;
      }
      case 'tool_use': {
        const id = asString(record.tool_id);
        const name = asString(record.tool_name);
        if (!id || !name) return;
        const params = asRecord(record.parameters) ?? {};
        const tool = geminiTool(name, params, this.options.workspace);
        this.startTool(id, tool);
        if (tool.tool === 'TodoWrite') this.setTodos(todosFrom(params.todos));
        return;
      }
      case 'tool_result': {
        const id = asString(record.tool_id);
        if (!id || !this.isOpen(id)) return;
        const ok = record.status === 'success';
        const error = asString(asRecord(record.error)?.message);
        this.endTool(id, {
          ok,
          output: asString(record.output),
          error: ok ? undefined : (error ?? 'Gemini refused or could not run this tool.'),
          denied:
            !ok &&
            /denied|not allowed|refused|cancel/i.test(
              `${asString(asRecord(record.error)?.type) ?? ''} ${error ?? ''}`,
            ),
        });
        return;
      }
      case 'error': {
        const message = asString(record.message);
        if (!message) return;
        this.lastError = message;
        if (looksLikeGeminiAuthFailure(message)) this.authFailed = true;
        this.emit('note', { text: `Gemini: ${message.slice(0, 300)}` });
        return;
      }
      case 'result': {
        const usage = geminiStatsUsage(record.stats);
        if (record.status === 'success') {
          this.finishTurn('done', { usage });
          return;
        }
        const message =
          asString(asRecord(record.error)?.message) ??
          this.lastError ??
          'Gemini stopped with an error.';
        if (looksLikeGeminiAuthFailure(message) || this.authFailed) {
          this.authFailed = true;
          this.options.onAuthFailure?.();
          this.finishTurn('error', { usage, error: GEMINI_AUTH_MESSAGE });
          return;
        }
        if (SESSION_LOST.test(message)) this.options.onSessionLost?.();
        this.finishTurn('error', { usage, error: message });
        return;
      }
      default:
        return;
    }
  }
}
