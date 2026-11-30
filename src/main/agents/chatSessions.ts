// What Crew remembers about the CLI session behind an agent's chat

import type { ChatSessionInfo } from '@shared/agent';
import { isEngine, type EngineKind } from '@shared/engines';
import { resumeCommand, sessionDisplayName } from '@shared/sessionHandoff';
import type { Db } from '../storage';
import { getSessionId, getSetting, setSetting } from '../storage/agents';

const nameKey = (agentId: string): string => `session_name:${agentId}`;
const earlierKey = (agentId: string): string => `session_before:${agentId}`;

interface Earlier {
  engine: EngineKind;
  sessionId: string;
  name: string | null;
  folder: string;
}

export function rememberSessionName(db: Db, agentId: string, agentName: string | null): void {
  setSetting(db, nameKey(agentId), agentName === null ? null : sessionDisplayName(agentName));
}

// Before a rename: a session from before names were remembered started under the name the agent
// still has.
export function keepNameBeforeRename(db: Db, agentId: string, agentName: string): void {
  if (getSessionId(db, agentId) !== null && getSetting(db, nameKey(agentId)) === null)
    rememberSessionName(db, agentId, agentName);
}

export function leaveSession(
  db: Db,
  agentId: string,
  from: { adapter: string; name: string; workspacePath: string },
): void {
  const sessionId = getSessionId(db, agentId);
  // an agent that never spoke on the engine it leaves keeps pointing at the one before
  if (sessionId !== null && isEngine(from.adapter)) {
    const earlier: Earlier = {
      engine: from.adapter,
      sessionId,
      name:
        from.adapter === 'claude-cli'
          ? (getSetting(db, nameKey(agentId)) ?? sessionDisplayName(from.name))
          : null,
      folder: from.workspacePath,
    };
    setSetting(db, earlierKey(agentId), JSON.stringify(earlier));
  }
  rememberSessionName(db, agentId, null);
}

function readEarlier(db: Db, agentId: string): Earlier | null {
  try {
    const e = JSON.parse(getSetting(db, earlierKey(agentId)) ?? 'null') as Partial<Earlier> | null;
    if (!e || !isEngine(e.engine as string)) return null;
    if (typeof e.sessionId !== 'string' || typeof e.folder !== 'string') return null;
    return {
      engine: e.engine as EngineKind,
      sessionId: e.sessionId,
      folder: e.folder,
      name: typeof e.name === 'string' && e.name !== '' ? e.name : null,
    };
  } catch {
    return null;
  }
}

// what the chat's line needs to know, or undefined when there is nothing beyond the agent itself.
export function chatSessionOf(
  db: Db,
  agent: { id: string; adapter: string; workspacePath: string },
  platform: string = process.platform,
): ChatSessionInfo | undefined {
  try {
    const sessionId = getSessionId(db, agent.id);
    const name = sessionId === null ? null : getSetting(db, nameKey(agent.id));
    const earlier = readEarlier(db, agent.id);
    // (Claude Code's own command goes through the handoff, which first makes sure only one of the
    // two writes)
    const resume =
      sessionId !== null && agent.adapter === 'codex-cli'
        ? resumeCommand('codex-cli', platform, agent.workspacePath, sessionId)
        : null;
    const before = earlier
      ? resumeCommand(earlier.engine, platform, earlier.folder, earlier.sessionId)
      : null;
    if (name === null && resume === null && before === null) return undefined;
    return {
      ...(name !== null ? { name } : {}),
      ...(resume !== null ? { resume } : {}),
      ...(earlier && before !== null
        ? {
            earlier: {
              engine: earlier.engine,
              name: earlier.name,
              folder: earlier.folder,
              resume: before,
            },
          }
        : {}),
    };
  } catch {
    return undefined;
  }
}
