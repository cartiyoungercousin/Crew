// The words for "what Crew knows about this terminal session" (name source, team, subagents), pure

import type { AgentState, SubagentInfo } from './agent';
import { isExternalAgent } from './agent';
import { ENGINE_INFO } from './engines';

export interface SubagentLine {
  id: string;
  // "code-reviewer", or "Rita (code-reviewer)" when the lead gave it a name.
  title: string;
  detail: string;
  /** "fable" / "sonnet", when the session's files say which model it runs */
  model?: string;
  background: boolean;
  startedAt?: number;
}

export interface BackgroundLine {
  id: string;
  description: string;
  startedAt: number;
}

export function elapsedText(startedAt: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (seconds < 45) return 'just started';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export interface ExternalInfoLines {
  transcriptOnly: boolean;
  // For a Codex or Gemini session: Crew only watches it, and approvals happen in that tool.
  watchOnly?: string;
  nameLine: string;
  team: string[];
  subagents: SubagentLine[];
  // background shell commands that are running (a transcript-only session's transcript says so).
  background: BackgroundLine[];
}

const NAME_SOURCE: Record<string, string> = {
  alias: 'Named by you',
  title: 'Named from its own title',
  prompt: 'Named from its first prompt',
  folder: 'Named from its folder',
};

export function subagentLine(s: SubagentInfo): SubagentLine {
  const who = s.who;
  const type = who?.agentType;
  const title =
    who?.name && type && who.name !== type
      ? `${who.name} (${type})`
      : (who?.name ?? type ?? 'Subagent');
  const definition = who?.definition;
  // The definition's name is the type, which the title already shows; it is repeated only when it
  // differs from it.
  const detail = definition
    ? definition.name === type || definition.name === title
      ? definition.description
      : `${definition.name}: ${definition.description}`.replace(/: $/, '')
    : s.description;
  const startedAt = who?.startedAt ?? s.startedAt;
  return {
    id: s.id,
    title,
    detail: detail === title ? '' : detail,
    ...(who?.model !== undefined ? { model: who.model } : {}),
    background: who?.background === true,
    ...(startedAt !== undefined ? { startedAt } : {}),
  };
}

export function externalInfoLines(agent: AgentState): ExternalInfoLines | null {
  if (!isExternalAgent(agent) || !agent.config.external) return null;
  const info = agent.config.external;
  const source = NAME_SOURCE[info.nameSource ?? 'folder'] ?? NAME_SOURCE.folder;
  return {
    transcriptOnly: info.seen === 'transcript' && (info.engine ?? 'claude-cli') === 'claude-cli',
    ...(info.engine && info.engine !== 'claude-cli'
      ? {
          watchOnly: `A ${ENGINE_INFO[info.engine].label} session in your terminal, seen from its session file. Crew only watches it: prompts and approvals happen in ${ENGINE_INFO[info.engine].label}.`,
        }
      : {}),
    nameLine: `${source}. Renaming changes the name in Crew only.`,
    team: (info.team ?? []).map((m) => (m.agentType ? `${m.name} (${m.agentType})` : m.name)),
    subagents: agent.subagents.map(subagentLine),
    background: (info.background ?? []).map((t) => ({
      id: t.id,
      description: t.description,
      startedAt: t.startedAt,
    })),
  };
}
