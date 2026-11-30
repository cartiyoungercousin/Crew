// What to tell the user when Done is refused (Crew House C8).

import type { BlockedTarget, SaveLayoutResult } from '@shared/home/ipc';

export interface SaveFailureContext {
  // agent id -> uid of the work-spot item the user pinned it to.
  pins: Readonly<Record<string, string>>;
  agentName(agentId: string): string | null;
  /** The catalog name of a placed item by uid ("Kitchen table"), or null */
  itemName(uid: string): string | null;
  connectorKind(connectorId: string): 'stairs' | 'elevator' | null;
}

export interface BlockedNote {
  message: string;
  blockers: string[];
}

export interface SaveFailure {
  kind: 'stale' | 'invalid' | 'unreachable' | 'unavailable';
  headline: string;
  notes: BlockedNote[];
  pulse: string[];
}

function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

export function blockedMessage(target: BlockedTarget['target'], ctx: SaveFailureContext): string {
  const where = (() => {
    switch (target.kind) {
      case 'seat': {
        const names = Object.entries(ctx.pins)
          .filter(([, uid]) => uid === target.ref)
          .map(([agentId]) => ctx.agentName(agentId))
          .filter((n): n is string => !!n);
        if (names.length === 1) return `${possessive(names[0] as string)} work spot`;
        if (names.length > 1) return 'the work spot you pinned two agents to';
        const item = ctx.itemName(target.ref);
        return item ? `a work spot (the ${item.toLowerCase()})` : 'a work spot';
      }
      case 'station': {
        const item = ctx.itemName(target.ref);
        return item ? `the ${item.toLowerCase()}` : 'a game or activity';
      }
      case 'bed': {
        const item = ctx.itemName(target.ref);
        return item ? `the ${item.toLowerCase()}` : 'a bed';
      }
      case 'door':
        return target.ref === 'front' ? 'the front door' : 'a door';
      case 'connector': {
        const kind = ctx.connectorKind(target.ref.split(':')[0] ?? '');
        return kind === 'elevator' ? 'the elevator' : 'the stairs';
      }
      case 'gate':
        return 'the front gate';
    }
  })();
  return `This blocks the way to ${where}`;
}

export function describeSaveFailure(
  result: Extract<SaveLayoutResult, { ok: false }>,
  ctx: SaveFailureContext,
): SaveFailure {
  if (result.code === 'stale') {
    return {
      kind: 'stale',
      headline:
        'Your house was changed somewhere else, so this draft can no longer be saved over it. Nothing was lost: leave build mode and open it again.',
      notes: [],
      pulse: [],
    };
  }
  if (result.code === 'unavailable') {
    return {
      kind: 'unavailable',
      headline: 'The house is not available right now, so nothing was saved.',
      notes: [],
      pulse: [],
    };
  }
  if (result.code === 'unreachable') {
    const notes: BlockedNote[] = (result.blocked ?? []).map((b) => ({
      message: blockedMessage(b.target, ctx),
      blockers: b.blockers,
    }));
    if (notes.length === 0) {
      for (const i of result.issues) notes.push({ message: i.message, blockers: [] });
    }
    return {
      kind: 'unreachable',
      headline:
        notes.length > 1
          ? 'Some places would be cut off. Move the highlighted pieces and try again.'
          : 'A place would be cut off. Move the highlighted pieces and try again.',
      notes,
      pulse: [...new Set(notes.flatMap((n) => n.blockers))],
    };
  }
  const notes: BlockedNote[] = [];
  const pulse = new Set<string>();
  for (const issue of result.issues) {
    const m = /^items\.(.+)$/.exec(issue.path);
    if (m) {
      const uid = m[1] as string;
      pulse.add(uid);
      const name = ctx.itemName(uid);
      notes.push({ message: name ? `${name}: ${issue.message}` : issue.message, blockers: [uid] });
    } else {
      notes.push({ message: issue.message, blockers: [] });
    }
  }
  return {
    kind: 'invalid',
    headline: 'Something in this layout cannot be saved. Fix the highlighted pieces and try again.',
    notes,
    pulse: [...pulse],
  };
}
