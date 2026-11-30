// "Open in terminal" and "Open in Claude app": the user takes one of Crew's agents' sessions over
// to Claude.

import type { AgentState } from '@shared/agent';
import { claudeModeForHandoff } from '@shared/claudeModes';
import {
  HANDOFF_BUSY,
  HANDOFF_NO_SESSION,
  HANDOFF_UNAVAILABLE,
  SESSION_OPEN_IN_CLAUDE,
  SESSION_OPEN_UNKNOWN,
  terminalCommand,
  type HandoffResult,
  type SessionHolder,
} from '@shared/sessionHandoff';
import type { RunFile } from '../agents/cli/runFile';

// What the service needs from the agent manager (a narrow interface, so tests use a fake).
export interface HandoffHost {
  get(agentId: string): AgentState | undefined;
  sessionIdOf(agentId: string): string | null;
  holderOf(agentId: string): SessionHolder;
  markAway(agentId: string): { ok: true } | { ok: false; error: string };
  clearAway(agentId: string): void;
}

export interface HandoffServiceOptions {
  host: HandoffHost;
  hasQueued?: (agentId: string) => boolean;
  platform?: string;
  desktopEnabled: boolean;
  // Where the claude program is (null = not installed).
  getCliPath: () => string | null;
  run: RunFile;
}

export const DESKTOP_TIMEOUT_MS = 20_000;

export class HandoffService {
  constructor(private readonly options: HandoffServiceOptions) {}

  /** The checks both actions share. Returns the session id when all is well. */
  private ready(
    agentId: string,
  ): { ok: true; agent: AgentState; sessionId: string } | HandoffResult {
    const { host } = this.options;
    const agent = host.get(agentId);
    if (!agent || agent.config.adapter !== 'claude-cli') {
      return { ok: false, error: 'Only a Claude Code agent can be opened in Claude.' };
    }
    if (agent.busy || this.options.hasQueued?.(agentId) === true) {
      return { ok: false, error: HANDOFF_BUSY };
    }
    const sessionId = host.sessionIdOf(agentId);
    if (sessionId === null) return { ok: false, error: HANDOFF_NO_SESSION };
    const holder = host.holderOf(agentId);
    if (holder.state === 'live') return { ok: false, error: SESSION_OPEN_IN_CLAUDE, canCopy: true };
    if (holder.state === 'unknown') {
      return { ok: false, error: SESSION_OPEN_UNKNOWN, canCopy: true };
    }
    return { ok: true, agent, sessionId };
  }

  /** The command for a terminal; the agent is away from now on */
  openInTerminal(agentId: string): HandoffResult {
    const ready = this.ready(agentId);
    if (!('agent' in ready)) return ready;
    const command = terminalCommand(
      this.options.platform ?? process.platform,
      ready.agent.config.workspacePath,
      ready.sessionId,
      this.options.getCliPath(),
    );
    if (command === null) return { ok: false, error: 'This session cannot be opened from here.' };
    const away = this.options.host.markAway(agentId);
    if (!away.ok) return away;
    return {
      ok: true,
      command,
      note: 'Copied. Paste it in a terminal. Crew will not write to this session until you take it back.',
    };
  }

  async openInClaudeApp(agentId: string): Promise<HandoffResult> {
    if (!this.options.desktopEnabled) return { ok: false, error: HANDOFF_UNAVAILABLE };
    const ready = this.ready(agentId);
    if (!('agent' in ready)) return ready;
    const cli = this.options.getCliPath();
    if (cli === null) return { ok: false, error: 'Claude Code is not set up on this computer.' };
    const away = this.options.host.markAway(agentId);
    if (!away.ok) return away;
    const runOptions = { timeoutMs: DESKTOP_TIMEOUT_MS, cwd: ready.agent.config.workspacePath };
    // The app shows the mode the user had (Auto stays Auto) instead of its own default (Manual)
    const mode = claudeModeForHandoff(ready.agent.config.permissionProfile);
    const base = ['--desktop', '--resume', ready.sessionId];
    let result = await this.options.run(
      cli,
      mode === null ? base : [...base, '--permission-mode', mode],
      runOptions,
    );
    if (mode !== null && result.code !== 0 && !result.timedOut && result.spawnError === undefined) {
      result = await this.options.run(cli, base, runOptions);
    }
    if (result.code === 0 && !result.timedOut && result.spawnError === undefined) {
      return {
        ok: true,
        note: 'Opened in Claude. Crew will not write to this session until you take it back.',
      };
    }
    this.options.host.clearAway(agentId); // nothing was handed over
    const detail = firstLine(result.stderr) || firstLine(result.stdout);
    return {
      ok: false,
      error: result.timedOut
        ? 'Claude did not open in time. Nothing changed.'
        : `Claude could not open this session${detail ? `: ${detail}` : '.'} Nothing changed.`,
    };
  }
}

function firstLine(text: string): string {
  const line = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  return line.trim().slice(0, 160);
}
