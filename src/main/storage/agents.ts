// Reading and writing agents and chat messages. All SQL for them lives here.

import { randomUUID } from 'node:crypto';
import {
  AGENT_COLORS,
  DEFAULT_PERMISSION_PROFILE,
  PERMISSION_PROFILES,
  isEffortLevel,
  type AdapterKind,
  type EffortLevel,
  type AgentConfig,
  type ChatMessage,
  type PermissionProfile,
} from '@shared/agent';
import type { CharacterSource } from '@shared/character';
import { isEngine, type OtherEngineKind } from '@shared/engines';
import { normalizeWorkspace } from './toolPermissions';
import type { Db } from './types';

interface AgentRow {
  id: string;
  name: string;
  role: string;
  color: string;
  voice: string | null;
  voice_muted: number;
  workspace_path: string | null;
  model: string | null;
  adapter: string;
  permission_profile: string;
  character_id: string | null;
  character_source: string | null;
  worktree_of: string | null;
  base_branch: string | null;
  room_id: string | null;
  effort: string | null;
}

export const effortKey = (agentId: string): string => `effort:${agentId}`;

const isPermissionProfile = (value: string): value is PermissionProfile =>
  (PERMISSION_PROFILES as readonly string[]).includes(value);

const isAdapterKind = (value: string): value is AdapterKind => value === 'mock' || isEngine(value);

export function listAgents(db: Db, workspaceRoot: string): AgentConfig[] {
  const rows = db.all<AgentRow>(
    `SELECT id, name, role, color, voice, voice_muted, workspace_path, model, adapter, permission_profile, character_id, character_source, worktree_of, base_branch, room_id,
       (SELECT value FROM settings WHERE key = 'effort:' || agents.id) AS effort
     FROM agents ORDER BY created_at, rowid`,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    role: row.role,
    color: row.color,
    voice: row.voice,
    voiceMuted: row.voice_muted === 1,
    workspacePath: row.workspace_path ?? `${workspaceRoot}/${row.id}`,
    model: row.model,
    ...(isEffortLevel(row.effort) ? { effort: row.effort } : {}),
    adapter: isAdapterKind(row.adapter) ? row.adapter : 'mock',
    // A corrupt value falls back to the most restrictive profile, not the default.
    permissionProfile: isPermissionProfile(row.permission_profile)
      ? row.permission_profile
      : 'read_only',
    characterId: row.character_id ?? null,
    characterSource:
      row.character_source === 'owner' || row.character_source === 'random'
        ? row.character_source
        : null,
    ...(row.room_id ? { roomId: row.room_id } : {}),
    ...(row.worktree_of ? { worktreeOf: row.worktree_of } : {}),
    ...(row.base_branch ? { baseBranch: row.base_branch } : {}),
  }));
}

export function insertAgent(db: Db, agent: AgentConfig, createdAt = Date.now()): void {
  db.run(
    `INSERT INTO agents (id, name, role, color, voice, voice_muted, workspace_path, model, adapter, permission_profile, worktree_of, base_branch, room_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      agent.id,
      agent.name,
      agent.role,
      agent.color,
      agent.voice,
      agent.voiceMuted ? 1 : 0,
      agent.workspacePath,
      agent.model,
      agent.adapter,
      agent.permissionProfile,
      agent.worktreeOf ?? null,
      agent.baseBranch ?? null,
      agent.roomId ?? null,
      createdAt,
    ],
  );
  if (agent.effort) setSetting(db, effortKey(agent.id), agent.effort);
}

export function seedDefaultAgent(
  db: Db,
  workspaceRoot: string,
  newId: () => string = randomUUID,
): AgentConfig | null {
  const existing = db.all<{ n: number }>('SELECT COUNT(*) AS n FROM agents')[0]?.n ?? 0;
  if (existing > 0) return null;
  const id = newId();
  const agent: AgentConfig = {
    id,
    name: 'Scout',
    role: 'Researcher',
    color: AGENT_COLORS[4] ?? '#74b9e8',
    voice: null,
    voiceMuted: false,
    workspacePath: `${workspaceRoot}/scout-${id.slice(0, 8)}`,
    model: null,
    adapter: 'mock',
    permissionProfile: DEFAULT_PERMISSION_PROFILE,
    characterId: null,
    characterSource: null,
  };
  insertAgent(db, agent);
  return agent;
}

export const GEMINI_REMOVED_NOTE =
  "Gemini support was removed. This agent now uses Claude Code; its earlier Gemini chat is still in Gemini's own history.";

export function migrateRetiredEngines(db: Db, now = Date.now()): string[] {
  const rows = db.all<{ id: string; permission_profile: string }>(
    "SELECT id, permission_profile FROM agents WHERE adapter = 'gemini-cli'",
  );
  if (rows.length === 0) return [];
  db.transaction(() => {
    for (const row of rows) {
      // Gemini's two modes are Claude Code modes too; anything else is read as the safest one, like
      // listAgents does.
      const profile = row.permission_profile === 'ask' ? 'ask' : 'read_only';
      db.run(
        "UPDATE agents SET adapter = 'claude-cli', model = NULL, session_id = NULL, permission_profile = ? WHERE id = ?",
        [profile, row.id],
      );
      db.run('DELETE FROM settings WHERE key = ?', [effortKey(row.id)]);
      db.run(
        'INSERT OR IGNORE INTO messages (id, agent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)',
        [`gemini-removed-${row.id}`, row.id, 'system', GEMINI_REMOVED_NOTE, now],
      );
    }
  });
  return rows.map((r) => r.id);
}

export function saveMessage(db: Db, agentId: string, message: ChatMessage): void {
  db.run(
    'INSERT OR REPLACE INTO messages (id, agent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)',
    [message.id, agentId, message.role, message.text, message.ts],
  );
}

/** The most recent `limit` messages for an agent, oldest first */
export function loadRecentMessages(db: Db, agentId: string, limit: number): ChatMessage[] {
  const rows = db.all<{
    id: string;
    role: ChatMessage['role'];
    content: string;
    created_at: number;
  }>(
    `SELECT id, role, content, created_at FROM messages
     WHERE agent_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    [agentId, limit],
  );
  return rows.reverse().map((r) => ({ id: r.id, role: r.role, text: r.content, ts: r.created_at }));
}

// How many user messages (= turns) this agent has had, across all history.
export function countUserMessages(db: Db, agentId: string): number {
  return (
    db.all<{ n: number }>(
      "SELECT COUNT(*) AS n FROM messages WHERE agent_id = ? AND role = 'user'",
      [agentId],
    )[0]?.n ?? 0
  );
}

export function setCharacterId(
  db: Db,
  agentId: string,
  characterId: string | null,
  source: CharacterSource | null = characterId === null ? null : 'owner',
): void {
  db.run('UPDATE agents SET character_id = ?, character_source = ? WHERE id = ?', [
    characterId,
    characterId === null ? null : source,
    agentId,
  ]);
}

export function getVrmPath(db: Db, agentId: string): string | null {
  return (
    db.all<{ vrm_path: string | null }>('SELECT vrm_path FROM agents WHERE id = ?', [agentId])[0]
      ?.vrm_path ?? null
  );
}

export function setVrmPath(db: Db, agentId: string, path: string | null): void {
  db.run('UPDATE agents SET vrm_path = ? WHERE id = ?', [path, agentId]);
}

export interface AgentConfigPatch {
  name?: string;
  role?: string;
  color?: string;
  adapter?: AdapterKind;
  model?: string | null;
  effort?: EffortLevel | null;
  permissionProfile?: PermissionProfile;
  workspacePath?: string;
  voice?: string | null;
  voiceMuted?: boolean;
}

export function updateAgentConfig(db: Db, agentId: string, patch: AgentConfigPatch): void {
  if (patch.effort !== undefined) {
    const exists = db.all<{ n: number }>('SELECT COUNT(*) AS n FROM agents WHERE id = ?', [
      agentId,
    ])[0]?.n;
    if (exists) setSetting(db, effortKey(agentId), patch.effort);
  }
  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  if (patch.name !== undefined) {
    sets.push('name = ?');
    params.push(patch.name);
  }
  if (patch.role !== undefined) {
    sets.push('role = ?');
    params.push(patch.role);
  }
  if (patch.color !== undefined) {
    sets.push('color = ?');
    params.push(patch.color);
  }
  if (patch.adapter !== undefined) {
    sets.push('adapter = ?');
    params.push(patch.adapter);
  }
  if (patch.model !== undefined) {
    sets.push('model = ?');
    params.push(patch.model);
  }
  if (patch.permissionProfile !== undefined) {
    sets.push('permission_profile = ?');
    params.push(patch.permissionProfile);
  }
  if (patch.workspacePath !== undefined) {
    sets.push('workspace_path = ?');
    params.push(patch.workspacePath);
    // A new folder is no longer the worktree the agent was created with.
    sets.push('worktree_of = NULL', 'base_branch = NULL');
  }
  if (patch.voice !== undefined) {
    sets.push('voice = ?');
    params.push(patch.voice);
  }
  if (patch.voiceMuted !== undefined) {
    sets.push('voice_muted = ?');
    params.push(patch.voiceMuted ? 1 : 0);
  }
  if (sets.length === 0) return;
  db.run(`UPDATE agents SET ${sets.join(', ')} WHERE id = ?`, [...params, agentId]);
}

// The Claude Code session this agent resumes on its next turn (null = start a fresh one).
export function getSessionId(db: Db, agentId: string): string | null {
  return (
    db.all<{ session_id: string | null }>('SELECT session_id FROM agents WHERE id = ?', [
      agentId,
    ])[0]?.session_id ?? null
  );
}

export function setSessionId(db: Db, agentId: string, sessionId: string | null): void {
  db.run('UPDATE agents SET session_id = ? WHERE id = ?', [sessionId, agentId]);
}

export const SETTING_CLAUDE_CLI_PATH = 'claude_cli_path';

// Settings keys for the optional "use this codex program" override (same idea as claude_cli_path).
export const SETTING_ENGINE_PATH: Record<OtherEngineKind, string> = {
  'codex-cli': 'codex_cli_path',
};

export function getSetting(db: Db, key: string): string | null {
  const value = db.all<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])[0]
    ?.value;
  return value ? value : null;
}

export function setSetting(db: Db, key: string, value: string | null): void {
  db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value ?? '']);
}

export function countAgents(db: Db): number {
  return db.all<{ n: number }>('SELECT COUNT(*) AS n FROM agents')[0]?.n ?? 0;
}

export function otherWorkspaces(db: Db, exceptId: string): string[] {
  return db
    .all<{ workspace_path: string | null }>(
      'SELECT workspace_path FROM agents WHERE id <> ? AND workspace_path IS NOT NULL',
      [exceptId],
    )
    .flatMap((row) => (row.workspace_path ? [row.workspace_path] : []));
}

export function deleteAgentRows(
  db: Db,
  agentId: string,
  workspacePath: string,
  forgetWorkspaceRules: boolean,
): void {
  db.transaction(() => {
    db.run('DELETE FROM messages WHERE agent_id = ?', [agentId]);
    db.run('DELETE FROM snapshots WHERE agent_id = ?', [agentId]);
    if (forgetWorkspaceRules) {
      db.run('DELETE FROM tool_permissions WHERE workspace_path = ?', [
        normalizeWorkspace(workspacePath),
      ]);
    }
    db.run('DELETE FROM settings WHERE key IN (?, ?, ?)', [
      effortKey(agentId),
      // what main/agents/chatSessions.ts remembers
      `session_name:${agentId}`,
      `session_before:${agentId}`,
    ]);
    db.run('DELETE FROM agents WHERE id = ?', [agentId]);
  });
}
