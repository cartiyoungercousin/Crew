// What the Codex transcript parser produces for the read-only terminal-session monitor. Pure types.

import type { TerminalWaitKind, TokenUsage } from '@shared/events';
import type { EngineEvent } from '../../agents/engines/normalize';

export type MonitorItem =
  | {
      kind: 'meta';
      sessionId?: string;
      cwd?: string;
      skip?: boolean;
      title?: string;
    }
  | { kind: 'turn_start'; prompt: string }
  | { kind: 'turn_end'; reason: 'done' | 'stopped' | 'error'; usage?: TokenUsage }
  | { kind: 'event'; event: EngineEvent };

export interface ParserWait {
  waitId: string;
  kind: TerminalWaitKind;
  text: string;
  since: number;
}

export interface MonitorParser {
  push(text: string): MonitorItem[];
  /** True when the session looks finished with its turn (a reply and no tool still running) */
  readonly looksIdle: boolean;
  readonly inTurn: boolean;
  waiting(now: number): ParserWait | null;
  /** The reader left out a part of the file here: whatever was open before it may have ended there */
  skipped(): MonitorItem[];
  closeTurn(reason?: 'done' | 'stopped'): MonitorItem[];
}

export function isInjectedPrompt(text: string): boolean {
  const t = text.trimStart();
  return (
    t === '' ||
    t.startsWith('<') ||
    t.startsWith('# AGENTS.md') ||
    /<environment_context>|<user_instructions>|<permissions instructions>/.test(t)
  );
}
