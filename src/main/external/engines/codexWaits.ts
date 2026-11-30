// When does a Codex session wait for its user?

import { asNumber, asRecord, asString, clip, unwrapShell } from '../../agents/engines/normalize';
import type { TerminalWaitKind } from '@shared/events';
import type { ScriptCall } from './codexScript';

export interface AskPolicy {
  /** A request to leave the sandbox (and a patch outside the folder) goes to the user */
  sandbox: boolean;
  permissions: boolean;
  everyCommand?: boolean;
}

export const UNKNOWN_POLICY: AskPolicy = { sandbox: false, permissions: false };

export function askPolicy(context: Record<string, unknown>): AskPolicy | null {
  const policy = context.approval_policy;
  if (policy === undefined) return null;
  const reviewer = asString(context.approvals_reviewer) ?? 'user';
  if (reviewer !== 'user' || policy === 'never') return UNKNOWN_POLICY;
  const granular = asRecord(asRecord(policy)?.granular);
  if (granular) {
    return {
      sandbox: granular.sandbox_approval === true,
      permissions: granular.request_permissions === true,
    };
  }
  if (typeof policy !== 'string') return UNKNOWN_POLICY;
  return {
    sandbox: true,
    permissions: true,
    ...(policy === 'untrusted' ? { everyCommand: true } : {}),
  };
}

export const DEFAULT_YIELD_MS = 10_000;
export const DEFAULT_SCRIPT_YIELD_MS = 30_000;
const MAX_YIELD_MS = 30_000;
// Codex's own grace on top of a script's yield time (code-mode-runtime/src/service.rs).
const YIELD_GRACE_MS = 1_000;
export const WAIT_SLACK_MS = 5_000;
export const UNSAID_SLACK_MS = 20_000;
export const PERMISSION_GRACE_MS = 3_000;
export const PATCH_WAIT_MS = 10_000;
const MAX_TEXT = 300;

export interface PossibleWait {
  kind: TerminalWaitKind;
  text: string;
  afterMs: number;
}

export interface ScriptTurn {
  /** The yield time it asked for */
  yieldMs: number;
  straight: boolean;
  polled: boolean;
}

const COMMANDS = new Set(['exec_command', 'shell', 'shell_command', 'local_shell']);

const oneLine = (text: string): string => clip(text.replace(/\s+/g, ' ').trim(), MAX_TEXT);

function questionText(args: Record<string, unknown>): string {
  const list = Array.isArray(args.questions) ? args.questions : [];
  const first = asRecord(list[0]);
  // (a secret answer's question is still only a question)
  const text = asString(first?.question) ?? asString(first?.header) ?? '';
  return oneLine(list.length > 1 && text !== '' ? `${text} (+${list.length - 1} more)` : text);
}

function commandText(args: Record<string, unknown>): string {
  const command = args.cmd ?? args.command;
  if (typeof command !== 'string' && !Array.isArray(command)) return '';
  return oneLine(unwrapShell(command as string | string[]).command);
}

function reportsWithinMs(name: string, args: Record<string, unknown>): number {
  const limit = asNumber(args.timeout_ms);
  // a command with a time limit, and the older shell tools: they run to the end, or to that limit
  if (limit !== undefined || name !== 'exec_command')
    return Math.max(DEFAULT_YIELD_MS, limit ?? DEFAULT_YIELD_MS);
  return Math.min(
    MAX_YIELD_MS,
    Math.max(DEFAULT_YIELD_MS, asNumber(args.yield_time_ms) ?? DEFAULT_YIELD_MS),
  );
}

const leavesSandbox = (args: Record<string, unknown>): boolean =>
  args.sandbox_permissions === 'require_escalated' ||
  args.sandbox_permissions === 'with_additional_permissions' ||
  args.with_escalated_permissions === true;

function asks(
  { name, args }: ScriptCall,
  policy: AskPolicy,
): { kind: TerminalWaitKind; text: string } | null {
  if (name === 'request_user_input') return { kind: 'question', text: questionText(args) };
  if (name === 'request_permissions')
    return policy.permissions
      ? { kind: 'approval', text: oneLine(asString(args.reason) ?? 'more permissions') }
      : null;
  if (!policy.sandbox) return null;
  if (name === 'apply_patch') return { kind: 'approval', text: 'a file change' };
  if (COMMANDS.has(name) && (leavesSandbox(args) || policy.everyCommand === true)) {
    // `justification` is the very question Codex shows the user
    const why = asString(args.justification);
    return { kind: 'approval', text: why === undefined ? commandText(args) : oneLine(why) };
  }
  return null;
}

// what a call the model made directly may be waiting for; null = it never waits for the user.
export function possibleWait(call: ScriptCall, policy: AskPolicy): PossibleWait | null {
  const { name, args } = call;
  const asked = asks(call, policy);
  if (!asked) {
    if (!policy.sandbox || name !== 'exec_command') return null;
    const afterMs = reportsWithinMs(name, args) + UNSAID_SLACK_MS;
    return { kind: 'approval', text: commandText(args), afterMs };
  }
  if (asked.kind === 'question') return { ...asked, afterMs: 0 };
  if (name === 'request_permissions') return { ...asked, afterMs: PERMISSION_GRACE_MS };
  if (name === 'apply_patch') return { ...asked, afterMs: PATCH_WAIT_MS };
  return { ...asked, afterMs: reportsWithinMs(name, args) + WAIT_SLACK_MS };
}

// The longest one call inside a script takes while nothing is asked; Infinity = nobody knows.
function callTakesMs({ name, args }: ScriptCall): number {
  if (name === 'update_plan' || name === 'request_user_input' || name === 'request_permissions')
    return 0;
  if (name === 'apply_patch') return PATCH_WAIT_MS - WAIT_SLACK_MS;
  if (!COMMANDS.has(name)) return Infinity;
  // (arguments kept in a variable are not readable: the longest a command may take)
  return Object.keys(args).length === 0 ? MAX_YIELD_MS : reportsWithinMs(name, args);
}

export function possibleScriptWait(
  calls: readonly ScriptCall[],
  policy: AskPolicy,
  turn: ScriptTurn,
): PossibleWait | null {
  const back = turn.yieldMs + YIELD_GRACE_MS;
  const asking = calls.flatMap((call, i) => {
    const asked = asks(call, policy);
    return asked ? [{ asked, i, name: call.name }] : [];
  });
  // (a script that came back is past its first calls: the last one is the likelier)
  const next = turn.polled ? asking[asking.length - 1] : asking[0];
  if (!next) {
    const command = policy.sandbox ? calls.find((c) => COMMANDS.has(c.name)) : undefined;
    if (!command) return null;
    return { kind: 'approval', text: commandText(command.args), afterMs: back + UNSAID_SLACK_MS };
  }
  let afterMs = back + WAIT_SLACK_MS;
  if (turn.straight && !turn.polled) {
    const sum = (list: readonly ScriptCall[]): number =>
      list.reduce((ms, call) => ms + callTakesMs(call), 0);
    const before = sum(calls.slice(0, next.i));
    const certain =
      next.asked.kind === 'question'
        ? before
        : next.name === 'request_permissions'
          ? before + PERMISSION_GRACE_MS
          : sum(calls) + WAIT_SLACK_MS; // everything it does, the calls after it too
    afterMs = Math.min(afterMs, certain);
  }
  return { ...next.asked, afterMs };
}
