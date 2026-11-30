import { useMemo, useSyncExternalStore } from 'react';
import { type AgentState } from '@shared/agent';
import { aggregateTokens, type TokenStats } from '@shared/tokenStats';
import {
  buildUpdateLines,
  groupResolver,
  groupUpdates,
  type BoardAgent,
  type UpdateGroup,
  type UpdateLine,
} from '@shared/updateBoard';
import { agentStore } from '../../../../shared/agentStore';
import { useLocalDay } from '../../../../shared/localDay';
import { useRooms } from '../../../../shared/roomStores';
import { useReviews } from '../../../../shared/utilityStores';
import { useUpdateTurns } from './updatesData';

// What of an agent the board looks at: who it is, where it works and what it is waiting on.
function agentSignature(agents: readonly AgentState[]): string {
  let out = '';
  for (const a of agents) {
    out += `${a.config.id}|${a.config.name}|${a.config.color}|${a.config.roomId ?? ''}|${a.config.adapter}|${a.config.external?.cwd ?? ''}`;
    for (const p of a.pendingApprovals) {
      out += `|${p.requestId}:${p.ts}:${p.tool}:${p.kind}:${p.target}:${p.dangerReason ?? ''}`;
    }
    out += '\n';
  }
  return out;
}

let lastAgents: readonly AgentState[] | null = null;
let lastSignature = '';
function currentSignature(): string {
  const agents = agentStore.getSnapshot();
  if (agents !== lastAgents) {
    lastAgents = agents;
    lastSignature = agentSignature(agents);
  }
  return lastSignature;
}

export function useBoardAgents(): readonly BoardAgent[] {
  const signature = useSyncExternalStore(agentStore.subscribe, currentSignature);
  return useMemo(
    () =>
      agentStore
        .getSnapshot()
        .map((a) => ({ config: a.config, pendingApprovals: a.pendingApprovals })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the signature IS the dependency: it says what changed
    [signature],
  );
}

export interface BoardData {
  loaded: boolean;
  // Every line, before filters (waiting requests first).
  lines: readonly UpdateLine[];
  // The room, terminal-session and "other" groups that have a line, with their names (before
  // filters).
  groups: readonly UpdateGroup[];
}

export function useBoardData(): BoardData {
  const { turns, loaded } = useUpdateTurns();
  const agents = useBoardAgents();
  const rooms = useRooms();
  const reviews = useReviews();
  const lines = useMemo(
    () => buildUpdateLines({ turns, reviews, agents, rooms }),
    [turns, reviews, agents, rooms],
  );
  const groups = useMemo(() => groupUpdates(lines, rooms), [lines, rooms]);
  return { loaded, lines, groups };
}

export interface TokenData {
  loaded: boolean;
  stats: TokenStats;
  mayBeCut: boolean;
}

export function useTokenStats(): TokenData {
  const { turns, loaded, mayBeCut } = useUpdateTurns();
  const agents = useBoardAgents();
  const rooms = useRooms();
  const day = useLocalDay();
  const stats = useMemo(() => {
    const groupOf = groupResolver(agents, rooms);
    return aggregateTokens(turns, day, {
      roomKeyOf: (row) =>
        groupOf(row.agentId, { roomId: row.roomId, terminal: row.terminal === true }),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `day` moves "today" on at midnight
  }, [turns, agents, rooms, day]);
  return { loaded, stats, mayBeCut };
}
