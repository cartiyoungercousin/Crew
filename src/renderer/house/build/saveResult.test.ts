import { describe, expect, it } from 'vitest';
import type { SaveLayoutResult } from '@shared/home/ipc';
import { blockedMessage, describeSaveFailure, type SaveFailureContext } from './saveResult';

const ctx: SaveFailureContext = {
  pins: { mika: 'desk1', jo: 'table1', bo: 'table1' },
  agentName: (id) => ({ mika: 'Mika', jo: 'Jo', bo: 'Bo', ines: 'Ines' })[id] ?? null,
  itemName: (uid) =>
    ({
      desk1: 'Desk',
      table1: 'Kitchen table',
      desk2: 'Desk',
      bed1: 'Single Bed',
      sofa1: 'Lounge sofa',
    })[uid] ?? null,
  connectorKind: (id) =>
    id === 'elevator' ? 'elevator' : id.startsWith('stairs') ? 'stairs' : null,
};
type Failed = Extract<SaveLayoutResult, { ok: false }>;

describe('what a blocked target is called', () => {
  const at = (kind: 'seat' | 'station' | 'bed' | 'door' | 'connector' | 'gate', ref: string) => ({
    kind,
    ref,
    level: 0,
    message: 'x',
  });

  it("a pinned agent's work spot is named after the agent", () => {
    expect(blockedMessage(at('seat', 'desk1'), ctx)).toBe(
      "This blocks the way to Mika's work spot",
    );
  });

  it('a name ending in s gets a bare apostrophe; two pins say so; an unpinned spot names the furniture', () => {
    const c = {
      ...ctx,
      pins: { j: 'desk1' },
      agentName: (id: string) => (id === 'j' ? 'Jules' : null),
    };
    expect(blockedMessage(at('seat', 'desk1'), c)).toBe("This blocks the way to Jules' work spot");
    expect(blockedMessage(at('seat', 'table1'), ctx)).toBe(
      'This blocks the way to the work spot you pinned two agents to',
    );
    expect(blockedMessage(at('seat', 'desk2'), ctx)).toBe(
      'This blocks the way to a work spot (the desk)',
    );
    expect(blockedMessage(at('seat', 'gone'), ctx)).toBe('This blocks the way to a work spot');
  });

  it('stairs, elevator, doors, beds, stations and the gate', () => {
    expect(blockedMessage(at('connector', 'stairs-1:1'), ctx)).toBe(
      'This blocks the way to the stairs',
    );
    expect(blockedMessage(at('connector', 'elevator:4'), ctx)).toBe(
      'This blocks the way to the elevator',
    );
    expect(blockedMessage(at('door', 'front'), ctx)).toBe('This blocks the way to the front door');
    expect(blockedMessage(at('door', 'hall-living'), ctx)).toBe('This blocks the way to a door');
    expect(blockedMessage(at('bed', 'bed1'), ctx)).toBe('This blocks the way to the single bed');
    expect(blockedMessage(at('station', 'sofa1'), ctx)).toBe(
      'This blocks the way to the lounge sofa',
    );
    expect(blockedMessage(at('gate', 'gate'), ctx)).toBe('This blocks the way to the front gate');
  });
});

describe('refusals', () => {
  it('unreachable: notes name each lost place and the blockers pulse', () => {
    const result: Failed = {
      ok: false,
      code: 'unreachable',
      issues: [],
      blocked: [
        {
          target: { kind: 'seat', ref: 'desk1', level: 0, message: 'x' },
          blockers: ['sofa1', 'plant1'],
        },
        {
          target: { kind: 'connector', ref: 'stairs-1:1', level: 1, message: 'y' },
          blockers: ['sofa1'],
        },
      ],
    };
    const f = describeSaveFailure(result, ctx);
    expect(f.kind).toBe('unreachable');
    expect(f.notes.map((n) => n.message)).toEqual([
      "This blocks the way to Mika's work spot",
      'This blocks the way to the stairs',
    ]);
    expect(f.pulse.sort()).toEqual(['plant1', 'sofa1']);
    expect(f.headline).toMatch(/cut off/);
  });

  it('unreachable without blame still says something', () => {
    const f = describeSaveFailure(
      {
        ok: false,
        code: 'unreachable',
        issues: [{ path: 'reach.x', message: 'The way up is blocked.' }],
      },
      ctx,
    );
    expect(f.notes).toEqual([{ message: 'The way up is blocked.', blockers: [] }]);
    expect(f.pulse).toEqual([]);
  });

  it('invalid: each item with its problem, pulsing', () => {
    const f = describeSaveFailure(
      {
        ok: false,
        code: 'invalid',
        issues: [
          { path: 'items.sofa1', message: 'overlaps desk1' },
          { path: 'rooms.kitchen.wallMat', message: 'wall paint you do not own' },
        ],
      },
      ctx,
    );
    expect(f.kind).toBe('invalid');
    expect(f.notes[0]).toEqual({ message: 'Lounge sofa: overlaps desk1', blockers: ['sofa1'] });
    expect(f.notes[1]).toEqual({ message: 'wall paint you do not own', blockers: [] });
    expect(f.pulse).toEqual(['sofa1']);
  });

  it('stale: nothing was lost, and the owner is told to open the house again', () => {
    const f = describeSaveFailure(
      { ok: false, code: 'stale', issues: [{ path: 'revision', message: 'changed' }] },
      ctx,
    );
    expect(f.kind).toBe('stale');
    expect(f.headline).toMatch(/Nothing was lost/);
    expect(f.pulse).toEqual([]);
  });

  it('unavailable', () => {
    expect(describeSaveFailure({ ok: false, code: 'unavailable', issues: [] }, ctx).kind).toBe(
      'unavailable',
    );
  });
});
